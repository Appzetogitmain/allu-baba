import { z } from 'zod'
import { db, transaction } from '../db/index.js'
import { api } from '../lib/route.js'
import { cards } from '../lib/people.js'
import { ApiError, audit, badRequest, byId, conflict, forbidden, httpsUrl, idParams, like, notFound, pageQuery, paginate, reasonBody, setting, text, todayIST, where } from '../lib/util.js'

/*
 * Sale/Purchase (the client's testing sheet, 19 Dec 2026): members list a one-day OTT seat, or a YouTube,
 * Instagram or Facebook account, for sale or as wanted. ALLU BABA only shows the listings. Buyers and sellers
 * talk in chat and deal between themselves, and every listing carries the disclaimer the client asked for.
 * The user was told these resales can break the OTT and social platforms' terms; admins can switch it off.
 */
const m = api('market')
export const marketRouter = m.router
const ma = api('admin')
export const marketAdminRouter = ma.router

export const SOCIAL = ['youtube', 'instagram', 'facebook']
const KIND = z.enum(['ott_seat', 'social'])
const SIDE = z.enum(['sell', 'buy'])
const DAY = z.iso.date()

const listingBody = z.object({
  kind: KIND, side: SIDE, platform: text(60, 2), title: text(120, 3), price: z.number().int().min(0).max(10_000_000),
  day: DAY.nullable().default(null), followers: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
  link: httpsUrl.nullable().default(null), description: text(1000, 0).default(''), accept_terms: z.literal(true, { message: 'Please accept the disclaimer.' }),
})

async function enabled(tx = db) {
  if (!(await setting('market_enabled', tx))) throw forbidden('Sale/Purchase is switched off right now.', 'MARKET_OFF')
}

/** Checks a listing and returns the fields to save. OTT seats need a platform from the list and a day. */
async function checkListing(tx, body) {
  const today = todayIST()
  const fields = { kind: body.kind, side: body.side, title: body.title, price: body.price, description: body.description, platform: body.platform, day: null, followers: null, link: null }
  if (body.kind === 'ott_seat') {
    if (!(await tx.exists('ott_platforms', { id: body.platform, is_active: true }))) throw badRequest('Choose an OTT platform from the list.')
    if (!body.day || body.day < today) throw badRequest('Choose the day of the seat.')
    fields.day = body.day
  } else {
    if (!SOCIAL.includes(body.platform)) throw badRequest('Choose YouTube, Instagram or Facebook.')
    fields.followers = body.followers
    fields.link = body.link
  }
  const words = await setting('blocked_words', tx)
  const all = `${body.title} ${body.description}`.toLowerCase()
  if (words.some((w) => w.trim() && all.includes(w.trim().toLowerCase()))) throw badRequest('This listing contains words that are not allowed.', 'PROHIBITED_CONTENT')
  return fields
}

/** Listings as the apps show them, with the seller and the OTT platform name. */
async function shape(rows, viewerId) {
  const [people, platforms] = await Promise.all([
    cards(rows.map((x) => x.user_id), viewerId),
    byId('ott_platforms', rows.filter((x) => x.kind === 'ott_seat').map((x) => x.platform)),
  ])
  const personOf = new Map(people.map((p) => [p.id, p]))
  return rows.map((x) => ({
    id: x.id, kind: x.kind, side: x.side, platform: x.platform, platform_name: x.kind === 'ott_seat' ? platforms.get(x.platform)?.name ?? '' : x.platform,
    title: x.title, price: x.price, day: x.day, followers: x.followers, link: x.link, description: x.description, status: x.status,
    created_at: x.created_at, user: personOf.get(x.user_id) ?? null, is_mine: x.user_id === viewerId,
  }))
}
/** Open listings, in date, by members who are not suspended. */
const liveListings = async () => ({
  status: 'open', $or: [{ kind: 'social' }, { day: { $gte: todayIST() } }], user_id: { $nin: await db.distinct('users', 'id', { status: 'suspended' }) },
})

m.get('/market', {
  summary: 'Open Sale/Purchase listings, newest first', paginated: true,
  query: pageQuery.extend({ kind: KIND.optional(), side: SIDE.optional(), platform: text(60, 0).optional(), q: text(80, 0).optional() }),
}, async ({ user, query }) => {
  await enabled()
  const q = like(query.q)
  return paginate('market_listings', { ...await liveListings(), ...where({ kind: query.kind, side: query.side, platform: query.platform || undefined }), ...(q && { title: q }) }, query, {
    sort: { created_at: -1, id: 1 }, map: (rows) => shape(rows, user?.id),
  })
})
m.get('/market/mine', { summary: 'Your Sale/Purchase listings', auth: 'member', query: pageQuery, paginated: true }, ({ user, query }) =>
  paginate('market_listings', { user_id: user.id, status: { $ne: 'removed' } }, query, { sort: { created_at: -1, id: 1 }, map: (rows) => shape(rows, user.id) }))
m.get('/market/:id', { summary: 'One listing', params: idParams }, async ({ user, params }) => {
  const row = await db.one('market_listings', { id: params.id, $or: [{ user_id: user?.id ?? null, status: { $ne: 'removed' } }, await liveListings()] })
  if (!row) throw notFound('Listing')
  return (await shape([row], user?.id))[0]
})
m.post('/market', { summary: 'List an OTT seat or a social account, for sale or as wanted', auth: 'contributor', limit: 'strict', status: 201, body: listingBody }, ({ user, body }) => transaction(async (tx) => {
  await enabled(tx)
  const today = await tx.count('market_listings', { user_id: user.id, created_at: { $gt: new Date(Date.now() - 86_400_000) } })
  if (today >= 10) throw new ApiError(429, 'MARKET_LIMIT', 'You can post up to 10 listings a day.')
  const row = await tx.insert('market_listings', { ...await checkListing(tx, body), user_id: user.id, status: 'open', terms_accepted_at: new Date() })
  return { id: row.id, status: row.status }
}))
m.put('/market/:id', { summary: 'Change your open listing', auth: 'contributor', params: idParams, body: listingBody }, ({ user, params, body }) => transaction(async (tx) => {
  await enabled(tx)
  const fields = await checkListing(tx, body)
  const row = await tx.change('market_listings', { id: params.id, user_id: user.id, status: 'open' }, { $set: { ...fields, terms_accepted_at: new Date() } })
  if (!row) throw conflict('Only an open listing can be changed.')
  return { id: row.id, status: row.status }
}))
m.post('/market/:id/close', { summary: 'Close your listing when the deal is done', auth: 'member', params: idParams }, async ({ user, params }) => {
  const row = await db.change('market_listings', { id: params.id, user_id: user.id, status: 'open' }, { $set: { status: 'closed' } })
  if (!row) throw conflict('This listing is already closed.')
  return { id: row.id, status: row.status }
})

ma.get('/admin/market', {
  summary: 'Sale/Purchase listings, for taking down', permission: 'content', paginated: true,
  query: pageQuery.extend({ status: z.enum(['open', 'closed', 'removed']).optional(), kind: KIND.optional(), q: text(80, 0).optional() }),
}, async ({ query }) => {
  const q = like(query.q)
  return paginate('market_listings', { ...where({ status: query.status, kind: query.kind }), ...(q && { title: q }) }, query, {
    sort: { created_at: -1, id: 1 },
    map: async (rows) => (await shape(rows, null)).map((x, i) => ({
      ...x, seller: x.user?.display_name ?? '', removed_reason: rows[i].removed_reason ?? null,
    })),
  })
})
ma.post('/admin/market/:id/decision', {
  summary: 'Take a listing down, or put it back', permission: 'content', params: idParams, body: reasonBody.extend({ status: z.enum(['removed', 'open']) }),
}, ({ req, params, body }) => transaction(async (tx) => {
  const from = body.status === 'removed' ? { $in: ['open', 'closed'] } : 'removed'
  const row = await tx.change('market_listings', { id: params.id, status: from }, { $set: { status: body.status, removed_reason: body.status === 'removed' ? body.reason : null } })
  if (!row) throw conflict('The listing cannot be changed that way.')
  await audit(tx, req, `market.${body.status}`, 'market_listing', row.id, body.reason)
  return { status: row.status }
}))
