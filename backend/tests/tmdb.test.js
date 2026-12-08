// Films from TMDB, with a stand-in for TMDB so no real key or network is needed.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { config } from '../src/config.js'
import { syncTmdb } from '../src/lib/tmdb.js'
import { db, guest, setup, staff, teardown } from './helpers.js'

const realFetch = globalThis.fetch
const soon = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10)
const film = {
  id: 9001, title: 'Pushpa Returns', original_language: 'te', overview: 'A smuggler rises again.', release_date: soon,
  poster_path: '/poster.jpg', backdrop_path: '/backdrop.jpg', vote_average: 7.46, vote_count: 120, runtime: 165,
  genres: [{ id: 28, name: 'Action' }],
  credits: { cast: [{ name: 'Lead Actor', character: 'Hero', profile_path: '/lead.jpg' }], crew: [{ name: 'Big Director', job: 'Director' }] },
  release_dates: { results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: `${soon}T00:00:00.000Z` }] }] },
  videos: { results: [{ site: 'YouTube', type: 'Trailer', key: 'abc123xyz00', official: true }] },
  reviews: { results: [{ id: 'r1', author: 'critic', author_details: { rating: 8 }, content: 'Mass entertainer.', url: 'https://www.themoviedb.org/review/r1', created_at: '2026-12-01T10:00:00.000Z' }] },
  translations: { translations: [{ iso_639_1: 'te', data: { title: 'పుష్ప రిటర్న్స్' } }] },
}
const calls = []
let admin
before(async () => {
  await setup()
  admin = await staff('super_admin')
  await db.insertIfNew('genres', { name: 'Action' }, { name_te: 'యాక్షన్' })
  globalThis.fetch = async (url, options) => {
    const u = new URL(String(url))
    if (u.hostname !== 'api.themoviedb.org') return realFetch(url, options)
    calls.push(u)
    const body = u.pathname.endsWith('/discover/movie') ? { results: u.searchParams.get('with_original_language') === 'te' ? [{ id: 9001 }] : [], total_pages: 1 }
      : u.pathname.endsWith('/movie/9001') ? film : null
    return new Response(JSON.stringify(body), { status: body ? 200 : 404 })
  }
})
after(async () => {
  globalThis.fetch = realFetch
  delete config.TMDB_API_KEY
  await teardown()
})

describe('Films from TMDB', () => {
  test('without a key nothing is imported, and the admin panel says so', async () => {
    delete config.TMDB_API_KEY
    assert.equal((await admin.get('/admin/tmdb', 200)).body.enabled, false)
    assert.equal((await admin.post('/admin/tmdb/sync', {}, 400)).body.error.code, 'TMDB_DISABLED')
  })

  test('imports the latest films with posters, rating, cast, trailer and reviews, and updates them without duplicates', async () => {
    config.TMDB_API_KEY = 'test-key'
    assert.deepEqual(await syncTmdb(), { added: 1, updated: 0, failed: 0 })
    assert.ok(calls.every((u) => u.searchParams.get('api_key') === 'test-key'))
    const listed = (await guest.get('/movies?q=Pushpa', 200)).body.items
    assert.equal(listed.length, 1)
    const movie = (await guest.get(`/movies/${listed[0].id}`, 200)).body
    assert.equal(movie.title_te, 'పుష్ప రిటర్న్స్')
    assert.equal(movie.poster_url, 'https://image.tmdb.org/t/p/w500/poster.jpg')
    assert.equal(movie.backdrop_url, 'https://image.tmdb.org/t/p/w1280/backdrop.jpg')
    assert.deepEqual([movie.rating, movie.release_status, movie.runtime], [7.5, 'upcoming', 165])
    assert.equal(movie.trailer_url, 'https://www.youtube.com/watch?v=abc123xyz00')
    assert.deepEqual(movie.tmdb_cast[0], { name: 'Lead Actor', character: 'Hero', photo: 'https://image.tmdb.org/t/p/w185/lead.jpg' })
    assert.deepEqual(movie.directors, ['Big Director'])
    assert.deepEqual(movie.genres.map((g) => g.name), ['Action'])
    assert.deepEqual(movie.reviews.map((r) => [r.author, r.rating, r.content]), [['critic', 8, 'Mass entertainer.']])
    assert.equal(movie.tmdb_url, 'https://www.themoviedb.org/movie/9001')

    // A second import updates the same film and review, and keeps the team's title.
    await db.updateMany('movies', { tmdb_id: 9001 }, { $set: { title: 'Pushpa Returns (Telugu)' } })
    film.vote_average = 8.1
    const again = (await admin.post('/admin/tmdb/sync', {}, 200)).body
    assert.deepEqual(again, { added: 0, updated: 1, failed: 0 })
    assert.equal(await db.count('movies', { tmdb_id: 9001 }), 1)
    assert.equal(await db.count('movie_reviews', { tmdb_review_id: 'r1' }), 1)
    const updated = await db.one('movies', { tmdb_id: 9001 })
    assert.deepEqual([updated.title, updated.rating], ['Pushpa Returns (Telugu)', 8.1])
    const status = (await admin.get('/admin/tmdb', 200)).body
    assert.deepEqual([status.enabled, status.imported, status.last.updated], [true, 1, 1])
  })
})
