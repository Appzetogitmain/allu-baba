import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandIcon, GoldCard, Verified } from '../components/brand';
import { Pressy } from '../components/motion';
import { Avatar, Button, Choices, Icon, IconButton, Notice, Toggle, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useErrorText, useGet } from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';
import { colors, glow } from '../theme';
import { Stars } from '../components/PostCard';

// Create Post from the client's Excel sheet: where it goes, gallery, camera, links, previews and drafts.
// Matches module/user/pages/CreatePostPage.jsx on the website, so change both together.

const LIMIT = 2000;
const DRAFT = 'post_draft';

function Choice({ icon, title, onPress, disabled }) {
  return (
    <Pressy accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} scaleTo={0.96} style={[s.choice, disabled && s.dim]}>
      <Icon name={icon} size={24} color={colors.accent} />
      <Txt style={s.choiceText} color={colors.cream}>
        {title}
      </Txt>
    </Pressy>
  );
}

export function CreatePostScreen() {
  const { t, pick, user } = useApp();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const errorText = useErrorText();
  const params = useRoute().params ?? {};
  // Editing one of your posts: only the text, link and stars can change.
  const editing = params.edit ?? null;
  useEffect(() => {
    if (editing) navigation.setOptions({ title: t('post.edit') });
  }, [editing, navigation, t]);
  const [club, setClub] = useState(params.club ?? null);
  const [body, setBody] = useState(editing?.body ?? '');
  const [link, setLink] = useState(editing?.link_url ?? '');
  const [movie, setMovie] = useState(params.movie ?? editing?.movie?.id ?? '');
  // 'poll' or 'review' when the post is one of those.
  const [mode, setMode] = useState(editing?.kind === 'review' ? 'review' : null);
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState(['', '']);
  const [rating, setRating] = useState(editing?.rating ?? 0);
  const [announcement, setAnnouncement] = useState(false);
  const [files, setFiles] = useState([]); // { key, uri, kind, id, error }
  const [picking, setPicking] = useState(false);
  // Publish asks where the post goes: everyone, or one of your clubs (the client's testing sheet, 19 Dec 2026).
  const [asking, setAsking] = useState(false);
  const field = params.field === 'cricket' ? 'cricket' : 'movies';
  const [movieSearch, setMovieSearch] = useState('');
  const found = useGet(`/movies?limit=6&q=${encodeURIComponent(movieSearch.trim())}`, { enabled: mode === 'review' && movieSearch.trim().length >= 2 }).data?.items ?? [];
  const [saved, setSaved] = useState(false);
  const movies = useGet('/movies?limit=20').data?.items ?? [];
  const myClubs = useGet('/fan-clubs?mine=true&limit=50').data?.items?.filter(c => c.membership?.status === 'active') ?? [];
  const clubsHere = myClubs.filter(c => (c.field ?? 'movies') === field);
  const [picked, setPicked] = useState(null);
  const movieName = picked && picked.id === movie ? pick(picked, 'title') : pick(movies.find(m => m.id === movie) ?? {}, 'title');
  // The club of your favourite star is chosen when Publish asks (Everyone is one tap away).
  const starClub = user?.fan_of?.club_id;
  useEffect(() => {
    if (params.club || editing || club) return;
    const own = clubsHere.find(c => c.id === starClub);
    if (own) setClub(own);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [starClub, clubsHere.length]);
  const uploading = files.some(f => !f.id && !f.error);
  const hasVideo = files.some(f => f.kind === 'video');

  // A draft comes back when the editor opens, unless it was opened for a particular club or movie.
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    if (params.club || params.movie || editing) return;
    AsyncStorage.getItem(DRAFT)
      .then(text => {
        const draft = text && JSON.parse(text);
        if (!draft) return;
        setBody(draft.body ?? '');
        setLink(draft.link ?? '');
        setFiles((draft.files ?? []).filter(f => f.id));
      })
      .catch(() => {});
  });
  // Saves a draft a moment after typing stops.
  useEffect(() => {
    if (!loaded.current || editing) return undefined;
    const timer = setTimeout(() => {
      const draft = { body, link, files: files.filter(f => f.id) };
      if (!body && !link && !draft.files.length) return;
      AsyncStorage.setItem(DRAFT, JSON.stringify(draft))
        .then(() => setSaved(true))
        .catch(() => {});
    }, 800);
    setSaved(false);
    return () => clearTimeout(timer);
  }, [body, link, files, editing]);

  async function upload(asset) {
    const key = `${asset.uri}-${Date.now()}`;
    const update = change => setFiles(all => all.map(f => (f.key === key ? { ...f, ...change } : f)));
    setFiles(all => [...all, { key, uri: asset.uri, kind: asset.type?.startsWith('video') ? 'video' : 'photo' }]);
    try {
      const media = await api.upload(asset, 'post');
      update({ id: media.id });
    } catch (error) {
      update({ error });
    }
  }
  async function pickFrom(source, mediaType) {
    setPicking(false);
    const options = {
      mediaType,
      selectionLimit: mediaType === 'video' ? 1 : 6 - files.length,
      // Videos as well as photos from the gallery (one button, the client's testing sheet).
      // Smaller photos upload faster. The server also limits them to 1600 pixels.
      maxWidth: 1600,
      maxHeight: 1600,
      quality: 0.85,
      saveToPhotos: false,
    };
    const result = await (source === 'camera' ? launchCamera(options) : launchImageLibrary(options));
    if (result.didCancel) return;
    if (result.errorCode) Alert.alert(t(source === 'camera' ? 'error.camera' : 'error.photos'));
    // A post has one video or up to six photos.
    const assets = result.assets ?? [];
    const videos = assets.filter(a => a.type?.startsWith('video'));
    const photos = assets.filter(a => !a.type?.startsWith('video'));
    let chosen = assets;
    if (videos.length && (photos.length || files.length || videos.length > 1)) {
      Alert.alert(t('create.mixHint'));
      chosen = photos.length && !hasVideo ? photos : files.length ? [] : videos.slice(0, 1);
    }
    // One at a time, because the server limits how many uploads it handles at once.
    for (const asset of chosen) await upload(asset);
  }
  // The photo button on Home opens the choice straight away.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !params.choose) return;
    started.current = true;
    setPicking(true);
  }, [params.choose]);

  const filled = answers.map(a => a.trim()).filter(Boolean);
  const publish = useAction(
    () =>
      editing
        ? api.patch(`/posts/${editing.id}`, {
            body: body.trim(),
            link_url: link.trim() || null,
            ...(editing.kind === 'review' && rating && { rating }),
          })
        : api.post('/posts', {
            body: body.trim(),
            media_ids: files.filter(f => f.id).map(f => f.id),
            ...(link.trim() && { link_url: link.trim() }),
            ...(movie && { movie_id: movie }),
            ...(club && { club_id: club.id, is_announcement: announcement }),
            field,
            ...(mode === 'poll' && { poll: { question: question.trim(), options: filled } }),
            ...(mode === 'review' && { rating }),
          }),
    {
      refresh: ['/posts', '/profiles', '/points', '/club-categories'],
      onSuccess: post => {
        AsyncStorage.removeItem(DRAFT).catch(() => {});
        navigation.goBack();
        if (post.status === 'pending') Alert.alert(t('post.inReview'));
      },
    },
  );
  const failed = files.find(f => f.error);
  const ready =
    mode === 'poll'
      ? filled.length >= 2
      : mode === 'review'
        ? Boolean(movie && rating && body.trim())
        : body.trim() || link.trim() || files.some(f => f.id);
  const saveDraft = () =>
    AsyncStorage.setItem(DRAFT, JSON.stringify({ body, link, files: files.filter(f => f.id) }))
      .then(() => navigation.goBack())
      .catch(() => navigation.goBack());

  return (
    <KeyboardAvoidingView behavior="padding" style={s.page}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={s.topRow}>
          {saved && (
            <View style={s.saved}>
              <Icon name="circle-check" size={16} color={colors.good} />
              <Txt kind="small" color={colors.ink}>
                {t('create.draftSaved')}
              </Txt>
            </View>
          )}
        </View>
        <GoldCard style={s.editor}>
          <View style={s.author}>
            <View style={s.ring}>
              <Avatar person={user} size={40} />
            </View>
            <View style={s.flex}>
              <View style={s.nameLine}>
                <Txt kind="label" color={colors.cream} numberOfLines={1} style={s.shrink}>
                  {user?.display_name}
                </Txt>
                {user?.subscription?.verified_badge && <Verified size={16} label={t('post.verified')} />}
              </View>
              <Txt kind="small" color={colors.muted} numberOfLines={1}>
                @{user?.username}
                {user?.designation ? (
                  <Txt kind="small" color={colors.accent}>
                    {'  ·  '}
                    {pick(user.designation, 'name')}
                  </Txt>
                ) : null}
              </Txt>
            </View>
          </View>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder={t(mode === 'review' ? 'create.reviewPlaceholder' : 'create.placeholder')}
            placeholderTextColor={colors.muted}
            cursorColor={colors.accent}
            selectionColor={colors.accent}
            multiline
            maxLength={LIMIT}
            autoFocus={!params.choose}
            style={s.input}
            accessibilityLabel={t('create.placeholder')}
          />
          <Txt kind="small" color={colors.muted} style={s.counter}>
            {body.length}/{LIMIT}
          </Txt>
        </GoldCard>

        {!editing && (
          <View style={s.choices}>
            <Choice icon="image-plus" title={t('create.media')} disabled={uploading || files.length >= 6 || hasVideo || mode === 'poll'} onPress={() => setPicking(true)} />
            <Choice icon="chart-bar" title={t('create.poll')} disabled={files.length > 0} onPress={() => setMode(mode === 'poll' ? null : 'poll')} />
            <Choice icon="clapperboard" title={t('create.review')} onPress={() => setMode(mode === 'review' ? null : 'review')} />
          </View>
        )}

        {mode === 'poll' && (
          <GoldCard style={s.extra}>
            <Txt kind="label" color={colors.cream}>
              {t('create.poll')}
            </Txt>
            <TextInput
              value={question}
              onChangeText={setQuestion}
              placeholder={t('create.pollQuestion')}
              placeholderTextColor={colors.muted}
              maxLength={200}
              style={s.answer}
              accessibilityLabel={t('create.pollQuestion')}
            />
            {answers.map((answer, i) => (
              <View key={i} style={s.answerRow}>
                <TextInput
                  value={answer}
                  onChangeText={text => setAnswers(all => all.map((a, j) => (j === i ? text : a)))}
                  placeholder={t('create.pollAnswer', { n: i + 1 })}
                  placeholderTextColor={colors.muted}
                  maxLength={80}
                  style={[s.answer, s.flex]}
                  accessibilityLabel={t('create.pollAnswer', { n: i + 1 })}
                />
                {answers.length > 2 && (
                  <IconButton icon="x" size={16} color={colors.muted} label={t('common.remove')} onPress={() => setAnswers(all => all.filter((_, j) => j !== i))} />
                )}
              </View>
            ))}
            {answers.length < 4 && (
              <Button kind="secondary" icon="plus" title={t('create.pollAdd')} onPress={() => setAnswers(all => [...all, ''])} />
            )}
          </GoldCard>
        )}

        {mode === 'review' && (
          <GoldCard style={s.extra}>
            <Txt kind="label" color={colors.cream}>
              {t('create.reviewStars')}
            </Txt>
            <View style={s.starPicker} accessibilityRole="radiogroup">
              {[1, 2, 3, 4, 5].map(n => (
                <Pressy key={n} accessibilityRole="radio" accessibilityState={{ selected: rating === n }} accessibilityLabel={`${n} / 5`} onPress={() => setRating(n)} scaleTo={0.85}>
                  <Txt style={s.starPick} color={n <= rating ? colors.accent : colors.border}>
                    ★
                  </Txt>
                </Pressy>
              ))}
            </View>
            {rating ? <Stars value={rating} size={14} /> : null}
            {!editing && (
              <>
                <Txt kind="label" color={colors.cream}>
                  {t('create.reviewFilm')}
                </Txt>
                {movie && movieName ? (
                  <Pressy accessibilityRole="button" onPress={() => setMovie('')} style={s.filmChosen}>
                    <Icon name="clapperboard" size={18} color={colors.accent} />
                    <Txt kind="label" color={colors.cream} style={s.flex} numberOfLines={1}>
                      {movieName}
                    </Txt>
                    <Icon name="x" size={16} color={colors.muted} />
                  </Pressy>
                ) : (
                  <>
                    <TextInput
                      value={movieSearch}
                      onChangeText={setMovieSearch}
                      placeholder={t('create.reviewFilmHint')}
                      placeholderTextColor={colors.muted}
                      style={s.answer}
                      accessibilityLabel={t('create.reviewFilm')}
                    />
                    {found.map(m => (
                      <Pressy key={m.id} accessibilityRole="button" onPress={() => { setMovie(m.id); setPicked(m); setMovieSearch(''); }} style={s.filmOption}>
                        <Txt color={colors.cream} numberOfLines={1}>
                          {pick(m, 'title')}
                        </Txt>
                      </Pressy>
                    ))}
                  </>
                )}
              </>
            )}
          </GoldCard>
        )}

        {/* One link, Instagram or YouTube, like the registration form (the client's testing sheet). */}
        {mode !== 'poll' && (
          <View style={s.linkRow}>
            <BrandIcon name="instagram" size={22} />
            <BrandIcon name="youtube" size={22} />
            <TextInput
              value={link}
              onChangeText={setLink}
              placeholder={t('create.linkHint')}
              placeholderTextColor={colors.muted}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.linkInput}
              accessibilityLabel={t('post.link')}
            />
          </View>
        )}

        {files.length > 0 && (
          <GoldCard style={s.previews}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.previewRow}>
              {files.map(file => (
                <View key={file.key} style={s.preview}>
                  {file.kind === 'photo' ? <Image source={{ uri: file.uri }} style={s.previewImage} /> : <View style={[s.previewImage, s.videoThumb]}><Icon name="play" size={28} color={colors.cream} /></View>}
                  {!file.id && !file.error && (
                    <View style={s.previewState}>
                      <Txt kind="small" color={colors.onImage}>
                        {t('post.uploading')}
                      </Txt>
                    </View>
                  )}
                  <View style={s.remove}>
                    <IconButton icon="x" size={16} color={colors.onImage} label={t('common.remove')} onPress={() => setFiles(all => all.filter(f => f.key !== file.key))} />
                  </View>
                </View>
              ))}
            </ScrollView>
          </GoldCard>
        )}
        {failed && <Notice bad>{errorText(failed.error)}</Notice>}

        {!editing && movies.length > 0 && (
          <Choices scroll optional label={t('post.movie')} options={movies.map(m => ({ id: m.id, name: pick(m, 'title') }))} value={movie} onChange={setMovie} />
        )}
        {club?.membership?.role === 'admin' && club.membership.permissions?.includes('publish') && (
          <Toggle label={t('club.makeAnnouncement')} hint={t('club.makeAnnouncementHint')} value={announcement} onChange={setAnnouncement} />
        )}

        <Button
          icon={editing ? 'check' : 'send'}
          title={t(editing ? 'common.save' : 'create.publish')}
          busy={publish.isPending}
          disabled={!ready || uploading}
          onPress={() => (editing || params.club ? publish.mutate() : setAsking(true))}
          style={s.publish}
        />
        {!editing && <Button kind="secondary" icon="save" title={t('create.saveDraft')} disabled={!ready} onPress={saveDraft} style={s.draft} />}
      </ScrollView>

      <Modal transparent animationType="fade" visible={asking} onRequestClose={() => setAsking(false)}>
        <Pressable style={s.shade} onPress={() => setAsking(false)} accessibilityLabel={t('common.close')}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <Txt kind="heading" color={colors.cream}>
              {t('create.postWhere')}
            </Txt>
            <ScrollView style={s.whereList}>
              {[null, ...clubsHere].map(c => {
                const on = (club?.id ?? null) === (c?.id ?? null);
                return (
                  <Pressy key={c?.id ?? 'everyone'} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => setClub(c)} style={[s.where, on && s.whereOn]}>
                    <Icon name={c ? 'users-round' : 'globe'} size={18} color={on ? colors.accent : colors.cream} />
                    <Txt color={on ? colors.accent : colors.cream} style={s.flex} numberOfLines={1}>
                      {c ? c.name : t('create.everyone')}
                    </Txt>
                    {on && <Icon name="check" size={18} color={colors.accent} />}
                  </Pressy>
                );
              })}
            </ScrollView>
            <Button icon="send" title={t('create.publish')} busy={publish.isPending} onPress={() => { setAsking(false); publish.mutate(); }} />
          </View>
        </Pressable>
      </Modal>
      <Modal transparent animationType="fade" visible={picking} onRequestClose={() => setPicking(false)}>
        <Pressable style={s.shade} onPress={() => setPicking(false)} accessibilityLabel={t('common.close')}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <Button icon="images" title={t('create.gallery')} onPress={() => pickFrom('library', files.length ? 'photo' : 'mixed')} />
            <Button kind="secondary" icon="camera" title={t('create.cameraPhoto')} onPress={() => pickFrom('camera', 'photo')} />
            <Button kind="secondary" icon="video" title={t('create.cameraVideo')} disabled={files.length > 0} onPress={() => pickFrom('camera', 'video')} />
          </View>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  bold: { fontWeight: '700' },
  dim: { opacity: 0.5 },
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: 14, gap: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end', minHeight: 8 },
  saved: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  editor: { padding: 12, gap: 8 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 12, backgroundColor: colors.surface },
  linkInput: { flex: 1, minHeight: 48, color: colors.cream, fontSize: 15 },
  filmChosen: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.accent },
  filmOption: { paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  whereList: { maxHeight: 320 },
  where: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12 },
  whereOn: { backgroundColor: colors.accentSoft },
  author: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  extra: { padding: 12, gap: 10 },
  answerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  answer: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.cream,
    fontSize: 16,
  },
  starPicker: { flexDirection: 'row', gap: 6 },
  starPick: { fontSize: 36, lineHeight: 42 },
  ring: { borderRadius: 24, borderWidth: 1.5, borderColor: colors.accent },
  input: {
    minHeight: 120,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.raised,
    color: colors.cream,
    fontSize: 16,
    textAlignVertical: 'top',
  },
  counter: { alignSelf: 'flex-end' },
  targets: { flexDirection: 'row', gap: 8 },
  target: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  targetOn: { borderColor: colors.accent },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  choice: {
    width: '48%',
    flexGrow: 1,
    minHeight: 82,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceText: { fontSize: 13, lineHeight: 17, fontWeight: '600', textAlign: 'center' },
  link: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.cream,
    fontSize: 15,
  },
  previews: { padding: 8 },
  previewRow: { gap: 8 },
  preview: { width: 120, height: 90, borderRadius: 10, overflow: 'hidden' },
  previewImage: { width: '100%', height: '100%' },
  videoThumb: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.raised },
  previewState: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.shade },
  remove: { position: 'absolute', top: -4, right: -4, transform: [{ scale: 0.8 }] },
  publish: { minHeight: 56, borderRadius: 28, marginTop: 4, boxShadow: glow.strong },
  draft: { minHeight: 50, borderRadius: 25, borderColor: colors.accent },
  shade: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.shade },
  sheet: { padding: 16, gap: 10, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: colors.surface },
});
