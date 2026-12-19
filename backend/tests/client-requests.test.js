// The client's requests of 16 Dec 2026: newspapers, cricket alerts, addresses with fans nearby, and short films.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { clearCricketCache } from '../src/lib/cricket.js'
import { cricketAlerts, matchEvents } from '../src/lib/cricketAlerts.js'
import { clearNewspaperCache, parseHeadlines } from '../src/lib/newspapers.js'
import { db, guest, member, setup, staff, teardown } from './helpers.js'

before(setup)
after(teardown)

/** Answers requests to the given hosts with text, for as long as run takes. Other requests go out as usual. */
async function withHosts(hosts, run) {
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    const host = new URL(String(url)).hostname
    if (!(host in hosts)) return realFetch(url, options)
    const body = typeof hosts[host] === 'function' ? hosts[host](String(url)) : hosts[host]
    return body === null ? new Response('', { status: 503 }) : new Response(body)
  }
  try { await run() } finally { globalThis.fetch = realFetch }
}

const paper = `<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>
<item><title><![CDATA[Older &#124; story]]></title><link>http://paper.example.com/1</link><description>&lt;p&gt;Short &amp;amp; sweet&lt;/p&gt;</description><pubDate>Tue, 15 Dec 2026 05:00:00 +0530</pubDate><media:content url="http://img.example.com/1.jpg"/></item>
<item><title>Newer story</title><link>https://paper.example.com/2</link><description><![CDATA[<img src="https://img.example.com/2.jpg"/>Text]]></description><pubDate>Wed, 16 Dec 2026 05:00:00 +0530</pubDate></item>
<item><title>Newer story again</title><link>https://paper.example.com/2</link></item>
<item><title>No link</title></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
</channel></rss>`

describe('Newspapers', () => {
  test('headlines are plain text with https links and pictures, newest first, without repeats or unsafe links', () => {
    const items = parseHeadlines(paper)
    assert.deepEqual(items.map((x) => [x.title, x.url, x.image]), [
      ['Newer story', 'https://paper.example.com/2', 'https://img.example.com/2.jpg'],
      ['Older | story', 'https://paper.example.com/1', 'https://img.example.com/1.jpg'],
    ])
    assert.equal(items[1].summary, 'Short & sweet')
    assert.equal(items[1].published_at, '2026-12-14T23:30:00.000Z')
  })

  test('Telugu, Hindi and English papers are listed, and a paper shows its headlines even after its feed goes down', async () => {
    const list = (await guest.get('/live-links?kind=newspaper', 200)).body.items
    assert.deepEqual([...new Set(list.map((x) => x.group))].sort(), ['English newspapers', 'Hindi newspapers', 'Telugu newspapers'])
    assert.equal(list.find((x) => x.name === 'Eenadu').has_headlines, false)
    const vaartha = list.find((x) => x.name === 'Vaartha')
    assert.equal(vaartha.has_headlines, true)
    clearNewspaperCache()
    let calls = 0
    await withHosts({ 'vaartha.com': () => { calls += 1; return paper } }, async () => {
      assert.equal((await guest.get(`/newspapers/${vaartha.id}`, 200)).body.items.length, 2)
      assert.equal((await guest.get(`/newspapers/${vaartha.id}`, 200)).body.items.length, 2)
    })
    assert.equal(calls, 1, 'the feed is read once, then kept')
    clearNewspaperCache()
    await withHosts({ 'vaartha.com': null }, async () => {
      const down = (await guest.get(`/newspapers/${vaartha.id}`, 200)).body
      assert.deepEqual([down.items, down.url], [[], 'https://vaartha.com'])
    })
    const tv = (await guest.get('/live-links?kind=tv', 200)).body.items[0]
    await guest.get(`/newspapers/${tv.id}`, 404)
  })
})

test('newspapers come in sections by state and language, with their own e-paper site and top story', async () => {
  clearNewspaperCache()
  await withHosts({ 'vaartha.com': paper }, async () => {
    const vaartha = (await guest.get('/live-links?kind=newspaper', 200)).body.items.find((x) => x.name === 'Vaartha')
    await guest.get(`/newspapers/${vaartha.id}`, 200)
  })
  const { date, sections } = (await guest.get('/newspapers', 200)).body
  assert.match(date, /^\d{4}-\d\d-\d\d$/)
  assert.deepEqual(sections.map((x) => x.key), ['ap', 'ts', 'hi', 'en'])
  const [ap, ts] = sections
  assert.equal(ap.papers[0].name, 'Eenadu')
  assert.equal(ap.papers[0].epaper_url, 'https://epaper.eenadu.net')
  assert.deepEqual(ap.papers.find((x) => x.name === 'Vaartha').top, { title: 'Newer story', image: 'https://img.example.com/2.jpg' })
  assert.ok(ts.papers.some((x) => x.name === 'Namasthe Telangana') && !ap.papers.some((x) => x.name === 'Namasthe Telangana'))
  // Papers that ask for a login, then a subscription, come last.
  const ends = (key) => sections.find((x) => x.key === key).papers.filter((p) => p.access !== 'free').map((p) => [p.name, p.access])
  assert.deepEqual(ends('hi'), [['Dainik Bhaskar', 'login'], ['Rajasthan Patrika', 'login'], ['Dainik Jagran', 'subscription']])
  assert.deepEqual(ends('en'), [['The Indian Express', 'subscription'], ['The New Indian Express', 'subscription']])
  for (const { papers } of sections) assert.deepEqual(papers.map((p) => p.access), papers.map((p) => p.access).sort((a, b) => ['free', 'login', 'subscription'].indexOf(a) - ['free', 'login', 'subscription'].indexOf(b)))
  for (const p of sections.flatMap((x) => x.papers)) assert.ok(p.epaper_url || p.has_headlines, `${p.name} opens nothing in the app`)
})

const side = (name, score = null, batting = false) => ({ name, score, batting })
const match = (a, b, extra = {}) => ({ id: '1', teams: [a, b], started: Boolean(a.score || b.score), live: a.batting || b.batting, priority: 0, ...extra })

describe('Cricket alerts', () => {
  test('only what the scores prove: start, a new innings, and going past the other side', () => {
    const types = (before, m) => matchEvents(before, m).map(([type]) => type)
    assert.deepEqual(types(undefined, match(side('India', '10/0', true), side('Australia'))), [], 'a match first seen half way says nothing')
    assert.deepEqual(types({ started: false, innings: 0 }, match(side('India', '4/0', true), side('Australia'))), ['cricket_start'])
    assert.deepEqual(types({ started: true, innings: 1 }, match(side('India', '250/8'), side('Australia', '1/0', true))), ['cricket_innings'])
    assert.deepEqual(types({ started: true, innings: 2 }, match(side('India', '250/8'), side('Australia', '250/4', true))), [])
    assert.deepEqual(types({ started: true, innings: 2 }, match(side('India', '250/8'), side('Australia', '251/4', true))), ['cricket_passed'])
    assert.deepEqual(types({ started: true, innings: 2, passed: true }, match(side('India', '250/8'), side('Australia', '255/4', true))), [])
  })

  test('members are told once, unless they turned cricket off, and other matches stay quiet', async () => {
    const fan = await member('Cricket Fan')
    const quiet = await member('Film Only')
    // Cricket alerts start off (the client's testing sheet, 19 Dec 2026): the fan turns them on, the other doesn't.
    assert.equal((await quiet.get('/notifications/preferences', 200)).body.items.find((x) => x.category === 'cricket').in_app, false)
    await fan.put('/notifications/preferences/cricket', { in_app: true, push: true }, 204)
    const feed = (india, nepal) => `<rss><channel><item><title>${india}</title><guid>http://www.cricinfo.com/ci/engine/match/77.html</guid></item>
      <item><title>${nepal}</title><guid>http://www.cricinfo.com/ci/engine/match/78.html</guid></item></channel></rss>`
    const run = (india, nepal) => withHosts({ 'static.cricinfo.com': feed(india, nepal) }, async () => { clearCricketCache(); await cricketAlerts() })
    const mine = async (who) => (await who.get('/notifications', 200)).body.items.filter((x) => x.category === 'cricket')
    await run('India v Australia', 'Nepal v Canada')
    assert.equal((await mine(fan)).length, 0)
    await run('India 4/0 * v Australia', 'Nepal 4/0 * v Canada')
    await run('India 4/0 * v Australia', 'Nepal 4/0 * v Canada')
    const told = await mine(fan)
    assert.deepEqual(told.map((x) => [x.title, x.data.type]), [['India v Australia', 'cricket_start']])
    await run('India 250/8 v Australia 1/0 *', 'Nepal 9/0 * v Canada')
    assert.equal((await mine(fan))[0].body, 'India made 250/8. Australia are batting now.')
    assert.equal((await mine(quiet)).length, 0)
  })
})

describe('Addresses and fans near you', () => {
  test('the pincode fills in the city and state, and the address stays private', async () => {
    assert.deepEqual((await guest.get('/pincodes/500081', 200)).body, { pincode: '500081', city: 'Hyderabad', state: 'Telangana' })
    await guest.get('/pincodes/999999', 404)
    const asha = await member('Asha', { address_line: 'Flat 4, Secret Street', area: 'Madhapur', pincode: '500081' })
    assert.deepEqual([asha.me.city, asha.me.state, asha.me.pincode, asha.me.address_line], ['Hyderabad', 'Telangana', '500081', 'Flat 4, Secret Street'])
    await asha.patch('/users/me', { pincode: '123' }, 400)
    const other = await member('Other', { pincode: '500032' })
    for (const path of [`/profiles/${asha.id}`, '/profiles?q=Asha', '/profiles/nearby']) {
      const text = JSON.stringify((await other.get(path, 200)).body)
      for (const secret of ['Secret Street', 'Madhapur', '500081', 'geo', 'metres', 'coordinates']) assert.ok(!text.includes(secret), `${path} shows ${secret}`)
    }
    const admin = await staff('super_admin')
    assert.match((await admin.get('/admin/users?q=Asha', 200)).body.items[0].address, /Secret Street, Madhapur, Hyderabad, Telangana, 500081/)
  })

  test('nearest fans come first with a rough distance; hidden cities, blocks and far away fans are left out', async () => {
    await db.updateMany('user_profiles', {}, { $set: { geo: null, pincode: '' } })
    const me = await member('Me', { pincode: '500081' })
    const near = await member('Near', { pincode: '500081' })
    const town = await member('Town', { pincode: '500003' })
    await member('Hidden', { pincode: '500081', show_city: false })
    const blocked = await member('Blocked', { pincode: '500081' })
    await db.insertIfNew('blocks', { blocker_id: me.id, blocked_id: blocked.id }, {})
    await member('Far', { pincode: '110001' })
    const items = (await me.get('/profiles/nearby', 200)).body.items
    assert.deepEqual(items.map((x) => x.id), [near.id, town.id])
    assert.equal(items[0].within_km, 5)
    assert.ok([10, 25].includes(items[1].within_km))
    assert.equal(items[0].fan_of.name, 'Signup Star')
    const none = await member('No address')
    assert.equal((await none.get('/profiles/nearby', 400)).body.error.code, 'ADDRESS_NEEDED')
    await guest.get('/profiles/nearby', 401)
    // Clearing the pincode takes someone off the list.
    await near.patch('/users/me', { pincode: '' }, 200)
    assert.deepEqual((await me.get('/profiles/nearby', 200)).body.items.map((x) => x.id), [town.id])
  })
})

test('Short films has its own YouTube tile in Telugu and Hindi', async () => {
  for (const [language, words] of [['te', 'Telugu'], ['hi', 'Hindi']]) {
    const tile = (await guest.get(`/youtube/shortcuts?language=${language}`, 200)).body.items.find((x) => x.title === 'Short films')
    assert.ok(tile.url.includes(words))
  }
})
