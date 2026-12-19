import { db } from '../db/index.js'
import { followCounts } from './people.js'
import { balanceOf } from './points.js'

/*
 * Achievements are kept in the database, so admins can add new ones (the client's testing sheet, 19 Dec 2026).
 * Each one has a rule, and a member earns it when that count reaches min.
 */
export const ACHIEVEMENT_RULES = ['joined', 'posts', 'videos', 'followers', 'clubs', 'coins', 'referrals', 'fotd', 'verified']
export const ACHIEVEMENT_ICONS = [
  'party-popper', 'square-pen', 'flame', 'users-round', 'star', 'badge-check', 'coins', 'trophy', 'award', 'crown',
  'heart', 'gift', 'film', 'clapperboard', 'ticket', 'mic', 'camera', 'zap',
]

/** The achievements the app had before admins could add their own. */
export const STARTING_ACHIEVEMENTS = [
  ['party-popper', 'joined', 1, 'Joined ALLU BABA', 'ALLU BABAలో చేరారు', 'ALLU BABA से जुड़े', 'Welcome to the family', 'కుటుంబంలోకి స్వాగతం', 'परिवार में स्वागत है'],
  ['square-pen', 'posts', 1, 'First post', 'మొదటి పోస్ట్', 'पहली पोस्ट', 'Share your first post', 'మీ మొదటి పోస్ట్ షేర్ చేయండి', 'अपनी पहली पोस्ट शेयर करें'],
  ['flame', 'posts', 10, 'Regular poster', 'రెగ్యులర్ పోస్టర్', 'नियमित पोस्टर', 'Publish 10 posts', '10 పోస్ట్‌లు ప్రచురించండి', '10 पोस्ट पब्लिश करें'],
  ['users-round', 'clubs', 1, 'Club member', 'క్లబ్ సభ్యుడు', 'क्लब मेंबर', 'Join a fan club', 'ఒక ఫ్యాన్ క్లబ్‌లో చేరండి', 'किसी फ़ैन क्लब से जुड़ें'],
  ['star', 'followers', 10, 'Rising star', 'ఎదుగుతున్న స్టార్', 'उभरता सितारा', 'Get 10 followers', '10 మంది ఫాలోయర్లను పొందండి', '10 फ़ॉलोअर्स पाएँ'],
  ['badge-check', 'verified', 1, 'Verified fan', 'వెరిఫైడ్ అభిమాని', 'वेरिफ़ाइड फ़ैन', 'Get a plan with the verified fan tag', 'వెరిఫైడ్ ఫ్యాన్ ట్యాగ్ ఉన్న ప్లాన్ తీసుకోండి', 'वेरिफ़ाइड फ़ैन टैग वाला प्लान लें'],
  ['coins', 'coins', 500, 'Coin collector', 'కాయిన్ కలెక్టర్', 'कॉइन कलेक्टर', 'Hold 500 AB coins', '500 AB కాయిన్స్ సంపాదించండి', '500 AB कॉइन जमा करें'],
  ['trophy', 'fotd', 1, 'Fan of the Day', 'ఫ్యాన్ ఆఫ్ ది డే', 'फ़ैन ऑफ़ द डे', 'Be the featured fan for a day', 'ఒక రోజు ప్రత్యేక అభిమాని అవ్వండి', 'एक दिन के लिए खास फ़ैन बनें'],
].map(([icon, rule, min, name, name_te, name_hi, description, description_te, description_hi], i) => ({
  icon, rule, min, name, name_te, name_hi, description, description_te, description_hi, sort_order: i + 1, is_active: true,
}))

/** How far a member has come on each rule. Only the rules in use are counted. */
const COUNT = {
  joined: async () => 1,
  posts: (id) => db.count('posts', { author_id: id, status: 'published' }),
  videos: (id) => db.count('posts', { author_id: id, status: 'published', kind: 'video' }),
  followers: async (id) => (await followCounts(id)).followers,
  clubs: (id) => db.count('fan_club_members', { user_id: id, status: 'active' }),
  coins: (id) => balanceOf(id),
  referrals: (id) => db.count('referrals', { inviter_id: id, status: 'rewarded' }),
  fotd: (id) => db.count('fan_of_day_bookings', { user_id: id, status: { $in: ['confirmed', 'completed'] } }),
  async verified(id) {
    const now = new Date()
    const planIds = await db.distinct('subscriptions', 'plan_id', { user_id: id, status: 'active', starts_at: { $lte: now }, expires_at: { $gt: now } })
    return planIds.length && await db.exists('subscription_plans', { id: { $in: planIds }, verified_badge: true }) ? 1 : 0
  },
}

/** The active achievements, each with the member's progress and whether it is earned. */
export async function achievementsFor(userId) {
  const list = await db.find('achievements', { is_active: true }, { sort: { sort_order: 1, created_at: 1 } })
  const rules = [...new Set(list.map((a) => a.rule))].filter((r) => COUNT[r])
  const counts = Object.fromEntries(await Promise.all(rules.map(async (r) => [r, await COUNT[r](userId)])))
  return list.map((a) => {
    const min = a.min ?? 1
    const value = counts[a.rule] ?? 0
    return {
      id: a.id, icon: a.icon, name: a.name, name_te: a.name_te ?? '', name_hi: a.name_hi ?? '',
      description: a.description ?? '', description_te: a.description_te ?? '', description_hi: a.description_hi ?? '',
      rule: a.rule, min, progress: Math.min(value, min), earned: value >= min,
    }
  })
}
