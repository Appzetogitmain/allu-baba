import React, { useEffect, useRef, useState } from 'react';
import { NativeModules, StyleSheet, View } from 'react-native';
import Video from 'react-native-video';
import { useApp } from '../context/AppContext';
import { Alert } from '../lib/alert';
import { askForMicrophone } from '../lib/voice';
import { colors } from '../theme';
import { IconButton, Row, Txt } from './ui';

// Voice notes for film jobs (the client's testing sheet, 19 Dec 2026). The native VoiceNote module records them.

const clock = seconds => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Plays a voice note from a link or a file on the phone. */
export function VoicePlayer({ url, duration }) {
  const { t } = useApp();
  const [playing, setPlaying] = useState(false);
  const [round, setRound] = useState(0); // a new player after each play-through, so it starts again from the beginning
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(duration ?? 0);
  return (
    <Row style={s.player}>
      <IconButton
        icon={playing ? 'pause' : 'play'}
        label={playing ? t('voice.pause') : t('voice.play')}
        filled
        onPress={() => setPlaying(p => !p)}
      />
      <View style={s.track}>
        <View style={[s.done, { width: `${length ? Math.min(100, (at / length) * 100) : 0}%` }]} />
      </View>
      <Txt kind="small" color={colors.muted}>
        {clock(playing || at ? at : length)}
      </Txt>
      {(playing || round > 0) && (
        <Video
          key={round}
          source={{ uri: url }}
          paused={!playing}
          audioOnly
          playInBackground={false}
          progressUpdateInterval={250}
          onLoad={e => e?.duration && setLength(e.duration)}
          onProgress={e => setAt(e.currentTime)}
          onEnd={() => {
            setPlaying(false);
            setAt(0);
            setRound(r => r + 1);
          }}
          onError={() => setPlaying(false)}
          style={s.hidden}
        />
      )}
    </Row>
  );
}

/**
 * Records a voice note of up to two minutes. value is null, a new recording { uri, duration },
 * or a saved one { media_id, url }. onChange gets the new value, or null when it is removed.
 */
export function VoiceRecorder({ value, onChange }) {
  const { t } = useApp();
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const stopRef = useRef(null);
  useEffect(() => () => NativeModules.VoiceNote?.cancel(), []);
  useEffect(() => {
    if (!recording) return undefined;
    const started = Date.now();
    const timer = setInterval(() => {
      const now = (Date.now() - started) / 1000;
      setSeconds(now);
      if (now >= 120) stopRef.current?.();
    }, 250);
    return () => clearInterval(timer);
  }, [recording]);

  const start = async () => {
    if (!(await askForMicrophone())) {
      Alert.alert(t('voice.mic'), t('voice.micHint'));
      return;
    }
    try {
      await NativeModules.VoiceNote.start();
      setSeconds(0);
      setRecording(true);
    } catch {
      Alert.alert(t('voice.failed'));
    }
  };
  const stop = async () => {
    setRecording(false);
    try {
      const note = await NativeModules.VoiceNote.stop();
      if (note.duration < 1) Alert.alert(t('voice.short'));
      else onChange({ uri: note.uri, duration: note.duration });
    } catch {
      Alert.alert(t('voice.short'));
    }
  };
  stopRef.current = stop;

  if (recording) {
    return (
      <Row style={s.recorder}>
        <View style={s.dot} />
        <Txt style={s.flex}>{t('voice.recording', { time: clock(seconds) })}</Txt>
        <IconButton icon="square" label={t('voice.stop')} filled onPress={stop} />
      </Row>
    );
  }
  if (value) {
    return (
      <Row style={s.recorder}>
        <View style={s.flex}>
          <VoicePlayer url={value.uri ?? value.url} duration={value.duration} />
        </View>
        <IconButton icon="trash-2" label={t('voice.remove')} onPress={() => onChange(null)} />
      </Row>
    );
  }
  return (
    <Row style={s.recorder}>
      <IconButton icon="mic" label={t('voice.record')} filled onPress={start} />
      <View style={s.flex}>
        <Txt>{t('voice.record')}</Txt>
        <Txt kind="small" color={colors.muted}>
          {t('voice.limit')}
        </Txt>
      </View>
    </Row>
  );
}

const s = StyleSheet.create({
  player: { gap: 10, alignItems: 'center' },
  recorder: {
    gap: 12,
    alignItems: 'center',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.line, overflow: 'hidden' },
  done: { height: 4, backgroundColor: colors.accent },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.bad, marginLeft: 6 },
  flex: { flex: 1 },
  hidden: { width: 0, height: 0 },
});
