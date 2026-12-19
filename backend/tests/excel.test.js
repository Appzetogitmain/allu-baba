// The client's Excel sheet of screens and rules (3 Dec 2026).
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { addCelebrity, book, db, gatewayEvent, guest, key, makeSlot, member, set, setup, staff, teardown } from './helpers.js'

let admin
before(async () => {
  await setup()
  admin = await staff('super_admin')
  await set('subscriptions_enabled', true)
  await set('fotd_enabled', true)
  await db.updateMany('subscription_plans', {}, { $set: { is_active: true, benefits: ['A'], terms: 'T' } })
})
after(teardown)

async function subscribe(user) {
  const plan = await db.one('subscription_plans', { key: 'regular' })
  const order = (await user.post('/subscriptions', { plan_id: plan.id, idempotency_key: key() }, 201)).body
  assert.equal(await gatewayEvent(order.payment_id), 'activated')
  return order
}
const future = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

describe('Clubs by category', () => {
  test('each category has its own club, its top stars and popular groups, and counts who is online', async () => {
    const categories = (await guest.get('/club-categories', 200)).body.items
    assert.deepEqual(categories.map((c) => c.name), ['Hero', 'Heroine', 'Influencer', 'Director', 'Music Director', 'Singer', 'Dancer', 'Producer', 'Comedian', 'Villain', 'YouTuber', 'Movies',
      'Batsmen', 'Bowlers', 'Fielders', 'Captains', 'IPL Teams'])
    assert.ok(categories.every((c) => c.club_id))
    const hero = categories[0]
    // An official club for a hero shows under Top.
    const star = await addCelebrity('Top Hero', 'actor')
    const official = (await admin.post('/admin/clubs', { celebrity_id: star.id, name: 'Top Hero Fans', description: 'The official club' }, 201)).body
    await db.update('fan_clubs', { id: official.id }, { $set: { category_id: hero.id } })
    const fan = await member('Hero Fan')
    await fan.put(`/fan-clubs/${hero.club_id}/membership`, {}, 200)
    await fan.put(`/fan-clubs/${official.id}/membership`, {}, 200)
    const page = (await fan.get(`/club-categories/${hero.id}`, 200)).body
    assert.equal(page.club.membership.status, 'active')
    // The ten Telugu and ten Hindi heroes are there from the start (the client's testing sheet, 19 Dec 2026).
    assert.ok(page.top.some((c) => c.star.name === 'Top Hero') && page.top.some((c) => c.star.name === 'Allu Arjun'))
    assert.equal(page.member_count, 1)
    assert.equal(page.online_count, 1) // the fan was just active
    await fan.post('/posts', { body: 'Hero worship', club_id: hero.club_id }, 201)
    assert.equal((await guest.get(`/club-categories/${hero.id}/posts`, 200)).body.items[0].body, 'Hero worship')
    const inHero = (await guest.get(`/fan-clubs?category_id=${hero.id}&limit=50`, 200)).body.items.map((c) => c.id)
    assert.ok(inHero.includes(hero.club_id) && inHero.includes(official.id))
  })
  test('only members with a plan can ask to create a club', async () => {
    await set('club_creation_requires_subscription', true)
    const user = await member('Club Maker')
    const club = { name: 'Dance Floor Fans', description: 'For everyone who loves film dances.', category: 'topic' }
    assert.equal((await user.post('/fan-clubs', club, 403)).body.error.code, 'SUBSCRIPTION_REQUIRED')
    await subscribe(user)
    const categoryId = (await guest.get('/club-categories', 200)).body.items.find((c) => c.name === 'Dancer').id
    await user.post('/fan-clubs', { ...club, category_id: categoryId }, 201)
    assert.equal((await db.one('fan_clubs', { name: 'Dance Floor Fans' })).category_id, categoryId)
    await set('club_creation_requires_subscription', false)
  })
})

describe('Film jobs', () => {
  test('posting needs a plan, applying is for members with a plan, and so are alerts', async () => {
    await set('job_posting_requires_subscription', true)
    await set('job_contact_requires_subscription', true)
    await set('job_alerts_require_subscription', true)
    const [poster, free, paid] = [await member('Poster'), await member('Free Seeker'), await member('Paid Seeker')]
    const category = (await guest.get('/jobs/categories', 200)).body.items[0]
    for (const who of [free, paid]) await who.patch('/users/me', { job_category_ids: [category.id] }, 200)
    const job = {
      category_id: category.id, movie: 'Edit House', agent: 'Ravi', amount: '₹1,500', location: 'Hyderabad', work_date: future(10),
      pickup_point: 'Ameerpet', pickup_time: '06:30', drop_time: '21:00', description: 'Day shoot for a short film.',
    }
    assert.equal((await poster.post('/jobs', job, 403)).body.error.code, 'SUBSCRIPTION_REQUIRED')
    await subscribe(poster)
    await subscribe(paid)
    const { id } = (await poster.post('/jobs', job, 201)).body
    await admin.post(`/admin/jobs/${id}/decision`, { status: 'approved', reason: 'Looks fine' }, 200)
    const application = { name: 'Free Seeker', age: 24, amount_ok: true, timing_ok: false }
    assert.equal((await free.post(`/jobs/${id}/apply`, application, 403)).body.error.code, 'SUBSCRIPTION_REQUIRED')
    await paid.post(`/jobs/${id}/apply`, { ...application, name: 'Paid Seeker' }, 200)
    const alerted = async (who) => (await who.get('/notifications', 200)).body.items.some((n) => n.type === 'job_match')
    assert.deepEqual([await alerted(free), await alerted(paid)], [false, true])
    for (const name of ['job_posting_requires_subscription', 'job_contact_requires_subscription', 'job_alerts_require_subscription']) await set(name, false)
  })
  test('a job gets a Job ID, the agent sees who applied, and can close and open it again', async () => {
    const [agent, fan] = [await member('Agent'), await member('Junior Artist Fan')]
    const names = (await guest.get('/jobs/categories', 200)).body.items.map((c) => c.name)
    assert.deepEqual(names, ['Junior Artist', 'Assistant Director', 'Assistant', 'Driver', 'Food Catering', 'Helper', 'Makeup artist'])
    const category = (await guest.get('/jobs/categories', 200)).body.items[0]
    const job = {
      category_id: category.id, movie: 'Pushpa 3', agent: 'Ravi', amount: '₹1,200 a day', location: 'Ramoji Film City', work_date: future(5),
      pickup_point: 'Ameerpet metro', pickup_time: '06:00', drop_time: '20:00', description: 'Crowd scene, food on set.',
    }
    const first = (await agent.post('/jobs', job, 201)).body
    const second = (await agent.post('/jobs', { ...job, movie: 'Another film' }, 201)).body
    assert.ok(first.job_no > 1000 && second.job_no === first.job_no + 1)
    await fan.post(`/jobs/${first.id}/apply`, { name: 'Sai', age: 22, amount_ok: true, timing_ok: true }, 404) // not approved yet
    await admin.post(`/admin/jobs/${first.id}/decision`, { status: 'approved', reason: 'Looks fine' }, 200)
    const shown = (await fan.get(`/jobs/${first.id}`, 200)).body
    assert.deepEqual([shown.movie, shown.agent, shown.amount, shown.pickup_point, shown.pickup_time, shown.drop_time, shown.job_no, shown.applied],
      ['Pushpa 3', 'Ravi', '₹1,200 a day', 'Ameerpet metro', '06:00', '20:00', first.job_no, null])
    assert.equal(shown.submitted_by, undefined)
    assert.equal((await fan.get(`/jobs?q=${first.job_no}`, 200)).body.items[0].id, first.id)
    await agent.post(`/jobs/${first.id}/apply`, { name: 'Me', age: 30, amount_ok: true, timing_ok: true }, 400)
    await fan.post(`/jobs/${first.id}/apply`, { name: 'Sai', age: 22, amount_ok: true, timing_ok: false }, 200)
    await fan.post(`/jobs/${first.id}/apply`, { name: 'Sai Kumar', age: 22, amount_ok: true, timing_ok: true }, 200)
    assert.equal((await fan.get(`/jobs/${first.id}`, 200)).body.applied.name, 'Sai Kumar')
    await fan.get(`/jobs/${first.id}/applicants`, 404)
    const applicants = (await agent.get(`/jobs/${first.id}/applicants`, 200)).body.items
    assert.deepEqual(applicants.map((a) => [a.name, a.age, a.amount_ok, a.timing_ok, a.user.display_name]), [['Sai Kumar', 22, true, true, 'Junior Artist Fan']])
    assert.equal((await agent.get('/jobs/mine', 200)).body.items.find((x) => x.id === first.id).applicants, 1)
    assert.ok((await agent.get('/notifications', 200)).body.items.some((n) => n.type === 'job_applied'))
    assert.equal((await fan.get('/jobs/applied', 200)).body.items[0].id, first.id)
    await agent.post(`/jobs/${first.id}/close`, {}, 200)
    await fan.get(`/jobs/${first.id}`, 404)
    assert.equal((await agent.post(`/jobs/${first.id}/reopen`, {}, 200)).body.status, 'approved')
    await fan.get(`/jobs/${first.id}`, 200)
    await admin.post(`/admin/jobs/${first.id}/decision`, { status: 'closed', reason: 'Filled' }, 200)
    await agent.post(`/jobs/${first.id}/reopen`, {}, 409)
  })
})

describe('Fan of the Day', () => {
  test('the Fan of the Day gets one discount on a membership, and their Instagram is shown', async () => {
    await set('fotd_subscription_discount_percent', 10)
    const fan = await member('Day Fan', { instagram_url: 'https://www.instagram.com/dayfan' })
    const plan = await db.one('subscription_plans', { key: 'regular' })
    const price = async () => (await fan.get('/subscriptions/plans', 200)).body.items.find((p) => p.id === plan.id).your_price
    assert.equal(await price(), plan.price)
    const slot = await makeSlot({ hours: 1 })
    const booking = (await book(fan, slot)).body
    await gatewayEvent(booking.payment_id)
    assert.equal(await price(), Math.round(plan.price * 0.9))
    const order = await subscribe(fan)
    assert.equal(order.amount, Math.round(plan.price * 0.9))
    assert.equal(await price(), plan.price) // used once
    await db.update('fan_of_day_slots', { id: slot.id }, { $set: { starts_at: new Date(Date.now() - 60_000) } })
    assert.equal((await guest.get('/fan-of-the-day', 200)).body.items.find((x) => x.user_id === fan.id).instagram_url, 'https://www.instagram.com/dayfan')
  })
})

describe('Discover, tickets and banners', () => {
  test("the client's channels and news websites are listed in groups with their free streams, even before every link is added", async () => {
    const tv = (await guest.get('/live-links?kind=tv', 200)).body.items
    assert.deepEqual([...new Set(tv.map((x) => x.group))], ['Hindi entertainment', 'Sports', 'Telugu entertainment'])
    assert.equal(tv.find((x) => x.name === 'ETV Telugu').url, 'https://freetv.studio/channel/ETVTelugu.in')
    assert.equal(tv.find((x) => x.name === 'Star Maa').url, 'https://freetv.studio/channel/StarMaa.in')
    // Sony Entertainment Television has no free stream yet, so it shows as coming soon.
    assert.equal(tv.find((x) => x.name === 'Sony Entertainment Television').url, null)
    assert.equal((await guest.get('/live-links?kind=news', 200)).body.items.length, 21)
    assert.equal((await guest.get('/live-links?kind=website&language=hi', 200)).body.items.length, 10)
  })
  test('booking sites open the member’s city, and banners know where they belong', async () => {
    const providers = (await guest.get('/tickets/providers?city=Hyderabad', 200)).body.items
    // The client's testing sheet (19 Dec) keeps only BookMyShow and District.
    assert.deepEqual(providers.map((p) => p.name), ['BookMyShow', 'District'])
    assert.equal(providers[0].url, 'https://in.bookmyshow.com/explore/movies-hyderabad')
    await admin.post('/admin/banners', { title: 'Welcome', placement: 'login', is_active: true, sort_order: 1 }, 201)
    await admin.post('/admin/banners', { title: 'New releases', is_active: true, sort_order: 2 }, 201)
    const banners = (await guest.get('/app/bootstrap', 200)).body.banners
    assert.deepEqual(banners.map((b) => [b.title, b.placement]), [['Welcome', 'login'], ['New releases', 'home']])
    const ott = (await guest.get('/ott-platforms', 200)).body.items
    assert.ok(ott.some((p) => p.name === 'Apple TV+') && ott.find((p) => p.name === 'Aha').tagline === 'Telugu Entertainment')
  })
})

describe('Sale/Purchase', () => {
  test('members list OTT seats and social accounts with the disclaimer, close them, and admins can take them down', async () => {
    const [seller, buyer] = [await member('Seat Seller'), await member('Seat Buyer')]
    const platform = (await guest.get('/ott-platforms', 200)).body.items[0]
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    const seat = { kind: 'ott_seat', side: 'sell', platform: platform.id, title: 'One day seat', price: 49, day, accept_terms: true }
    await seller.post('/market', { ...seat, accept_terms: false }, 400)
    await seller.post('/market', { ...seat, day: null }, 400)
    await seller.post('/market', { ...seat, platform: 'netflix-free' }, 400)
    const { id } = (await seller.post('/market', seat, 201)).body
    const account = { kind: 'social', side: 'buy', platform: 'instagram', title: 'Wanted: Telugu movie page', price: 20000, followers: 50000, accept_terms: true }
    await buyer.post('/market', { ...account, platform: 'twitter' }, 400)
    const wanted = (await buyer.post('/market', account, 201)).body
    const seats = (await guest.get('/market?kind=ott_seat', 200)).body.items
    assert.deepEqual(seats.filter((x) => x.id === id).map((x) => [x.platform_name, x.price, x.day, x.user.display_name]), [[platform.name, 49, day, 'Seat Seller']])
    assert.equal((await guest.get('/market?kind=social&side=buy', 200)).body.items[0].id, wanted.id)
    assert.equal((await buyer.get(`/market/${id}`, 200)).body.is_mine, false)
    await buyer.post(`/market/${id}/close`, {}, 409)
    await buyer.post('/reports', { target_type: 'listing', target_id: id, category: 'spam' }, 201)
    await admin.post(`/admin/market/${wanted.id}/decision`, { status: 'removed', reason: 'Not allowed' }, 200)
    await guest.get(`/market/${wanted.id}`, 404)
    await seller.post(`/market/${id}/close`, {}, 200)
    assert.equal((await guest.get('/market?kind=ott_seat', 200)).body.items.some((x) => x.id === id), false)
    assert.equal((await seller.get('/market/mine', 200)).body.items[0].status, 'closed')
    await set('market_enabled', false)
    assert.equal((await guest.get('/market', 403)).body.error.code, 'MARKET_OFF')
    await set('market_enabled', true)
  })
})

describe('Fan of the Day at ₹49 a day', () => {
  test('a full-day slot opens by itself for each coming day at the daily price', async () => {
    const { runTasks } = await import('../src/scheduler.js')
    await set('fotd_enabled', true)
    await set('fotd_daily_slot_days', 3)
    await runTasks()
    const slots = (await guest.get('/fan-of-the-day/slots', 200)).body.slots ?? (await guest.get('/fan-of-the-day/slots', 200)).body.items
    const tomorrow = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000).toISOString().slice(0, 10)
    const slot = slots.find((x) => x.slot_date === tomorrow)
    assert.ok(slot, 'tomorrow has a slot')
    if (slot.label === 'Full day' && slot.price !== 4900) assert.fail('an admin slot was replaced')
    await set('fotd_daily_slot_days', 30)
  })
})

describe('Achievements', () => {
  test('admins add an achievement and members see their progress on it', async () => {
    const fan = await member('Achiever')
    const before = (await fan.get('/users/me/achievements', 200)).body
    assert.ok(before.total >= 8 && before.items.find((a) => a.name === 'Joined ALLU BABA').earned)
    await admin.post('/admin/achievements', { name: 'Three posts', icon: 'flame', rule: 'posts', min: 3, sort_order: 99 }, 201)
    await fan.post('/posts', { body: 'one' }, 201)
    const after = (await fan.get('/users/me/achievements', 200)).body.items.find((a) => a.name === 'Three posts')
    assert.deepEqual([after.progress, after.min, after.earned], [1, 3, false])
    await admin.post('/admin/achievements', { name: 'Bad', icon: 'not-an-icon', rule: 'posts' }, 400)
  })
})
