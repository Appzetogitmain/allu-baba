// The Cricket section's free feeds: reading scores, news and highlights, and the endpoint the apps use.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { clearCricketCache, parseNews, parseScores, parseVideos } from '../src/lib/cricket.js'
import { guest, setup, teardown } from './helpers.js'

const scores = `<rss><channel><title>Cricinfo Live Scores</title>
<item><title>Nepal 103/2 * v Canada 199/10 </title><guid>http://www.cricinfo.com/ci/engine/match/1566001.html</guid></item>
<item><title>India 250 &amp; 120/3 * v Australia 310</title><guid>http://www.cricinfo.com/ci/engine/match/1566002.html</guid></item>
<item><title>Andhra v Hyderabad 12/0 *</title><guid>http://www.cricinfo.com/ci/engine/match/1566003.html</guid></item>
<item><title>Bangladesh Women Under-19s v Nepal Women Under-19s</title><guid>http://www.cricinfo.com/ci/engine/match/1566004.html</guid></item>
</channel></rss>`
const news = `<rss><channel><item><title>India seal the series</title><description>A dominant win</description>
<coverImages>https://p.imgci.com/a.jpg</coverImages><link>https://www.cricinfo.com/ci/content/story/1.html</link>
<url>https://www.cricinfo.com/story/india-seal-1</url><guid>https://www.cricinfo.com/ci/content/story/1.html</guid>
<pubDate>Mon, 14 Dec 2026 06:47:50 GMT</pubDate></item></channel></rss>`
const videos = `<feed><entry><yt:videoId>tXMNJuyPWZo</yt:videoId><title>A moment of magic</title><published>2026-12-14T06:50:15+00:00</published>
<media:group><media:thumbnail url="https://i1.ytimg.com/vi/tXMNJuyPWZo/hqdefault.jpg" width="480" height="360"/></media:group></entry></feed>`

before(setup)
after(teardown)

describe('Cricket', () => {
  test('scores are read into teams, runs and who is batting, with India and home teams first', () => {
    const matches = parseScores(scores)
    assert.deepEqual(matches.map((m) => m.teams.map((t) => t.name).join(' v ')), [
      'India v Australia', 'Andhra v Hyderabad', 'Nepal v Canada', 'Bangladesh Women Under-19s v Nepal Women Under-19s',
    ])
    assert.deepEqual(matches[0].teams, [{ name: 'India', score: '250 & 120/3', batting: true }, { name: 'Australia', score: '310', batting: false }])
    assert.deepEqual([matches[0].live, matches[0].url], [true, 'https://www.espncricinfo.com/ci/engine/match/1566002.html'])
    assert.deepEqual([matches[3].live, matches[3].started], [false, false])
  })

  test('news and highlights are read with their pictures and links', () => {
    assert.deepEqual(parseNews(news)[0], {
      id: 'https://www.cricinfo.com/ci/content/story/1.html', title: 'India seal the series', summary: 'A dominant win',
      url: 'https://www.cricinfo.com/story/india-seal-1', image: 'https://p.imgci.com/a.jpg', published_at: '2026-12-14T06:47:50.000Z',
    })
    assert.deepEqual(parseVideos(videos)[0], {
      id: 'tXMNJuyPWZo', title: 'A moment of magic', published_at: '2026-12-14T06:50:15+00:00', thumbnail: 'https://i1.ytimg.com/vi/tXMNJuyPWZo/hqdefault.jpg',
    })
  })

  test('the endpoint serves the feeds and the free sports channel, and still loads when the sources are down', async () => {
    const realFetch = globalThis.fetch
    const bodies = { 'static.cricinfo.com': scores, 'www.espncricinfo.com': news, 'www.youtube.com': videos }
    let down = false
    globalThis.fetch = async (url, options) => {
      const host = new URL(String(url)).hostname
      if (!(host in bodies)) return realFetch(url, options)
      return down ? new Response('', { status: 503 }) : new Response(bodies[host])
    }
    try {
      clearCricketCache()
      const body = (await guest.get('/cricket', 200)).body
      assert.equal(body.matches[0].teams[0].name, 'India')
      // Only international and IPL matches (the client's testing sheet, 19 Dec 2026): no state or under-19 teams.
      assert.deepEqual(body.matches.map((m) => m.teams[0].name), ['India', 'Nepal'])
      assert.deepEqual([body.news.length, body.videos.length, body.credit.name], [1, 1, 'ESPNcricinfo'])
      assert.ok(body.channels.some((c) => c.name === 'DD Sports' && c.stream_type === 'hls'))
      // If the sources are down and nothing is saved yet, the section still loads, just empty.
      down = true
      clearCricketCache()
      assert.deepEqual((await guest.get('/cricket', 200)).body.matches, [])
    } finally {
      globalThis.fetch = realFetch
    }
  })
})
