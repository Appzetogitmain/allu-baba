import { z } from 'zod'
import { config } from '../config.js'
import { db, isDuplicate, transaction } from '../db/index.js'
import { publicMediaUrl } from '../lib/media.js'
import { notify } from '../lib/notify.js'
import { blockedIds, cards } from '../lib/people.js'
import { api } from '../lib/route.js'
import { ApiError, audit, byId, conflict, forbidden, id, idParams, log, notFound, pageQuery, paginate, reasonBody, text, where } from '../lib/util.js'
import { allowSpeaking, closeRoom, connectedIds, disconnect, roomPass } from '../providers/livekit.js'

// Fan meeting rooms (the client's request of 16 Dec 2026). A fan club admin opens a live voice room in their club.
// Members of the club come in and listen. A room has a few seats: whoever sits can talk, others ask for a free seat,
// and the host says yes or no. When someone gets up or leaves, the seat is free for the next person.
//
// The seats and people live here, in the database. LiveKit only carries the voices, and is told who may speak.

const r = api('rooms')
export default r.router

// One seat: only the host and one fan talk at a time, and fans raise a hand (the client's testing sheet, 19 Dec 2026).
// Rooms started before that kept 4, 8 or 12 seats.
export const SEAT_CHOICES = [1, 4, 8, 12]
const AWAY = 45_000 // without a sign of life for this long, someone has left
const HOST_AWAY = 3 * 60_000 // a room closes when its host has been gone this long
const IN = 'in'

/** LiveKit problems must not undo a change that is already saved; the apps put it right on their next update. */
const quietly = (promise) => promise.catch((e) => log('warn', 'livekit request failed', { error: e.message }))

/** The room, if it is live and this member belongs to its club. */
async function liveRoom(tx, roomId, userId) {
  const room = await tx.one('club_rooms', { id: roomId, status: 'live' })
  if (!room) throw new ApiError(404, 'ROOM_ENDED', 'This meeting has ended.')
  if (!(await tx.exists('fan_clubs', { id: room.club_id, status: 'approved' }))) throw new ApiError(404, 'ROOM_ENDED', 'This meeting has ended.')
  const member = await tx.one('fan_club_members', { club_id: room.club_id, user_id: userId, status: 'active' })
  // The club is sent along, so the apps can offer to join it and come straight in.
  if (!member) throw new ApiError(403, 'CLUB_MEMBERS_ONLY', 'Join this fan club to enter its meeting room.', { club_id: room.club_id })
  return { room, member }
}
const runsClub = (member) => member?.role === 'admin' && member.permissions.includes('publish')
/** The host, and the other admins of the club, run the room. */
const canRun = (room, member) => room.host_id === member.user_id || runsClub(member)
async function runRoom(tx, roomId, userId) {
  const found = await liveRoom(tx, roomId, userId)
  if (!canRun(found.room, found.member)) throw forbidden('Only the host can do this.')
  return found
}

async function endRoom(roomId, endedBy) {
  const room = await db.change('club_rooms', { id: roomId, status: 'live' }, { $set: { status: 'ended', ended_at: new Date(), ended_by: endedBy ?? null }, $unset: { live_key: '' } })
  if (!room) return null
  await db.updateMany('club_room_people', { room_id: roomId }, { $set: { status: 'left', asked_at: null }, $unset: { seat: '' } })
  if (config.roomsEnabled) await quietly(closeRoom(roomId))
  return room
}

/**
 * Frees the seats of people who are gone, and closes rooms whose host is gone. A phone that is locked may stop sending
 * updates while its owner is still talking, so LiveKit is asked who is really connected before anyone loses their seat.
 */
export async function tidyRoom(roomId) {
  const room = await db.one('club_rooms', { id: roomId, status: 'live' })
  if (!room) return
  const old = new Date(Date.now() - AWAY)
  const quiet = await db.find('club_room_people', { room_id: roomId, status: IN, seen_at: { $lt: old } })
  if (quiet.length) {
    let connected = []
    if (config.roomsEnabled) {
      try { connected = await connectedIds(roomId) } catch { return } // can't tell, so nobody is removed
    }
    const here = quiet.map((p) => p.user_id).filter((x) => connected.includes(x))
    if (here.length) await db.updateMany('club_room_people', { room_id: roomId, user_id: { $in: here } }, { $set: { seen_at: new Date() } })
    const gone = quiet.map((p) => p.user_id).filter((x) => !connected.includes(x))
    if (gone.length) {
      await db.updateMany('club_room_people', { room_id: roomId, user_id: { $in: gone }, seen_at: { $lt: old } }, { $set: { status: 'left', asked_at: null }, $unset: { seat: '' } })
    }
  }
  // The host gets a few minutes to come back, for example after a call or a lost connection.
  const host = await db.one('club_room_people', { room_id: roomId, user_id: room.host_id })
  if (!host || (host.status !== IN && host.seen_at < new Date(Date.now() - HOST_AWAY))) await endRoom(roomId, null)
}

/** Run by the scheduler. */
export async function tidyRooms() {
  for (const room of await db.find('club_rooms', { status: 'live' }, { projection: { id: 1 } })) await tidyRoom(room.id)
}

/** Everything the room screen shows, for one member. */
async function roomState(roomId, userId) {
  const { room, member } = await liveRoom(db, roomId, userId)
  const [club, rows] = await Promise.all([
    db.one('fan_clubs', { id: room.club_id }),
    db.find('club_room_people', { room_id: roomId, status: IN }, { sort: { entered_at: 1 } }),
  ])
  const mine = rows.find((p) => p.user_id === userId)
  const manage = canRun(room, member)
  const seated = rows.filter((p) => p.seat !== undefined)
  const listeners = rows.filter((p) => p.seat === undefined && p.user_id !== room.host_id)
  const asking = manage ? listeners.filter((p) => p.asked_at).sort((a, b) => a.asked_at - b.asked_at) : []
  const shown = listeners.slice(0, 60)
  const people = new Map((await cards([room.host_id, ...[...seated, ...shown, ...asking].map((p) => p.user_id)], userId))
    .map((c) => [c.id, { id: c.id, display_name: c.display_name, username: c.username, avatar_url: c.avatar_url, verified: c.verified }]))
  return {
    id: room.id, title: room.title, club: { id: club.id, name: club.name }, started_at: room.started_at, host: people.get(room.host_id) ?? null,
    host_here: rows.some((p) => p.user_id === room.host_id),
    seats: Array.from({ length: room.seats }, (_, n) => people.get(seated.find((p) => p.seat === n)?.user_id) ?? null),
    listeners: shown.map((p) => people.get(p.user_id)).filter(Boolean), listener_count: listeners.length,
    requests: asking.map((p) => people.get(p.user_id)).filter(Boolean),
    me: { in_room: Boolean(mine), seat: mine?.seat ?? null, asked: Boolean(mine?.asked_at), is_host: room.host_id === userId, can_manage: manage, can_speak: Boolean(mine) && (room.host_id === userId || mine.seat !== undefined) },
  }
}

// ── Finding rooms ──
async function shapeRooms(rooms) {
  const [clubs, hosts, counts] = await Promise.all([
    byId('fan_clubs', rooms.map((x) => x.club_id)), cards(rooms.map((x) => x.host_id), null),
    db.aggregate('club_room_people', [{ $match: { room_id: { $in: rooms.map((x) => x.id) }, status: IN } }, { $group: { _id: '$room_id', n: { $sum: 1 }, seated: { $sum: { $cond: [{ $gte: ['$seat', 0] }, 1, 0] } } } }]),
  ])
  const stars = await byId('celebrities', [...clubs.values()].map((c) => c.celebrity_id))
  return rooms.map((x) => {
    const club = clubs.get(x.club_id)
    const count = counts.find((c) => c._id === x.id)
    const host = hosts.find((h) => h.id === x.host_id)
    return {
      id: x.id, title: x.title, started_at: x.started_at, people: count?.n ?? 0, seats: x.seats, seated: count?.seated ?? 0,
      club: { id: club?.id, name: club?.name, photo_url: publicMediaUrl(stars.get(club?.celebrity_id)?.photo_media_id ?? club?.cover_media_id) },
      host: host && { id: host.id, display_name: host.display_name, avatar_url: host.avatar_url },
    }
  })
}

r.get('/rooms', {
  summary: 'Live meeting rooms in public fan clubs and in your own clubs. With club_id, only that club.', query: z.object({ club_id: id.optional() }),
}, async ({ user, query }) => {
  const mine = user ? await db.distinct('fan_club_members', 'club_id', { user_id: user.id, status: 'active' }) : []
  const rooms = await db.find('club_rooms', { status: 'live', ...where({ club_id: query.club_id }) }, { sort: { started_at: -1 }, limit: 50 })
  const clubs = await byId('fan_clubs', rooms.map((x) => x.club_id))
  const blocked = await blockedIds(user?.id)
  const visible = rooms.filter((x) => {
    const club = clubs.get(x.club_id)
    return club?.status === 'approved' && (club.visibility === 'public' || mine.includes(club.id)) && !blocked.includes(x.host_id)
  })
  // Your own clubs first.
  visible.sort((a, b) => Number(mine.includes(b.club_id)) - Number(mine.includes(a.club_id)))
  return { items: await shapeRooms(visible.slice(0, 20)), enabled: config.roomsEnabled }
})

// ── Running a room ──
r.post('/fan-clubs/:id/rooms', {
  summary: 'Start a meeting room in a club you run. Each club has one at a time. Members of the club are told.', auth: 'contributor', limit: 'strict', status: 201, params: idParams,
  body: z.object({ title: text(80, 3), seats: z.number().int().refine((n) => SEAT_CHOICES.includes(n), 'Choose 1, 4, 8 or 12 seats').default(1) }),
}, async ({ req, user, params, body }) => {
  if (!config.roomsEnabled) throw new ApiError(503, 'ROOMS_NOT_READY', 'Meeting rooms are not switched on yet. Please try again later.')
  const member = await db.one('fan_club_members', { club_id: params.id, user_id: user.id, status: 'active' })
  const club = runsClub(member) && await db.one('fan_clubs', { id: params.id, status: 'approved' })
  if (!club) throw forbidden('Only admins of this fan club can start a meeting room.')
  let room
  try {
    room = await transaction(async (tx) => {
      const now = new Date()
      // live_key is only set while the room is live, so each club has one live room at most.
      const row = await tx.insert('club_rooms', { club_id: club.id, host_id: user.id, title: body.title, seats: body.seats, status: 'live', live_key: club.id, started_at: now, ended_at: null })
      await tx.insert('club_room_people', { room_id: row.id, user_id: user.id, status: IN, asked_at: null, entered_at: now, seen_at: now })
      await audit(tx, req, 'club.room_start', 'club', club.id, '', { roomId: row.id })
      return row
    })
  } catch (e) {
    if (isDuplicate(e)) throw conflict('This club already has a live meeting room.', 'ROOM_EXISTS')
    throw e
  }
  const members = await db.distinct('fan_club_members', 'user_id', { club_id: club.id, status: 'active', user_id: { $ne: user.id } })
  const { display_name: name } = await db.one('user_profiles', { user_id: user.id })
  // Sent in the background: a big club must not keep the host waiting.
  notify(db, members, 'club_room', { name, club: club.name, title: room.title, roomId: room.id }, `room:${room.id}`).catch((e) => log('error', 'room notice failed', { error: e.message }))
  return { id: room.id }
})

r.post('/rooms/:id/end', { summary: 'End the meeting for everyone', auth: 'member', params: idParams }, async ({ req, user, params }) => {
  const { room } = await runRoom(db, params.id, user.id)
  if (await endRoom(params.id, user.id)) await audit(db, req, 'club.room_end', 'club', room.club_id, '', { roomId: room.id })
})

// ── Being in a room ──
r.post('/rooms/:id/enter', { summary: 'Enter a meeting room. Returns the room and a pass for the voice connection.', auth: 'member', params: idParams }, async ({ user, params }) => {
  if (!config.roomsEnabled) throw new ApiError(503, 'ROOMS_NOT_READY', 'Meeting rooms are not switched on yet. Please try again later.')
  const { room } = await liveRoom(db, params.id, user.id)
  if ((await blockedIds(user.id)).includes(room.host_id)) throw forbidden('You cannot enter this room.')
  const current = await db.one('club_room_people', { room_id: room.id, user_id: user.id })
  if (current?.status === 'removed') throw forbidden('The host removed you from this room.', 'REMOVED_FROM_ROOM')
  const now = new Date()
  if (current) {
    await db.update('club_room_people', { room_id: room.id, user_id: user.id, status: { $ne: 'removed' } }, { $set: { status: IN, seen_at: now, ...(current.status !== IN && { entered_at: now }) } })
  } else {
    await db.insertIfNew('club_room_people', { room_id: room.id, user_id: user.id }, { status: IN, asked_at: null, entered_at: now, seen_at: now })
  }
  const state = await roomState(room.id, user.id)
  const { display_name: name } = await db.one('user_profiles', { user_id: user.id })
  return { ...state, voice: roomPass(room.id, user.id, name, state.me.can_speak && user.status === 'active') }
})

r.post('/rooms/:id/update', {
  summary: 'Says you are still here, every few seconds, and returns the room as it is now', auth: 'member', limit: 'read', params: idParams,
  body: z.object({ can_speak: z.boolean().optional() }),
}, async ({ user, params, body }) => {
  await db.update('club_room_people', { room_id: params.id, user_id: user.id, status: IN }, { $set: { seen_at: new Date() } })
  await tidyRoom(params.id)
  const state = await roomState(params.id, user.id)
  if (!state.me.in_room) {
    const row = await db.one('club_room_people', { room_id: params.id, user_id: user.id })
    if (row?.status === 'removed') throw forbidden('The host removed you from this room.', 'REMOVED_FROM_ROOM')
  }
  // can_speak is what the voice connection allows right now. If a change got lost on the way, it is sent again.
  const allowed = state.me.can_speak && user.status === 'active'
  if (state.me.in_room && body.can_speak !== undefined && body.can_speak !== allowed) await quietly(allowSpeaking(params.id, user.id, allowed))
  return state
})

r.post('/rooms/:id/leave', { summary: 'Leave the room. Your seat becomes free.', auth: 'user', params: idParams }, async ({ user, params }) => {
  await db.update('club_room_people', { room_id: params.id, user_id: user.id, status: IN }, { $set: { status: 'left', asked_at: null }, $unset: { seat: '' } })
})

// ── Seats ──
const isIn = async (roomId, userId) => {
  const row = await db.one('club_room_people', { room_id: roomId, user_id: userId, status: IN })
  if (!row) throw conflict('Enter the room first.', 'NOT_IN_ROOM')
  return row
}

r.put('/rooms/:id/seat-request', { summary: 'Ask the host for a seat', auth: 'contributor', params: idParams }, async ({ user, params }) => {
  const { room } = await liveRoom(db, params.id, user.id)
  const row = await isIn(params.id, user.id)
  if (room.host_id === user.id || row.seat !== undefined) throw conflict('You already have a seat.')
  await db.update('club_room_people', { room_id: params.id, user_id: user.id, status: IN, asked_at: null }, { $set: { asked_at: new Date() } })
  return roomState(params.id, user.id)
})
r.del('/rooms/:id/seat-request', { summary: 'Take back your request for a seat', auth: 'member', params: idParams }, async ({ user, params }) => {
  await db.update('club_room_people', { room_id: params.id, user_id: user.id }, { $set: { asked_at: null } })
  return roomState(params.id, user.id)
})
r.del('/rooms/:id/seat', { summary: 'Get up from your seat and keep listening', auth: 'member', params: idParams }, async ({ user, params }) => {
  await liveRoom(db, params.id, user.id)
  const row = await db.change('club_room_people', { room_id: params.id, user_id: user.id, seat: { $exists: true } }, { $unset: { seat: '' }, $set: { asked_at: null } })
  if (row) await quietly(allowSpeaking(params.id, user.id, false))
  return roomState(params.id, user.id)
})

/** Gives someone who asked the first free seat. The unique index on room and seat stops two people getting the same one. */
async function giveSeat(room, userId) {
  const account = await db.one('users', { id: userId })
  if (account?.status !== 'active') throw conflict('This person cannot speak right now.')
  for (let tries = 0; tries < 3; tries += 1) {
    const taken = await db.distinct('club_room_people', 'seat', { room_id: room.id, seat: { $exists: true } })
    const free = Array.from({ length: room.seats }, (_, n) => n).find((n) => !taken.includes(n))
    if (free === undefined) throw conflict('All seats are taken.', 'SEATS_FULL')
    try {
      const row = await db.change('club_room_people', { room_id: room.id, user_id: userId, status: IN, asked_at: { $ne: null }, seat: { $exists: false } }, { $set: { seat: free, asked_at: null } })
      if (!row) throw conflict('This person is no longer asking for a seat.')
      return
    } catch (e) {
      if (!isDuplicate(e)) throw e
    }
  }
  throw conflict('All seats are taken.', 'SEATS_FULL')
}

r.post('/rooms/:id/people/:userId', {
  summary: 'As the host: give someone a seat, say no, take their seat back, or remove them from the room', auth: 'contributor',
  params: z.object({ id, userId: id }), body: z.object({ action: z.enum(['accept', 'decline', 'unseat', 'remove']) }),
}, async ({ req, user, params, body }) => {
  const { room } = await runRoom(db, params.id, user.id)
  if (params.userId === room.host_id) throw forbidden('This is the host.')
  const person = { room_id: room.id, user_id: params.userId, status: IN }
  if (body.action === 'accept') {
    // With one seat, giving the mic to someone new moves the fan who was talking back to listening.
    if (room.seats === 1) {
      const talking = await db.one('club_room_people', { room_id: room.id, seat: { $exists: true }, user_id: { $ne: params.userId } })
      if (talking) {
        await db.update('club_room_people', { room_id: room.id, user_id: talking.user_id }, { $unset: { seat: '' } })
        await quietly(allowSpeaking(room.id, talking.user_id, false))
      }
    }
    await giveSeat(room, params.userId)
    await quietly(allowSpeaking(room.id, params.userId, true))
  } else if (body.action === 'decline') {
    await db.update('club_room_people', person, { $set: { asked_at: null } })
  } else if (body.action === 'unseat') {
    await db.update('club_room_people', person, { $set: { asked_at: null }, $unset: { seat: '' } })
    await quietly(allowSpeaking(room.id, params.userId, false))
  } else {
    if (!(await db.change('club_room_people', person, { $set: { status: 'removed', asked_at: null }, $unset: { seat: '' } }))) throw notFound('Person')
    await quietly(disconnect(room.id, params.userId))
    await audit(db, req, 'club.room_remove', 'club', room.club_id, '', { roomId: room.id, userId: params.userId })
  }
  return roomState(room.id, user.id)
})

// ── Admin panel ──
const a = api('admin')
export const roomsAdminRouter = a.router
a.get('/admin/club-rooms', { summary: 'Fan meeting rooms, live ones first', permission: 'clubs', query: pageQuery.extend({ status: z.enum(['live', 'ended']).optional() }), paginated: true }, ({ query }) =>
  paginate('club_rooms', where({ status: query.status }), query, {
    sort: { status: -1, started_at: -1 },
    map: async (rows) => {
      const shaped = await shapeRooms(rows)
      return rows.map((x, i) => ({
        id: x.id, title: x.title, status: x.status, seats: x.seats, people: shaped[i].people, club: shaped[i].club.name ?? null, host: shaped[i].host?.display_name ?? null,
        started_at: x.started_at, ended_at: x.ended_at,
      }))
    },
  }))
a.post('/admin/club-rooms/:id/end', { summary: 'End a meeting room', permission: 'clubs', params: idParams, body: reasonBody }, async ({ req, user, params, body }) => {
  const room = await endRoom(params.id, user.id)
  if (!room) throw conflict('This meeting has already ended.')
  await audit(db, req, 'club.room_end', 'club', room.club_id, body.reason, { roomId: room.id })
  return { status: 'ended' }
})
