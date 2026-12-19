import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { applyTheme } from '../theme';

// The light theme (the user asked for one on 19 Dec 2026). Styles read the colours once when their file loads,
// so the theme is set before any screen loads (src/Root.js), and changing it starts the app's screens again.

const KEY = 'allubaba.theme';

/** Reads the saved theme and applies it. Dark, the brand's own, unless the member chose light. */
export async function loadTheme() {
  const mode = await AsyncStorage.getItem(KEY).catch(() => null);
  applyTheme(mode);
  return mode === 'light' ? 'light' : 'dark';
}

/** Saves the theme and starts the app's screens again with it. */
export async function changeTheme(mode) {
  await AsyncStorage.setItem(KEY, mode);
  NativeModules.AppControl?.reload();
}
