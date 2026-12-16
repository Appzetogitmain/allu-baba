import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { connectVoice } from './roomVoice';

// The app's side of fan meeting rooms. LiveKit is only loaded when someone opens a room, so the app starts as fast as before.

let kit;
function livekit() {
  if (!kit) {
    const native = require('@livekit/react-native');
    native.registerGlobals();
    const { Room, RoomEvent } = require('livekit-client');
    kit = { Room, RoomEvent, AudioSession: native.AudioSession };
  }
  return kit;
}

/** Joins the voices of a room. See connectVoice. */
export function joinVoice(pass, onChange) {
  const lib = livekit();
  lib.AudioSession.startAudioSession().catch(() => {});
  const voice = connectVoice(lib, pass, onChange);
  return {
    ...voice,
    close: async () => {
      await voice.close();
      await lib.AudioSession.stopAudioSession().catch(() => {});
    },
  };
}

/** Asks for the microphone the first time. Returns whether it may be used. */
export async function askForMicrophone() {
  if (Platform.OS !== 'android') return true; // iOS asks by itself when the microphone is turned on
  return (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === PermissionsAndroid.RESULTS.GRANTED;
}

/** Keeps the meeting going with the phone locked (Android). speaking also keeps the microphone available. */
export const keepMeetingOpen = (title, text, speaking) => NativeModules.Meeting?.start(title, text, Boolean(speaking));
export const meetingClosed = () => NativeModules.Meeting?.stop();
