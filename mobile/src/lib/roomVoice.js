// The voice connection of a fan meeting room, the same for the app and the website (which imports this file too).
// LiveKit's own objects are passed in, because the app loads them through its native package.

/**
 * Connects to a room with the pass from POST /rooms/:id/enter. onChange gets
 * { status, canSpeak, micOn, speaking: [user ids], muted: [user ids] } after every change.
 * status: connecting, connected, reconnecting or failed.
 */
export function connectVoice({ Room, RoomEvent }, pass, onChange, { onTrack, onTrackGone } = {}) {
  const room = new Room();
  let status = 'connecting';
  let closed = false;
  const report = () => {
    if (closed) return;
    const me = room.localParticipant;
    onChange({
      status,
      canSpeak: status === 'connected' && Boolean(me.permissions?.canPublish),
      micOn: Boolean(me.isMicrophoneEnabled),
      speaking: room.activeSpeakers.map(p => p.identity),
      muted: [...room.remoteParticipants.values()].filter(p => p.permissions?.canPublish && !p.isMicrophoneEnabled).map(p => p.identity),
    });
  };
  const becomes = next => () => {
    status = next;
    report();
  };
  room
    .on(RoomEvent.Reconnecting, becomes('reconnecting'))
    .on(RoomEvent.Reconnected, becomes('connected'))
    .on(RoomEvent.Disconnected, becomes('failed'));
  for (const event of ['ActiveSpeakersChanged', 'ParticipantConnected', 'ParticipantDisconnected', 'ParticipantPermissionsChanged', 'TrackMuted', 'TrackUnmuted',
    'TrackPublished', 'TrackUnpublished', 'LocalTrackPublished', 'LocalTrackUnpublished']) room.on(RoomEvent[event], report);
  if (onTrack) room.on(RoomEvent.TrackSubscribed, onTrack);
  if (onTrackGone) room.on(RoomEvent.TrackUnsubscribed, onTrackGone);

  const ready = room.connect(pass.url, pass.token).then(becomes('connected'), becomes('failed'));
  return {
    ready,
    /**
     * Turns your own microphone on or off. Throws when the phone or browser doesn't allow it. The connection can drop
     * while the phone asks for permission, so this waits until it is back and tries again before giving up.
     */
    setMic: async on => {
      for (let tries = 1; ; tries += 1) {
        for (let waited = 0; status !== 'connected' && status !== 'failed' && waited < 10000; waited += 250) await wait(250);
        try {
          await room.localParticipant.setMicrophoneEnabled(on);
          report();
          return;
        } catch (error) {
          if (micRefused(error) || tries === 3 || closed) throw error;
          await wait(1500);
        }
      }
    },
    startAudio: () => room.startAudio?.(),
    close: () => {
      closed = true;
      return room.disconnect().catch(() => {});
    },
  };
}

const wait = ms => new Promise(done => setTimeout(done, ms));
/** True when the microphone itself was refused, and not just the connection. */
export const micRefused = error => error?.name === 'NotAllowedError' || error?.name === 'SecurityError';

export const NO_VOICE = { status: 'connecting', canSpeak: false, micOn: false, speaking: [], muted: [] };
