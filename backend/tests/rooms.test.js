// Fan meeting rooms: who can start and run one, seats, and what happens when people go. LiveKit is replaced by a stand-in.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'
import jwt from 'jsonwebtoken'
import { config } from '../src/config.js'
import { tidyRoom } from '../src/modules/rooms.js'
import { ago, as, db, guest, member, MINUTE, reason, setup, staff, star, teardown } from './helpers.js'

Object.assign(config, { LIVEKIT_URL: 'wss://voice.example.com', LIVEKIT_API_KEY: 'key', LIVEKIT_API_SECRET: 'a-secret-that-is-long-enough-for-tests', roomsEnabled: true })

// The stand-in: remembers each call, and who is "connected".
const calls = []
let connected = []
let down = false
const realFetch = globalThis.fetch
before(async () => {
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('https://voice.example.com/')) return realFetch(url, options)
    if (down) return new Response('{}', { status: 500 })
    const method = String(url).split('/').pop()
    jwt.verify(options.headers.authorization.slice(7), config.LIVEKIT_API_SECRET, { issuer: 'key' })
    calls.push([method, JSON.parse(options.body)])
    return Response.json(method === 'ListParticipants' ? { participants: connected.map((identity) => ({ identity })) } : {})
  }
  await setup()
})
after(() => { globalThis.fetch = realFetch; return teardown() })

let host
beforeEach(async () => {
  calls.length = 0
  connected = []
  down = false
  await db.removeMany('club_rooms', {})
  await db.removeMany('club_room_people', {})
  if (!host) {
    host = await member('Host')
    await db.update('fan_club_members', { club_id: star.club, user_id: host.id }, { $set: { role: 'admin', permissions: ['publish'] } })
  }
})
const open = async (seats = 4) => (await host.post(`/fan-clubs/${star.club}/rooms`, { title: 'First day first show', seats }, 201)).body.id
const passOf = (body) => jwt.verify(body.voice.token, config.LIVEKIT_API_SECRET, { issuer: 'key' })
/** Enters and asks for a seat. */
async function asks(person, room) {
  await person.post(`/rooms/${room}/enter`, {}, 200)
  await person.put(`/rooms/${room}/seat-request`, {}, 200)
}
const decide = (person, room, action, status = 200) => host.post(`/rooms/${room}/people/${person.id}`, { action }, status)

describe('Fan meeting rooms', () => {
  test('only a club admin can start one, one at a time, and the members are told', async () => {
    const fan = await member('Fan')
    await fan.post(`/fan-clubs/${star.club}/rooms`, { title: 'Not allowed' }, 403)
    const room = await open()
    assert.equal((await host.post(`/fan-clubs/${star.club}/rooms`, { title: 'Second' }, 409)).body.error.code, 'ROOM_EXISTS')
    await host.post(`/fan-clubs/${star.club}/rooms`, { title: 'Too many', seats: 100 }, 400)
    const listed = (await guest.get('/rooms', 200)).body.items
    assert.deepEqual([listed[0].id, listed[0].people, listed[0].host.display_name], [room, 1, 'Host'])
    for (let i = 0; i < 40 && !(await db.exists('notifications', { user_id: fan.id, type: 'club_room' })); i += 1) await new Promise((done) => { setTimeout(done, 50) })
    const notice = await db.one('notifications', { user_id: fan.id, type: 'club_room' })
    assert.equal(notice.title, 'Live now: First day first show')
    assert.equal(notice.data.roomId, room)
  })

  test('listeners cannot speak; a seat lets them, and getting up stops it', async () => {
    const room = await open()
    const fan = await member('Talker')
    const entered = (await fan.post(`/rooms/${room}/enter`, {}, 200)).body
    const pass = passOf(entered)
    assert.deepEqual([pass.sub, pass.video.room, pass.video.canPublish, pass.video.canPublishSources], [fan.id, room, false, ['microphone']])
    assert.equal(passOf((await host.post(`/rooms/${room}/enter`, {}, 200)).body).video.canPublish, true)
    await decide(fan, room, 'accept', 409) // nobody is put on a seat without asking
    await fan.put(`/rooms/${room}/seat-request`, {}, 200)
    assert.deepEqual((await fan.post(`/rooms/${room}/update`, {}, 200)).body.requests, [], 'only the host sees who is asking')
    assert.equal((await host.post(`/rooms/${room}/update`, {}, 200)).body.requests[0].id, fan.id)
    const after = (await decide(fan, room, 'accept')).body
    assert.equal(after.seats[0].id, fan.id)
    assert.deepEqual(calls.at(-1), ['UpdateParticipant', { room, identity: fan.id, permission: { can_subscribe: true, can_publish: true, can_publish_data: false, can_publish_sources: ['MICROPHONE'] } }])
    assert.equal(passOf((await fan.post(`/rooms/${room}/enter`, {}, 200)).body).video.canPublish, true)
    const up = (await fan.del(`/rooms/${room}/seat`, null, 200)).body
    assert.deepEqual([up.seats[0], up.me.can_speak, up.me.in_room], [null, false, true])
    assert.equal(calls.at(-1)[1].permission.can_publish, false)
  })

  test('with one seat, only the host and one fan talk, and the host can pass the mic', async () => {
    const room = await open(1)
    const [first, second] = await Promise.all([member('Hand One'), member('Hand Two')])
    for (const fan of [first, second]) await asks(fan, room)
    await decide(first, room, 'accept')
    const state = (await decide(second, room, 'accept')).body
    assert.deepEqual(state.seats.map((x) => x?.id), [second.id])
    assert.equal((await first.post(`/rooms/${room}/update`, {}, 200)).body.me.can_speak, false)
    await host.post(`/rooms/${room}/end`, {}, 204)
  })
  test('when the seats are full others wait, and a seat someone leaves goes to the next fan', async () => {
    const room = await open(4)
    const fans = []
    for (let i = 0; i < 5; i += 1) { fans.push(await member(`Fan ${i}`)); await asks(fans[i], room) }
    for (const fan of fans.slice(0, 4)) await decide(fan, room, 'accept')
    assert.equal((await decide(fans[4], room, 'accept', 409)).body.error.code, 'SEATS_FULL')
    await fans[1].post(`/rooms/${room}/leave`, {}, 204)
    const state = (await decide(fans[4], room, 'accept')).body
    assert.deepEqual(state.seats.map((x) => x.id), [fans[0], fans[4], fans[2], fans[3]].map((x) => x.id))
  })

  test('two requests accepted at the same moment never share the last seat', async () => {
    const room = await open(4)
    const fans = []
    for (let i = 0; i < 5; i += 1) { fans.push(await member(`Racer ${i}`)); await asks(fans[i], room) }
    for (const fan of fans.slice(0, 3)) await decide(fan, room, 'accept')
    const results = await Promise.all(fans.slice(3).map((fan) => host.post(`/rooms/${room}/people/${fan.id}`, { action: 'accept' })))
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409])
    assert.equal(await db.count('club_room_people', { room_id: room, seat: { $exists: true } }), 4)
  })

  test('the host can take a seat back, and remove someone who then cannot come back', async () => {
    const room = await open()
    const fan = await member('Rude')
    await asks(fan, room)
    await decide(fan, room, 'accept')
    assert.equal((await decide(fan, room, 'unseat')).body.seats[0], null)
    await fan.post(`/rooms/${room}/people/${host.id}`, { action: 'remove' }, 403)
    await decide(fan, room, 'remove')
    assert.equal(calls.at(-1)[0], 'RemoveParticipant')
    assert.equal((await fan.post(`/rooms/${room}/enter`, {}, 403)).body.error.code, 'REMOVED_FROM_ROOM')
    assert.equal((await fan.post(`/rooms/${room}/update`, {}, 403)).body.error.code, 'REMOVED_FROM_ROOM')
    await decide(host, room, 'remove', 403)
  })

  test('someone who is gone loses their seat, but not while their voice is still connected', async () => {
    const room = await open()
    const [locked, gone] = [await member('Locked phone'), await member('Gone')]
    for (const fan of [locked, gone]) { await asks(fan, room); await decide(fan, room, 'accept') }
    await db.updateMany('club_room_people', { user_id: { $in: [locked.id, gone.id] } }, { $set: { seen_at: ago(MINUTE) } })
    down = true
    await tidyRoom(room)
    assert.equal(await db.count('club_room_people', { room_id: room, seat: { $exists: true } }), 2, 'nobody is removed while LiveKit cannot be asked')
    down = false
    connected = [locked.id]
    await tidyRoom(room)
    const state = (await host.post(`/rooms/${room}/update`, {}, 200)).body
    assert.deepEqual(state.seats.slice(0, 2).map((x) => x?.id ?? null), [locked.id, null])
  })

  test('the room closes when the host ends it, or stays away', async () => {
    const fan = await member('Listener')
    const room = await open()
    await fan.post(`/rooms/${room}/enter`, {}, 200)
    await fan.post(`/rooms/${room}/end`, {}, 403)
    await host.post(`/rooms/${room}/end`, {}, 204)
    assert.equal(calls.at(-1)[0], 'DeleteRoom')
    assert.equal((await fan.post(`/rooms/${room}/update`, {}, 404)).body.error.code, 'ROOM_ENDED')
    const second = await open()
    await host.post(`/rooms/${second}/leave`, {}, 204)
    await tidyRoom(second)
    assert.equal((await db.one('club_rooms', { id: second })).status, 'live', 'a host can drop out for a moment')
    await db.update('club_room_people', { room_id: second, user_id: host.id }, { $set: { seen_at: ago(4 * MINUTE) } })
    await tidyRoom(second)
    assert.equal((await db.one('club_rooms', { id: second })).status, 'ended')
    await open() // and the club can start another
  })

  test('people outside the club, and restricted accounts, cannot join in or speak', async () => {
    const room = await open()
    const outsider = await member('Outsider')
    await db.removeMany('fan_club_members', { user_id: outsider.id })
    const refused = (await outsider.post(`/rooms/${room}/enter`, {}, 403)).body.error
    assert.deepEqual([refused.code, refused.details], ['CLUB_MEMBERS_ONLY', { club_id: star.club }])
    await guest.post(`/rooms/${room}/enter`, {}, 401)
    const limited = await member('Limited')
    await limited.post(`/rooms/${room}/enter`, {}, 200)
    await db.update('users', { id: limited.id }, { $set: { status: 'restricted' } })
    await limited.put(`/rooms/${room}/seat-request`, {}, 403)
  })

  test('a lost change to the voice connection is sent again', async () => {
    const room = await open()
    const fan = await member('Unlucky')
    await asks(fan, room)
    down = true
    await decide(fan, room, 'accept')
    down = false
    calls.length = 0
    await fan.post(`/rooms/${room}/update`, { can_speak: false }, 200)
    assert.equal(calls[0][1].permission.can_publish, true)
    calls.length = 0
    await fan.post(`/rooms/${room}/update`, { can_speak: true }, 200)
    assert.deepEqual(calls, [])
  })

  test('admins see the rooms and can end one, and without LiveKit rooms stay off', async () => {
    const room = await open()
    const admin = await staff('super_admin')
    assert.equal((await admin.get('/admin/club-rooms', 200)).body.items[0].id, room)
    await admin.post(`/admin/club-rooms/${room}/end`, { reason }, 200)
    await admin.post(`/admin/club-rooms/${room}/end`, { reason }, 409)
    await as(host.token).get('/admin/club-rooms', 403)
    config.roomsEnabled = false
    try {
      assert.equal((await guest.get('/app/bootstrap', 200)).body.settings.rooms_enabled, false)
      assert.equal((await host.post(`/fan-clubs/${star.club}/rooms`, { title: 'Off' }, 503)).body.error.code, 'ROOMS_NOT_READY')
    } finally { config.roomsEnabled = true }
  })
})
