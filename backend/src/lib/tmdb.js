// Movie data from TMDB (themoviedb.org): the latest films with their posters, backdrops, ratings, cast, trailers and
// reviews. The client asked for this on 7 Dec 2026. Nothing calls TMDB while a member is using the app: the scheduler
// (and the admin panel's Import button) copy what is needed into our own database, so the app stays fast and keeps
// working if TMDB is slow. TMDB's terms ask apps to show "This product uses the TMDB API but is not endorsed or
// certified by TMDB" with their logo; the Movie screen does.
import { config } from '../config.js'
import { db } from '../db/index.js'
import { log, todayIST } from './util.js'

const API = 'https://api.themoviedb.org/3'
const DAY = 86_400_000

export const tmdbEnabled = () => Boolean(config.TMDB_API_KEY)

/** A TMDB image at a given size, such as w500 for posters or w1280 for backdrops. */
export const tmdbImage = (path, size = 'w500') => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null)

/** Calls TMDB. Works with either kind of key: the short v3 API key or the long v4 read access token. */
async function tmdb(path, params = {}) {
  const key = config.TMDB_API_KEY
  const bearer = key.length > 40
  const url = new URL(API + path)
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
  if (!bearer) url.searchParams.set('api_key', key)
  const res = await fetch(url, { headers: { accept: 'application/json', ...(bearer && { authorization: `Bearer ${key}` }) }, signal: AbortSignal.timeout(15_000) })
  if (res.status === 401) throw new Error('TMDB did not accept the API key. Check TMDB_API_KEY.')
  if (!res.ok) throw new Error(`TMDB answered ${res.status} for ${path}`)
  return res.json()
}

/** The Indian theatrical release date, or TMDB's main release date. */
function indianRelease(details) {
  const india = details.release_dates?.results?.find((r) => r.iso_3166_1 === 'IN')?.release_dates ?? []
  const theatrical = india.find((d) => d.type === 3) ?? india.find((d) => d.type === 2) ?? india[0]
  return (theatrical?.release_date ?? details.release_date ?? '').slice(0, 10) || null
}

/** In cinemas for six weeks after release, then released. */
function statusOf(date) {
  if (!date) return 'announced'
  const today = todayIST()
  if (date > today) return 'upcoming'
  return Date.parse(today) - Date.parse(date) <= 42 * DAY ? 'in_cinemas' : 'released'
}

/** The film's title in a language, if TMDB has a translation. */
const titleIn = (details, language) => details.translations?.translations?.find((t) => t.iso_639_1 === language)?.data?.title?.trim() || ''

/** Copies one TMDB film, and its reviews, into our database. Returns 'added', 'updated' or null. */
async function saveMovie(tmdbId) {
  const d = await tmdb(`/movie/${tmdbId}`, { append_to_response: 'credits,release_dates,videos,reviews,translations', language: 'en-US' })
  const release = indianRelease(d)
  const trailer = (d.videos?.results ?? []).filter((v) => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(v.type))
    .sort((a, b) => (a.type === 'Trailer' ? -1 : 1) - (b.type === 'Trailer' ? -1 : 1) || Number(b.official) - Number(a.official))[0]
  // What TMDB keeps up to date. Titles and the synopsis are only set when the film is first added, so the team's edits stay.
  const fresh = {
    tmdb_id: d.id, release_date: release, release_status: statusOf(release), language: d.original_language,
    poster_path: d.poster_path ?? null, backdrop_path: d.backdrop_path ?? null,
    // A score from a handful of votes says little, so it is shown from 5 votes on.
    rating: d.vote_count >= 5 ? Math.round(d.vote_average * 10) / 10 : null, rating_count: d.vote_count ?? 0, runtime: d.runtime || null,
    trailer_url: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
    tmdb_cast: (d.credits?.cast ?? []).slice(0, 12).map((c) => ({ name: c.name, character: c.character ?? '', photo: tmdbImage(c.profile_path, 'w185') })),
    tmdb_directors: (d.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 3),
    tmdb_synced_at: new Date(),
  }
  const existing = await db.one('movies', { tmdb_id: d.id })
  let movie
  if (existing) {
    // Films whose release status the team set by hand (for example "postponed") keep it.
    if (existing.release_status === 'postponed') delete fresh.release_status
    movie = await db.change('movies', { id: existing.id }, { $set: { ...fresh, updated_at: new Date() } })
  } else {
    movie = await db.insert('movies', {
      ...fresh, title: d.title, title_te: titleIn(d, 'te'), title_hi: titleIn(d, 'hi'), synopsis: (d.overview ?? '').slice(0, 2000),
      locations: [], poster_media_id: null, image_rights: 'Images from TMDB', is_active: true, source: 'tmdb',
    })
  }
  // Genres with the same name as ours are linked.
  const genres = await db.find('genres', { name: { $in: (d.genres ?? []).map((g) => g.name) } })
  for (const g of genres) await db.insertIfNew('movie_genres', { movie_id: movie.id, genre_id: g.id }, {})
  // TMDB reviews: the author, their score and the review, with a link to read it in full on TMDB.
  for (const r of d.reviews?.results ?? []) {
    const review = {
      movie_id: movie.id, source: 'tmdb', author: r.author || r.author_details?.username || 'TMDB user',
      rating: r.author_details?.rating ?? null, content: (r.content ?? '').slice(0, 3000), url: r.url ?? null,
      written_at: r.created_at ? new Date(r.created_at) : null,
    }
    if (!(await db.change('movie_reviews', { tmdb_review_id: r.id }, { $set: review }))) await db.insert('movie_reviews', { ...review, tmdb_review_id: r.id })
  }
  return existing ? 'updated' : 'added'
}

/**
 * Imports the latest films in the given languages: released in the last 60 days or coming in the next 6 months in India,
 * most popular first, plus every film already imported (so ratings, reviews and posters stay fresh).
 */
export async function syncTmdb({ languages = ['te', 'hi'], pages = 2 } = {}) {
  if (!tmdbEnabled()) throw new Error('TMDB is not set up. Add TMDB_API_KEY to the server settings.')
  const today = Date.parse(todayIST())
  const ids = new Set()
  for (const language of languages) {
    for (let page = 1; page <= pages; page++) {
      const found = await tmdb('/discover/movie', {
        with_original_language: language, region: 'IN', sort_by: 'popularity.desc', include_adult: false, page,
        'primary_release_date.gte': new Date(today - 60 * DAY).toISOString().slice(0, 10),
        'primary_release_date.lte': new Date(today + 180 * DAY).toISOString().slice(0, 10),
      })
      for (const m of found.results ?? []) ids.add(m.id)
      if (page >= (found.total_pages ?? 1)) break
    }
  }
  for (const id of await db.distinct('movies', 'tmdb_id', { tmdb_id: { $ne: null }, is_active: true })) ids.add(id)
  const counts = { added: 0, updated: 0, failed: 0 }
  for (const id of ids) {
    try {
      counts[await saveMovie(id)] += 1
    } catch (e) {
      counts.failed += 1
      log('warn', 'TMDB film could not be saved', { tmdbId: id, error: e.message })
    }
  }
  await db.insert('tmdb_syncs', counts)
  return counts
}

/** When films were last imported, and how it went. */
export const lastTmdbSync = async (includeStarted = false) => {
  const row = await db.one('tmdb_syncs', includeStarted ? {} : { started: { $ne: true } }, { sort: { created_at: -1 } })
  return row ? { at: row.created_at, added: row.added, updated: row.updated, failed: row.failed } : null
}

/** Run by the scheduler: imports again when the last import is more than 12 hours old. */
export async function tmdbTask() {
  if (!tmdbEnabled()) return
  // A started import counts too, so a long import is not started again 30 seconds later.
  const last = await lastTmdbSync(true)
  if (last && Date.now() - new Date(last.at).getTime() < 12 * 3_600_000) return
  await db.insert('tmdb_syncs', { added: 0, updated: 0, failed: 0, started: true })
  await syncTmdb()
}
