import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PagedList from '../components/PagedList';
import PostCard from '../components/PostCard';
import { Verified } from '../components/brand';
import { Pressy } from '../components/motion';
import {
  Avatar,
  Button,
  Choices,
  Field,
  Icon,
  IconButton,
  Loading,
  Page,
  Problem,
  Row,
  Status,
  Txt,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import {
  useAction,
  useFormat,
  useGet,
  useMemberOnly,
  usePaged,
} from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';
import { colors } from '../theme';

const renderPost = ({ item }) => <PostCard post={item} />;

export { HomeScreen } from './HomeScreen';

export function SavedScreen() {
  const { t } = useApp();
  return (
    <PagedList
      result={usePaged('/posts/saved')}
      gap={false}
      renderItem={renderPost}
      empty={t('post.noSaved')}
    />
  );
}

/** Returns the value once typing has paused, so each letter doesn't send a request. */
export function useDelayed(value, ms = 400) {
  const [delayed, setDelayed] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return delayed;
}

export function PersonRow({ person, children }) {
  const navigation = useNavigation();
  return (
    <Row style={s.person}>
      <Pressable
        accessibilityRole="button"
        style={s.personMain}
        onPress={() => navigation.navigate('Profile', { id: person.id })}
      >
        <Avatar person={person} />
        <View style={s.flex}>
          <Txt kind="label" numberOfLines={1}>
            {person.display_name}
          </Txt>
          <Txt kind="small" color={colors.muted} numberOfLines={1}>
            @{person.username}
            {person.city ? ` · ${person.city}` : ''}
          </Txt>
        </View>
      </Pressable>
      {children}
    </Row>
  );
}

/**
 * ALLU BABA Search: one box, like Google, that finds people, clubs and posts together (the client's testing sheet,
 * 19 Dec 2026, instead of separate Posts and People buttons).
 */
export function SearchScreen() {
  const { t } = useApp();
  const navigation = useNavigation();
  const { params } = useRoute();
  const [text, setText] = useState(params?.tag ? `#${params.tag}` : '');
  const q = useDelayed(text.trim());
  const isTag = q.startsWith('#');
  const enabled = q.length >= 2;
  const name = encodeURIComponent(q.replace(/^[#@]/, ''));
  const posts = usePaged('/posts', isTag ? { tag: q.slice(1) } : { q }, { enabled });
  const people = useGet(`/profiles?limit=5&q=${name}`, { enabled: enabled && !isTag }).data?.items ?? [];
  const clubs = useGet(`/fan-clubs?limit=5&q=${name}`, { enabled: enabled && !isTag }).data?.items ?? [];
  return (
    <View style={s.screen}>
      <View style={s.search}>
        <View style={s.searchBox}>
          <Icon name="search" size={20} color={colors.accent} />
          <TextInput
            placeholder={t('search.allu')}
            placeholderTextColor={colors.muted}
            value={text}
            onChangeText={setText}
            autoFocus={!params?.tag}
            returnKeyType="search"
            maxLength={50}
            cursorColor={colors.accent}
            style={s.searchInput}
            accessibilityLabel={t('search.allu')}
          />
          {text ? <IconButton icon="x" size={18} color={colors.muted} label={t('common.clear')} onPress={() => setText('')} /> : null}
        </View>
      </View>
      {!enabled ? (
        <Txt color={colors.muted} style={s.padded}>
          {t('search.start')}
        </Txt>
      ) : (
        <PagedList
          result={posts}
          gap={false}
          renderItem={renderPost}
          empty={people.length || clubs.length ? null : t('search.none')}
          header={
            <View style={s.searchGroups}>
              {people.length > 0 && (
                <View>
                  <Txt kind="label" color={colors.cream} style={s.searchHead}>
                    {t('search.people')}
                  </Txt>
                  {people.map(person => (
                    <PersonRow key={person.id} person={person} />
                  ))}
                </View>
              )}
              {clubs.length > 0 && (
                <View>
                  <Txt kind="label" color={colors.cream} style={s.searchHead}>
                    {t('tabs.Clubs')}
                  </Txt>
                  {clubs.map(club => (
                    <Pressy key={club.id} accessibilityRole="button" onPress={() => navigation.navigate('Club', { id: club.id })} style={s.searchClub}>
                      <Avatar person={{ display_name: club.name, avatar_url: club.photo_url }} size={40} />
                      <View style={s.flexOne}>
                        <Txt kind="label" color={colors.cream} numberOfLines={1}>
                          {club.name}
                        </Txt>
                        <Txt kind="small" color={colors.muted}>
                          {t('club.members', { n: club.member_count })}
                        </Txt>
                      </View>
                    </Pressy>
                  ))}
                </View>
              )}
              {posts.items.length > 0 && (
                <Txt kind="label" color={colors.cream} style={s.searchHead}>
                  {t('search.posts')}
                </Txt>
              )}
            </View>
          }
        />
      )}
    </View>
  );
}

/** Width over height of a picture, or square when it is not known. */
const ratioOf = image => (image.width && image.height ? image.width / image.height : 1);

function Comment({ comment, postId, onReply, isReply }) {
  const { t } = useApp();
  const { ago } = useFormat();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  const [open, setOpen] = useState(false);
  const replies = usePaged(
    `/posts/${postId}/comments`,
    { parent_id: comment.id },
    { enabled: open },
  );
  const refresh = [`/posts/${postId}`];
  const remove = useAction(() => api.del(`/comments/${comment.id}`), {
    refresh,
  });
  const like = useAction(
    () =>
      comment.my_reaction
        ? api.del(`/reactions/comment/${comment.id}`)
        : api.put(`/reactions/comment/${comment.id}`, { reaction: 'like' }),
    { refresh: [`/posts/${postId}/comments`] },
  );

  const menu = () =>
    comment.is_mine
      ? Alert.alert(t('comment.delete'), undefined, [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            onPress: () => remove.mutate(),
          },
        ])
      : memberOnly(() =>
          navigation.navigate('Report', { type: 'comment', id: comment.id }),
        );

  return (
    <View style={[s.comment, isReply && s.reply]}>
      <Row style={s.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={comment.author.display_name}
          onPress={() =>
            navigation.navigate('Profile', { id: comment.author.id })
          }
        >
          <Avatar person={comment.author} size={34} />
        </Pressable>
        <View style={s.flex}>
          <Row style={s.commentHead}>
            <Txt kind="small" style={s.bold} numberOfLines={1}>
              {comment.author.display_name}
            </Txt>
            {comment.author.verified && <Verified size={14} label={t('post.verified')} />}
            <Txt kind="small" color={colors.muted}>
              {ago(comment.created_at)}
            </Txt>
          </Row>
          {comment.body ? <Txt>{comment.body}</Txt> : null}
          {comment.image ? (
            <Image
              source={{ uri: comment.image.url }}
              accessibilityLabel={t('comment.photo')}
              style={[s.commentImage, { aspectRatio: ratioOf(comment.image) }]}
              resizeMode="cover"
            />
          ) : null}
          {comment.sticker ? (
            <Image source={{ uri: comment.sticker.url }} accessibilityLabel={comment.sticker.name} style={s.sticker} resizeMode="contain" />
          ) : null}
          {comment.status === 'pending' && <Status value="pending" />}
        </View>
        <IconButton
          icon={comment.is_mine ? 'trash-2' : 'flag'}
          size={17}
          color={colors.muted}
          label={t(comment.is_mine ? 'comment.delete' : 'report.title')}
          onPress={menu}
        />
      </Row>
      {comment.status === 'published' && (
        <Row style={s.commentActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: Boolean(comment.my_reaction) }}
            disabled={like.isPending}
            style={s.textButton}
            onPress={() => memberOnly(() => like.mutate())}
          >
            <Txt
              kind="small"
              color={comment.my_reaction ? colors.accent : colors.muted}
            >
              {t('reaction.like')}{' '}
              {comment.reaction_count > 0 ? comment.reaction_count : ''}
            </Txt>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={s.textButton}
            onPress={() => memberOnly(() => onReply(comment))}
          >
            <Txt kind="small" color={colors.muted}>
              {t('comment.reply')}
            </Txt>
          </Pressable>
          {comment.reply_count > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              style={s.textButton}
              onPress={() => setOpen(!open)}
            >
              <Txt kind="small" color={colors.accent}>
                {open
                  ? t('comment.hide')
                  : t('comment.show', { n: comment.reply_count })}
              </Txt>
            </Pressable>
          )}
        </Row>
      )}
      {open &&
        replies.items.map(item => (
          <Comment
            key={item.id}
            comment={item}
            postId={postId}
            onReply={onReply}
            isReply
          />
        ))}
      {open && replies.hasNextPage && (
        <Button
          kind="secondary"
          title={t('common.more')}
          busy={replies.isFetchingNextPage}
          onPress={() => replies.fetchNextPage()}
        />
      )}
    </View>
  );
}

export function PostScreen() {
  const { t } = useApp();
  const { id } = useRoute().params;
  const insets = useSafeAreaInsets();
  const memberOnly = useMemberOnly();
  const post = useGet(`/posts/${id}`);
  const comments = usePaged(
    `/posts/${id}/comments`,
    {},
    { enabled: Boolean(post.data) },
  );
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  // A photo to send with the comment: { uri } while uploading, then { uri, id }.
  const [photo, setPhoto] = useState(null);
  const [tray, setTray] = useState(false);
  const stickers = useGet('/stickers', { enabled: tray }).data?.items ?? [];

  const send = useAction(
    stickerId =>
      api.post(`/posts/${id}/comments`, {
        body: stickerId ? '' : text.trim(),
        ...(replyTo && { parent_id: replyTo.id }),
        ...(stickerId ? { sticker_id: stickerId } : photo?.id && { media_id: photo.id }),
      }),
    {
      refresh: [`/posts/${id}`],
      onSuccess: (result, stickerId) => {
        if (!stickerId) {
          setText('');
          setPhoto(null);
        }
        setTray(false);
        setReplyTo(null);
        if (result.status === 'pending') Alert.alert(t('post.inReview'));
      },
    },
  );
  const upload = useAction(asset => api.upload(asset, 'post'), {
    onSuccess: media => setPhoto(current => current && { ...current, id: media.id }),
    onError: () => setPhoto(null),
  });
  async function choosePhoto() {
    const result = await launchImageLibrary({ mediaType: 'photo', maxWidth: 1600, maxHeight: 1600, quality: 0.85 });
    if (result.didCancel) return;
    if (result.errorCode) return Alert.alert(t('error.photos'));
    const asset = result.assets?.[0];
    if (!asset) return;
    setTray(false);
    setPhoto({ uri: asset.uri });
    upload.mutate(asset);
  }
  const ready = (text.trim() || photo?.id) && !upload.isPending && !send.isPending;
  const renderComment = useCallback(
    ({ item }) => <Comment comment={item} postId={id} onReply={setReplyTo} />,
    [id],
  );

  if (post.isPending) return <Loading />;
  if (post.error) return <Problem error={post.error} onRetry={post.refetch} />;
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={s.screen}
    >
      <PagedList
        result={comments}
        gap={false}
        renderItem={renderComment}
        empty={t('comment.empty')}
        header={<PostCard post={post.data} detail />}
      />
      {post.data.status === 'published' && (
        <View style={[s.composer, { paddingBottom: insets.bottom + 8 }]}>
          {replyTo && (
            <Row>
              <Txt kind="small" color={colors.muted} style={s.flex}>
                {t('comment.replying', { name: replyTo.author.display_name })}
              </Txt>
              <IconButton
                icon="x"
                size={18}
                label={t('common.cancel')}
                onPress={() => setReplyTo(null)}
              />
            </Row>
          )}
          {photo && (
            <View style={s.photoPreview}>
              <Image source={{ uri: photo.uri }} style={s.photoThumb} />
              {!photo.id && (
                <Txt kind="small" color={colors.muted}>
                  {t('post.uploading')}
                </Txt>
              )}
              <IconButton icon="x" size={16} label={t('common.remove')} onPress={() => setPhoto(null)} />
            </View>
          )}
          {tray && (
            <View style={s.tray}>
              {stickers.length === 0 ? (
                <Txt kind="small" color={colors.muted}>
                  {t('comment.noStickers')}
                </Txt>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.trayRow} keyboardShouldPersistTaps="handled">
                  {stickers.map(sticker => (
                    <Pressable
                      key={sticker.id}
                      accessibilityRole="button"
                      accessibilityLabel={t('comment.sendSticker', { name: sticker.name })}
                      disabled={send.isPending}
                      onPress={() => memberOnly(() => send.mutate(sticker.id))}
                      style={({ pressed }) => [s.trayItem, pressed && s.pressed]}
                    >
                      <Image source={{ uri: sticker.url }} style={s.trayImage} resizeMode="contain" />
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </View>
          )}
          <Row>
            <IconButton icon="image-plus" size={20} color={colors.muted} label={t('comment.addPhoto')} onPress={() => memberOnly(choosePhoto)} />
            <IconButton
              icon="sticker"
              size={20}
              color={tray ? colors.accent : colors.muted}
              label={t('comment.stickers')}
              onPress={() => memberOnly(() => setTray(!tray))}
            />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('comment.write')}
              accessibilityLabel={t('comment.write')}
              placeholderTextColor={colors.muted}
              multiline
              maxLength={1000}
              style={s.commentInput}
            />
            <IconButton
              icon="send"
              color={ready ? colors.accent : colors.muted}
              label={t('comment.send')}
              onPress={() => ready && memberOnly(() => send.mutate())}
            />
          </Row>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

export { CreatePostScreen } from './CreatePost';

const REPORT_REASONS = [
  'spam',
  'harassment',
  'hate',
  'nudity',
  'violence',
  'impersonation',
  'scam',
  'copyright',
  'other',
];

export function ReportScreen() {
  const { t } = useApp();
  const navigation = useNavigation();
  const { type, id } = useRoute().params;
  const [category, setCategory] = useState('');
  const [details, setDetails] = useState('');
  const send = useAction(
    () =>
      api.post('/reports', {
        target_type: type,
        target_id: id,
        category,
        details: details.trim(),
      }),
    {
      onSuccess: () => {
        navigation.goBack();
        Alert.alert(t('report.thanks'), t('report.thanksHint'));
      },
    },
  );
  return (
    <Page>
      <Choices
        label={t('report.why')}
        options={REPORT_REASONS.map(key => ({
          id: key,
          name: t(`report.${key}`),
        }))}
        value={category}
        onChange={setCategory}
      />
      <Field
        label={t('report.details')}
        value={details}
        onChangeText={setDetails}
        multiline
        maxLength={1000}
        hint={t('common.optional')}
      />
      <Button
        title={t('report.send')}
        busy={send.isPending}
        disabled={!category}
        onPress={() => send.mutate()}
      />
    </Page>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.page },
  padded: { padding: 16 },
  flexOne: { flex: 1 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1.5, borderColor: colors.accent, borderRadius: 999, paddingHorizontal: 16, backgroundColor: colors.page },
  searchInput: { flex: 1, minHeight: 48, color: colors.cream, fontSize: 16 },
  searchGroups: { gap: 8, paddingTop: 8 },
  searchHead: { paddingHorizontal: 16, paddingVertical: 6 },
  searchClub: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  wrap: { flexWrap: 'wrap' },
  top: { alignItems: 'flex-start' },
  bold: { fontWeight: '700', flexShrink: 1 },
  commentHead: { gap: 6, alignItems: 'center' },
  banner: {
    backgroundColor: colors.surface,
    margin: 16,
    marginBottom: 8,
    borderRadius: 14,
    overflow: 'hidden',
  },
  bannerImage: { width: '100%', aspectRatio: 2.5 },
  bannerText: { padding: 14 },
  search: { padding: 16, gap: 12, backgroundColor: colors.surface },
  person: {
    paddingLeft: 16,
    paddingRight: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  personMain: {
    flex: 1,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  comment: { paddingLeft: 16, paddingTop: 10, backgroundColor: colors.surface },
  reply: { paddingLeft: 28 },
  commentActions: { paddingLeft: 44, gap: 4 },
  textButton: {
    minHeight: 44,
    minWidth: 48,
    paddingRight: 12,
    justifyContent: 'center',
  },
  composer: {
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  commentInput: {
    flex: 1,
    minHeight: 48,
    maxHeight: 130,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    color: colors.ink,
    fontSize: 16,
  },
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  file: { width: 96, alignItems: 'center' },
  thumb: { width: 96, height: 96, borderRadius: 8 },
  videoThumb: { backgroundColor: colors.raised },
  commentImage: { width: 200, maxWidth: '100%', maxHeight: 260, marginTop: 6, borderRadius: 12, backgroundColor: colors.raised },
  sticker: { width: 96, height: 96, marginTop: 4 },
  photoPreview: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  photoThumb: { width: 56, height: 56, borderRadius: 10, backgroundColor: colors.raised },
  tray: { minHeight: 76, justifyContent: 'center' },
  trayRow: { gap: 8, paddingVertical: 4 },
  trayItem: { width: 68, height: 68, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  trayImage: { width: 60, height: 60 },
  pressed: { opacity: 0.6 },
});
