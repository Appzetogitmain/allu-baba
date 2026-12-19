import { fileURLToPath } from 'node:url'
import { close, connect, db } from './index.js'
import { STARTING_ACHIEVEMENTS } from '../lib/achievements.js'
import { moviesAndCricket } from './moviesCricket.js'

// Creates the indexes and reference data. Safe to run on every deploy: nothing is created twice.
// Unique indexes carry the rules the database itself must guarantee, such as one live booking per slot.

const has = (field) => ({ [field]: { $exists: true } })
const isText = (field) => ({ [field]: { $type: 'string' } })

/** [collection, keys, options]. id is unique everywhere, so it is added for every collection below. */
const INDEXES = [
  ['users', { phone: 1 }, { unique: true, partialFilterExpression: isText('phone') }],
  ['users', { referral_code: 1 }, { unique: true }],
  ['languages', { code: 1 }, { unique: true }],
  ['media_assets', { storage_key: 1 }, { unique: true }],
  ['media_assets', { status: 1, created_at: 1 }],
  ['user_profiles', { user_id: 1 }, { unique: true }],
  ['user_profiles', { username_lower: 1 }, { unique: true }],
  ['user_profiles', { fan_of_celebrity_id: 1 }],
  ['user_roles', { user_id: 1, role: 1 }, { unique: true }],
  ['user_sessions', { token_hash: 1 }, { unique: true }],
  ['user_sessions', { user_id: 1 }],
  ['user_sessions', { previous_hash: 1 }],
  ['otp_challenges', { phone: 1, created_at: -1 }],
  ['otp_challenges', { ip_hash: 1, created_at: -1 }],
  ['account_deletion_requests', { pending_key: 1 }, { unique: true, partialFilterExpression: has('pending_key') }],
  ['genres', { name: 1 }, { unique: true }],
  ['movies', { release_date: -1 }],
  ['movie_genres', { movie_id: 1, genre_id: 1 }, { unique: true }],
  ['movie_cast', { movie_id: 1, celebrity_id: 1 }, { unique: true }],
  ['movie_cast', { celebrity_id: 1 }],
  ['user_favourites', { user_id: 1, target: 1 }, { unique: true }],
  // Club names are unique unless the club was rejected, and each star has at most one official club.
  ['fan_clubs', { name_key: 1 }, { unique: true, partialFilterExpression: has('name_key') }],
  ['fan_clubs', { official_key: 1 }, { unique: true, partialFilterExpression: has('official_key') }],
  ['fan_club_members', { club_id: 1, user_id: 1 }, { unique: true }],
  ['fan_club_members', { user_id: 1, status: 1 }],
  ['club_admin_requests', { pending_key: 1 }, { unique: true, partialFilterExpression: has('pending_key') }],
  ['posts', { status: 1, created_at: -1 }],
  ['posts', { author_id: 1, created_at: -1 }],
  ['posts', { club_id: 1, created_at: -1 }],
  ['posts', { movie_id: 1, created_at: -1 }],
  ['posts', { celebrity_id: 1, created_at: -1 }],
  ['post_media', { media_id: 1 }, { unique: true }],
  ['post_media', { post_id: 1 }],
  ['post_hashtags', { post_id: 1, tag: 1 }, { unique: true }],
  ['post_hashtags', { tag: 1 }],
  ['poll_votes', { post_id: 1, user_id: 1 }, { unique: true }],
  ['promo_codes', { code: 1 }, { unique: true }],
  ['movies', { tmdb_id: 1 }, { unique: true, partialFilterExpression: { tmdb_id: { $type: 'number' } } }],
  ['movie_reviews', { movie_id: 1, written_at: -1 }],
  ['movie_reviews', { tmdb_review_id: 1 }, { unique: true, partialFilterExpression: { tmdb_review_id: { $type: 'string' } } }],
  ['tmdb_syncs', { created_at: -1 }],
  ['stickers', { is_active: 1, sort_order: 1 }],
  ['subscriptions', { promo_code_id: 1, user_id: 1 }],
  ['poll_votes', { post_id: 1, option_id: 1 }],
  ['comments', { post_id: 1, created_at: 1 }],
  ['comments', { parent_id: 1 }],
  ['reactions', { user_id: 1, post_id: 1, comment_id: 1 }, { unique: true }],
  ['reactions', { post_id: 1 }],
  ['reactions', { comment_id: 1 }],
  ['saved_posts', { user_id: 1, post_id: 1 }, { unique: true }],
  ['follows', { follower_id: 1, followee_id: 1 }, { unique: true }],
  ['follows', { followee_id: 1, status: 1 }],
  ['blocks', { blocker_id: 1, blocked_id: 1 }, { unique: true }],
  ['blocks', { blocked_id: 1 }],
  // One open report per person and item.
  ['reports', { open_key: 1 }, { unique: true, partialFilterExpression: has('open_key') }],
  ['reports', { status: 1, priority: -1, created_at: 1 }],
  ['moderation_actions', { subject_user_id: 1, created_at: -1 }],
  ['moderation_actions', { target_type: 1, target_id: 1 }],
  ['appeals', { action_id: 1 }, { unique: true }],
  ['payments', { user_id: 1, idempotency_key: 1 }, { unique: true }],
  ['payments', { provider: 1, provider_order_id: 1 }, { unique: true, partialFilterExpression: isText('provider_order_id') }],
  ['payments', { provider: 1, provider_payment_id: 1 }, { unique: true, partialFilterExpression: isText('provider_payment_id') }],
  ['payments', { status: 1, created_at: -1 }],
  ['payment_events', { provider: 1, event_id: 1 }, { unique: true }],
  ['refunds', { payment_id: 1 }, { unique: true }],
  ['refunds', { provider_refund_id: 1 }, { unique: true, partialFilterExpression: isText('provider_refund_id') }],
  ['subscription_plans', { key: 1 }, { unique: true }],
  ['subscriptions', { payment_id: 1 }, { unique: true }],
  ['subscriptions', { user_id: 1, status: 1, expires_at: 1 }],
  ['fan_of_day_slots', { slot_date: 1, label: 1 }, { unique: true }],
  // The database itself guarantees one live booking per slot, whatever the application does.
  ['fan_of_day_bookings', { live_slot: 1 }, { unique: true, partialFilterExpression: has('live_slot') }],
  ['fan_of_day_bookings', { payment_id: 1 }, { unique: true, partialFilterExpression: isText('payment_id') }],
  ['fan_of_day_bookings', { user_id: 1, created_at: -1 }],
  ['ticket_providers', { name: 1 }, { unique: true }],
  ['movie_ticket_links', { movie_id: 1, provider_id: 1, city: 1 }, { unique: true }],
  ['ott_platforms', { name: 1 }, { unique: true }],
  ['ott_releases', { status: 1, release_date: 1 }],
  ['ott_release_sources', { release_id: 1, url: 1 }, { unique: true }],
  ['job_categories', { name: 1 }, { unique: true }],
  ['user_job_interests', { user_id: 1, category_id: 1 }, { unique: true }],
  ['jobs', { status: 1, deadline: 1 }],
  ['news_sources', { name: 1 }, { unique: true }],
  ['news_articles', { source_url: 1 }, { unique: true, partialFilterExpression: isText('source_url') }],
  ['news_articles', { status: 1, published_at: -1 }],
  ['news_review_history', { article_id: 1, created_at: 1 }],
  ['youtube_channels', { url: 1 }, { unique: true }],
  ['youtube_videos', { url: 1 }, { unique: true }],
  ['tv_channels', { name: 1 }, { unique: true }],
  ['points_rules', { key: 1 }, { unique: true }],
  ['points_ledger', { user_id: 1, reference: 1 }, { unique: true }],
  ['points_ledger', { reverses_id: 1 }, { unique: true, partialFilterExpression: isText('reverses_id') }],
  ['points_ledger', { user_id: 1, created_at: -1 }],
  ['points_redemptions', { ledger_id: 1 }, { unique: true }],
  ['referrals', { invitee_id: 1 }, { unique: true }],
  ['referrals', { inviter_id: 1, created_at: -1 }],
  ['notifications', { user_id: 1, event_key: 1 }, { unique: true }],
  ['notifications', { user_id: 1, created_at: -1 }],
  ['notifications', { push_status: 1, push_next_at: 1 }],
  ['notification_preferences', { user_id: 1, category: 1 }, { unique: true }],
  ['device_tokens', { token: 1 }, { unique: true }],
  ['device_tokens', { user_id: 1 }],
  ['audit_logs', { created_at: -1 }],
  ['audit_logs', { target_type: 1, target_id: 1 }],
  ['app_settings', { key: 1 }, { unique: true }],
  ['language_strings', { language: 1, key: 1 }, { unique: true }],
  ['legal_pages', { slug: 1, language: 1 }, { unique: true }],
  ['youtube_shortcuts', { sort_order: 1 }],
  ['live_links', { kind: 1, sort_order: 1 }],
  ['banners', { sort_order: 1 }],
  ['designations', { key: 1 }, { unique: true, partialFilterExpression: isText('key') }],
  ['designations', { sort_order: 1 }],
  ['migrations', { key: 1 }, { unique: true }],
  ['club_categories', { key: 1 }, { unique: true, partialFilterExpression: isText('key') }],
  ['club_categories', { sort_order: 1 }],
  ['fan_clubs', { category_id: 1 }],
  ['users', { last_seen_at: 1 }],
  ['live_links', { kind: 1, group: 1, sort_order: 1 }],
  ['user_profiles', { designation_id: 1 }],
  ['post_shares', { post_id: 1, user_id: 1 }, { unique: true }],
  ['job_applications', { user_id: 1, job_id: 1 }, { unique: true }],
  ['job_applications', { user_id: 1, created_at: -1 }],
  ['job_applications', { job_id: 1, created_at: -1 }],
  ['jobs', { job_no: 1 }, { unique: true, partialFilterExpression: { job_no: { $exists: true } } }],
  ['jobs', { submitted_by: 1, created_at: -1 }],
  ['market_listings', { status: 1, kind: 1, created_at: -1 }],
  ['market_listings', { user_id: 1, created_at: -1 }],
  ['achievements', { is_active: 1, sort_order: 1 }],
  ['points_rewards', { cost: 1 }],
  ['tv_programmes', { channel_id: 1 }],
  ['grievances', { status: 1, created_at: -1 }],
  ['club_admin_requests', { club_id: 1, status: 1 }],
  ['user_profiles', { geo: '2dsphere' }],
  ['cricket_matches', { match_id: 1 }, { unique: true }],
  // One live meeting room per club, one place per person, and one person per seat.
  ['club_rooms', { live_key: 1 }, { unique: true, partialFilterExpression: has('live_key') }],
  ['club_rooms', { status: 1, started_at: -1 }],
  ['club_room_people', { room_id: 1, user_id: 1 }, { unique: true }],
  ['club_room_people', { room_id: 1, seat: 1 }, { unique: true, partialFilterExpression: has('seat') }],
  ['club_room_people', { user_id: 1 }],
  // One friendship and one chat for each two people. pair_key is both ids, sorted.
  ['friendships', { pair_key: 1 }, { unique: true }],
  ['friendships', { user_ids: 1, status: 1 }],
  ['friendships', { asked_by: 1, status: 1 }],
  ['chats', { pair_key: 1 }, { unique: true }],
  ['chats', { user_ids: 1, last_at: -1 }],
  ['chat_messages', { chat_id: 1, created_at: -1 }],
  ['chat_messages', { sender_id: 1 }],
]

// Reference data, as [collection, unique key fields, rows]. Existing rows are left as they are.
// From the client's UI notes of 7 Dec 2026.
const CLUB_CATEGORIES = [
  ['hero', 'Hero', 'హీరో', 'हीरो', 'actor', 'Celebrate Your Hero'],
  ['heroine', 'Heroine', 'హీరోయిన్', 'हीरोइन', 'actress', 'Celebrate Our Heroines'],
  ['influencer', 'Influencer', 'ఇన్‌ఫ్లుయెన్సర్', 'इन्फ्लुएंसर', null, 'Creators We Follow'],
  ['director', 'Director', 'దర్శకుడు', 'निर्देशक', 'director', 'Directing Greatness'],
  ['music_director', 'Music Director', 'సంగీత దర్శకుడు', 'संगीत निर्देशक', 'music_director', 'Feel the Music'],
  ['singer', 'Singer', 'గాయకులు', 'गायक', 'singer', 'Voices We Love'],
  ['dancer', 'Dancer', 'డ్యాన్సర్', 'डांसर', 'dancer', 'Move to the Beat'],
  ['producer', 'Producer', 'నిర్మాత', 'निर्माता', 'producer', 'The Makers'],
  ['comedian', 'Comedian', 'కమెడియన్', 'कॉमेडियन', 'comedian', 'Laugh Out Loud'],
  ['villain', 'Villain', 'విలన్', 'विलेन', 'villain', 'Love to Hate'],
  ['youtuber', 'YouTuber', 'యూట్యూబర్', 'यूट्यूबर', null, 'Made for YouTube'],
  ['movie_lovers', 'Movie Lovers', 'సినిమా ప్రేమికులు', 'मूवी लवर्स', null, 'Live Cinema… Forever'],
]
const DESIGNATIONS = [
  ['fan', 'Fan', 'అభిమాని', 'प्रशंसक', null],
  ['active_fan', 'Active Fan', 'యాక్టివ్ ఫ్యాన్', 'एक्टिव फ़ैन', null],
  ['true_fan', 'True Fan', 'ట్రూ ఫ్యాన్', 'ट्रू फ़ैन', null],
  ['actor', 'Actor', 'నటుడు', 'अभिनेता', null],
  ['influencer', 'Influencer', 'ఇన్‌ఫ్లుయెన్సర్', 'इन्फ्लुएंसर', null],
  ['reels_maker', 'Reel Maker', 'రీల్ మేకర్', 'रील मेकर', null],
  ['hard_core_verified_fan', 'Hard Core Verified Fan', 'హార్డ్ కోర్ వెరిఫైడ్ ఫ్యాన్', 'हार्ड कोर वेरिफ़ाइड फ़ैन', 'regular'],
  ['verified_influencer', 'Verified Influencer', 'వెరిఫైడ్ ఇన్‌ఫ్లుయెన్సర్', 'वेरिफ़ाइड इन्फ्लुएंसर', 'regular'],
  ['verified_actor', 'Verified Actor', 'వెరిఫైడ్ నటుడు', 'वेरिफ़ाइड अभिनेता', 'regular'],
  ['vip_hard_core_verified_fan', 'VIP Hard Core Verified Fan', 'VIP హార్డ్ కోర్ వెరిఫైడ్ ఫ్యాన్', 'VIP हार्ड कोर वेरिफ़ाइड फ़ैन', 'super'],
  ['vip_verified_influencer', 'VIP Verified Influencer', 'VIP వెరిఫైడ్ ఇన్‌ఫ్లుయెన్సర్', 'VIP वेरिफ़ाइड इन्फ्लुएंसर', 'super'],
  ['vip_verified_actor', 'VIP Verified Actor', 'VIP వెరిఫైడ్ నటుడు', 'VIP वेरिफ़ाइड अभिनेता', 'super'],
]

const JOB_CATEGORIES = [
  ['Junior Artist', 'జూనియర్ ఆర్టిస్ట్'], ['Assistant Director', 'అసిస్టెంట్ డైరెక్టర్'], ['Assistant', 'అసిస్టెంట్'], ['Driver', 'డ్రైవర్'],
  ['Food Catering', 'ఫుడ్ క్యాటరింగ్'], ['Helper', 'హెల్పర్'], ['Makeup artist', 'మేకప్ ఆర్టిస్ట్'],
]
const REFERENCE = [
  ['languages', ['code'], [
    { code: 'en', name: 'English', native_name: 'English', ui_enabled: true, sort_order: 1 },
    { code: 'te', name: 'Telugu', native_name: 'తెలుగు', ui_enabled: true, sort_order: 2 },
    { code: 'hi', name: 'Hindi', native_name: 'हिन्दी', ui_enabled: true, sort_order: 3 },
    { code: 'ta', name: 'Tamil', native_name: 'தமிழ்', ui_enabled: false, sort_order: 4 },
    { code: 'ml', name: 'Malayalam', native_name: 'മലയാളം', ui_enabled: false, sort_order: 5 },
    { code: 'kn', name: 'Kannada', native_name: 'ಕನ್ನಡ', ui_enabled: false, sort_order: 6 },
  ]],
  ['roles', ['key'], [
    { key: 'moderator', name: 'Content Moderator', description: 'Reviews assigned reports and content' },
    { key: 'editor', name: 'Content Editor', description: 'Manages assigned news, movies, OTT and discovery content' },
    { key: 'super_admin', name: 'Super Admin', description: 'Full platform administration' },
  ]],
  ['genres', ['name'], [
    ['Action', 'యాక్షన్'], ['Drama', 'డ్రామా'], ['Comedy', 'కామెడీ'], ['Romance', 'రొమాన్స్'],
    ['Thriller', 'థ్రిల్లర్'], ['Family', 'ఫ్యామిలీ'], ['Historical', 'చారిత్రకం'], ['Fantasy', 'ఫాంటసీ'],
  ].map(([name, name_te]) => ({ name, name_te }))],
  // The client's testing sheet (19 Dec 2026). Admins can add more in Film jobs, Job categories.
  ['job_categories', ['name'], JOB_CATEGORIES.map(([name, name_te], i) => ({ name, name_te, is_active: true, sort_order: i + 1 }))],
  ['ticket_providers', ['name'], [
    ['BookMyShow', ['bookmyshow.com'], 1, 'https://in.bookmyshow.com', 'https://in.bookmyshow.com/explore/movies-{city}', 'Movie tickets, showtimes and seat selection'],
    ['District', ['district.in'], 2, 'https://www.district.in', 'https://www.district.in/movies/', 'Movie tickets, live showtimes and seat selection'],
    ['TicketNew', ['ticketnew.com'], 3, 'https://ticketnew.com', 'https://ticketnew.com/movies/{city}', 'Movie tickets, showtimes and upcoming releases'],
    ['PVR INOX', ['pvrcinemas.com', 'inoxmovies.com'], 4, 'https://www.pvrcinemas.com', 'https://www.pvrcinemas.com/', 'Official PVR INOX cinema booking and showtimes'],
  ].map(([name, domains, sort_order, homepage_url, city_url, description]) => ({ name, domains, sort_order, homepage_url, city_url, description, logo_media_id: null, is_active: true }))],
  ['ott_platforms', ['name'], [
    ['Netflix', 'https://www.netflix.com', ['netflix.com']], ['Amazon Prime Video', 'https://www.primevideo.com', ['primevideo.com', 'amazon.in']],
    ['JioHotstar', 'https://www.hotstar.com', ['hotstar.com', 'jiohotstar.com']], ['ZEE5', 'https://www.zee5.com', ['zee5.com']],
    ['Sony LIV', 'https://www.sonyliv.com', ['sonyliv.com']], ['Aha', 'https://www.aha.video', ['aha.video']],
    ['Sun NXT', 'https://www.sunnxt.com', ['sunnxt.com']], ['ManoramaMAX', 'https://www.manoramamax.com', ['manoramamax.com']],
  ].map(([name, homepage_url, domains], i) => ({ name, homepage_url, domains, sort_order: i + 1, is_active: true }))],
  // Commercial values are product-owner decisions, so everything paid or rewarded ships switched off.
  ['subscription_plans', ['key'], [
    { key: 'regular', name: 'Regular', name_te: 'రెగ్యులర్', price: 9900, validity_days: 30, sort_order: 1, can_hide_club_posts: false },
    { key: 'super', name: 'Super', name_te: 'సూపర్', price: 19900, validity_days: 30, sort_order: 2, can_hide_club_posts: true },
  ].map((p) => ({ benefits: [], benefits_te: [], fotd_discount_percent: 0, terms: '', is_active: false, can_post_in_clubs: true, animated_reactions: true, verified_badge: true, ...p }))],
  // Club categories, from the client's Clubs sheet. profession lists that kind of star under "Top" on the category page.
  // Club categories (the main groups), from the client's UI notes of 7 Dec 2026. Only admins add these.
  // profession lists that kind of star under "Top" on the category page.
  ['club_categories', ['key'], CLUB_CATEGORIES.map(([key, name, name_te, name_hi, profession, tagline], i) => ({
    key, name, name_te, name_hi, profession, tagline, banner_media_id: null, club_id: null, sort_order: i + 1, is_active: true,
  }))],
  // What members call themselves, chosen when they sign up. plan is the plan needed to choose it (Super includes Regular).
  ['designations', ['key'], DESIGNATIONS.map(([key, name, name_te, name_hi, plan], i) => ({
    key, name, name_te, name_hi, plan, subscribers_only: Boolean(plan), sort_order: i + 1, is_active: true,
  }))],
  ['points_rules', ['key'], [
    { key: 'profile_completed', description: 'Complete your profile', description_te: 'మీ ప్రొఫైల్ పూర్తి చేయండి', daily_limit: 1 },
    { key: 'post_published', description: 'Publish a post', description_te: 'పోస్ట్ ప్రచురించండి', daily_limit: 3 },
    { key: 'referral_rewarded', description: 'A friend you invited joins', description_te: 'మీరు ఆహ్వానించిన స్నేహితులు చేరి అర్హత సాధిస్తే', daily_limit: 10 },
    { key: 'referral_joined', description: 'Join with a friend’s referral code', description_te: 'స్నేహితుల రిఫరల్ కోడ్‌తో చేరితే', daily_limit: 1 },
  ].map((r) => ({ points: 0, expiry_days: 365, is_active: false, ...r }))],
  ['app_settings', ['key'], [
    ['subscriptions_enabled', false, 'Allow members to buy Regular and Super plans', true],
    ['fotd_enabled', false, 'Allow Fan of the Day bookings', true],
    ['fotd_daily_price', 4900, 'Price of each daily Fan of the Day slot, in paise (4900 is ₹49)', true],
    ['fotd_daily_slot_days', 30, 'How many days ahead a daily Fan of the Day slot opens by itself (0 turns this off)', true],
    ['fotd_rules', { en: 'Fan of the Day rules have not been published yet.', te: 'ఫ్యాన్ ఆఫ్ ది డే నియమాలు ఇంకా ప్రచురించలేదు.' }, 'Booking, cancellation, refund and rescheduling rules shown before payment', true],
    ['fotd_cancel_cutoff_hours', 48, 'Hours before a slot starts until which a member may cancel and request a refund', true],
    ['fotd_min_account_age_days', 0, 'Account age in days required to book Fan of the Day', true],
    ['post_moderation_mode', 'flagged', 'auto: publish at once. flagged: queue posts with a blocked word. queue: review every post', false],
    ['blocked_words', [], 'Words that send a post or comment to the review queue', false],
    ['job_submissions_enabled', true, 'Allow members to submit jobs for review', true],
    ['referral_qualifying_event', 'onboarding', 'What an invited friend must do before the inviter gets AB coins: onboarding or first_post', true],
    ['referral_daily_review_threshold', 5, 'Referrals per inviter per day before new ones need manual review', false],
    ['appeals_enabled', true, 'Allow members to appeal moderation decisions', true],
    ['terms_version', 'draft-1', 'Version recorded when a member accepts the terms', true],
    ['support_contact', '', 'Public grievance contact shown to members', true],
    ['club_posting_requires_subscription', true, 'Only members with a plan that allows it can post in fan clubs. Club admins can always post.', true],
    ['super_hide_daily_limit', 20, 'Posts a super member can hide in fan clubs each day', false],
    ['job_posting_requires_subscription', true, 'Only members with a plan can post film jobs', true],
    ['job_alerts_require_subscription', true, 'Only members with a plan get alerts about new jobs', true],
    ['market_enabled', true, 'Show Sale/Purchase: one-day OTT seats and social accounts that members list', true],
    ['job_contact_requires_subscription', true, 'Only members with a plan can apply for film jobs', true],
    ['club_creation_requires_subscription', true, 'Only members with a plan can ask to create a fan club', true],
    ['fotd_subscription_discount_percent', 10, 'Discount on one membership for each Fan of the Day booking (0 turns it off)', true],
  ].map(([key, value, description, is_public]) => ({ key, value, description, is_public }))],
  ['legal_pages', ['slug', 'language'], [
    ['terms', 'en', 'Terms of Use', 'Draft placeholder. The product owner must publish reviewed terms before launch.'],
    ['terms', 'te', 'వినియోగ నిబంధనలు', 'ముసాయిదా మాత్రమే. ప్రారంభానికి ముందు సమీక్షించిన నిబంధనలు ప్రచురించాలి.'],
    ['privacy', 'en', 'Privacy Policy', 'Draft placeholder. The product owner must publish a reviewed privacy policy before launch.'],
    ['privacy', 'te', 'గోప్యతా విధానం', 'ముసాయిదా మాత్రమే. ప్రారంభానికి ముందు సమీక్షించిన విధానం ప్రచురించాలి.'],
  ].map(([slug, language, title, body]) => ({ slug, language, title, body }))],
]

const COLLECTIONS = [...new Set([...INDEXES.map(([name]) => name), ...REFERENCE.map(([name]) => name)])]

// Changes to data that already exists, as [name, collection, filter, update]. Each runs once per database,
// recorded in "migrations", so an admin's later change is never undone by a deploy.
const UPDATES = [
  ['2026-12-02-hindi', 'languages', { code: 'hi' }, { $set: { ui_enabled: true } }],
  ['2026-12-02-verified-badge', 'subscription_plans', { verified_badge: { $exists: false } }, { $set: { verified_badge: true } }],
]

const TV = [
  ['Telugu entertainment', 'te', [['ETV Telugu', 'https://freetv.studio/channel/ETVTelugu.in'], ['ETV Josh', 'https://freetv.studio/channel/ETVJosh.in'], ['ETV Plus'], ['ETV Comedy'],
    ['ETV Cinema'], ['Star Maa'], ['Star Maa Movies'], ['Zee Telugu'], ['Mahaa Max'], ['Telugu One']]],
  ['Hindi entertainment', 'hi', [['Colors'], ['Colors Cineplex'], ['Sony Entertainment Television'], ['Sony Aath'], ['Sony Max'], ['Dangal TV'], ['Dangal 2'],
    ['DD National'], ['Shemaroo TV'], ['Shemaroo Umang'], ['E24']]],
]
const NEWS = [
  ['Telugu news', 'te', [['TV9 Telugu'], ['NTV Telugu'], ['TV5 News'], ['ABN Andhra Jyothi'], ['ETV Andhra Pradesh'], ['ETV Telangana'], ['ETV News'], ['HMTV'],
    ['V6 News'], ['Zee Telugu News'], ['T News'], ['Mahaa News']]],
  ['Hindi news', 'hi', [['Aaj Tak'], ['ABP News'], ['India TV'], ['Zee News', 'https://freetv.studio/channel/ZeeNews.in'], ['DD News', 'https://freetv.studio/channel/DDNews.in'],
    ['Times Now Navbharat'], ['Hindi Khabar'], ['India Today'], ['News18 India']]],
]
const WEBSITES = [
  ['te', [['123telugu', 'https://www.123telugu.com'], ['Idlebrain', 'https://www.idlebrain.com'], ['GreatAndhra', 'https://www.greatandhra.com'],
    ['Telugu Cinema', 'https://www.telugucinema.com'], ['Filmibeat Telugu', 'https://telugu.filmibeat.com'], ['Ragalahari', 'https://www.ragalahari.com'],
    ['Telugu360', 'https://www.telugu360.com'], ['Cinejosh', 'https://www.cinejosh.com'], ['Track Tollywood', 'https://www.tracktollywood.com'], ['Mirchi9', 'https://www.mirchi9.com']]],
  ['hi', [['Bollywood Hungama', 'https://www.bollywoodhungama.com'], ['Filmfare', 'https://www.filmfare.com'], ['Koimoi', 'https://www.koimoi.com'],
    ['Pinkvilla', 'https://www.pinkvilla.com'], ['Bollywood Life', 'https://www.bollywoodlife.com'], ['Box Office India', 'https://boxofficeindia.com'],
    ['Filmibeat Hindi', 'https://hindi.filmibeat.com'], ['Zee News Bollywood', 'https://zeenews.india.com/entertainment/bollywood'], ['India Forums', 'https://www.indiaforums.com'],
    ['OTTplay', 'https://www.ottplay.com']]],
]
const linkRows = (kind, groups) => groups.flatMap(([group, language, items]) => items.map(([name, url], i) => ({
  kind, group, name, language, url: url ?? null, description: '', logo_media_id: null, is_active: true, sort_order: i + 1,
})))
const ONCE = [
  ['2026-12-03-live-links', async () => {
    const rows = [
      ...linkRows('tv', TV), ...linkRows('news', NEWS),
      ...WEBSITES.flatMap(([language, items]) => items.map(([name, url], i) => ({
        kind: 'website', group: language === 'te' ? 'Telugu film news' : 'Hindi film news', name, language, url, description: '', logo_media_id: null, is_active: true, sort_order: i + 1,
      }))),
      { kind: 'fm', group: 'Radio Garden', name: 'Radio Garden – Hyderabad', language: null, url: 'https://radio.garden/search?q=Hyderabad', description: 'Live radio stations in Hyderabad', logo_media_id: null, is_active: true, sort_order: 0 },
    ]
    for (const row of rows) await db.insertIfNew('live_links', { kind: row.kind, name: row.name }, row)
  }],
  ['2026-12-03-ott-platforms', async () => {
    const add = [
      ['Disney+ Hotstar', 'https://www.hotstar.com', ['hotstar.com'], 'Movies, Shows & Sports'], ['MX Player', 'https://www.mxplayer.in', ['mxplayer.in'], 'Movies, Shows & More'],
      ['YouTube Premium', 'https://www.youtube.com/premium', ['youtube.com'], 'Ad-free Videos & Music'], ['Apple TV+', 'https://tv.apple.com', ['tv.apple.com', 'apple.com'], 'Originals & More'],
    ]
    for (const [i, [name, homepage_url, domains, tagline]] of add.entries()) {
      await db.insertIfNew('ott_platforms', { name }, { homepage_url, domains, tagline, logo_media_id: null, sort_order: 20 + i, is_active: true })
    }
    const taglines = { Netflix: 'Movies, Series & Originals', 'Amazon Prime Video': 'Movies, Series & More', JioHotstar: 'Live Sports & Entertainment', ZEE5: 'Movies, Shows & Originals',
      'Sony LIV': 'Live Sports & Entertainment', Aha: 'Telugu Entertainment', 'Sun NXT': 'South Indian Entertainment', ManoramaMAX: 'Malayalam Entertainment' }
    for (const [name, tagline] of Object.entries(taglines)) await db.updateMany('ott_platforms', { name, tagline: { $exists: false } }, { $set: { tagline } })
  }],
  ['2026-12-07-freetv-links', async () => {
    // Live TV and Live News links on freetv.studio, checked to play on a phone on 7 Dec 2026. Channels that already have a link keep it.
    const links = [
      ['tv', 'Colors', 'Colors.in'],
      ['tv', 'Colors Cineplex', 'ColorsCineplex.in'],
      ['tv', 'Sony Aath', 'SonyAath.in'],
      ['tv', 'Sony Max', 'SonyMax.in'],
      ['tv', 'Dangal TV', 'DangalTV.in'],
      ['tv', 'Dangal 2', 'Dangal2.in'],
      ['tv', 'DD National', 'DDNational.in'],
      ['tv', 'Shemaroo TV', 'ShemarooTV.in'],
      ['tv', 'Shemaroo Umang', 'ShemarooUmang.in'],
      ['tv', 'ETV Telugu', 'ETVTelugu.in'],
      ['tv', 'ETV Josh', 'ETVJosh.in'],
      ['tv', 'ETV Plus', 'ETVPlus.in'],
      ['tv', 'ETV Comedy', 'ETVComedy.in'],
      ['tv', 'ETV Cinema', 'ETVCinema.in'],
      ['tv', 'Star Maa', 'StarMaa.in'],
      ['tv', 'Star Maa Movies', 'StarMaaMovies.in'],
      ['tv', 'Mahaa Max', 'MahaaMax.in'],
      ['tv', 'Telugu One', 'TeluguOne.in'],
      ['news', 'Aaj Tak', 'AajTak.in'],
      ['news', 'ABP News', 'ABPNews.in'],
      ['news', 'India TV', 'IndiaTV.in'],
      ['news', 'Zee News', 'ZeeNews.in'],
      ['news', 'Times Now Navbharat', 'TimesNowNavbharat.in'],
      ['news', 'Hindi Khabar', 'HindiKhabar.in'],
      ['news', 'India Today', 'IndiaToday.in'],
      ['news', 'News18 India', 'News18India.in'],
      ['news', 'TV9 Telugu', 'TV9Telugu.in'],
      ['news', 'NTV Telugu', 'NTVTelugu.in'],
      ['news', 'TV5 News', 'TV5News.in'],
      ['news', 'ABN Andhra Jyothi', 'ABNAndhraJyoti.in'],
      ['news', 'ETV Andhra Pradesh', 'ETVAndhraPradesh.in'],
      ['news', 'ETV Telangana', 'ETVTelangana.in'],
      ['news', 'ETV News', 'ETVNews.in'],
      ['news', 'HMTV', 'HMTV.in'],
      ['news', 'V6 News', 'V6News.in'],
      ['news', 'Zee Telugu News', 'ZeeTeluguNews.in'],
      ['news', 'T News', 'TNews.in'],
      ['news', 'Mahaa News', 'MahaaNews.in'],
    ]
    for (const [kind, name, page] of links) {
      await db.updateMany('live_links', { kind, name, $or: [{ url: null }, { url: { $exists: false } }] }, { $set: { url: `https://freetv.studio/channel/${page}` } })
    }
    // DD News plays best from its official YouTube live stream. E24 and Zee Telugu had no free stream that played on a phone.
    await db.updateMany('live_links', { kind: 'news', name: 'DD News' }, { $set: { url: 'https://www.youtube.com/@DDNews/live' } })
    // The example channels from the demo data don't play.
    await db.updateMany('live_links', { kind: { $in: ['tv', 'news'] }, name: /^Demo / }, { $set: { is_active: false } })
  }],
  ['2026-12-14-live-streams', async () => {
    // Live TV and Live News play inside the apps (the client's request of 14 Dec 2026). Each stream was checked to load
    // video on 14 Dec. Only streams from the broadcaster or a free distributor are here: channels whose only free
    // stream is an unauthorised copy of a paid service (Colors, Star Maa, Sony, Aaj Tak, Times Now Navbharat) keep
    // opening their website instead.
    const streams = [
      ['tv', 'Dangal TV', 'https://live-dangal.akamaized.net/liveabr/playlist.m3u8'],
      ['tv', 'Dangal 2', 'https://live-dangal2.akamaized.net/liveabr/playlist.m3u8'],
      ['tv', 'DD National', 'https://fta.ektv.in/live/15/master.m3u8'],
      ['tv', 'Shemaroo TV', 'https://airtelapp.shemaroo.com/shemarootv/smil:shemarootvadp.smil/playlist.m3u8'],
      ['tv', 'Shemaroo Umang', 'https://airtelapp.shemaroo.com/shemarooumang/smil:shemarooumangadp.smil/playlist.m3u8'],
      ['tv', 'E24', 'https://fta.ektv.in/live/159/master.m3u8'],
      ['tv', 'ETV Telugu', 'https://d1qkhu31k9gfli.cloudfront.net/v1/a801314f85894ba289029d23aae579a7/airt16KSW.m3u8'],
      ['tv', 'ETV Josh', 'https://cc-uyh1ow5zouoio.akamaized.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-uyh1ow5zouoio/WWBI/Amagi/ETV_Josh_IN/playlist.m3u8'],
      ['tv', 'ETV Plus', 'https://d1qqzrxc7kpb0u.cloudfront.net/v1/50e3ae620bd6496cb3ac4294c877c36a/airtTA6RA.m3u8'],
      ['tv', 'ETV Comedy', 'https://cc-wie8j8y69d2uy.akamaized.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-wie8j8y69d2uy/WWBI/Amagi/ETV_Comedy_IN/playlist.m3u8'],
      ['tv', 'ETV Cinema', 'https://d1z9okhs5q5o80.cloudfront.net/e8903f8e970841deb594cc7c7f11bc8a/etv6N316.m3u8'],
      ['tv', 'Mahaa Max', 'https://mumbai-edge.smartplaytv.in/MahaMax/index.m3u8'],
      ['tv', 'Telugu One', 'https://teluguone-yupptv.vgcdn.net/v1/019be9e3f04d1ea55784338b5c3e89/019be9e4474415fc60e93459e1e808/teluguone_2500k.m3u8'],
      ['news', 'ABP News', 'https://abpmitv.akamaized.net/hls/live/2042842/abpnews/master.m3u8'],
      ['news', 'India TV', 'https://vg-indiatv-waves.vgcdn.net/vglive-sk-394591/playlist.m3u8'],
      ['news', 'Zee News', 'https://dknttpxmr0dwf.cloudfront.net/index_57.m3u8'],
      ['news', 'DD News', 'https://fta.ektv.in/live/117/117_0.m3u8'],
      ['news', 'Hindi Khabar', 'https://livingindiaottlive.akamaized.net/hindikhabar/index.m3u8'],
      ['news', 'India Today', 'https://d2lk5u59tns74c.cloudfront.net/out/v1/d4435039c7d1433d9b9d0b6cdc9dd4ff/index.m3u8'],
      ['news', 'News18 India', 'https://n18syndication.akamaized.net/bpk-tv/News18_India_NW18_MOB/output01/master.m3u8'],
      ['news', 'TV9 Telugu', 'https://amg01106-amg01106c4-amgplt0747.playout.now3.amagi.tv/amg01106c4/hls.m3u8'],
      ['news', 'NTV Telugu', 'https://mumbai-edge.smartplaytv.in/NTVTelugu/index.m3u8'],
      ['news', 'TV5 News', 'https://cdn.pishow.tv/ott/live/387/master.m3u8'],
      ['news', 'ABN Andhra Jyothi', 'https://stream.ottlive.co.in/abnandhrajyothycdn/index.m3u8'],
      ['news', 'ETV Andhra Pradesh', 'https://dydgqt7gwzwgp.cloudfront.net/v1/fbb2721f72d04c66a545fee9ca8c728c/airtFED4D.m3u8'],
      ['news', 'ETV Telangana', 'https://d2iclbsmm559pr.cloudfront.net/7dda7e8e5e4a49ff9ac6e6e78a5e6ae0/etv0NXKE.m3u8'],
      ['news', 'ETV News', 'https://cc-3448kp65yhc5w.akamaized.net/WWBI/Amagi/ETV_News_IN/playlist.m3u8'],
      ['news', 'HMTV', 'https://mumt04.tangotv.in/m18aqlK4HMTV/index.m3u8'],
      ['news', 'V6 News', 'https://fta.ektv.in/live/694/master.m3u8'],
      ['news', 'Zee Telugu News', 'https://d116gfrn8orazi.cloudfront.net/index.m3u8?akes=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3NjcxOTc5NzJ9.O4qmdMPbHwKrCg6hFXvD70vjSPWKQd0a7NrjmFdeMB8'],
      ['news', 'T News', 'https://fta.ektv.in/live/693/master.m3u8'],
      ['news', 'Mahaa News', 'https://mumbai-edge.smartplaytv.in/MahaNews/index.m3u8'],
    ]
    for (const [kind, name, stream_url] of streams) {
      await db.updateMany('live_links', { kind, name, $or: [{ stream_url: null }, { stream_url: { $exists: false } }] }, { $set: { stream_url } })
    }
    // Radio: All India Radio and TTD stations that stream in place. The demo stations and the Radio Garden link make way.
    const radio = [
      ['Telugu radio', 'te', 'FM Rainbow Hyderabad', 'https://radio.wavespb.com/live/3a02c5c035815bb9/3a02c5c035815bb9.m3u8'],
      ['Telugu radio', 'te', 'FM Rainbow Vijayawada', 'https://radio.wavespb.com/live/bad174fd7eac38d0/bad174fd7eac38d0.m3u8'],
      ['Telugu radio', 'te', 'Vividh Bharati Telugu Vijayawada', 'https://radio.wavespb.com/live/0beac8e921bbfdbb/0beac8e921bbfdbb.m3u8'],
      ['Telugu radio', 'te', 'Vividh Bharati Hyderabad 102.8', 'https://air.pc.cdn.bitgravity.com/air/live/pbaudio034/playlist.m3u8'],
      ['Telugu radio', 'te', 'Akashvani Hyderabad', 'https://radio.wavespb.com/live/1c701f7b70df2568/1c701f7b70df2568.m3u8'],
      ['Telugu radio', 'te', 'Akashvani Visakhapatnam', 'https://radio.wavespb.com/live/8362d532bd498fd0/8362d532bd498fd0.m3u8'],
      ['Telugu radio', 'te', 'Akashvani Tirupati', 'https://radio.wavespb.com/live/1119aa26b4e9f653/1119aa26b4e9f653.m3u8'],
      ['Telugu radio', 'te', 'SVBC TTD Radio', 'https://radio.mslivecdn.com:6278/stream'],
      ['Hindi radio', 'hi', 'Vividh Bharati', 'https://d3hrxqn1tritdh.cloudfront.net/146ed6ec6dea5a24/146ed6ec6dea5a24.m3u8'],
    ]
    for (const [i, [group, language, name, stream_url]] of radio.entries()) {
      await db.insertIfNew('live_links', { kind: 'fm', name }, { kind: 'fm', group, language, name, description: '', url: null, stream_url, logo_media_id: null, is_active: true, sort_order: i + 1 })
    }
    await db.updateMany('live_links', { kind: 'fm', name: { $in: ['Demo FM 98.3', 'Demo FM 104', 'Radio Garden – Hyderabad'] } }, { $set: { is_active: false } })
  }],
  ['2026-12-14-dd-sports', async () => {
    // DD Sports, the free public sports channel, for the Cricket section and Live TV (14 Dec 2026).
    await db.insertIfNew('live_links', { kind: 'tv', name: 'DD Sports' }, {
      kind: 'tv', group: 'Sports', language: 'hi', name: 'DD Sports', description: 'Prasar Bharati sports channel, free to air',
      url: 'https://freetv.studio/channel/DDSports.in', stream_url: 'https://mumbai-edge.smartplaytv.in/DDSportsHD/index.m3u8',
      logo_media_id: null, is_active: true, sort_order: 1,
    })
  }],
  ['2026-12-16-newspapers', async () => {
    // Newspapers on Movie News (the client's request of 16 Dec 2026): [name, website, the paper's public RSS feed].
    // Film sections where the paper has one. Papers without a working feed open their website.
    const papers = [
      ['Telugu newspapers', 'te', [
        ['Eenadu', 'https://www.eenadu.net'],
        ['Sakshi', 'https://www.sakshi.com'],
        ['Andhra Jyothy', 'https://www.andhrajyothy.com'],
        ['Namasthe Telangana', 'https://www.ntnews.com', 'https://www.ntnews.com/cinema/feed'],
        ['Vaartha', 'https://vaartha.com', 'https://vaartha.com/category/movies/feed/'],
        ['Andhra Prabha', 'https://prabhanews.com', 'https://prabhanews.com/feed/'],
        ['Mana Telangana', 'https://www.manatelangana.news', 'https://www.manatelangana.news/feed'],
        ['V6 Velugu', 'https://www.v6velugu.com', 'https://www.v6velugu.com/feed/'],
        ['Disha', 'https://www.dishadaily.com', 'https://www.dishadaily.com/google_feeds.xml'],
        ['Visalaandhra', 'https://visalaandhra.com', 'https://visalaandhra.com/feed/'],
        ['Prajasakti', 'https://prajasakti.com'],
      ]],
      ['Hindi newspapers', 'hi', [
        ['Dainik Bhaskar', 'https://www.bhaskar.com', 'https://www.bhaskar.com/rss-v1--category-3998.xml'],
        ['Dainik Jagran', 'https://www.jagran.com', 'https://rss.jagran.com/rss/entertainment/bollywood.xml'],
        ['Amar Ujala', 'https://www.amarujala.com', 'https://www.amarujala.com/rss/entertainment.xml'],
        ['Hindustan', 'https://www.livehindustan.com'],
        ['Navbharat Times', 'https://navbharattimes.indiatimes.com'],
        ['Rajasthan Patrika', 'https://www.patrika.com'],
        ['Prabhat Khabar', 'https://www.prabhatkhabar.com', 'https://www.prabhatkhabar.com/entertainment/feed'],
        ['Haribhoomi', 'https://www.haribhoomi.com', 'https://www.haribhoomi.com/entertainment/feed'],
      ]],
      ['English newspapers', 'en', [
        ['The Hindu', 'https://www.thehindu.com', 'https://www.thehindu.com/entertainment/movies/feeder/default.rss'],
        ['The Times of India', 'https://timesofindia.indiatimes.com', 'https://timesofindia.indiatimes.com/rssfeeds/1081479906.cms'],
        ['Deccan Chronicle', 'https://www.deccanchronicle.com', 'https://www.deccanchronicle.com/category/entertainment/google_feeds.xml'],
        ['The Hans India', 'https://www.thehansindia.com', 'https://www.thehansindia.com/category/cinema/google_feeds.xml'],
        ['Telangana Today', 'https://telanganatoday.com', 'https://telanganatoday.com/entertainment/feed'],
        ['The Indian Express', 'https://indianexpress.com', 'https://indianexpress.com/section/entertainment/feed/'],
        ['Hindustan Times', 'https://www.hindustantimes.com', 'https://www.hindustantimes.com/feeds/rss/entertainment/rssfeed.xml'],
        ['The New Indian Express', 'https://www.newindianexpress.com', 'https://www.newindianexpress.com/stories.rss?section=entertainment'],
      ]],
    ]
    for (const [group, language, rows] of papers) {
      for (const [i, [name, url, feed_url]] of rows.entries()) {
        await db.insertIfNew('live_links', { kind: 'newspaper', name }, {
          kind: 'newspaper', group, language, name, description: '', url, stream_url: null, feed_url: feed_url ?? null, logo_media_id: null, is_active: true, sort_order: i + 1,
        })
      }
    }
  }],
  ['2026-12-16-sakshi-website', async () => {
    // Sakshi's feed refuses requests from servers, so it opens the website like Eenadu.
    await db.updateMany('live_links', { kind: 'newspaper', name: 'Sakshi', feed_url: 'https://www.sakshi.com/rss.xml' }, { $set: { feed_url: null } })
  }],
  ['2026-12-16-epapers', async () => {
    // The client's reference app lists today's papers by state. Each paper opens its own official e-paper site.
    const papers = [
      ['Eenadu', ['ap', 'ts'], 'https://epaper.eenadu.net'], ['Sakshi', ['ap', 'ts'], 'https://epaper.sakshi.com'], ['Andhra Jyothy', ['ap', 'ts'], 'https://epaper.andhrajyothy.com'],
      ['Andhra Prabha', ['ap', 'ts'], 'https://epaper.prabhanews.com'], ['Vaartha', ['ap', 'ts'], 'https://epaper.vaartha.com'], ['Prajasakti', ['ap'], 'https://epaper.prajasakti.com'],
      ['Visalaandhra', ['ap'], 'https://epaper.visalaandhra.com'], ['Telugu Prabha', ['ap', 'ts'], 'https://epaper.teluguprabha.net', 'https://www.teluguprabha.net'],
      ['Namasthe Telangana', ['ts'], 'https://epaper.ntnews.com'], ['Mana Telangana', ['ts'], 'https://epaper.manatelangana.news'], ['V6 Velugu', ['ts'], 'https://epaper.v6velugu.com'],
      ['Disha', ['ts'], 'https://epaper.dishadaily.com'], ['Nava Telangana', ['ts'], 'https://epaper.navatelangana.com', 'https://navatelangana.com'],
      ['Aadab Hyderabad', ['ts', 'ap'], 'https://epaper.aadabhyderabad.in', 'https://aadabhyderabad.in'],
      ['Dainik Bhaskar', ['hi'], 'https://www.bhaskar.com/epaper'], ['Dainik Jagran', ['hi'], 'https://epaper.jagran.com'], ['Amar Ujala', ['hi'], 'https://epaper.amarujala.com'],
      ['Hindustan', ['hi'], 'https://epaper.livehindustan.com'], ['Navbharat Times', ['hi'], 'https://epaper.navbharattimes.com'], ['Rajasthan Patrika', ['hi'], 'https://www.epatrika.com'],
      ['Prabhat Khabar', ['hi'], 'https://epaper.prabhatkhabar.com'], ['Haribhoomi', ['hi'], 'https://epaper.haribhoomi.com'],
      ['The Hindu', ['en'], 'https://epaper.thehindu.com'], ['The Times of India', ['en'], null], ['Deccan Chronicle', ['en'], null], ['The Hans India', ['en'], 'https://epaper.thehansindia.com'],
      ['Telangana Today', ['en'], 'https://epaper.telanganatoday.com'], ['The Indian Express', ['en'], 'https://indianexpress.com/express-plus/today-newsstand/'],
      ['Hindustan Times', ['en'], 'https://epaper.hindustantimes.com'], ['The New Indian Express', ['en'], 'https://epaper.newindianexpress.com'],
    ]
    for (const [i, [name, sections, epaper_url, url]] of papers.entries()) {
      if (url) {
        await db.insertIfNew('live_links', { kind: 'newspaper', name }, {
          kind: 'newspaper', group: 'Telugu newspapers', language: 'te', name, description: '', url, stream_url: null, feed_url: null, logo_media_id: null, is_active: true, sort_order: 20 + i,
        })
      }
      await db.updateMany('live_links', { kind: 'newspaper', name, sections: { $exists: false } }, { $set: { sections, epaper_url, sort_order: i + 1 } })
    }
  }],
  ['2026-12-16-paper-access', async () => {
    // What each e-paper site asked for on 16 Dec 2026. The team can change it in the admin panel.
    await db.updateMany('live_links', { kind: 'newspaper', name: { $in: ['Dainik Bhaskar', 'Rajasthan Patrika'] } }, { $set: { access: 'login' } })
    await db.updateMany('live_links', { kind: 'newspaper', name: { $in: ['Dainik Jagran', 'The Indian Express', 'The New Indian Express'] } }, { $set: { access: 'subscription' } })
  }],
  ['2026-12-16-short-films', async () => {
    // One more YouTube tile for each language (the client's request of 16 Dec 2026).
    const search = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%20/g, '+')}`
    await db.insertIfNew('youtube_shortcuts', { title: 'Short films', language: 'te' },
      { title: 'Short films', title_te: 'షార్ట్ ఫిల్మ్‌లు', title_hi: '', url: search('Latest Telugu short films'), language: 'te', sort_order: 7, is_active: true })
    await db.insertIfNew('youtube_shortcuts', { title: 'Short films', language: 'hi' },
      { title: 'Short films', title_te: '', title_hi: 'शॉर्ट फ़िल्में', url: search('Latest Hindi short films'), language: 'hi', sort_order: 7, is_active: true })
  }],
  ['2026-12-07-old-designations', async () => {
    // Members with a title the client removed get the nearest new one, so their profile and Edit profile agree.
    const moves = { fan_area_president: 'hard_core_verified_fan', fan_club_president: 'hard_core_verified_fan', fan_club_leader: 'hard_core_verified_fan',
      director: 'actor', youtuber: 'influencer' }
    for (const [from, to] of Object.entries(moves)) {
      const [old, next] = [await db.one('designations', { key: from }), await db.one('designations', { key: to })]
      if (old && next) await db.updateMany('user_profiles', { designation_id: old.id }, { $set: { designation_id: next.id } })
    }
  }],
  ['2026-12-07-youtube-languages', async () => {
    // The client's notes: YouTube links follow the member's language. The six tiles so far are Telugu; Hindi gets its own.
    await db.updateMany('youtube_shortcuts', { language: { $exists: false } }, { $set: { language: 'te', title_hi: '' } })
    const search = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%20/g, '+')}`
    const hindi = [
      ['Trailers & teasers', 'ट्रेलर और टीज़र', 'Latest Hindi movie trailers'],
      ['Star interviews', 'स्टार इंटरव्यू', 'Bollywood star interviews'],
      ['Behind the scenes', 'बिहाइंड द सीन्स', 'Hindi movie making behind the scenes'],
      ['Movie songs', 'फ़िल्मी गाने', 'Latest Hindi movie songs'],
      ['Movie reviews', 'फ़िल्म रिव्यू', 'Latest Hindi movie reviews'],
      ['Dubbed movies', 'डब फ़िल्में', 'South Indian movies Hindi dubbed full'],
    ]
    for (const [i, [title, title_hi, q]] of hindi.entries()) {
      await db.insertIfNew('youtube_shortcuts', { title, language: 'hi' }, { title, title_te: '', title_hi, url: search(q), language: 'hi', sort_order: i + 1, is_active: true })
    }
  }],
  ['2026-12-07-post-language', async () => {
    // Home shows posts in the member's language first, so older posts get their language too.
    const { languageOf } = await import('../modules/social.js')
    for (const post of await db.find('posts', { language: { $exists: false } }, { projection: { id: 1, body: 1 } })) {
      await db.update('posts', { id: post.id }, { $set: { language: languageOf(post.body ?? '') } })
    }
  }],
  ['2026-12-07-client-ui-notes', async () => {
    // The client's UI notes: English first, the 12 main club groups in their order, and designations by plan.
    for (const [code, sort_order] of [['en', 1], ['te', 2], ['hi', 3]]) await db.updateMany('languages', { code }, { $set: { sort_order } })
    for (const [i, [key, name, name_te, name_hi, profession, tagline]] of CLUB_CATEGORIES.entries()) {
      const set = { sort_order: i + 1, updated_at: new Date() }
      if (!(await db.change('club_categories', { key }, { $set: set }))) {
        await db.insert('club_categories', { key, name, name_te, name_hi, profession, tagline, banner_media_id: null, club_id: null, is_active: true, ...set })
      }
    }
    // New categories get their own club, like the others.
    for (const category of await db.find('club_categories', { club_id: null })) {
      const name = `${category.name} Fans Club`
      const club = await db.one('fan_clubs', { name_key: name.toLowerCase() }) ?? await db.insert('fan_clubs', {
        name, name_key: name.toLowerCase(), description: `The home of every ${category.name.toLowerCase()} fan on ALLU BABA.`, rules: 'Be respectful. Celebrate, don’t attack other fans.',
        category: 'topic', category_id: category.id, celebrity_id: null, movie_id: null, cover_media_id: null, visibility: 'public', status: 'approved',
        is_official: false, review_reason: null, reviewed_by: null, reviewed_at: new Date(), created_by: null,
      })
      await db.update('club_categories', { id: category.id }, { $set: { club_id: club.id } })
    }
    const keys = DESIGNATIONS.map(([key]) => key)
    for (const [i, [key, name, name_te, name_hi, plan]] of DESIGNATIONS.entries()) {
      const set = { name, name_te, name_hi, plan, subscribers_only: Boolean(plan), sort_order: i + 1, is_active: true, updated_at: new Date() }
      if (!(await db.change('designations', { key }, { $set: set }))) await db.insert('designations', { key, ...set })
    }
    // Older titles (such as Fan Area President) stay on the members who have them, but can't be chosen any more.
    await db.updateMany('designations', { key: { $nin: keys } }, { $set: { is_active: false } })
  }],
  ['2026-12-03-movie-videos', async () => {
    // The six kinds of movie videos in the client's sheet, each opening a YouTube search. Older demo tiles are renamed in place.
    const search = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%20/g, '+')}`
    const tiles = [
      ['Trailers & teasers', 'ట్రైలర్‌లు & టీజర్‌లు', 'Latest Telugu movie trailers', 'Latest trailers'],
      ['Star interviews', 'స్టార్ ఇంటర్వ్యూలు', 'Telugu heroes interviews', 'Interviews'],
      ['Behind the scenes', 'మేకింగ్ వీడియోలు', 'Telugu movie making behind the scenes'],
      ['Movie songs', 'సినిమా పాటలు', 'Telugu latest songs', 'New songs'],
      ['Movie reviews', 'సినిమా సమీక్షలు', 'Telugu latest movie reviews', 'Movie reviews'],
      ['Dubbed movies', 'డబ్బింగ్ సినిమాలు', 'Dubbed movies in Telugu full'],
    ]
    for (const [i, [title, title_te, q, old]] of tiles.entries()) {
      const set = { title, title_te, url: search(q), sort_order: i + 1, updated_at: new Date() }
      const renamed = old ? await db.change('youtube_shortcuts', { title: old }, { $set: set }) : null
      if (!renamed) await db.insertIfNew('youtube_shortcuts', { title }, { ...set, is_active: true })
    }
  }],
  ['2026-12-03-ticket-providers', async () => {
    // Databases from before 3 Dec: BookMyShow and District get their links, and PVR and INOX (now one company) make way for PVR INOX.
    const info = {
      BookMyShow: ['https://in.bookmyshow.com', 'https://in.bookmyshow.com/explore/movies-{city}', 'Movie tickets, showtimes and seat selection'],
      District: ['https://www.district.in', 'https://www.district.in/movies/', 'Movie tickets, live showtimes and seat selection'],
    }
    for (const [name, [homepage_url, city_url, description]] of Object.entries(info)) {
      await db.updateMany('ticket_providers', { name, homepage_url: { $exists: false } }, { $set: { homepage_url, city_url, description } })
    }
    await db.updateMany('ticket_providers', { name: { $in: ['PVR', 'INOX'] } }, { $set: { is_active: false } })
  }],
  ['2026-12-03-ticket-providers-pvr', async () => {
    // A database that ran the first version of the update above may have PVR back, turned on.
    await db.updateMany('ticket_providers', { name: { $in: ['PVR', 'INOX'] } }, { $set: { is_active: false } })
  }],
  ['2026-12-03-club-categories', async () => {
    // Each category gets its own club, and existing clubs are sorted into a category.
    for (const category of await db.find('club_categories', { club_id: null })) {
      const name = `${category.name} Fans Club`
      const club = await db.one('fan_clubs', { name_key: name.toLowerCase() }) ?? await db.insert('fan_clubs', {
        name, name_key: name.toLowerCase(), description: `The home of every ${category.name.toLowerCase()} fan on ALLU BABA.`, rules: 'Be respectful. Celebrate, don’t attack other fans.',
        category: 'topic', category_id: category.id, celebrity_id: null, movie_id: null, cover_media_id: null, visibility: 'public', status: 'approved',
        is_official: false, review_reason: null, reviewed_by: null, reviewed_at: new Date(), created_by: null,
      })
      await db.update('club_categories', { id: category.id }, { $set: { club_id: club.id } })
    }
    const byProfession = new Map((await db.find('club_categories', {})).map((c) => [c.profession ?? 'movie_lovers', c.id]))
    for (const club of await db.find('fan_clubs', { category_id: { $exists: false } })) {
      const star = club.celebrity_id && await db.one('celebrities', { id: club.celebrity_id })
      await db.update('fan_clubs', { id: club.id }, { $set: { category_id: byProfession.get(star?.profession) ?? byProfession.get('movie_lovers') ?? null } })
    }
  }],
  ['2026-12-19-movies-cricket', moviesAndCricket],
  ['2026-12-19-cricket-videos', async () => {
    // Cricket highlights by language (the client's testing sheet). Admins add Telugu channels in Platform settings.
    await db.insertIfNew('app_settings', { key: 'cricket_video_channels' }, {
      value: { en: ['UCt2JXOLNxqry7B_4rRZME3Q'], hi: ['UCmqfX0S3x0I3uwLkPdpX03w'], te: [] },
      description: 'YouTube channel ids for cricket highlights in each language (en, hi, te)', is_public: false,
    })
  }],
  ['2026-12-19-video-tiles', async () => {
    // ALLU BABA Videos (the client's testing sheet, 19 Dec 2026): these movie tiles and these cricket tiles, in Telugu and Hindi.
    const search = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q).replace(/%20/g, '+')}`
    const language = { te: 'Telugu', hi: 'Hindi' }
    const movies = [['Trailers', 'ట్రైలర్లు', 'ट्रेलर', 'latest {l} movie trailers'], ['Movie reviews', 'సినిమా రివ్యూలు', 'फ़िल्म रिव्यू', '{l} movie reviews'],
      ['Movie trolls', 'సినిమా ట్రోల్స్', 'फ़िल्म ट्रोल्स', '{l} movie trolls'], ['Behind the scenes', 'బిహైండ్ ది సీన్స్', 'बिहाइंड द सीन्स', '{l} movie making behind the scenes'],
      ['Comedy clips', 'కామెడీ క్లిప్స్', 'कॉमेडी क्लिप्स', '{l} movie comedy scenes'], ['Star interviews', 'స్టార్ ఇంటర్వ్యూలు', 'स्टार इंटरव्यू', '{l} movie star interviews'],
      ['Dubbed movies', 'డబ్బింగ్ సినిమాలు', 'डब फ़िल्में', '{l} dubbed full movies'], ['Short films', 'షార్ట్ ఫిల్మ్‌లు', 'शॉर्ट फ़िल्में', 'latest {l} short films']]
    const cricket = [['Recent match highlights', 'తాజా మ్యాచ్ హైలైట్స్', 'ताज़ा मैच हाइलाइट्स', 'cricket match highlights {l}'],
      ['Cricket podcast', 'క్రికెట్ పాడ్‌కాస్ట్', 'क्रिकेट पॉडकास्ट', 'cricket podcast {l}'], ['Player interviews', 'ఆటగాళ్ల ఇంటర్వ్యూలు', 'खिलाड़ी इंटरव्यू', 'cricketer interview {l}'],
      ['Cricket trolls', 'క్రికెట్ ట్రోల్స్', 'क्रिकेट ट्रोल्स', 'cricket trolls {l}'], ['Best catches', 'బెస్ట్ క్యాచ్‌లు', 'बेस्ट कैच', 'best catches in cricket {l}'],
      ['IPL moments', 'ఐపీఎల్ మూమెంట్స్', 'आईपीएल मोमेंट्स', 'IPL best moments {l}'], ['Recent IPL highlights', 'తాజా ఐపీఎల్ హైలైట్స్', 'ताज़ा आईपीएल हाइलाइट्स', 'IPL highlights {l}']]
    // Tiles the client didn't list (such as Movie songs, Trailers & teasers) are switched off, not deleted.
    const wanted = new Set(movies.map(([title]) => title))
    for (const old of await db.find('youtube_shortcuts', { field: { $ne: 'cricket' } })) {
      if (!wanted.has(old.title)) await db.update('youtube_shortcuts', { id: old.id }, { $set: { is_active: false } })
    }
    for (const [field, list] of [['movies', movies], ['cricket', cricket]]) {
      for (const [l, name] of Object.entries(language)) {
        for (const [i, [title, titleTe, titleHi, q]] of list.entries()) {
          const row = { title, title_te: titleTe, title_hi: titleHi, url: search(q.replace('{l}', name)), language: l, field, is_active: true, sort_order: i + 1 }
          const existing = await db.one('youtube_shortcuts', { title, language: l })
          if (existing) await db.update('youtube_shortcuts', { id: existing.id }, { $set: { field, is_active: true, sort_order: i + 1 } })
          else await db.insert('youtube_shortcuts', row)
        }
      }
    }
  }],
  ['2026-12-19-two-booking-sites', async () => {
    // Book Tickets shows only BookMyShow and District (the client's testing sheet, 19 Dec 2026). The others are switched off.
    await db.updateMany('ticket_providers', { name: { $in: ['TicketNew', 'PVR INOX'] } }, { $set: { is_active: false } })
  }],
  ['2026-12-19-coins', async () => {
    // The client's testing sheet: a 50-coin joining bonus, coins for every post, and coins for joining with a code.
    // Admins can still change all of these in AB coins, Earning rules.
    await db.update('points_rules', { key: 'profile_completed' }, { $set: { description: 'Joining bonus', description_te: 'చేరినందుకు బోనస్', points: 50, is_active: true } })
    await db.update('points_rules', { key: 'post_published', points: 0 }, { $set: { points: 5 } })
    await db.update('points_rules', { key: 'post_published' }, { $set: { is_active: true } })
    await db.update('points_rules', { key: 'referral_joined' }, { $set: { points: 50, is_active: true } })
    await db.update('points_rules', { key: 'referral_rewarded', points: 0 }, { $set: { points: 100 } })
    await db.update('points_rules', { key: 'referral_rewarded' }, { $set: { is_active: true } })
  }],
  ['2026-12-19-achievements', async () => {
    // Achievements move to the database so admins can add new ones (the client's testing sheet). These are the ones the app had.
    for (const a of STARTING_ACHIEVEMENTS) await db.insertIfNew('achievements', { name: a.name }, a)
  }],
  ['2026-12-19-fotd-49', async () => {
    // Fan of the Day costs ₹49 a day (the client's testing sheet). Open full-day slots nobody has booked get the new price.
    const booked = await db.distinct('fan_of_day_bookings', 'slot_id', { status: { $in: ['held', 'confirmed', 'completed'] } })
    await db.updateMany('fan_of_day_slots', { label: 'Full day', starts_at: { $gt: new Date() }, id: { $nin: booked } }, { $set: { price: 4900 } })
  }],
  ['2026-12-19-film-jobs', async () => {
    // Film jobs as the client's testing sheet describes them: the new categories only, a Job ID on every job,
    // and fans apply inside the app. The membership switch for job contacts now decides who may apply.
    await db.updateMany('job_categories', { name: { $nin: JOB_CATEGORIES.map(([name]) => name) } }, { $set: { is_active: false } })
    const jobs = await db.find('jobs', { job_no: { $exists: false } }, { sort: { created_at: 1 } })
    const counter = await db.col('locks').findOneAndUpdate({ _id: 'job_no' }, { $inc: { n: jobs.length } }, { upsert: true, returnDocument: 'after' })
    let no = 1000 + counter.n - jobs.length
    for (const job of jobs) {
      await db.update('jobs', { id: job.id }, {
        $set: { job_no: ++no, movie: job.title, agent: job.organisation, amount: job.compensation || '', work_date: job.deadline, pickup_point: '', pickup_time: null, drop_time: null, voice_media_id: null },
      })
    }
    await db.update('app_settings', { key: 'job_contact_requires_subscription' }, { $set: { description: 'Only members with a plan can apply for film jobs' } })
  }],
]

export async function setup() {
  await connect()
  for (const name of COLLECTIONS) await db.col(name).createIndex({ id: 1 }, { unique: true, partialFilterExpression: has('id') })
  for (const [name, keys, options = {}] of INDEXES) await db.col(name).createIndex(keys, options)
  for (const [name, keyFields, rows] of REFERENCE) {
    for (const row of rows) await db.insertIfNew(name, Object.fromEntries(keyFields.map((k) => [k, row[k]])), row)
  }
  for (const [key, name, filter, update] of UPDATES) {
    if (await db.exists('migrations', { key })) continue
    await db.updateMany(name, filter, update)
    await db.insert('migrations', { key })
  }
  for (const [key, run] of ONCE) {
    if (await db.exists('migrations', { key })) continue
    await run()
    await db.insert('migrations', { key })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await setup()
  console.log('database ready')
  await close()
}
