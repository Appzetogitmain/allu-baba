// Cricket notifications (the client's request of 16 Dec 2026). Cricbuzz has no free feed and doesn't allow its scores
// to be copied, so the alerts come from the same free ESPNcricinfo scores as the Cricket section.
import { db } from '../db/index.js'
import { cricketScores } from './cricket.js'
import { notify } from './notify.js'
import { VISIBLE_ACCOUNT } from './people.js'

// Which matches send alerts: India's (0), and the IPL and the home teams, Andhra and Hyderabad (2).
const ALERTS = new Set([0, 2])
const DAY = 86_400_000

/** "250/8" → 250. Tests have two innings, "250 & 120/3", which are added together. */
const runsOf = (score) => (score ?? '').split('&').reduce((sum, part) => sum + (parseInt(part, 10) || 0), 0)
const inningsOf = (score) => (score ? score.split('&').length : 0)

/**
 * What has happened since the last look, as [type, key, data]. The feed only has the teams, their scores and who is
 * batting, so alerts say just what that proves: play has started, a new innings has begun, or one side has passed the other.
 */
export function matchEvents(before, match) {
  if (!before) return []
  const [a, b] = match.teams
  const teams = `${a.name} v ${b.name}`
  const events = []
  if (!before.started && match.started) events.push(['cricket_start', 'start', { match: teams }])
  const innings = inningsOf(a.score) + inningsOf(b.score)
  const batting = match.teams.find((x) => x.batting)
  const other = batting && match.teams.find((x) => x !== batting)
  if (before.started && batting && other?.score && innings > before.innings) {
    events.push(['cricket_innings', `innings:${innings}`, { match: teams, batting: batting.name, other: other.name, score: other.score }])
  }
  // In the chase, the side batting second goes past the other. Only for one innings each, where that decides the match.
  const passed = batting && inningsOf(a.score) === 1 && inningsOf(b.score) === 1 && before.innings === 2 && runsOf(batting.score) > runsOf(other.score)
  if (passed && !before.passed) events.push(['cricket_passed', 'passed', { match: teams, batting: batting.name, score: batting.score, other: other.name, target: other.score }])
  return events
}

const stateOf = (match, before) => ({
  started: match.started || Boolean(before?.started),
  innings: Math.max(before?.innings ?? 0, inningsOf(match.teams[0].score) + inningsOf(match.teams[1].score)),
  passed: Boolean(before?.passed) || matchEvents(before, match).some(([type]) => type === 'cricket_passed'),
})

/** Run by the scheduler. Each alert has its own key, so nobody gets the same one twice. */
export async function cricketAlerts() {
  const matches = await cricketScores()
  const followed = matches.filter((m) => ALERTS.has(m.priority))
  if (!followed.length) return
  const known = new Map((await db.find('cricket_matches', { match_id: { $in: followed.map((m) => m.id) } })).map((x) => [x.match_id, x]))
  let people
  for (const match of followed) {
    const before = known.get(match.id)
    const state = stateOf(match, before)
    const events = matchEvents(before, match)
    if (events.length) {
      // Members who turned cricket alerts off completely are left out here, so big matches stay quick.
      people ??= await db.distinct('users', 'id', {
        ...VISIBLE_ACCOUNT, id: { $nin: await db.distinct('notification_preferences', 'user_id', { category: 'cricket', in_app: false, push: false }) },
      })
      for (const [type, key, data] of events) await notify(db, people, type, { ...data, cricket: match.id }, `cricket:${match.id}:${key}`)
    }
    // Saved after the alerts: if the server stops half way, the next run carries on and the keys prevent repeats.
    if (!before || before.started !== state.started || before.innings !== state.innings || before.passed !== state.passed) {
      await db.change('cricket_matches', { match_id: match.id }, { $set: { ...state, seen_at: new Date() }, $setOnInsert: { created_at: new Date() } }, { upsert: true })
    }
  }
  await db.removeMany('cricket_matches', { seen_at: { $lt: new Date(Date.now() - 14 * DAY) } })
}
