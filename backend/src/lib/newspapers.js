// Newspapers on Movie News (the client's request of 16 Dec 2026). Each paper's own public RSS feed gives the latest
// headlines. Only the headline, a short line, the picture's address and the link are shown; the article itself always
// opens on the newspaper's own site. Papers without a working feed just open their site.
import { XMLParser } from 'fast-xml-parser'
import { db } from '../db/index.js'
import { log } from './util.js'

const MAX_AGE = 10 * 60_000
const MAX_BYTES = 6_000_000
const parser = new XMLParser({ ignoreAttributes: false, processEntities: true, htmlEntities: true })

const plain = (value) => String(value?.['#text'] ?? value ?? '').replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, ' ').trim()
const https = (url) => (typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url.trim().replace(/^http:/i, 'https:') : null)

/** The story's picture, wherever this feed keeps it. */
function pictureOf(item) {
  const places = [item['media:content'], item['media:thumbnail'], item.enclosure, item['media:group']?.['media:content']].flat()
  for (const place of places) {
    const url = https(place?.['@_url'])
    if (url && !/\.(mp4|m3u8|mp3)(\?|$)/i.test(url)) return url
  }
  const own = https(item.image?.url ?? item.image ?? item.fullimage ?? item.thumbimage)
  if (own) return own
  const html = String(item['content:encoded'] ?? item.description?.['#text'] ?? item.description ?? '')
  return https((html.match(/<img[^>]+src=["']([^"']+)["']/i) ?? [])[1])
}

function dateOf(item) {
  const date = new Date(plain(item.pubDate ?? item.published ?? item.updated ?? item['dc:date']))
  // Some papers send times a few hours ahead.
  return Number.isNaN(date.getTime()) ? null : new Date(Math.min(date.getTime(), Date.now()))
}

/** Reads a feed into { id, title, summary, url, image, published_at }, newest first. */
export function parseHeadlines(xml) {
  const doc = parser.parse(xml)
  const entries = [doc?.rss?.channel?.item ?? doc?.feed?.entry ?? []].flat()
  const seen = new Set()
  return entries.map((item) => {
    const url = [item.link].flat().map((l) => https(typeof l === 'string' ? l : l?.['@_href'] ?? l?.['#text'])).find(Boolean)
    const title = plain(item.title).slice(0, 250)
    const summary = plain(item.description ?? item.summary).slice(0, 220)
    return { id: url, title, summary: summary === title ? '' : summary, url, image: pictureOf(item), published_at: dateOf(item)?.toISOString() ?? null }
  }).filter((x) => x.url && x.title.length > 4 && !seen.has(x.url) && seen.add(x.url))
    .sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))
    .slice(0, 40)
}

async function read(url) {
  // Redirects are refused, so a feed can never point this server somewhere else.
  const response = await fetch(url, {
    redirect: 'error', signal: AbortSignal.timeout(12_000),
    headers: { accept: 'application/rss+xml, application/atom+xml, application/xml', 'user-agent': 'ALLU BABA/1.0 (+https://allu-baba.vercel.app)' },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > MAX_BYTES) throw new Error('The feed is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const cache = new Map() // feed address → { at, items, loading }

/** A paper's latest headlines. Each feed is read at most once in 10 minutes, and an older copy is kept if it is down. */
export async function headlines(feedUrl) {
  const entry = cache.get(feedUrl)
  if (entry?.loading) return entry.loading
  if (entry && Date.now() - entry.at < MAX_AGE) return entry.items
  const loading = (async () => {
    let items = entry?.items ?? []
    try {
      items = parseHeadlines(await read(feedUrl))
    } catch (e) {
      log('warn', 'newspaper feed failed', { feed: feedUrl, error: e.message })
    }
    // After a failure it waits too, so a paper that is down isn't asked again by every reader.
    cache.set(feedUrl, { at: Date.now(), items })
    return items
  })()
  cache.set(feedUrl, { at: entry?.at ?? 0, items: entry?.items ?? [], loading })
  return loading
}

/** The headlines already saved, without waiting for the paper. For lists of many papers at once. */
export const savedHeadlines = (feedUrl) => cache.get(feedUrl)?.items ?? []

/** Run by the scheduler, so the list of papers has its top stories ready. Feeds read in the last 10 minutes are skipped. */
export async function warmNewspapers() {
  const papers = await db.find('live_links', { kind: 'newspaper', is_active: true, feed_url: { $type: 'string' } }, { projection: { feed_url: 1 } })
  for (const paper of papers) await headlines(paper.feed_url)
}

/** For tests: forget the saved copies. */
export const clearNewspaperCache = () => cache.clear()
