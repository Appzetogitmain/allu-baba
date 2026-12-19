import { z } from 'zod'

// Anything that does not explicitly say development or test is treated as production,
// so a server with a missing NODE_ENV can never fall back to mock OTPs or payments.
const env = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test' ? process.env.NODE_ENV : 'production'
const optional = z.string().optional().transform((v) => v || undefined)

const schema = z.object({
  PORT: z.coerce.number().default(4000),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//, 'Use a mongodb:// or mongodb+srv:// connection string'),
  MONGODB_DB: z.string().regex(/^[\w-]{1,60}$/).default('allu_baba'),
  PUBLIC_API_URL: z.url(),
  CORS_ORIGINS: z.string().default(''),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  JWT_SECRET: z.string().min(32),
  HASH_SECRET: z.string().min(32),
  MEDIA_SECRET: z.string().min(32),
  // A public demo for the client: allows the mock sign-in code and test payments while everything else stays in production mode.
  // Anyone can then sign in as any account, so only use it with fictional demo data.
  DEMO_MODE: z.enum(['true', 'false']).default('false'),
  // How sign-in codes are sent: "smsindiahub" (SMS, the client's choice of 19 Dec 2026), "meta" (WhatsApp) or "mock".
  OTP_PROVIDER: z.enum(['smsindiahub', 'meta', 'mock']),
  DEV_OTP_CODE: z.string().regex(/^\d{6}$/).optional(),
  WHATSAPP_PHONE_NUMBER_ID: optional, WHATSAPP_ACCESS_TOKEN: optional, WHATSAPP_OTP_TEMPLATE: optional,
  WHATSAPP_API_VERSION: z.string().default('v23.0'),
  // SMSIndiaHub: the API key, the DLT sender ID (6 letters), the DLT template ID and entity ID (PEID), and the approved
  // template text with {code} where the code goes. It must match the DLT template exactly or operators drop the SMS.
  SMSINDIAHUB_URL: z.url().default('https://cloud.smsindiahub.in/api/mt/SendSMS'),
  SMSINDIAHUB_API_KEY: optional, SMSINDIAHUB_SENDER_ID: optional, SMSINDIAHUB_TEMPLATE_ID: optional, SMSINDIAHUB_ENTITY_ID: optional,
  SMSINDIAHUB_ROUTE: z.string().default('clickhere'),
  SMSINDIAHUB_OTP_TEXT: z.string().default('Your ALLU BABA verification code is {code}. Do not share it with anyone.'),
  PAYMENT_PROVIDER: z.enum(['razorpay', 'mock', 'none']).default('none'),
  PAYMENT_RETURN_URL: z.url().optional(),
  RAZORPAY_KEY_ID: optional, RAZORPAY_KEY_SECRET: optional, RAZORPAY_WEBHOOK_SECRET: optional,
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  STORAGE_DIR: z.string().default('./uploads'),
  S3_BUCKET: optional, S3_REGION: optional, S3_ENDPOINT: optional,
  // themoviedb.org: the v3 API key or the v4 read access token. Without it, films are only added by hand.
  TMDB_API_KEY: optional,
  FCM_PROJECT_ID: optional, FCM_CLIENT_EMAIL: optional, FCM_PRIVATE_KEY: optional,
  // livekit.io, the voice in fan meeting rooms: wss://… address, API key and secret. Without them, rooms are off.
  LIVEKIT_URL: z.string().regex(/^wss?:\/\//, 'Use a wss:// address').optional(), LIVEKIT_API_KEY: optional, LIVEKIT_API_SECRET: optional,
  MAX_IMAGE_MB: z.coerce.number().default(8),
  MAX_VIDEO_MB: z.coerce.number().default(50),
})

// An empty line in .env, such as PAYMENT_RETURN_URL=, means the value is not set.
const parsed = schema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')))
if (!parsed.success) {
  // Names and reasons only. Never print values, because they include secrets.
  const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')
  throw new Error(`Invalid configuration. Copy .env.example to .env and check:\n${problems}`)
}
const c = parsed.data

const need = (condition, message) => { if (!condition) throw new Error(`Invalid configuration: ${message}`) }
if (env === 'production') {
  need(c.OTP_PROVIDER !== 'mock' || c.DEMO_MODE === 'true', 'OTP_PROVIDER=mock is only allowed when NODE_ENV is development or test, or DEMO_MODE=true')
  need(c.PAYMENT_PROVIDER !== 'mock' || c.DEMO_MODE === 'true', 'PAYMENT_PROVIDER=mock is only allowed when NODE_ENV is development or test, or DEMO_MODE=true')
  need(c.PUBLIC_API_URL.startsWith('https://'), 'PUBLIC_API_URL must use https in production')
}
if (c.OTP_PROVIDER === 'mock') need(c.DEV_OTP_CODE, 'DEV_OTP_CODE is required with OTP_PROVIDER=mock')
if (c.OTP_PROVIDER === 'smsindiahub') need(c.SMSINDIAHUB_API_KEY && c.SMSINDIAHUB_SENDER_ID && c.SMSINDIAHUB_TEMPLATE_ID, 'SMSINDIAHUB_API_KEY, SMSINDIAHUB_SENDER_ID and SMSINDIAHUB_TEMPLATE_ID are required with OTP_PROVIDER=smsindiahub')
if (c.OTP_PROVIDER === 'smsindiahub') need(c.SMSINDIAHUB_OTP_TEXT.includes('{code}'), 'SMSINDIAHUB_OTP_TEXT must contain {code}')
if (c.OTP_PROVIDER === 'meta') need(c.WHATSAPP_PHONE_NUMBER_ID && c.WHATSAPP_ACCESS_TOKEN && c.WHATSAPP_OTP_TEMPLATE, 'WHATSAPP_* values are required with OTP_PROVIDER=meta')
if (c.PAYMENT_PROVIDER === 'razorpay') need(c.RAZORPAY_KEY_ID && c.RAZORPAY_KEY_SECRET && c.RAZORPAY_WEBHOOK_SECRET, 'RAZORPAY_* values are required with PAYMENT_PROVIDER=razorpay')
if (c.STORAGE_PROVIDER === 's3') need(c.S3_BUCKET && c.S3_REGION, 'S3_BUCKET and S3_REGION are required with STORAGE_PROVIDER=s3')

export const config = {
  ...c,
  env,
  isProduction: env === 'production',
  isTest: env === 'test',
  demo: c.DEMO_MODE === 'true',
  corsOrigins: c.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
  pushEnabled: Boolean(c.FCM_PROJECT_ID && c.FCM_CLIENT_EMAIL && c.FCM_PRIVATE_KEY),
  roomsEnabled: Boolean(c.LIVEKIT_URL && c.LIVEKIT_API_KEY && c.LIVEKIT_API_SECRET),
  otp: { ttlMinutes: 5, resendSeconds: 60, maxAttempts: 5, perPhoneHour: 5, perPhoneDay: 10, perIpHour: 20 },
  session: { accessMinutes: 15, refreshDays: { android: 60, web: 30, admin: 1 }, graceSeconds: 20 },
  holdMinutes: 20,
}
