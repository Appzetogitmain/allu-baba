import { Children, isValidElement } from 'react'

const ALLOWED = import.meta.env.DEV ? /^(https:\/\/|mailto:|tel:|http:\/\/localhost:4000\/)/i : /^(https:\/\/|mailto:|tel:)/i

/** Returns the link if it is safe to open. Members can post links, so types such as javascript: are refused. */
export const safeHref = (url) => (ALLOWED.test(url ?? '') ? url : undefined)

/** Only allows pages on this website, so a sign-in link can't send people somewhere else. */
export const safeNext = (next) => (/^\/(?![/\\])/.test(next ?? '') ? next : '/')

/** Makes photos smaller before upload, like the app does. Uses the original file if the browser can't. */
export async function shrinkPhoto(file, max = 1600) {
  if (!file.type.startsWith('image/')) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    if (scale === 1) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext('2d')
    // JPEG has no transparency, so see-through areas become white instead of black.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.85) })
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file
  } catch {
    return file
  }
}

/** Opens the share menu on phones. On computers without one, it copies the text. Returns true if it was copied. */
export async function shareText(text) {
  if (navigator.share) {
    await navigator.share({ text }).catch(() => {}) // closing the share menu isn't an error
    return false
  }
  await navigator.clipboard.writeText(text)
  return true
}

/** Keeps current favourites in the list even when they aren't in the first 50, so saving can't remove them. */
export const withCurrent = (options, current) => [...current.filter((c) => !options.some((o) => o.id === c.id)), ...options]

/** Returns the date this many days from today, as YYYY-MM-DD in the browser's time zone. */
export function inDays(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Returns the page for a notification. The API still checks access to whatever it opens. */
export function notificationTarget(data = {}) {
  if (data.postId) return `/posts/${data.postId}`
  if (data.chatWith) return `/chats/${data.chatWith}`
  if (data.friendRequest) return '/chats?tab=requests'
  if (data.roomId) return `/rooms/${data.roomId}`
  if (data.cricket) return '/cricket'
  if (data.clubId) return `/clubs/${data.clubId}`
  if (data.jobId) return `/jobs/${data.jobId}`
  if (data.newsId) return `/news/${data.newsId}`
  if (data.type === 'follow_request') return '/me/requests'
  if (data.userId) return `/u/${data.userId}`
  if (data.type === 'moderation' || data.type === 'appeal') return '/settings/decisions'
  if (data.type?.startsWith('fotd')) return '/fan-of-the-day/bookings'
  if (data.type?.startsWith('subscription')) return '/membership'
  if (data.type?.startsWith('payment') || data.type === 'refund') return '/payments'
  if (data.type === 'points' || data.type === 'referral') return '/points'
  return null
}

// Only one video plays at a time.
let playing = null
const listeners = new Set()
export const video = {
  current: () => playing,
  play(id) {
    playing = id
    listeners.forEach((listener) => listener())
  },
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export const REACTIONS = { like: '👍', love: '❤️', whistle: '😙', fire: '🔥' }
// Members-only reactions. They bounce, unless the browser asks for less motion.
export const ANIMATED = { blockbuster: '💥', clap: '👏', starstruck: '🤩' }
export const EMOJI = { ...REACTIONS, ...ANIMATED }

export const GENDERS = ['female', 'male', 'other', 'undisclosed']

const textOf = (children) => {
  let text = ''
  Children.forEach(children, (child) => {
    if (typeof child === 'string' || typeof child === 'number') text += child
    else if (isValidElement(child)) text += textOf(child.props.children)
  })
  return text
}
/** Headings use a Telugu font when the text has Telugu letters, and the wide display font otherwise. Like displayFont in the app. */
export const displayClass = (children) => (/[ఀ-౿]/.test(textOf(children)) ? 'display-te' : 'display')

// Instagram and YouTube in the profile form. Matches mobile/src/screens/ProfileForm.js.
const SITES = { instagram: 'https://www.instagram.com/', youtube: 'https://www.youtube.com/@' }

/** Members can type their Instagram or YouTube name, or paste a link. Both are saved as a link. */
export function socialUrl(value, site) {
  const text = (value ?? '').trim()
  if (!text) return ''
  if (/^https?:\/\//i.test(text)) return text.replace(/^http:/i, 'https:')
  const name = text.replace(/^(www\.|m\.)?(instagram|youtube)\.com\/?/i, '').replace(/\/?(www\.)?(instagram|youtube)\.com\/?$/i, '').replace(/^@/, '').replace(/\/+$/, '')
  return name ? SITES[site] + name : ''
}
export const handleOf = (url) => (url ?? '').replace(/^https:\/\/(www\.|m\.)?(instagram|youtube)\.com\/@?/i, '')

/** 1200 becomes 1.2K, as in the client's designs. */
export function compact(n = 0) {
  if (n < 1000) return String(n)
  if (n < 1000000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}K`
  return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`
}

/** Shares a link to a profile, or copies it. Returns true when it was copied. Matches mobile/src/screens/MyProfile.js. */
export function shareProfile(t, profile) {
  return shareText(t('me.shareText', { name: profile.display_name, link: `${window.location.origin}/u/${profile.username}` })).catch(() => false)
}

/** Where a live channel goes: the site's own player when it has a stream, otherwise the channel's website. */
export const liveTarget = (item) => (item.stream_url ? { to: `/live/${item.kind}/${item.id}` } : { href: item.url ?? undefined })

/** Channels in the chosen language: Telugu or Hindi. Channels without a language go by their group's name. */
export const inLanguage = (items, language) =>
  items.filter((x) => (x.language ? x.language === language : new RegExp(language === 'hi' ? 'hindi' : 'telugu', 'i').test(x.group ?? '')))

/** "Telugu entertainment" shows as "Entertainment": the language is chosen at the top (the client's testing sheet). */
export const groupName = (group) => {
  const name = (group ?? '').replace(/^(telugu|hindi)\s+/i, '')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** 06:30 → 6:30 AM */
export function time12(value) {
  if (!value) return ''
  const [h, m] = value.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** 75 → 1:15 */
export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Social networks in Sale/Purchase, with the icons the app uses for them. */
export const SOCIAL = [
  { id: 'youtube', name: 'YouTube', icon: 'circle-play' },
  { id: 'instagram', name: 'Instagram', icon: 'camera' },
  { id: 'facebook', name: 'Facebook', icon: 'users-round' },
]


const THEME_KEY = 'allubaba.theme'
/** The member's theme on this browser: dark, the brand's own, unless they chose light. */
export function savedTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark' } catch { return 'dark' }
}
/** Saves the theme and tells the page to repaint. */
export function saveTheme(mode) {
  try { localStorage.setItem(THEME_KEY, mode) } catch { /* private windows can refuse storage */ }
  window.dispatchEvent(new Event('allubaba-theme'))
}
