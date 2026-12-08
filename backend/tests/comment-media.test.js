// Replies with photos and stickers, the client's request of 8 Dec 2026. Stickers are added by admins.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import sharp from 'sharp'
import { app, base, db, guest, member, request, set, setup, staff, teardown } from './helpers.js'

let admin
before(async () => {
  await setup()
  admin = await staff('super_admin')
  await set('post_moderation_mode', 'auto')
})
after(teardown)

const png = () => sharp({ create: { width: 30, height: 30, channels: 3, background: 'blue' } }).png().toBuffer()
// A two-frame GIF, to check animation survives.
const gif = () => sharp({ create: { width: 40, height: 80, channels: 4, background: 'red' } }).gif().toBuffer()
  .then((one) => sharp([one, one], { join: { animated: true } }).gif().toBuffer())
const upload = async (who, purpose, buffer, name) => request(app).post(`${base}/media`).set('x-client', who.client ?? 'android')
  .set('authorization', `Bearer ${who.token}`).field('purpose', purpose).attach('file', buffer, name)

describe('Comments with photos and stickers', () => {
  test('admins add stickers (animated ones stay animated), and members reply with a photo or a sticker', async () => {
    const author = await member('Post Author')
    const fan = await member('Sticker Fan')
    const post = (await author.post('/posts', { body: 'What a film!' }, 201)).body

    // Stickers come from the admin panel.
    const picture = await upload({ ...admin, client: 'admin' }, 'catalogue', await gif(), 'mass.gif')
    assert.equal(picture.status, 201, JSON.stringify(picture.body))
    const asset = await db.one('media_assets', { id: picture.body.id })
    // Kept as an animation: the height is one frame's, not both frames stacked.
    assert.deepEqual([asset.mime, asset.width, asset.height], ['image/webp', 40, 80])
    // Members can't upload GIFs themselves.
    assert.equal((await upload(fan, 'post', await gif(), 'x.gif')).status, 400)
    const sticker = (await admin.post('/admin/stickers', { name: 'Mass', media_id: picture.body.id, is_active: true }, 201)).body
    const listed = (await guest.get('/stickers', 200)).body.items
    assert.deepEqual(listed.map((s) => s.name), ['Mass'])

    // A comment with only a sticker, a reply with only a photo, and text with a photo.
    const first = (await fan.post(`/posts/${post.id}/comments`, { sticker_id: sticker.id }, 201)).body
    const photo = (await upload(fan, 'post', await png(), 'a.png')).body
    await fan.post(`/posts/${post.id}/comments`, { parent_id: first.id, media_id: photo.id }, 201)
    const photo2 = (await upload(author, 'post', await png(), 'b.png')).body
    await author.post(`/posts/${post.id}/comments`, { parent_id: first.id, body: 'Look at this', media_id: photo2.id }, 201)

    // Empty comments, a photo and a sticker together, someone else's upload, and switched-off stickers are refused.
    await fan.post(`/posts/${post.id}/comments`, {}, 400)
    const photo3 = (await upload(fan, 'post', await png(), 'c.png')).body
    await fan.post(`/posts/${post.id}/comments`, { media_id: photo3.id, sticker_id: sticker.id }, 400)
    await author.post(`/posts/${post.id}/comments`, { media_id: photo3.id }, 400)
    await admin.patch(`/admin/stickers/${sticker.id}`, { is_active: false }, 200)
    await fan.post(`/posts/${post.id}/comments`, { sticker_id: sticker.id }, 404)
    assert.equal((await guest.get('/stickers', 200)).body.items.length, 0)

    const top = (await guest.get(`/posts/${post.id}/comments`, 200)).body.items
    assert.deepEqual([top[0].body, top[0].sticker.name, top[0].image, top[0].reply_count], ['', 'Mass', null, 2])
    const replies = (await guest.get(`/posts/${post.id}/comments?parent_id=${first.id}`, 200)).body.items
    assert.ok(replies.every((r) => r.image?.url.includes('sig=')))
    assert.deepEqual(replies.map((r) => r.body), ['', 'Look at this'])

    // Deleting a comment frees its photo.
    const mine = (await guest.get(`/posts/${post.id}/comments?parent_id=${first.id}`, 200)).body.items.find((r) => r.is_mine === false && r.body === '')
    await fan.del(`/comments/${mine.id}`, null, 204)
    assert.equal((await db.one('media_assets', { id: photo.id })).status, 'removed')
  })
})
