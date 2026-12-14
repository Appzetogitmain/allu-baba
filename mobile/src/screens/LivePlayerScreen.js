import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import Video from 'react-native-video';
import { Pressy, reduceMotion } from '../components/motion';
import { Avatar, Button, Icon, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { openLink } from '../lib/links';
import { colors } from '../theme';

// Live TV, Live News and radio play here, inside the app (the client's request of 14 Dec 2026), instead of opening
// the channel's website. TV is HLS video in the player's own controls; radio is audio with a big play button and keeps
// playing when the phone is locked or another app is opened. Matches LivePlayerPage on the website.

/** A small red LIVE badge with a pulsing dot. */
function LiveBadge() {
  const { t } = useApp();
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion()) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.3, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View style={s.badge}>
      <Animated.View style={[s.dot, { opacity: pulse }]} />
      <Txt style={s.badgeText} color="#fff">
        {t('discover.live')}
      </Txt>
    </View>
  );
}

export function LivePlayerScreen() {
  const { t } = useApp();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const { item } = useRoute().params;
  const radio = item.kind === 'fm';
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    navigation.setOptions({ title: item.name });
  }, [navigation, item.name]);

  const source = {
    uri: item.stream_url,
    ...(item.stream_type === 'hls' && { type: 'm3u8' }),
    // Radio names show on the lock screen while it plays.
    metadata: { title: item.name, artist: 'ALLU BABA', imageUri: item.logo_url ?? undefined },
  };
  const player = (
    <Video
      key={attempt}
      source={source}
      style={radio ? s.hidden : StyleSheet.absoluteFill}
      controls={!radio}
      audioOnly={radio}
      // TV pauses when the member leaves this screen; radio keeps playing in the background.
      paused={paused || (!radio && !focused)}
      playInBackground={radio}
      playWhenInactive={radio}
      showNotificationControls={radio}
      resizeMode="contain"
      onLoad={() => setLoading(false)}
      onBuffer={({ isBuffering }) => setLoading(isBuffering)}
      onError={() => {
        setLoading(false);
        setFailed(true);
      }}
    />
  );
  const retry = () => {
    setFailed(false);
    setLoading(true);
    setAttempt(n => n + 1);
  };
  const problem = failed && (
    <View style={s.problem}>
      <Txt color={colors.cream} style={s.center}>
        {t('live.playError')}
      </Txt>
      <Button kind="secondary" icon="refresh-cw" title={t('common.retry')} onPress={retry} />
      {item.url ? <Button kind="secondary" icon="external-link" title={t('live.openSite')} onPress={() => openLink(item.url, t('error.link'))} /> : null}
    </View>
  );

  if (radio) {
    return (
      <View style={s.radioPage}>
        {!failed && player}
        <View style={s.radioArt}>
          <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={160} />
        </View>
        <Txt kind="title" color={colors.cream} style={s.center}>
          {item.name}
        </Txt>
        {item.group ? (
          <Txt color={colors.muted} style={s.center}>
            {item.group}
          </Txt>
        ) : null}
        <LiveBadge />
        {failed ? (
          problem
        ) : (
          <Pressy
            accessibilityRole="button"
            accessibilityLabel={t(paused ? 'live.play' : 'live.pause')}
            onPress={() => setPaused(!paused)}
            style={s.playButton}
          >
            {loading && !paused ? (
              <ActivityIndicator color={colors.onAccent} size="large" />
            ) : (
              <Icon name={paused ? 'play' : 'pause'} size={40} color={colors.onAccent} />
            )}
          </Pressy>
        )}
        <Txt kind="small" color={colors.muted} style={s.center}>
          {t('live.radioNote')}
        </Txt>
      </View>
    );
  }

  return (
    <View style={s.page}>
      <View style={[s.screen, { height: Math.round((width * 9) / 16) }]}>
        {!failed && player}
        {loading && !failed && <ActivityIndicator color={colors.accent} size="large" style={s.spinner} />}
        {problem}
      </View>
      <View style={s.info}>
        <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={52} />
        <View style={s.flex}>
          <Txt kind="label" color={colors.cream}>
            {item.name}
          </Txt>
          {item.group ? (
            <Txt kind="small" color={colors.muted}>
              {item.group}
            </Txt>
          ) : null}
        </View>
        <LiveBadge />
      </View>
      <Txt kind="small" color={colors.muted} style={s.note}>
        {t('live.tvNote')}
      </Txt>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  page: { flex: 1, backgroundColor: colors.page },
  screen: { backgroundColor: '#000', justifyContent: 'center' },
  spinner: { position: 'absolute', alignSelf: 'center' },
  problem: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 16, backgroundColor: '#000' },
  info: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  note: { paddingHorizontal: 16 },
  hidden: { width: 0, height: 0 },
  radioPage: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: colors.page },
  radioArt: { padding: 6, borderRadius: 100, borderWidth: 3, borderColor: colors.accent },
  playButton: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent, marginTop: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12, backgroundColor: '#E03131' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#fff' },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '800' },
});
