import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PagedList from '../components/PagedList';
import { Pressy } from '../components/motion';
import { Avatar, Button, Icon, IconButton, Loading, Problem, Row, TextTabs, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useFormat, useGet, useMemberOnly, usePaged } from '../hooks';
import { Alert } from '../lib/alert';
import { api, query } from '../lib/api';
import { colors } from '../theme';
import { PersonRow } from './FeedScreens';

// Friends and private chat (the client's request of 16 Dec 2026). Matches ChatPages.jsx on the website.

/** Chats with unread messages plus friend requests, for the chat button on Home. */
export function useChatCount() {
  const { ready } = useApp();
  const counts = useGet('/chats/unread', { enabled: ready, refetchInterval: 30000 }).data;
  return ready && counts ? counts.chats + counts.requests : 0;
}

const REFRESH = ['/profiles', '/friends', '/chats'];

/** On someone's profile: add as a friend, answer their request, or write to them. */
export function FriendActions({ profile }) {
  const { t } = useApp();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  const ask = useAction(() => api.put(`/friends/${profile.id}`, {}), { refresh: REFRESH });
  const remove = useAction(() => api.del(`/friends/${profile.id}`), { refresh: REFRESH });
  const decline = useAction(() => api.post(`/friends/requests/${profile.id}`, { accept: false }), { refresh: REFRESH });
  const status = profile.friend_status ?? 'none';
  const confirm = (title, hint) =>
    Alert.alert(t(title), hint && t(hint, { name: profile.display_name }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t(title), style: 'destructive', onPress: () => remove.mutate() },
    ]);
  if (status === 'friends') {
    return (
      <Row style={s.actions}>
        <Button icon="message-circle" title={t('chat.message')} onPress={() => navigation.navigate('Chat', { id: profile.id, name: profile.display_name })} style={s.flex} />
        <Button kind="secondary" icon="user-check" title={t('friend.friends')} busy={remove.isPending} onPress={() => confirm('friend.remove', 'friend.removeHint')} style={s.flex} />
      </Row>
    );
  }
  if (status === 'asking') {
    return (
      <View style={s.asking}>
        <Txt kind="small" color={colors.accent}>
          {t('friend.wants', { name: profile.display_name })}
        </Txt>
        <Row style={s.actions}>
          <Button icon="user-check" title={t('common.accept')} busy={ask.isPending} onPress={() => ask.mutate()} style={s.flex} />
          <Button kind="secondary" title={t('common.decline')} busy={decline.isPending} onPress={() => decline.mutate()} style={s.flex} />
        </Row>
      </View>
    );
  }
  return status === 'asked' ? (
    <Button kind="secondary" icon="check" title={t('friend.asked')} busy={remove.isPending} onPress={() => confirm('friend.cancel')} />
  ) : (
    <Button icon="user-plus" title={t('friend.add')} busy={ask.isPending} onPress={() => memberOnly(() => ask.mutate())} />
  );
}

/** What a chat's last message says in the list. */
const preview = (t, last) => {
  if (!last) return '';
  const text = { photo: last.text || t('chat.photo'), sticker: t('chat.sticker'), deleted: t('chat.deleted') }[last.kind] ?? last.text;
  return last.mine ? t('chat.you', { text }) : text;
};

export function ChatsScreen() {
  const { t } = useApp();
  const { ago } = useFormat();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const [tab, setTab] = useState(useRoute().params?.tab ?? 'chats');
  const counts = useGet('/chats/unread', { refetchInterval: focused ? 15000 : false }).data;
  const answer = useAction(({ id, accept }) => api.post(`/friends/requests/${id}`, { accept }), { refresh: REFRESH });
  const chats = usePaged('/chats', {}, { enabled: tab === 'chats', refetchInterval: focused ? 10000 : false });
  const friends = usePaged('/friends', {}, { enabled: tab === 'friends' });
  const requests = usePaged('/friends/requests', {}, { enabled: tab === 'requests' });
  const openChat = person => navigation.navigate('Chat', { id: person.id, name: person.display_name });
  const tabs = (
    <TextTabs
      options={['chats', 'friends', 'requests'].map(id => ({
        id,
        name: id === 'requests' && counts?.requests ? `${t('friend.requests')} (${counts.requests})` : t({ chats: 'chat.title', friends: 'friend.friends', requests: 'friend.requests' }[id]),
      }))}
      value={tab}
      onChange={setTab}
    />
  );
  return (
    <View style={s.page}>
      {tabs}
      {tab === 'chats' && (
        <PagedList
          result={chats}
          gap={false}
          empty={t('chat.empty')}
          emptyAction={<Button kind="secondary" icon="users-round" title={t('friend.see')} onPress={() => setTab('friends')} />}
          renderItem={({ item }) => (
            <Pressy accessibilityRole="button" onPress={() => openChat(item.person)} scaleTo={0.98} style={s.chat}>
              <Avatar person={item.person} size={50} />
              <View style={s.flex}>
                <Row>
                  <Txt kind="label" color={colors.cream} numberOfLines={1} style={s.flex}>
                    {item.person.display_name}
                  </Txt>
                  <Txt style={s.time} color={item.unread ? colors.accent : colors.muted}>
                    {ago(item.last_at)}
                  </Txt>
                </Row>
                <Row>
                  <Txt kind="small" color={item.unread ? colors.cream : colors.muted} numberOfLines={1} style={[s.flex, item.unread > 0 && s.bold]}>
                    {preview(t, item.last)}
                  </Txt>
                  {item.unread > 0 && (
                    <View style={s.count}>
                      <Txt style={s.countText} color={colors.onAccent}>
                        {item.unread > 99 ? '99+' : item.unread}
                      </Txt>
                    </View>
                  )}
                </Row>
              </View>
            </Pressy>
          )}
        />
      )}
      {tab === 'friends' && (
        <PagedList
          result={friends}
          gap={false}
          empty={t('friend.empty')}
          emptyAction={<Button kind="secondary" icon="map-pin" title={t('nearby.title')} onPress={() => navigation.navigate('Nearby')} />}
          renderItem={({ item }) => (
            <PersonRow person={item}>
              <IconButton icon="message-circle" color={colors.accent} label={t('chat.with', { name: item.display_name })} onPress={() => openChat(item)} />
            </PersonRow>
          )}
        />
      )}
      {tab === 'requests' && (
        <PagedList
          result={requests}
          gap={false}
          empty={t('friend.noRequests')}
          renderItem={({ item }) => (
            <View>
              <PersonRow person={item} />
              <Row style={s.answer}>
                <Button title={t('common.accept')} disabled={answer.isPending} onPress={() => answer.mutate({ id: item.id, accept: true })} />
                <Button kind="secondary" title={t('common.decline')} disabled={answer.isPending} onPress={() => answer.mutate({ id: item.id, accept: false })} />
              </Row>
            </View>
          )}
        />
      )}
    </View>
  );
}

/** One message. A day line shows above the first message of each day. */
function Bubble({ message, day, time, seen, waiting, onPress }) {
  const { t } = useApp();
  const { image, sticker, mine } = message;
  // Very tall photos are shown a little shorter.
  const shape = { aspectRatio: image?.width && image.height ? Math.max(0.6, image.width / image.height) : 1 };
  return (
    <View>
      {day ? (
        <Txt style={s.day} color={colors.muted}>
          {day}
        </Txt>
      ) : null}
      <View style={[s.line, mine && s.lineMine]}>
        <Pressable accessibilityRole="button" accessibilityHint={t('chat.options')} disabled={!onPress} onLongPress={onPress} style={[s.bubble, mine && s.bubbleMine, sticker && s.bubbleSticker, waiting && s.waiting]}>
          {image ? (
            <Image source={{ uri: image.url }} accessibilityLabel={t('chat.photo')} style={[s.image, shape]} />
          ) : null}
          {sticker ? <Image source={{ uri: sticker.url }} accessibilityLabel={sticker.name} style={s.sticker} resizeMode="contain" /> : null}
          {message.deleted ? (
            <Txt kind="small" color={mine ? colors.onAccent : colors.muted} style={s.deleted}>
              {t('chat.deleted')}
            </Txt>
          ) : message.body ? (
            <Txt color={mine ? colors.onAccent : colors.cream}>{message.body}</Txt>
          ) : null}
          <Txt style={s.time} color={mine && !sticker ? colors.onAccent : colors.muted}>
            {waiting ? t('chat.sending') : seen ? `${time} · ${t('chat.seen')}` : time}
          </Txt>
        </Pressable>
      </View>
    </View>
  );
}

export function ChatScreen() {
  const { t, language } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { id, name } = useRoute().params;
  const path = `/chats/with/${id}`;
  const chat = useGet(path, { refetchInterval: focused ? 6000 : false });
  const list = useInfiniteQuery({
    queryKey: ['list', `${path}/messages`],
    queryFn: ({ pageParam }) => api.get(`${path}/messages${query({ before: pageParam })}`),
    initialPageParam: undefined,
    getNextPageParam: last => (last.hasMore ? last.items.at(-1).id : undefined),
    refetchInterval: focused ? 3000 : false,
  });
  const messages = useMemo(() => {
    const seen = new Map();
    for (const page of list.data?.pages ?? []) for (const m of page.items) if (!seen.has(m.id)) seen.set(m.id, m);
    return [...seen.values()];
  }, [list.data]);

  const [text, setText] = useState('');
  const [photo, setPhoto] = useState(null); // { uri } while uploading, then { uri, id }
  const [tray, setTray] = useState(false);
  const stickers = useGet('/stickers', { enabled: tray }).data?.items ?? [];
  const person = chat.data?.person;

  useEffect(() => {
    navigation.setOptions({ title: person?.display_name ?? name ?? t('chat.title') });
  }, [navigation, person, name, t]);

  // Opening the chat, and every new message while it is open, marks it as read.
  const newest = messages.find(m => !m.mine)?.id;
  useEffect(() => {
    if (!focused || !newest) return;
    api
      .post(`${path}/read`, {})
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['get', '/chats/unread'] });
        queryClient.invalidateQueries({ queryKey: ['list', '/chats'] });
      })
      .catch(() => {});
  }, [focused, newest, path, queryClient]);

  const send = useAction(({ body, image, sticker }) => api.post(`${path}/messages`, { body, ...(image && { media_id: image.id }), ...(sticker && { sticker_id: sticker.id }) }), {
    onSuccess: async () => {
      await list.refetch();
      queryClient.invalidateQueries({ queryKey: ['list', '/chats'] });
    },
  });
  const sendText = () => {
    const message = { body: text.trim(), image: photo };
    setText('');
    setPhoto(null);
    setTray(false);
    // A message that could not be sent goes back into the box.
    send.mutate(message, {
      onError: () => {
        setText(message.body);
        setPhoto(message.image);
      },
    });
  };
  const upload = useAction(asset => api.upload(asset, 'post'), { onSuccess: media => setPhoto(current => current && { ...current, id: media.id }) });
  async function choosePhoto() {
    const result = await launchImageLibrary({ mediaType: 'photo', maxWidth: 1600, maxHeight: 1600, quality: 0.85 });
    if (result.didCancel) return;
    if (result.errorCode) return Alert.alert(t('error.photos'));
    const asset = result.assets?.[0];
    if (!asset) return;
    setTray(false);
    setPhoto({ uri: asset.uri });
    upload.mutate(asset, { onError: () => setPhoto(null) });
  }
  const remove = useAction(messageId => api.del(`/chats/messages/${messageId}`), { refresh: ['/chats'] });
  const options = message =>
    message.mine
      ? Alert.alert(t('chat.delete'), t('chat.deleteHint'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('chat.delete'), style: 'destructive', onPress: () => remove.mutate(message.id) },
        ])
      : Alert.alert(t('report.title'), t('chat.reportHint'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('report.title'), style: 'destructive', onPress: () => navigation.navigate('Report', { type: 'message', id: message.id }) },
        ]);

  const clock = useMemo(() => new Intl.DateTimeFormat({ te: 'te-IN', hi: 'hi-IN' }[language] ?? 'en-IN', { hour: 'numeric', minute: '2-digit' }), [language]);
  if (chat.isPending || list.isPending) return <Loading />;
  if (chat.error || (list.error && !list.data)) return <Problem error={chat.error ?? list.error} onRetry={() => (chat.error ? chat.refetch() : list.refetch())} />;

  const waiting = send.isPending ? send.variables : null;
  const readUntil = chat.data.read_until ? new Date(chat.data.read_until) : null;
  const lastMine = messages.find(m => m.mine);
  const canSend = (text.trim() || photo?.id) && !upload.isPending && !send.isPending;
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={insets.top + 56} style={s.page}>
      <FlatList
        inverted
        data={messages}
        keyExtractor={m => m.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.messages}
        onEndReachedThreshold={0.5}
        onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()}
        ListFooterComponent={
          <View style={s.top}>
            {list.isFetchingNextPage ? <ActivityIndicator color={colors.accent} /> : null}
            {!list.hasNextPage && (
              <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Profile', { id })} style={s.topPerson}>
                <Avatar person={person} size={72} />
                <Txt kind="label" color={colors.cream}>
                  {person.display_name}
                </Txt>
                <Txt kind="small" color={colors.muted} style={s.center}>
                  {t(messages.length ? 'chat.start' : 'chat.sayHello', { name: person.display_name })}
                </Txt>
              </Pressable>
            )}
          </View>
        }
        ListHeaderComponent={
          waiting ? (
            <Bubble waiting message={{ mine: true, body: waiting.body, image: waiting.image && { url: waiting.image.uri }, sticker: waiting.sticker }} />
          ) : null
        }
        renderItem={({ item, index }) => {
          const day = date(item.created_at);
          const older = messages[index + 1];
          return (
            <Bubble
              message={item}
              day={!older || date(older.created_at) !== day ? day : null}
              time={clock.format(new Date(item.created_at))}
              seen={item.id === lastMine?.id && readUntil !== null && readUntil >= new Date(item.created_at)}
              onPress={item.deleted ? null : () => options(item)}
            />
          );
        }}
      />
      {chat.data.can_write ? (
        <View style={[s.composer, { paddingBottom: insets.bottom + 8 }]}>
          {photo && (
            <Row>
              <Image source={{ uri: photo.uri }} style={s.thumb} />
              <Txt kind="small" color={colors.muted} style={s.flex}>
                {photo.id ? '' : t('post.uploading')}
              </Txt>
              <IconButton icon="x" size={16} label={t('common.remove')} onPress={() => setPhoto(null)} />
            </Row>
          )}
          {tray && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.tray}>
              {stickers.map(sticker => (
                <Pressy
                  key={sticker.id}
                  accessibilityRole="button"
                  accessibilityLabel={t('comment.sendSticker', { name: sticker.name })}
                  disabled={send.isPending}
                  onPress={() => {
                    setTray(false);
                    send.mutate({ body: '', sticker });
                  }}
                >
                  <Image source={{ uri: sticker.url }} style={s.trayImage} resizeMode="contain" />
                </Pressy>
              ))}
              {stickers.length === 0 && (
                <Txt kind="small" color={colors.muted}>
                  {t('comment.noStickers')}
                </Txt>
              )}
            </ScrollView>
          )}
          <Row>
            <IconButton icon="image-plus" size={20} color={colors.muted} label={t('comment.addPhoto')} onPress={choosePhoto} />
            <IconButton icon="sticker" size={20} color={tray ? colors.accent : colors.muted} label={t('comment.stickers')} onPress={() => setTray(!tray)} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('chat.write')}
              accessibilityLabel={t('chat.write')}
              placeholderTextColor={colors.muted}
              cursorColor={colors.accent}
              multiline
              maxLength={2000}
              style={s.input}
            />
            <Pressy accessibilityRole="button" accessibilityLabel={t('comment.send')} disabled={!canSend} onPress={sendText} style={[s.send, !canSend && s.sendOff]}>
              <Icon name="send" size={19} color={canSend ? colors.onAccent : colors.muted} />
            </Pressy>
          </Row>
        </View>
      ) : (
        <View style={[s.composer, { paddingBottom: insets.bottom + 12 }]}>
          <Txt kind="small" color={colors.muted} style={s.center}>
            {t('chat.notFriends', { name: person.display_name })}
          </Txt>
          <Button kind="secondary" icon="user-round" title={t('room.profile')} onPress={() => navigation.navigate('Profile', { id })} />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  center: { textAlign: 'center' },
  page: { flex: 1, backgroundColor: colors.page },
  actions: { gap: 10 },
  asking: { gap: 6 },
  answer: { gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  chat: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  time: { fontSize: 11, lineHeight: 15 },
  count: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  countText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  messages: { paddingHorizontal: 12, paddingVertical: 10 },
  top: { alignItems: 'center', paddingVertical: 18 },
  topPerson: { alignItems: 'center', gap: 6, paddingHorizontal: 24 },
  day: { alignSelf: 'center', fontSize: 11, lineHeight: 16, paddingHorizontal: 10, paddingVertical: 3, marginVertical: 8, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surface },
  line: { flexDirection: 'row', marginVertical: 3 },
  lineMine: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '80%', paddingHorizontal: 12, paddingVertical: 8, gap: 3, borderRadius: 16, borderBottomLeftRadius: 4, backgroundColor: colors.raised },
  bubbleMine: { borderBottomLeftRadius: 16, borderBottomRightRadius: 4, backgroundColor: colors.accent },
  bubbleSticker: { backgroundColor: 'transparent', paddingHorizontal: 0 },
  waiting: { opacity: 0.6 },
  deleted: { fontStyle: 'italic' },
  image: { width: 220, borderRadius: 12, backgroundColor: colors.surface },
  sticker: { width: 120, height: 120 },
  composer: { gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.surface },
  thumb: { width: 56, height: 56, borderRadius: 10 },
  tray: { gap: 10, alignItems: 'center', minHeight: 72 },
  trayImage: { width: 64, height: 64 },
  input: { flex: 1, maxHeight: 120, minHeight: 42, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 21, borderWidth: 1, borderColor: colors.border, color: colors.cream, backgroundColor: colors.page, fontSize: 16 },
  send: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  sendOff: { backgroundColor: colors.raised },
});
