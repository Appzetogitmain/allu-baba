import jwt from 'jsonwebtoken'
import { config } from '../config.js'
import { callProvider } from '../lib/util.js'

// The voice in fan meeting rooms runs on LiveKit (livekit.io), which is open source: use its free cloud plan or host it.
// Only this server has the secret. Members get a short pass for one room, which says whether they may speak.

const sign = (video, options = {}) => jwt.sign({ video, ...options.claims }, config.LIVEKIT_API_SECRET, {
  algorithm: 'HS256', issuer: config.LIVEKIT_API_KEY, expiresIn: options.seconds ?? 60, ...(options.subject && { subject: options.subject }),
})

/** A pass to join one room. It is only needed to connect, so it lasts 10 minutes; LiveKit renews it while connected. */
export const roomPass = (roomId, userId, name, canSpeak) => ({
  url: config.LIVEKIT_URL,
  token: sign({ room: roomId, roomJoin: true, canSubscribe: true, canPublish: canSpeak, canPublishData: false, canPublishSources: ['microphone'] },
    { subject: userId, seconds: 600, claims: { name } }),
})

const call = (method, grant, body) => callProvider('LiveKit', `${config.LIVEKIT_URL.replace(/^ws/, 'http').replace(/\/$/, '')}/twirp/livekit.RoomService/${method}`, {
  method: 'POST', headers: { authorization: `Bearer ${sign(grant)}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
})
// Someone who isn't connected (yet) is not a problem: their next pass has the right permission.
const unlessMissing = async (promise) => {
  try { return await promise } catch (e) {
    if (e.providerStatus === 404) return null
    throw e
  }
}

/** Lets someone speak, or turns their microphone off, while they stay connected. */
export const allowSpeaking = (roomId, userId, canSpeak) => unlessMissing(call('UpdateParticipant', { roomAdmin: true, room: roomId }, {
  room: roomId, identity: userId,
  permission: { can_subscribe: true, can_publish: canSpeak, can_publish_data: false, can_publish_sources: ['MICROPHONE'] },
}))
export const disconnect = (roomId, userId) => unlessMissing(call('RemoveParticipant', { roomAdmin: true, room: roomId }, { room: roomId, identity: userId }))
export const closeRoom = (roomId) => unlessMissing(call('DeleteRoom', { roomCreate: true }, { room: roomId }))
/** The ids of everyone connected to the room right now. */
export const connectedIds = async (roomId) =>
  ((await unlessMissing(call('ListParticipants', { roomAdmin: true, room: roomId }, { room: roomId })))?.participants ?? []).map((p) => p.identity)
