import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme';
import { Pressy } from './motion';
import { Avatar, Txt } from './ui';

/**
 * Gold cards in two columns, each with a logo, a name and a short line, as in the client's OTT platforms picture.
 * Used for OTT platforms, film news websites and newspapers. items: [{ id, name, logo_url, detail }].
 */
export default function LogoGrid({ items, onPress, role = 'link' }) {
  return (
    <View style={s.cells}>
      {items.map(item => (
        <Pressy key={item.id} accessibilityRole={role} accessibilityLabel={item.name} onPress={() => onPress(item)} scaleTo={0.96} style={s.card}>
          <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={44} />
          <View style={s.flex}>
            <Txt style={s.name} color={colors.cream} numberOfLines={item.detail ? 1 : 2}>
              {item.name}
            </Txt>
            {item.detail ? (
              <Txt style={s.detail} color={colors.muted} numberOfLines={1}>
                {item.detail}
              </Txt>
            ) : null}
          </View>
        </Pressy>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: {
    width: '48.8%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 66,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(245, 184, 58, 0.5)',
    backgroundColor: colors.surface,
  },
  name: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  detail: { fontSize: 11, lineHeight: 14 },
});
