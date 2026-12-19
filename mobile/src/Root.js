import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { loadTheme } from './lib/theme';

// Loads the member's theme first, then the app. Every screen's styles read the colours when their file loads.
export default function Root() {
  const [App, setApp] = useState(null);
  const [page, setPage] = useState('#0B0805');
  useEffect(() => {
    loadTheme().then(mode => {
      setPage(mode === 'light' ? '#F7F2E8' : '#0B0805');
      setApp(() => require('../App').default);
    });
  }, []);
  return App ? <App /> : <View style={[s.fill, { backgroundColor: page }]} />;
}

const s = StyleSheet.create({ fill: { flex: 1 } });
