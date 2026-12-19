// Friends and private chat (the client's request of 16 Dec 2026).
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { db, member, reason, setup, staff, teardown } from './helpers.js'

before(setup)
after(teardown)

const pair = async () => {
  const [a, b] = [await member('Asha'), await member('Kiran')]
  await a.put(`/friends/${b.id}`, {}, 200)
  await b.post(`/friends/requests/${a.id}`, { accept: true }, 200)
  return [a, b]
}
const messages = async (me, other) => (await me.get(`/chats/with/${other.id}/messages`, 200)).body.items
const write = (me, other, body, status = 201) => me.post(`/chats/with/${other.id}/messages`, typeof body === 'string' ? { body } : body, status)

describe('Friends', () => {
  test('one asks, the other accepts, and both are told', async () => {
    const [a, b] = [await member('Fan A'), await member('Fan B')]
    assert.equal((await a.get(`/profiles/${b.id}`, 200)).body.friend_status, 'none')
    assert.equal((await a.put(`/friends/${b.id}`, {}, 200)).body.friend_status, 'asked')
    assert.equal((await b.get(`/profiles/${a.id}`, 200)).body.friend_status, 'asking')
    assert.deepEqual((await b.get('/friends/requests', 200)).body.items.map((x) => x.id), [a.id])
    // Friend requests are no longer shown in the app (the client's testing sheet, 19 Dec 2026), so they don't count.
    assert.equal((await b.get('/chats/unread', 200)).body.requests, 0)
    assert.ok(await db.exists('notifications', { user_id: b.id, type: 'friend_request' }))
    await a.post(`/friends/requests/${b.id}`, { accept: true }, 404) // nobody accepts their own request
    await b.post(`/friends/requests/${a.id}`, { accept: true }, 200)
    for (const [me, other] of [[a, b], [b, a]]) assert.deepEqual((await me.get('/friends', 200)).body.items.map((x) => x.id), [other.id])
    assert.ok(await db.exists('notifications', { user_id: a.id, type: 'friend_accepted' }))
    await a.put(`/friends/${a.id}`, {}, 400)
  })

  test('asking someone who already asked you accepts, and a "no" stops them from asking again', async () => {
    const [a, b, c] = [await member('Fan A'), await member('Fan B'), await member('Fan C')]
    await a.put(`/friends/${b.id}`, {}, 200)
    assert.equal((await b.put(`/friends/${a.id}`, {}, 200)).body.friend_status, 'friends')
    await c.put(`/friends/${b.id}`, {}, 200)
    await b.post(`/friends/requests/${c.id}`, { accept: false }, 200)
    assert.equal(await db.exists('notifications', { user_id: c.id, type: 'friend_accepted' }), false)
    assert.equal((await c.put(`/friends/${b.id}`, {}, 409)).body.error.code, 'ASKED_BEFORE')
    assert.equal((await b.put(`/friends/${c.id}`, {}, 200)).body.friend_status, 'asked', 'the one who said no can change their mind')
  })
})

describe('Chat', () => {
  test('friends write to each other; strangers and people outside the chat cannot', async () => {
    const [a, b] = await pair()
    const stranger = await member('Stranger')
    assert.equal((await write(stranger, a, 'hello', 403)).body.error.code, 'NOT_FRIENDS')
    const sent = (await write(a, b, '  First day first show?  ')).body
    assert.deepEqual([sent.body, sent.mine], ['First day first show?', true])
    await write(b, a, 'Yes!')
    const seen = await messages(b, a)
    assert.deepEqual(seen.map((m) => [m.body, m.mine]), [['Yes!', true], ['First day first show?', false]])
    assert.deepEqual(await messages(stranger, a), [])
    await write(a, b, '   ', 400)
    // Following someone is enough to write to them, and they can write back (the client's testing sheet, 19 Dec 2026).
    await stranger.put(`/follows/${a.id}`, {}, 200)
    await write(stranger, a, 'hello now', 201)
    await write(a, stranger, 'hi back', 201)
    assert.ok((await a.get('/chats/people', 200)).body.items.some((x) => x.id === stranger.id))
  })

  test('unread counts, one notice until the chat is read, and read receipts', async () => {
    const [a, b] = await pair()
    for (const text of ['one', 'two', 'three']) await write(a, b, text)
    const notices = () => db.count('notifications', { user_id: b.id, type: 'message' })
    assert.equal(await notices(), 1)
    const [chat] = (await b.get('/chats', 200)).body.items
    assert.deepEqual([chat.person.id, chat.unread, chat.last.text, chat.last.mine], [a.id, 3, 'three', false])
    assert.equal((await b.get('/chats/unread', 200)).body.chats, 1)
    await b.post(`/chats/with/${a.id}/read`, {}, 204)
    assert.equal((await b.get('/chats/unread', 200)).body.chats, 0)
    const head = (await a.get(`/chats/with/${b.id}`, 200)).body
    assert.ok(new Date(head.read_until) >= new Date((await messages(a, b))[0].created_at))
    await write(a, b, 'four')
    assert.equal(await notices(), 2)
  })

  test('older messages load a page at a time, without gaps or repeats', async () => {
    const [a, b] = await pair()
    for (let i = 0; i < 7; i += 1) await write(a, b, `m${i}`)
    const all = []
    let before = ''
    for (;;) {
      const { items, hasMore } = (await b.get(`/chats/with/${a.id}/messages?limit=3${before && `&before=${before}`}`, 200)).body
      all.push(...items.map((m) => m.body))
      if (!hasMore) break
      before = items.at(-1).id
    }
    assert.deepEqual(all, ['m6', 'm5', 'm4', 'm3', 'm2', 'm1', 'm0'])
  })

  test('stickers can be sent, and a deleted message is gone for both', async () => {
    const [a, b] = await pair()
    const sticker = await db.insert('stickers', { name: 'Mass', media_id: (await db.insert('media_assets', { storage_key: `s-${a.id}`, status: 'attached' })).id, pack: '', is_active: true, sort_order: 1 })
    const sent = (await write(a, b, { sticker_id: sticker.id })).body
    assert.equal(sent.sticker.name, 'Mass')
    assert.equal((await b.get('/chats', 200)).body.items[0].last.kind, 'sticker')
    await b.del(`/chats/messages/${sent.id}`, null, 404)
    await a.del(`/chats/messages/${sent.id}`, null, 204)
    const [gone] = await messages(b, a)
    assert.deepEqual([gone.deleted, gone.sticker, gone.body], [true, null, ''])
  })

  test('unfriending stops new messages, and blocking hides the chat and ends the friendship', async () => {
    const [a, b] = await pair()
    await write(a, b, 'hi')
    await a.del(`/friends/${b.id}`, null, 204)
    assert.equal((await a.get(`/chats/with/${b.id}`, 200)).body.can_write, false)
    await write(b, a, 'still there?', 403)
    assert.equal((await messages(a, b)).length, 1, 'old messages can still be read')
    const [c, d] = await pair()
    await write(c, d, 'hello')
    await d.put(`/follows/blocked/${c.id}`, {})
    for (const [me, other] of [[c, d], [d, c]]) {
      assert.deepEqual((await me.get('/chats', 200)).body.items, [])
      await me.get(`/chats/with/${other.id}`, 404)
      await write(me, other, 'no', 403)
    }
    assert.equal((await d.get('/chats/unread', 200)).body.chats, 0)
    await d.del(`/follows/blocked/${c.id}`, null)
    await write(c, d, 'again', 403)
  })

  test('a message can be reported by the person who got it, and moderators can remove it', async () => {
    const [a, b] = await pair()
    const sent = (await write(a, b, 'something nasty')).body
    const outsider = await member('Outsider')
    const report = { target_type: 'message', target_id: sent.id, category: 'harassment' }
    await outsider.post('/reports', report, 404)
    await a.post('/reports', report, 400)
    const { id } = (await b.post('/reports', report, 201)).body
    const admin = await staff('super_admin')
    const row = (await admin.get('/admin/reports', 200)).body.items.find((x) => x.id === id)
    assert.equal(row.evidence.text, 'something nasty')
    await admin.post(`/admin/reports/${id}/assign`, {}, 200)
    await admin.post(`/admin/reports/${id}/decision`, { action: 'remove', reason }, 200)
    assert.equal((await messages(b, a))[0].deleted, true)
  })
})
