import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import WebView from 'react-native-webview';
import { useApp } from '../context/AppContext';
import { openLink } from '../lib/links';
import { colors } from '../theme';

// YouTube's own player, inside the app. Used by the Video screen and by posts with a YouTube link,
// which play right in the post so the feed carries on above and below (as on the website).

const page = id => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style></head>
<body><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0&modestbranding=1"
allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></body></html>`;

export function YouTubeFrame({ id, style }) {
  const { t } = useApp();
  const [loading, setLoading] = useState(true);
  return (
    <View style={[s.frame, style]}>
      <WebView
        source={{ html: page(id), baseUrl: 'https://allu-baba.vercel.app' }}
        allowsFullscreenVideo
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        javaScriptEnabled
        onLoadEnd={() => setLoading(false)}
        // Links inside the player (such as the YouTube logo) open in YouTube, not here.
        onShouldStartLoadWithRequest={req => {
          const inside = req.url.startsWith('https://www.youtube-nocookie.com/embed/') || req.url.startsWith('about:') || req.url === 'https://allu-baba.vercel.app/';
          if (!inside && req.isTopFrame) openLink(req.url, t('error.link'));
          return inside || !req.isTopFrame;
        }}
        style={s.web}
      />
      {loading && <ActivityIndicator color={colors.accent} style={s.spinner} />}
    </View>
  );
}

const s = StyleSheet.create({
  frame: { backgroundColor: '#000' },
  web: { flex: 1, backgroundColor: '#000' },
  spinner: { position: 'absolute', top: '45%', alignSelf: 'center' },
});
