import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useApp } from '../context/AppContext';
import { useOpenLive } from '../lib/live';
import { colors } from '../theme';
import { Pressy } from './motion';
import { Avatar, Txt } from './ui';

// Live TV, Live News and Live Radio as a grid, three to a row (the client's testing sheet, 19 Dec 2026).
// Matches ChannelGrid on the website.

/** Channels in the chosen language: Telugu or Hindi. Channels without a language go by their group's name. */
export const inLanguage = (items, language) =>
  items.filter(x => (x.language ? x.language === language : new RegExp(language === 'hi' ? 'hindi' : 'telugu', 'i').test(x.group ?? '')));

/** "Telugu entertainment" shows as "Entertainment": the language is already chosen at the top. */
export const groupName = group => {
  const name = (group ?? '').replace(/^(telugu|hindi)\s+/i, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
};

export function ChannelGrid({ items }) {
  const { t } = useApp();
  const openLive = useOpenLive();
  const { width } = useWindowDimensions();
  // Three to a row, with 10 between them and 16 at the sides.
  const size = Math.floor((width - 32 - 20) / 3);
  return (
    <View style={s.grid}>
      {items.map(item => {
        const open = Boolean(item.url || item.stream_url);
        return (
          <Pressy
            key={item.id}
            accessibilityRole="link"
            accessibilityLabel={open ? item.name : `${item.name}, ${t('live.noLink')}`}
            disabled={!open}
            onPress={() => openLive(item)}
            scaleTo={0.95}
            style={[s.card, { width: size }, !open && s.dim]}
          >
            <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={Math.min(56, size - 30)} />
            <Txt style={s.name} color={colors.cream} numberOfLines={2}>
              {item.name}
            </Txt>
            {open ? (
              <View style={s.badge}>
                <View style={s.dot} />
                <Txt style={s.badgeText} color="#fff">
                  {t('discover.live')}
                </Txt>
              </View>
            ) : (
              <Txt style={s.soon} color={colors.muted} numberOfLines={1}>
                {t('live.soon')}
              </Txt>
            )}
          </Pressy>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(245, 184, 58, 0.5)',
    backgroundColor: colors.surface,
  },
  dim: { opacity: 0.5 },
  name: { fontSize: 13, lineHeight: 17, fontWeight: '700', textAlign: 'center', minHeight: 34 },
  soon: { fontSize: 11, lineHeight: 14 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: '#E81E2A' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  badgeText: { fontSize: 10, lineHeight: 14, fontWeight: '800' },
});
