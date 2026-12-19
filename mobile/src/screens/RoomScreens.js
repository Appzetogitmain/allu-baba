import { useNavigation, usePreventRemove, useRoute } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GoldCard, Verified } from '../components/brand';
import { FadeIn, Pressy } from '../components/motion';
import { Avatar, Button, Empty, Field, Icon, Loading, Page, Row, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useErrorText, useGet, useMemberOnly } from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';
import { micRefused, NO_VOICE } from '../lib/roomVoice';
import { askForMicrophone, joinVoice, keepMeetingOpen, meetingClosed } from '../lib/voice';
import { colors, glow } from '../theme';

// Fan meeting rooms (the client's request of 16 Dec 2026): a fan club admin opens a voice room, fans come in and listen,
// and whoever has a seat can talk. Others ask for a seat; a seat someone leaves is free for the next fan.
// Matches RoomPages.jsx on the website, so change both together.

const REFRESH = 4000;

/** A live room in a list: the club, the title, the host, and how many are in. */
export function RoomCard({ room }) {
  const { t } = useApp();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  return (
    <Pressy accessibilityRole="button" accessibilityLabel={`${room.title}, ${room.club.name}`} onPress={() => memberOnly(() => navigation.navigate('Room', { id: room.id }))} scaleTo={0.98}>
      <GoldCard style={s.card}>
        <View style={s.cardRing}>
          <Avatar person={{ display_name: room.club.name, avatar_url: room.club.photo_url }} size={52} />
        </View>
        <View style={s.flex}>
          <Row style={s.cardTop}>
            <View style={s.live}>
              <View style={s.liveDot} />
              <Txt style={s.liveText} color="#fff">
                {t('discover.live')}
              </Txt>
            </View>
            <Txt kind="small" color={colors.muted} numberOfLines={1} style={s.flex}>
              {room.club.name}
            </Txt>
          </Row>
          <Txt kind="label" color={colors.cream} numberOfLines={1}>
            {room.title}
          </Txt>
          <Txt kind="small" color={colors.muted} numberOfLines={1}>
            {t('room.inside', { n: room.people, host: room.host?.display_name ?? '' })}
          </Txt>
        </View>
        <View style={s.cardGo}>
          <Icon name="headphones" size={20} color={colors.onAccent} />
        </View>
      </GoldCard>
    </Pressy>
  );
}

/** On a club's page: its live room, or the button to start one for the club's admins. */
export function ClubRoom({ club }) {
  const { t, settings } = useApp();
  const navigation = useNavigation();
  const { membership } = club;
  const isMember = membership?.status === 'active';
  const canStart = isMember && membership.role === 'admin' && membership.permissions.includes('publish');
  const room = useGet(`/rooms?club_id=${club.id}`, { enabled: Boolean(settings.rooms_enabled), refetchInterval: 30000 }).data?.items?.[0];
  if (!settings.rooms_enabled) return null;
  if (room && isMember) return <RoomCard room={room} />;
  if (!canStart) return null;
  return <Button kind="secondary" icon="mic" title={t('room.start')} onPress={() => navigation.navigate('StartRoom', { club: { id: club.id, name: club.name } })} />;
}

/** Every live room this member can see. */
export function RoomsScreen() {
  const { t } = useApp();
  const result = useGet('/rooms', { refetchInterval: 20000 });
  const items = result.data?.items ?? [];
  return (
    <Page result={result}>
      <Txt color={colors.muted}>{t('room.about')}</Txt>
      {items.map((room, i) => (
        <FadeIn key={room.id} index={i}>
          <RoomCard room={room} />
        </FadeIn>
      ))}
      {items.length === 0 && <Empty text={t('room.none')} />}
    </Page>
  );
}

export function StartRoomScreen() {
  const { t } = useApp();
  const navigation = useNavigation();
  const { club } = useRoute().params;
  const [title, setTitle] = useState('');
  // One seat: only the host and one fan talk at a time; others raise a hand (the client's testing sheet, 19 Dec 2026).
  const start = useAction(() => api.post(`/fan-clubs/${club.id}/rooms`, { title: title.trim(), seats: 1 }), {
    refresh: ['/rooms'],
    onSuccess: room => navigation.replace('Room', { id: room.id }),
  });
  return (
    <Page>
      <Txt color={colors.muted}>{t('room.startHint', { club: club.name })}</Txt>
      <Field label={t('room.topic')} placeholder={t('room.topicHint')} value={title} onChangeText={setTitle} maxLength={80} />
      <Txt kind="small" color={colors.muted}>
        {t('room.seatsHint')}
      </Txt>
      <Button icon="mic" title={t('room.startNow')} busy={start.isPending} disabled={title.trim().length < 3} onPress={() => start.mutate()} />
    </Page>
  );
}

/** Enters the room, keeps it up to date, and carries the voices. over: ended, removed or an error, once it is finished. */
function useMeeting(id) {
  const [room, setRoom] = useState(null);
  const [voice, setVoice] = useState(NO_VOICE);
  const [over, setOver] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const line = useRef(null);
  const canSpeak = useRef(undefined);

  const finish = useCallback(reason => {
    line.current?.close();
    line.current = null;
    meetingClosed();
    setOver(current => current ?? reason);
  }, []);
  // A failed update is tried again a few seconds later, unless the server says that the meeting is over for us.
  const failed = useCallback(
    error => {
      if (error?.code === 'ROOM_ENDED' || error?.code === 'REMOVED_FROM_ROOM' || error?.code === 'CLUB_MEMBERS_ONLY') finish(error);
    },
    [finish],
  );

  useEffect(() => {
    let gone = false;
    let timer;
    const update = async () => {
      try {
        const next = await api.post(`/rooms/${id}/update`, canSpeak.current === undefined ? {} : { can_speak: canSpeak.current });
        if (!gone) setRoom(next);
      } catch (error) {
        if (!gone) failed(error);
      }
      if (!gone) timer = setTimeout(update, REFRESH);
    };
    (async () => {
      try {
        const { voice: pass, ...state } = await api.post(`/rooms/${id}/enter`, {});
        if (gone) return;
        setRoom(state);
        line.current = joinVoice(pass, next => {
          canSpeak.current = next.status === 'connected' ? next.canSpeak : undefined;
          setVoice(next);
        });
        timer = setTimeout(update, REFRESH);
      } catch (error) {
        if (!gone) finish(error);
      }
    })();
    return () => {
      gone = true;
      clearTimeout(timer);
      line.current?.close();
      line.current = null;
      canSpeak.current = undefined;
    };
  }, [id, attempt, failed, finish]);

  // Leaving the screen frees the seat straight away.
  useEffect(
    () => () => {
      meetingClosed();
      api.post(`/rooms/${id}/leave`, {}).catch(() => {});
    },
    [id],
  );

  return {
    room,
    voice,
    over,
    setRoom,
    finish,
    failed,
    setMic: on => line.current?.setMic(on),
    reconnect: () => {
      setOver(null);
      setVoice(NO_VOICE);
      setAttempt(n => n + 1);
    },
  };
}

/** One seat: the person sitting there, glowing while they talk, or an empty chair to ask for. */
function Seat({ person, n, speaking, muted, isMe, onPress, label }) {
  const { t } = useApp();
  return (
    <Pressy accessibilityRole="button" accessibilityLabel={label} onPress={onPress} scaleTo={0.94} style={s.seat}>
      <View style={[s.seatRing, person && s.seatTaken, speaking && s.seatSpeaking]}>
        {person ? <Avatar person={person} size={60} /> : <Icon name="armchair" size={28} color={colors.accent} />}
        {person && muted ? (
          <View style={s.seatMuted}>
            <Icon name="mic-off" size={12} color="#fff" />
          </View>
        ) : null}
      </View>
      <Txt style={s.seatName} color={person ? colors.cream : colors.muted} numberOfLines={1}>
        {person ? (isMe ? t('room.you') : person.display_name) : t('room.seatN', { n: n + 1 })}
      </Txt>
    </Pressy>
  );
}

export function RoomScreen() {
  const { t, user } = useApp();
  const errorText = useErrorText();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { id } = useRoute().params;
  const { room, voice, over, setRoom, finish, failed, setMic, reconnect } = useMeeting(id);
  const [micBusy, setMicBusy] = useState(false);
  const mine = room?.me;
  const seated = mine?.is_host || mine?.seat !== null;
  const title = room?.title;

  useEffect(() => {
    if (title) navigation.setOptions({ title });
  }, [navigation, title]);

  // The notification that keeps the meeting going with the phone locked. With a live microphone it needs Android's microphone type.
  const club = room?.club.name;
  useEffect(() => {
    if (title && !over) keepMeetingOpen(title, t('room.keepOpen', { club }), voice.micOn);
  }, [title, club, over, voice.micOn, t]);

  // Every button sends its change and shows the room as the server returns it.
  const act = useAction(run => run(), {
    onSuccess: next => next && setRoom(next),
    refresh: ['/rooms'],
    quiet: true,
  });
  const send = run =>
    act.mutate(run, {
      onError: error => {
        failed(error);
        Alert.alert(errorText(error));
      },
    });

  const toggleMic = async () => {
    setMicBusy(true);
    try {
      if (!voice.micOn && !(await askForMicrophone())) Alert.alert(t('room.micBlocked'));
      else await setMic(!voice.micOn);
    } catch (error) {
      if (__DEV__) console.warn('microphone', error?.name, error?.message);
      Alert.alert(t(micRefused(error) ? 'room.micBlocked' : 'room.micFailed'));
    }
    setMicBusy(false);
  };

  // Where to go once the meeting has ended, because leaving before that asks again.
  const exit = useRef(null);
  const endForAll = leave =>
    Alert.alert(t('room.endTitle'), t('room.endHint'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('room.end'),
        style: 'destructive',
        onPress: () =>
          send(async () => {
            await api.post(`/rooms/${id}/end`, {});
            exit.current = leave;
            finish({ code: 'ROOM_ENDED' });
            return null;
          }),
      },
    ]);
  // The host's way out ends the meeting, so going back asks first.
  usePreventRemove(Boolean(mine?.is_host) && !over, ({ data }) => endForAll(() => navigation.dispatch(data.action)));
  useEffect(() => {
    if (over) exit.current?.();
  }, [over]);

  const clubId = over?.code === 'CLUB_MEMBERS_ONLY' ? over.details?.club_id : null;
  const join = useAction(() => api.put(`/fan-clubs/${clubId}/membership`), {
    refresh: ['/fan-clubs'],
    // A private club's admins have to say yes first.
    onSuccess: ({ status }) => (status === 'active' ? reconnect() : navigation.replace('Club', { id: clubId })),
  });
  if (over) {
    const removed = over.code === 'REMOVED_FROM_ROOM';
    return (
      <Empty text={over.code === 'ROOM_ENDED' ? t('room.ended') : errorText(over)}>
        {clubId ? <Button icon="user-plus" title={t('room.join')} busy={join.isPending} onPress={() => join.mutate()} /> : null}
        {removed ? null : <Button kind="secondary" title={t('room.more')} onPress={() => navigation.replace('Rooms')} />}
      </Empty>
    );
  }
  if (!room) return <Loading />;

  const ask = () => send(() => api.put(`/rooms/${id}/seat-request`, {}));
  const decide = (person, action) => send(() => api.post(`/rooms/${id}/people/${person.id}`, { action }));
  const openPerson = person => navigation.navigate('Profile', { id: person.id });
  const pressSeat = person => {
    if (!person) {
      if (seated) return;
      if (mine.asked) Alert.alert(t('room.asked'), t('room.askedHint'));
      else ask();
    } else if (mine.can_manage && person.id !== user.id) {
      Alert.alert(person.display_name, undefined, [
        { text: t('room.profile'), onPress: () => openPerson(person) },
        { text: t('room.unseat'), onPress: () => decide(person, 'unseat') },
        { text: t('room.remove'), style: 'destructive', onPress: () => decide(person, 'remove') },
        { text: t('common.cancel'), style: 'cancel' },
      ]);
    } else if (person.id !== user.id) openPerson(person);
  };
  const pressListener = person => {
    if (!mine.can_manage || person.id === user.id) return person.id !== user.id && openPerson(person);
    return Alert.alert(person.display_name, undefined, [
      { text: t('room.profile'), onPress: () => openPerson(person) },
      { text: t('room.remove'), style: 'destructive', onPress: () => decide(person, 'remove') },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };
  const isMuted = person => (person.id === user.id ? !voice.micOn : voice.muted.includes(person.id));
  // With one seat the mic passes to the new fan, so it's never "full" (the client's testing sheet, 19 Dec 2026).
  const full = room.seats.length > 1 && room.seats.every(Boolean);

  return (
    <View style={s.page}>
      <ScrollView contentContainerStyle={s.content}>
        <Row style={s.headRow}>
          <View style={s.live}>
            <View style={s.liveDot} />
            <Txt style={s.liveText} color="#fff">
              {t('discover.live')}
            </Txt>
          </View>
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Club', { id: room.club.id })} style={s.flex}>
            <Txt kind="small" color={colors.accent} numberOfLines={1}>
              {room.club.name}
            </Txt>
          </Pressable>
        </Row>

        {voice.status !== 'connected' && (
          <View style={s.status}>
            <Txt kind="small" color={voice.status === 'failed' ? colors.bad : colors.wait} style={s.flex}>
              {t(`room.voice.${voice.status}`)}
            </Txt>
            {voice.status === 'failed' && <Button kind="secondary" icon="refresh-cw" title={t('common.retry')} onPress={reconnect} />}
          </View>
        )}

        {room.host && (
          <Pressable accessibilityRole="button" onPress={() => room.host.id !== user.id && openPerson(room.host)} style={s.host}>
            <View style={[s.hostRing, voice.speaking.includes(room.host.id) && s.seatSpeaking]}>
              <Avatar person={room.host} size={84} />
              {isMuted(room.host) ? (
                <View style={s.seatMuted}>
                  <Icon name="mic-off" size={13} color="#fff" />
                </View>
              ) : null}
            </View>
            <Row style={s.hostName}>
              <Txt kind="label" color={colors.cream} numberOfLines={1}>
                {room.host.id === user.id ? t('room.you') : room.host.display_name}
              </Txt>
              {room.host.verified && <Verified size={16} />}
            </Row>
            <Txt kind="small" color={colors.accent}>
              {t(room.host_here ? 'room.host' : 'room.hostAway')}
            </Txt>
          </Pressable>
        )}

        <View style={s.seats}>
          {room.seats.map((person, n) => (
            <Seat
              key={n}
              n={n}
              person={person}
              isMe={person?.id === user.id}
              speaking={Boolean(person) && voice.speaking.includes(person.id)}
              muted={Boolean(person) && isMuted(person)}
              label={person ? person.display_name : t('room.freeSeat', { n: n + 1 })}
              onPress={() => pressSeat(person)}
            />
          ))}
        </View>

        {room.requests.length > 0 && (
          <GoldCard style={s.requests}>
            <Txt kind="label" color={colors.cream}>
              {t('room.requests', { n: room.requests.length })}
            </Txt>
            {room.requests.map(person => (
              <Row key={person.id} style={s.request}>
                <Avatar person={person} size={38} />
                <Txt color={colors.cream} numberOfLines={1} style={s.flex}>
                  {person.display_name}
                </Txt>
                <Pressy accessibilityRole="button" accessibilityLabel={t('room.decline', { name: person.display_name })} onPress={() => decide(person, 'decline')} style={s.no}>
                  <Icon name="x" size={18} color={colors.ink} />
                </Pressy>
                <Pressy
                  accessibilityRole="button"
                  accessibilityLabel={t('room.accept', { name: person.display_name })}
                  onPress={() => (full ? Alert.alert(t('error.SEATS_FULL')) : decide(person, 'accept'))}
                  style={[s.no, s.yes]}
                >
                  <Icon name="check" size={18} color={colors.onAccent} />
                </Pressy>
              </Row>
            ))}
          </GoldCard>
        )}

        <View style={s.listeners}>
          <Txt kind="label" color={colors.cream}>
            {t('room.listeners', { n: room.listener_count })}
          </Txt>
          <View style={s.listenerGrid}>
            {room.listeners.map(person => (
              <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={person.display_name} onPress={() => pressListener(person)} style={s.listener}>
                <Avatar person={person} size={42} />
                <Txt style={s.seatName} color={colors.muted} numberOfLines={1}>
                  {person.id === user.id ? t('room.you') : person.display_name}
                </Txt>
              </Pressable>
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={[s.bar, { paddingBottom: insets.bottom + 10 }]}>
        {mine.is_host ? (
          <Button kind="danger" icon="x" title={t('room.end')} onPress={() => endForAll(() => navigation.goBack())} style={s.barButton} />
        ) : (
          <Button kind="secondary" icon="log-out" title={t('room.leave')} onPress={() => navigation.goBack()} style={s.barButton} />
        )}
        {seated ? (
          <>
            {!mine.is_host && (
              <Button kind="secondary" icon="armchair" title={t('room.getUp')} busy={act.isPending} onPress={() => send(() => api.del(`/rooms/${id}/seat`))} style={s.barButton} />
            )}
            <Button
              icon={voice.micOn ? 'mic' : 'mic-off'}
              kind={voice.micOn ? 'primary' : 'secondary'}
              title={t(voice.micOn ? 'room.micOn' : 'room.micOff')}
              busy={micBusy}
              disabled={!voice.canSpeak}
              onPress={toggleMic}
              style={s.barButton}
            />
          </>
        ) : mine.asked ? (
          <Button kind="secondary" icon="hand" title={t('room.cancelAsk')} busy={act.isPending} onPress={() => send(() => api.del(`/rooms/${id}/seat-request`))} style={s.barButton} />
        ) : (
          <Button icon="hand" title={t('room.ask')} busy={act.isPending} onPress={ask} style={s.barButton} />
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  cardRing: { padding: 2, borderRadius: 30, borderWidth: 2, borderColor: colors.red },
  cardTop: { gap: 8 },
  cardGo: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  live: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: '#E03131' },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  liveText: { fontSize: 11, lineHeight: 14, fontWeight: '800' },
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: 16, gap: 18 },
  headRow: { gap: 10 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  host: { alignItems: 'center', gap: 4 },
  hostRing: { padding: 3, borderRadius: 48, borderWidth: 3, borderColor: colors.accent, boxShadow: glow.soft },
  hostName: { gap: 5, maxWidth: '80%' },
  seats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  seat: { width: '25%', alignItems: 'center', gap: 5 },
  seatRing: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  seatTaken: { borderStyle: 'solid', borderColor: colors.accent },
  seatSpeaking: { borderColor: colors.good, boxShadow: '0px 0px 14px rgba(76, 208, 125, 0.7)' },
  seatMuted: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#7A2E22',
  },
  seatName: { fontSize: 12, lineHeight: 16, textAlign: 'center', maxWidth: 80 },
  requests: { padding: 12, gap: 10 },
  request: { gap: 10 },
  no: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised },
  yes: { backgroundColor: colors.accent },
  listeners: { gap: 10 },
  listenerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  listener: { width: 58, alignItems: 'center', gap: 3 },
  bar: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.surface },
  barButton: { flex: 1, paddingHorizontal: 6 },
});
