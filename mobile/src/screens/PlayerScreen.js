import { useRoute } from '@react-navigation/native';
import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { YouTubeFrame } from '../components/YouTubeFrame';
import { Button, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { openLink } from '../lib/links';
import { colors } from '../theme';

// Plays a trailer or highlight inside the app, as the client asked. Videos in posts play in the post instead.
// Some videos can only be played on YouTube, so there is always a button to open it there.
export function PlayerScreen() {
  const { t } = useApp();
  const { id, title } = useRoute().params;
  const { width } = useWindowDimensions();
  const link = `https://www.youtube.com/watch?v=${id}`;
  return (
    <View style={s.page}>
      <YouTubeFrame id={id} style={{ height: Math.round((width * 9) / 16) }} />
      <View style={s.below}>
        {title ? (
          <Txt kind="label" color={colors.cream}>
            {title}
          </Txt>
        ) : null}
        <Button kind="secondary" icon="external-link" title={t('player.openYouTube')} onPress={() => openLink(link, t('error.link'))} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  below: { padding: 16, gap: 12 },
});
