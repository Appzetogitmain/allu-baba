import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import PagedList from '../components/PagedList';
import {
  Avatar,
  Button,
  Choices,
  Field,
  Icon,
  MiniSwitch,
  Notice,
  Page,
  Row,
  Status,
  Toggle,
  Txt,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useFormat, useGet, useMemberOnly, usePaged } from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';
import { openLink } from '../lib/links';
import { colors } from '../theme';
import { useStartChat } from './startChat';

// Sale/Purchase (the client's testing sheet, 19 Dec 2026): one-day OTT seats, and YouTube, Instagram and
// Facebook accounts, listed by members for sale or as wanted. ALLU BABA only shows them; see market.disclaimer.

export const SOCIAL = [
  { id: 'youtube', name: 'YouTube', icon: 'circle-play' },
  { id: 'instagram', name: 'Instagram', icon: 'camera' },
  { id: 'facebook', name: 'Facebook', icon: 'users-round' },
];
const compact = n => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : String(n));

function usePrice() {
  const { t } = useApp();
  const { money } = useFormat();
  return price => (price ? money(price * 100) : t('market.free'));
}

export function ListingRow({ item, mine }) {
  const { t } = useApp();
  const { date } = useFormat();
  const price = usePrice();
  const navigation = useNavigation();
  const social = SOCIAL.find(x => x.id === item.platform);
  return (
    <Pressable accessibilityRole="button" style={s.row} onPress={() => navigation.navigate('MarketListing', { id: item.id })}>
      <Row style={s.rowTop}>
        <Txt kind="small" color={item.side === 'sell' ? colors.good : colors.accent} style={s.strong}>
          {t(item.side === 'sell' ? 'market.sell' : 'market.buy')}
        </Txt>
        <Txt kind="small" color={colors.muted} style={s.flex}>
          {social?.name ?? item.platform_name}
        </Txt>
        {mine && item.status !== 'open' && <Status value={item.status} />}
      </Row>
      <Txt kind="heading">{item.title}</Txt>
      <Row style={s.rowBottom}>
        <Txt style={s.strong}>{price(item.price)}</Txt>
        <Txt kind="small" color={colors.muted} style={s.flex}>
          {[item.day && date(item.day), item.followers != null && t('market.followersCount', { n: compact(item.followers) }), item.user?.display_name]
            .filter(Boolean)
            .join(' · ')}
        </Txt>
      </Row>
    </Pressable>
  );
}

/** The disclaimer and the Post button, above every list of listings. */
export function MarketTools({ kind }) {
  const { t } = useApp();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  return (
    <View style={s.tools}>
      <Notice>{t('market.disclaimer')}</Notice>
      <Row style={s.buttons}>
        <View style={s.flex}>
          <Button icon="plus" title={t('market.post')} onPress={() => memberOnly(() => navigation.navigate('MarketForm', { kind }))} />
        </View>
        <Button kind="secondary" title={t('market.mine')} onPress={() => memberOnly(() => navigation.navigate('MyListings'))} />
      </Row>
    </View>
  );
}

export const useSides = () => {
  const { t } = useApp();
  return [
    { id: '', name: t('market.all') },
    { id: 'sell', name: t('market.sell') },
    { id: 'buy', name: t('market.buy') },
  ];
};

export function MarketScreen() {
  const { t } = useApp();
  const sides = useSides();
  const [kind, setKind] = useState(useRoute().params?.kind ?? 'social');
  const [side, setSide] = useState('');
  return (
    <PagedList
      result={usePaged('/market', { kind, side })}
      empty={t('market.empty')}
      renderItem={({ item }) => <ListingRow item={item} />}
      header={
        <View style={s.header}>
          <MiniSwitch
            label={t('market.title')}
            options={[
              ['social', t('market.social')],
              ['ott_seat', t('market.ott')],
            ]}
            value={kind}
            onChange={setKind}
          />
          <Txt kind="heading">{t(kind === 'social' ? 'market.socialTitle' : 'market.ottTitle')}</Txt>
          <MarketTools kind={kind} />
          <Choices scroll options={sides} value={side} onChange={setSide} />
        </View>
      }
    />
  );
}

export function MyListingsScreen() {
  const { t } = useApp();
  return (
    <PagedList
      result={usePaged('/market/mine')}
      empty={t('market.noneMine')}
      renderItem={({ item }) => <ListingRow item={item} mine />}
    />
  );
}

const Detail = ({ icon, label, value }) =>
  value ? (
    <Row style={s.detail}>
      <Icon name={icon} size={20} color={colors.accent} />
      <View style={s.flex}>
        <Txt kind="small" color={colors.muted}>
          {label}
        </Txt>
        <Txt>{value}</Txt>
      </View>
    </Row>
  ) : null;

export function ListingScreen() {
  const { t } = useApp();
  const { date } = useFormat();
  const price = usePrice();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  const startChat = useStartChat();
  const { id } = useRoute().params;
  const result = useGet(`/market/${id}`);
  const item = result.data;
  const close = useAction(() => api.post(`/market/${id}/close`), { refresh: ['/market'] });
  const confirmClose = () =>
    Alert.alert(t('market.close'), t('market.closeHint'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('market.close'), style: 'destructive', onPress: () => close.mutate() },
    ]);
  const social = item && SOCIAL.find(x => x.id === item.platform);
  return (
    <Page result={result}>
      {item && (
        <>
          <Row style={s.rowTop}>
            <Txt color={item.side === 'sell' ? colors.good : colors.accent} style={s.strong}>
              {t(item.side === 'sell' ? 'market.sell' : 'market.buy')}
            </Txt>
            <View style={s.flex} />
            {item.status !== 'open' && <Status value={item.status} />}
          </Row>
          <Txt kind="title" accessibilityRole="header">
            {item.title}
          </Txt>
          <Txt kind="heading" color={colors.accent}>
            {price(item.price)}
          </Txt>
          <View style={s.details}>
            <Detail icon={social?.icon ?? 'tv-minimal-play'} label={t('market.platform')} value={social?.name ?? item.platform_name} />
            <Detail icon="calendar" label={t('market.day')} value={item.day && date(item.day)} />
            <Detail icon="users-round" label={t('market.followers')} value={item.followers != null && item.followers.toLocaleString('en-IN')} />
          </View>
          {item.link ? (
            <Button kind="secondary" icon="external-link" title={t('market.link')} onPress={() => openLink(item.link, t('error.link'))} />
          ) : null}
          {item.description ? <Txt>{item.description}</Txt> : null}
          <Notice>{t('market.disclaimer')}</Notice>
          {item.user && (
            <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Profile', { id: item.user.id })}>
              <Row style={s.seller}>
                <Avatar person={item.user} size={44} />
                <View style={s.flex}>
                  <Txt kind="small" color={colors.muted}>
                    {t('market.seller')}
                  </Txt>
                  <Txt style={s.strong}>{item.user.display_name}</Txt>
                </View>
              </Row>
            </Pressable>
          )}
          {item.is_mine ? (
            item.status === 'open' && (
              <>
                <Button title={t('market.edit')} onPress={() => navigation.navigate('MarketForm', { listing: item })} />
                <Button kind="danger" title={t('market.close')} busy={close.isPending} onPress={confirmClose} />
              </>
            )
          ) : (
            <>
              {item.user && <Button icon="message-circle" title={t('chat.message')} onPress={() => startChat(item.user)} />}
              <Button
                kind="secondary"
                icon="flag"
                title={t('market.report')}
                onPress={() => memberOnly(() => navigation.navigate('Report', { type: 'listing', id }))}
              />
            </>
          )}
        </>
      )}
    </Page>
  );
}

function inDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ListingFormScreen() {
  const { t } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  const params = useRoute().params ?? {};
  const listing = params.listing;
  const platforms = useGet('/ott-platforms').data?.items ?? [];
  const [form, setForm] = useState({
    kind: listing?.kind ?? params.kind ?? 'social',
    side: listing?.side ?? 'sell',
    platform: listing?.platform ?? '',
    title: listing?.title ?? '',
    price: listing ? String(listing.price) : '',
    day: listing?.day ?? '',
    followers: listing?.followers != null ? String(listing.followers) : '',
    link: listing?.link ?? '',
    description: listing?.description ?? '',
  });
  const [accepted, setAccepted] = useState(false);
  const set = key => value => setForm(current => ({ ...current, [key]: value }));
  const ott = form.kind === 'ott_seat';
  const save = useAction(
    () => {
      const body = {
        kind: form.kind,
        side: form.side,
        platform: form.platform,
        title: form.title.trim(),
        price: Number(form.price || 0),
        day: ott ? form.day : null,
        followers: !ott && form.followers ? Number(form.followers) : null,
        link: !ott && form.link.trim() ? form.link.trim() : null,
        description: form.description.trim(),
        accept_terms: accepted,
      };
      return listing ? api.put(`/market/${listing.id}`, body) : api.post('/market', body);
    },
    {
      refresh: ['/market'],
      onSuccess: () => {
        navigation.goBack();
        Alert.alert(t('market.posted'));
      },
    },
  );
  const days = Array.from({ length: 30 }, (_, i) => inDays(i));
  const digits = key => v => set(key)(v.replace(/\D/g, '').slice(0, key === 'price' ? 8 : 10));
  const complete =
    accepted && form.platform && form.title.trim().length >= 3 && (!ott || form.day) && (ott || !form.link.trim() || /^https:\/\//.test(form.link.trim()));
  return (
    <Page>
      {!listing && (
        <MiniSwitch
          label={t('market.title')}
          options={[
            ['social', t('market.social')],
            ['ott_seat', t('market.ott')],
          ]}
          value={form.kind}
          onChange={kind => setForm(current => ({ ...current, kind, platform: '' }))}
        />
      )}
      <Choices
        label={t('market.side')}
        options={[
          { id: 'sell', name: t('market.sideSell') },
          { id: 'buy', name: t('market.sideBuy') },
        ]}
        value={form.side}
        onChange={set('side')}
      />
      <Choices
        label={t('market.platform')}
        options={ott ? platforms.map(p => ({ id: p.id, name: p.name })) : SOCIAL}
        value={form.platform}
        onChange={set('platform')}
      />
      <Field label={t('market.listingTitle')} value={form.title} onChangeText={set('title')} maxLength={120} placeholder={ott ? t('market.titleHint') : undefined} />
      <Field label={t('market.price')} value={form.price} onChangeText={digits('price')} keyboardType="number-pad" />
      {ott ? (
        <Choices scroll label={t('market.day')} options={days.map(d => ({ id: d, name: date(d) }))} value={form.day} onChange={set('day')} />
      ) : (
        <>
          <Field label={t('market.followers')} value={form.followers} onChangeText={digits('followers')} keyboardType="number-pad" hint={t('common.optional')} />
          <Field
            label={t('market.link')}
            value={form.link}
            onChangeText={set('link')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://"
            hint={t('common.optional')}
          />
        </>
      )}
      <Field label={t('market.description')} value={form.description} onChangeText={set('description')} multiline maxLength={1000} hint={t('common.optional')} />
      <Notice>{t('market.disclaimer')}</Notice>
      <Toggle label={t('market.accept')} value={accepted} onChange={setAccepted} />
      <Button title={t('market.post')} busy={save.isPending} disabled={!complete} onPress={() => save.mutate()} />
    </Page>
  );
}

const s = StyleSheet.create({
  header: { padding: 16, paddingBottom: 4, gap: 12 },
  tools: { gap: 10 },
  buttons: { gap: 10, alignItems: 'center' },
  row: { padding: 16, gap: 4, backgroundColor: colors.surface },
  rowTop: { gap: 8, alignItems: 'center' },
  rowBottom: { gap: 10, alignItems: 'center' },
  strong: { fontWeight: '700' },
  flex: { flex: 1 },
  details: { gap: 12, paddingVertical: 4 },
  detail: { gap: 12, alignItems: 'center' },
  seller: { gap: 12, alignItems: 'center', paddingVertical: 4 },
});
