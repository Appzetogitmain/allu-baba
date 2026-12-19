import { useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GoldCard } from '../components/brand';
import PagedList from '../components/PagedList';
import { Pressy } from '../components/motion';
import { Avatar, Button, Choices, Empty, Icon, IconButton, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useGet, usePaged } from '../hooks';
import { colors, glow } from '../theme';
import { PersonRow } from './FeedScreens';
import { useStartChat } from './startChat';

// "Fans near you" (the client's request of 16 Dec 2026), from the pincode in each member's address.
// Nobody sees an address: only the city and a rough distance. Matches NearbyPage.jsx on the website.

/** On Home: the nearest fans in a row, or a card asking for a pincode. Nothing while there is nobody to show. */
export function NearbyStrip() {
  const { t, user, ready } = useApp();
  const navigation = useNavigation();
  const hasPincode = Boolean(ready && user.pincode);
  const fans = useGet('/profiles/nearby?limit=12', { enabled: hasPincode, retry: false }).data?.items ?? [];
  if (!ready) return null;
  if (!hasPincode) {
    return (
      <Pressy accessibilityRole="button" onPress={() => navigation.navigate('EditProfile')} scaleTo={0.98}>
        <GoldCard style={s.prompt}>
          <Icon name="map-pin" size={24} color={colors.accent} />
          <View style={s.flex}>
            <Txt kind="label" color={colors.cream}>
              {t('nearby.title')}
            </Txt>
            <Txt kind="small" color={colors.muted}>
              {t('nearby.addPincode')}
            </Txt>
          </View>
          <Icon name="chevron-right" size={18} color={colors.muted} />
        </GoldCard>
      </Pressy>
    );
  }
  if (!fans.length) return null;
  return (
    <View style={s.section}>
      <View style={s.head}>
        <Icon name="map-pin" size={19} color={colors.cream} />
        <Txt kind="label" color={colors.cream} style={s.flex}>
          {t('nearby.title')}
        </Txt>
        <Pressy accessibilityRole="button" onPress={() => navigation.navigate('Nearby')} style={s.all}>
          <Txt kind="small" color={colors.cream} style={s.bold}>
            {t('home.viewAll')}
          </Txt>
          <Icon name="arrow-right" size={16} color={colors.cream} />
        </Pressy>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.fans}>
        {fans.map(fan => (
          <Pressable key={fan.id} accessibilityRole="button" onPress={() => navigation.navigate('Profile', { id: fan.id })} style={s.fan}>
            <View style={s.ring}>
              <Avatar person={fan} size={54} />
            </View>
            <Txt style={s.name} color={colors.cream} numberOfLines={1}>
              {fan.display_name}
            </Txt>
            <Txt style={s.distance} color={colors.muted} numberOfLines={1}>
              {t('nearby.within', { n: fan.within_km })}
            </Txt>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

export function NearbyScreen() {
  const { t, user, ready, pick } = useApp();
  const navigation = useNavigation();
  const startChat = useStartChat();
  const [within, setWithin] = useState(50);
  const [who, setWho] = useState('all');
  const result = usePaged('/profiles/nearby', { within, ...(who === 'star' && { same_star: 'true' }) }, { enabled: ready, retry: false });
  if (!ready) {
    return (
      <Empty text={t('nearby.guest')}>
        <Button title={t('auth.signIn')} onPress={() => navigation.navigate('Login')} />
      </Empty>
    );
  }
  if (result.error?.code === 'ADDRESS_NEEDED') {
    return (
      <Empty text={t(user.pincode ? 'nearby.badPincode' : 'nearby.addPincode')}>
        <Button icon="map-pin" title={t('nearby.addAddress')} onPress={() => navigation.navigate('EditProfile')} />
      </Empty>
    );
  }
  return (
    <PagedList
      result={result}
      gap={false}
      empty={t('nearby.empty')}
      header={
        <View style={s.filters}>
          <Choices scroll options={[10, 25, 50, 100, 200].map(n => ({ id: n, name: t('nearby.within', { n }) }))} value={within} onChange={setWithin} />
          {user.fan_of ? (
            <Choices
              scroll
              options={[
                { id: 'all', name: t('nearby.everyone') },
                { id: 'star', name: t('nearby.sameStar', { star: pick(user.fan_of, 'name') }) },
              ]}
              value={who}
              onChange={setWho}
            />
          ) : null}
          <Txt kind="small" color={colors.muted} style={s.note}>
            {t('nearby.privacy')}
          </Txt>
        </View>
      }
      renderItem={({ item }) => (
        <PersonRow person={item}>
          <View style={s.right}>
            <Txt kind="small" color={colors.accent}>
              {t('nearby.within', { n: item.within_km })}
            </Txt>
            {item.fan_of ? (
              <Txt style={s.distance} color={colors.muted} numberOfLines={1}>
                {pick(item.fan_of, 'name')}
              </Txt>
            ) : null}
          </View>
          {/* Message straight away: it follows them first if needed (the client's testing sheet, 19 Dec 2026). */}
          <IconButton icon="message-circle" color={colors.accent} label={t('chat.with', { name: item.display_name })} onPress={() => startChat(item)} />
        </PersonRow>
      )}
    />
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  prompt: { marginHorizontal: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  section: { gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  all: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 },
  fans: { gap: 12, paddingHorizontal: 16 },
  fan: { width: 84, alignItems: 'center', gap: 3 },
  ring: { padding: 2, borderRadius: 32, borderWidth: 2, borderColor: colors.accent, boxShadow: glow.soft },
  name: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
  distance: { fontSize: 11, lineHeight: 15 },
  filters: { gap: 8, paddingVertical: 10 },
  note: { paddingHorizontal: 16 },
  right: { alignItems: 'flex-end', maxWidth: 120 },
});
