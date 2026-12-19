import { config } from '../config.js'
import { callProvider } from '../lib/util.js'

/**
 * Sends the sign-in code by SMS through SMSIndiaHub (the client's choice, 19 Dec 2026). Indian SMS needs a DLT-approved
 * sender ID and template, so the message text must match the approved template exactly, with {code} where the code goes.
 * The address and every value come from the server's settings, so they can be corrected without a new release.
 */
export async function sendSms(phone, code) {
  const params = new URLSearchParams({
    APIKey: config.SMSINDIAHUB_API_KEY,
    senderid: config.SMSINDIAHUB_SENDER_ID,
    channel: '2', // transactional
    DCS: '0',
    flashsms: '0',
    number: phone.replace('+', ''),
    text: config.SMSINDIAHUB_OTP_TEXT.replace('{code}', code),
    route: config.SMSINDIAHUB_ROUTE,
    DLTTemplateId: config.SMSINDIAHUB_TEMPLATE_ID,
    PEID: config.SMSINDIAHUB_ENTITY_ID,
  })
  const body = await callProvider('SMSIndiaHub', `${config.SMSINDIAHUB_URL}?${params}`, { method: 'GET' })
  // The gateway answers 200 even when it refuses a message, with ErrorCode "000" only on success.
  const reply = typeof body === 'string' ? safeJson(body) : body
  if (reply && reply.ErrorCode !== undefined && String(reply.ErrorCode) !== '000') {
    throw new Error(`SMSIndiaHub refused the message: ${reply.ErrorCode} ${reply.ErrorMessage ?? ''}`.trim())
  }
}

const safeJson = (text) => {
  try { return JSON.parse(text) } catch { return null }
}
