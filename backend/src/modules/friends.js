import { z } from 'zod'
import { db, transaction } from '../db/index.js'
import { attachMedia, publicMediaUrl, releaseMedia, signedMediaUrl } from '../lib/media.js'
import { notify } from '../lib/notify.js'
import { blockedIds, cards, VISIBLE_ACCOUNT } from '../lib/people.js'
import { api } from '../lib/route.js'
import { badRequest, byId, conflict, forbidden, id, idParams, notFound, pageQuery, paginate, text } from '../lib/util.js'

// Friends and private chat (the client's request of 16 Dec 2026). Since the testing sheet of 19 Dec 2026, fans can also
// write to anyone they follow or who follows them, without a friend request. Friends from before can still write.

const r = api('friends')
export default r.router

const DAY = 86_400_000
const ASK_AGAIN = 30 * DAY // after a "no", the same person can't ask again for this long
const MAX_WAITING = 50 // requests one person can have waiting at a time

/** One key for two people, whoever comes first. */
export const pairKey = (a, b) => [a, b].sort().join(':')
const nameOf = async (tx, userId) => (await tx.one('user_profiles', { user_id: userId }, { projection: { display_name: 1 } }))?.display_name

/** friends, asked (you asked them), asking (they asked you) or none. */
export async function friendStatus(viewerId, otherId, tx = db) {
  if (!viewerId || viewerId === otherId) return null
  const row = await tx.one('friendships', { pair_key: pairKey(viewerId, otherId) })
  if (row?.status === 'accepted') return 'friends'
  if (row?.status === 'pending') return row.asked_by === viewerId ? 'asked' : 'asking'
  return 'none'
}

async function otherPerson(tx, userId, otherId) {
  if (otherId === userId) throw badRequest('This is your own account.')
  const other = await tx.one('users', { id: otherId, ...VISIBLE_ACCOUNT })
  if (!other || (await blockedIds(userId, tx)).includes(otherId)) throw notFound('Profile')
  return other
}

// ── Friends ──
const otherOf = (row, userId) => row.user_ids.find((x) => x !== userId)
const listPeople = (match, user, query, sort) => paginate('friendships', match, query, {
  sort, map: async (rows) => cards(rows.map((x) => otherOf(x, user.id)), user.id),
})

r.get('/friends', { summary: 'Your friends, newest first', auth: 'member', query: pageQuery, paginated: true }, ({ user, query }) =>
  listPeople({ user_ids: user.id, status: 'accepted' }, user, query, { accepted_at: -1, id: 1 }))
r.get('/friends/requests', { summary: 'People who asked to be your friend', auth: 'member', query: pageQuery, paginated: true }, ({ user, query }) =>
  listPeople({ user_ids: user.id, status: 'pending', asked_by: { $ne: user.id } }, user, query, { created_at: -1, id: 1 }))

r.put('/friends/:id', {
  summary: 'Ask someone to be your friend. If they already asked you, this accepts.', auth: 'contributor', params: idParams,
}, ({ user, params }) => transaction(async (tx) => {
  await otherPerson(tx, user.id, params.id)
  const pair = { pair_key: pairKey(user.id, params.id) }
  const row = await tx.one('friendships', pair)
  const now = new Date()
  if (row?.status === 'accepted') return { friend_status: 'friends' }
  if (row?.status === 'pending' && row.asked_by === user.id) return { friend_status: 'asked' }
  if (row?.status === 'pending') {
    await tx.update('friendships', pair, { $set: { status: 'accepted', accepted_at: now } })
    await notify(tx, params.id, 'friend_accepted', { name: await nameOf(tx, user.id), userId: user.id }, `friend:${row.id}:${now.getTime()}`)
    return { friend_status: 'friends' }
  }
  if (row && row.asked_by === user.id && row.declined_at > new Date(now - ASK_AGAIN)) throw conflict('You can’t send this person another request yet.', 'ASKED_BEFORE')
  if (await tx.count('friendships', { asked_by: user.id, status: 'pending' }) >= MAX_WAITING) throw conflict('You have many requests waiting. Wait for some answers first.', 'TOO_MANY_REQUESTS')
  const set = { user_ids: [user.id, params.id], asked_by: user.id, status: 'pending', accepted_at: null, declined_at: null }
  const saved = await tx.change('friendships', pair, { $set: { ...set, asked_at: now } }) ?? await tx.insertIfNew('friendships', pair, { ...set, asked_at: now })
  // Two people asking each other at the same moment: the other request won, so ask again to accept it.
  if (!saved) throw conflict('Please try again.')
  await notify(tx, params.id, 'friend_request', { name: await nameOf(tx, user.id), friendRequest: user.id }, `friend_request:${saved.id}:${now.getTime()}`)
  return { friend_status: 'asked' }
}))

r.post('/friends/requests/:id', {
  summary: 'Accept or decline a friend request. The other person is only told when you accept.', auth: 'member', params: idParams, body: z.object({ accept: z.boolean() }),
}, ({ user, params, body }) => transaction(async (tx) => {
  const now = new Date()
  const row = await tx.change('friendships', { pair_key: pairKey(user.id, params.id), status: 'pending', asked_by: params.id },
    { $set: body.accept ? { status: 'accepted', accepted_at: now } : { status: 'declined', declined_at: now } })
  if (!row) throw notFound('Friend request')
  if (body.accept) await notify(tx, params.id, 'friend_accepted', { name: await nameOf(tx, user.id), userId: user.id }, `friend:${row.id}:${now.getTime()}`)
  return { friend_status: body.accept ? 'friends' : 'none' }
}))

r.del('/friends/:id', { summary: 'Remove a friend, or take back your request', auth: 'member', params: idParams }, async ({ user, params }) => {
  await db.remove('friendships', { pair_key: pairKey(user.id, params.id), $or: [{ status: 'accepted' }, { status: 'pending', asked_by: user.id }] })
})

// ── Chat ──
const c = api('chats')
export const chatsRouter = c.router
const person = z.object({ userId: id })

/** Whether one follows the other (an accepted follow, either way). */
const follows = (tx, a, b) => tx.exists('follows', { status: 'accepted', $or: [{ follower_id: a, followee_id: b }, { follower_id: b, followee_id: a }] })

/** Whether these two can write to each other right now: friends, or one follows the other. */
const canWrite = async (tx, userId, otherId) => ((await friendStatus(userId, otherId, tx)) === 'friends' || await follows(tx, userId, otherId))
  && await tx.exists('users', { id: otherId, ...VISIBLE_ACCOUNT }) && !(await blockedIds(userId, tx)).includes(otherId)

c.get('/chats/people', {
  summary: 'People you can write to: everyone you follow or who follows you, and friends, newest first', auth: 'member', query: pageQuery, paginated: true,
}, async ({ user, query }) => {
  const blocked = new Set(await blockedIds(user.id))
  const [out, back, friends] = await Promise.all([
    db.find('follows', { follower_id: user.id, status: 'accepted' }, { sort: { created_at: -1 } }),
    db.find('follows', { followee_id: user.id, status: 'accepted' }, { sort: { created_at: -1 } }),
    db.find('friendships', { user_ids: user.id, status: 'accepted' }, { sort: { created_at: -1 } }),
  ])
  const rows = [...out.map((f) => [f.followee_id, f.created_at]), ...back.map((f) => [f.follower_id, f.created_at]), ...friends.map((f) => [otherOf(f, user.id), f.created_at])]
    .sort((a, b) => b[1] - a[1])
  const ids = [...new Set(rows.map(([id]) => id))].filter((id) => !blocked.has(id))
  const start = (query.page - 1) * query.limit
  const page = ids.slice(start, start + query.limit)
  const people = (await cards(page, user.id)).filter(Boolean)
  return { items: people, page: query.page, limit: query.limit, hasMore: ids.length > start + query.limit }
})

const shapeMessage = (m, media, stickers, userId) => {
  const gone = m.status !== 'published'
  const image = !gone && media.get(m.media_id)
  const sticker = !gone && stickers.get(m.sticker_id)
  return {
    id: m.id, mine: m.sender_id === userId, body: gone ? '' : m.body, deleted: gone, created_at: m.created_at,
    image: image ? { url: signedMediaUrl(image.id), width: image.width, height: image.height } : null,
    sticker: sticker ? { id: sticker.id, name: sticker.name, url: publicMediaUrl(sticker.media_id) } : null,
  }
}
async function shapeMessages(rows, userId) {
  const [media, stickers] = await Promise.all([byId('media_assets', rows.map((m) => m.media_id)), byId('stickers', rows.map((m) => m.sticker_id))])
  return rows.map((m) => shapeMessage(m, media, stickers, userId))
}

c.get('/chats', { summary: 'Your chats, newest first, with the last message and how many are unread', auth: 'member', query: pageQuery, paginated: true }, async ({ user, query }) => {
  // Chats with someone you blocked, or who blocked you, stay out of sight.
  const blocked = await blockedIds(user.id)
  return paginate('chats', { user_ids: user.id, last_at: { $ne: null }, ...(blocked.length && { $nor: [{ user_ids: { $in: blocked } }] }) }, query, {
    sort: { last_at: -1, id: 1 },
    map: async (rows) => {
      const [people, last] = await Promise.all([cards(rows.map((x) => otherOf(x, user.id)), user.id), byId('chat_messages', rows.map((x) => x.last_message_id))])
      return rows.map((x) => {
        const m = last.get(x.last_message_id)
        const who = people.find((p) => p.id === otherOf(x, user.id))
        return {
          id: x.id, person: who ?? { id: otherOf(x, user.id), display_name: 'Deleted member', username: '', avatar_url: null },
          last_at: x.last_at, unread: x.unread?.[user.id] ?? 0,
          last: m ? { mine: m.sender_id === user.id, text: m.status === 'published' ? m.body.slice(0, 120) : '', kind: m.status !== 'published' ? 'deleted' : m.sticker_id ? 'sticker' : m.media_id ? 'photo' : 'text' } : null,
        }
      })
    },
  })
})

c.get('/chats/unread', { summary: 'Counts for the chat button: chats with unread messages, and friend requests', auth: 'member' }, async ({ user }) => {
  const blocked = await blockedIds(user.id)
  const chats = await db.count('chats', { user_ids: user.id, [`unread.${user.id}`]: { $gt: 0 }, ...(blocked.length && { $nor: [{ user_ids: { $in: blocked } }] }) })
  // Friend requests are no longer shown (the client's testing sheet), so they don't count.
  return { chats, requests: 0 }
})

c.get('/chats/with/:userId', { summary: 'One chat: the person, whether you can write, and up to when they have read', auth: 'member', params: person }, async ({ user, params }) => {
  await otherPerson(db, user.id, params.userId)
  const [[who], status, chat, open] = await Promise.all([
    cards([params.userId], user.id), friendStatus(user.id, params.userId), db.one('chats', { pair_key: pairKey(user.id, params.userId) }), canWrite(db, user.id, params.userId),
  ])
  return { person: who, friend_status: status, can_write: open && user.status === 'active', read_until: chat?.read_at?.[params.userId] ?? null }
})

c.get('/chats/with/:userId/messages', {
  summary: 'Messages with one person, newest first. before is the id of the oldest message you already have.', auth: 'member', params: person,
  query: z.object({ before: id.optional(), limit: z.coerce.number().int().min(1).max(50).default(40) }),
}, async ({ user, params, query }) => {
  await otherPerson(db, user.id, params.userId)
  const chat = await db.one('chats', { pair_key: pairKey(user.id, params.userId) })
  if (!chat) return { items: [], hasMore: false }
  const from = query.before && await db.one('chat_messages', { id: query.before, chat_id: chat.id })
  const match = { chat_id: chat.id, ...(from && { $or: [{ created_at: { $lt: from.created_at } }, { created_at: from.created_at, id: { $lt: from.id } }] }) }
  const rows = await db.find('chat_messages', match, { sort: { created_at: -1, id: -1 }, limit: query.limit + 1 })
  return { items: await shapeMessages(rows.slice(0, query.limit), user.id), hasMore: rows.length > query.limit }
})

c.post('/chats/with/:userId/messages', {
  summary: 'Write to a friend: text, a photo, a sticker, or text with a photo', auth: 'contributor', status: 201, params: person,
  body: z.object({ body: text(2000, 0).default(''), media_id: id.optional(), sticker_id: id.optional() })
    .refine((b) => b.body || b.media_id || b.sticker_id, 'Write something, or add a photo or sticker')
    .refine((b) => !(b.media_id && b.sticker_id), 'Add a photo or a sticker, not both'),
}, async ({ user, params, body }) => {
  const row = await transaction(async (tx) => {
    if (!(await canWrite(tx, user.id, params.userId))) throw forbidden('You can only write to people you follow or who follow you.', 'NOT_FRIENDS')
    if (body.sticker_id && !(await tx.exists('stickers', { id: body.sticker_id, is_active: true }))) throw notFound('Sticker')
    const media = await attachMedia(tx, user.id, body.media_id, 'post')
    if (media && media.kind !== 'image') throw badRequest('Messages can have a photo, not a video.')
    const pair = { pair_key: pairKey(user.id, params.userId) }
    await tx.insertIfNew('chats', pair, { user_ids: [user.id, params.userId], last_at: null, last_message_id: null, unread: {}, read_at: {} })
    const before = await tx.one('chats', pair)
    const message = await tx.insert('chat_messages', {
      chat_id: before.id, sender_id: user.id, body: body.body, media_id: media?.id ?? null, sticker_id: body.sticker_id ?? null, status: 'published', moderation_note: null,
    })
    await tx.update('chats', pair, {
      $set: { last_at: message.created_at, last_message_id: message.id, [`unread.${user.id}`]: 0, [`read_at.${user.id}`]: message.created_at }, $inc: { [`unread.${params.userId}`]: 1 },
    })
    // One notice until they read the chat, not one for every message.
    if (!(before.unread?.[params.userId] > 0)) await notify(tx, params.userId, 'message', { name: await nameOf(tx, user.id), chatWith: user.id }, `chat:${message.id}`)
    return message
  })
  return (await shapeMessages([row], user.id))[0]
})

c.post('/chats/with/:userId/read', { summary: 'Mark the chat as read', auth: 'member', params: person }, async ({ user, params }) => {
  await db.update('chats', { pair_key: pairKey(user.id, params.userId) }, { $set: { [`unread.${user.id}`]: 0, [`read_at.${user.id}`]: new Date() } })
})

c.del('/chats/messages/:id', { summary: 'Delete your own message for both of you', auth: 'user', params: idParams }, async ({ user, params }) => {
  const row = await db.change('chat_messages', { id: params.id, sender_id: user.id, status: 'published' }, { $set: { status: 'removed', moderation_note: 'Deleted by author', body: '' } })
  if (!row) throw notFound('Message')
  await releaseMedia(db, row.media_id)
})

/** A message as someone in the chat sees it, for a report. The sender can't report their own. */
export async function messageFor(userId, messageId) {
  const m = await db.one('chat_messages', { id: messageId, status: 'published' })
  return m && await db.exists('chats', { id: m.chat_id, user_ids: userId }) ? m : null
}
