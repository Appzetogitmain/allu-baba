import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Image, NativeModules, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { Button, Icon, IconButton, Page, Row, Section, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useErrorText, useGet } from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';
import { openLink } from '../lib/links';
import { colors } from '../theme';

// My Portfolio (the client's testing sheet, 19 Dec 2026): photos of the member's work and a PDF resume.
// Optional, shown on their profile and shareable. Matches module/user/pages/PortfolioPage.jsx on the website.

const SITE = 'https://allu-baba.vercel.app';
const MAX_PHOTOS = 12;

/** The portfolio on someone's profile: a row of photos and the resume. Shows nothing when it is empty. */
export function PortfolioStrip({ id }) {
  const { t } = useApp();
  const data = useGet(`/profiles/${id}/portfolio`).data;
  if (!data || (!data.images.length && !data.resume)) return null;
  return (
    <View style={s.strip}>
      <Txt kind="heading">{t('portfolio.title')}</Txt>
      {data.images.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.stripRow}>
          {data.images.map(img => (
            <Pressable key={img.id} accessibilityRole="imagebutton" accessibilityLabel={t('portfolio.photos')} onPress={() => openLink(img.url, t('error.link'))}>
              <Image source={{ uri: img.url }} style={s.stripPhoto} />
            </Pressable>
          ))}
        </ScrollView>
      )}
      {data.resume && (
        <Button kind="secondary" icon="file-text" title={t('portfolio.openResume')} onPress={() => openLink(data.resume.url, t('error.link'))} />
      )}
    </View>
  );
}

export default function PortfolioScreen() {
  const { t, user } = useApp();
  const errorText = useErrorText();
  const queryClient = useQueryClient();
  const path = `/profiles/${user.id}/portfolio`;
  const result = useGet(path, { refetchOnMount: 'always' });
  const data = result.data;
  const [busy, setBusy] = useState(false);

  /** Saves the portfolio with these changes and shows the result. */
  const save = async (images, resume) => {
    const saved = await api.put('/users/me/portfolio', {
      image_ids: images.map(i => i.id),
      resume_media_id: resume?.media_id ?? null,
      resume_name: resume?.name ?? '',
    });
    queryClient.setQueryData(['get', path], saved);
  };
  const run = async action => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const addPhotos = () =>
    run(async () => {
      const room = MAX_PHOTOS - data.images.length;
      if (room <= 0) return Alert.alert(t('portfolio.full'));
      const picked = await launchImageLibrary({ mediaType: 'photo', selectionLimit: room, maxWidth: 1600, maxHeight: 1600, quality: 0.85 });
      const assets = picked.assets ?? [];
      if (!assets.length) return;
      const uploaded = [];
      for (const asset of assets.slice(0, room)) uploaded.push(await api.upload(asset, 'portfolio'));
      await save([...data.images, ...uploaded], data.resume);
    });
  const removePhoto = id => run(() => save(data.images.filter(i => i.id !== id), data.resume));
  const addResume = () =>
    run(async () => {
      const file = await NativeModules.DocumentPicker?.pickPdf();
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) return Alert.alert(t('portfolio.tooBig'));
      const uploaded = await api.upload({ uri: file.uri, type: 'application/pdf', fileName: file.name }, 'resume');
      await save(data.images, { media_id: uploaded.id, name: file.name });
    });
  const removeResume = () => run(() => save(data.images, null));
  const share = () =>
    Share.share({ message: t('portfolio.shareText', { name: user.display_name, link: `${SITE}/u/${user.username}/portfolio` }) }).catch(() => {});

  return (
    <Page result={result}>
      {data && (
        <>
          <Txt color={colors.muted}>{t('portfolio.hint')}</Txt>
          <Section title={t('portfolio.photos')}>
            <View style={s.grid}>
              {data.images.map(img => (
                <View key={img.id} style={s.cell}>
                  <Image source={{ uri: img.url }} style={s.photo} />
                  <View style={s.remove}>
                    <IconButton icon="x" label={t('portfolio.removePhoto')} size={16} onPress={() => removePhoto(img.id)} />
                  </View>
                </View>
              ))}
            </View>
            {data.images.length < MAX_PHOTOS && (
              <Button kind="secondary" icon="image-plus" title={t('portfolio.addPhotos')} busy={busy} onPress={addPhotos} />
            )}
          </Section>
          <Section title={t('portfolio.resume')}>
            {data.resume ? (
              <>
                <Row style={s.resume}>
                  <Icon name="file-text" size={28} color={colors.accent} />
                  <Txt style={s.flex} numberOfLines={1}>
                    {data.resume.name}
                  </Txt>
                </Row>
                <Row style={s.buttons}>
                  <View style={s.flex}>
                    <Button kind="secondary" title={t('portfolio.openResume')} onPress={() => openLink(data.resume.url, t('error.link'))} />
                  </View>
                  <Button kind="secondary" title={t('portfolio.replace')} busy={busy} onPress={addResume} />
                  <Button kind="danger" title={t('portfolio.remove')} onPress={removeResume} />
                </Row>
              </>
            ) : (
              <Button kind="secondary" icon="file-text" title={t('portfolio.addResume')} busy={busy} onPress={addResume} />
            )}
          </Section>
          <Button icon="share-2" title={t('portfolio.share')} onPress={share} />
        </>
      )}
    </Page>
  );
}

const s = StyleSheet.create({
  strip: { gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  stripRow: { gap: 8 },
  stripPhoto: { width: 110, height: 110, borderRadius: 12, backgroundColor: colors.surface },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: '31.5%', aspectRatio: 1 },
  photo: { width: '100%', height: '100%', borderRadius: 12, backgroundColor: colors.surface },
  remove: { position: 'absolute', top: 4, right: 4, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.55)' },
  resume: { gap: 12, alignItems: 'center' },
  buttons: { gap: 8, alignItems: 'center' },
  flex: { flex: 1 },
});
