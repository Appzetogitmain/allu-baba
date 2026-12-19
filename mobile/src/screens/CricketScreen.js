import { useIsFocused, useNavigation } from '@react-navigation/native';
import React, { useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { GoldCard } from '../components/brand';
import { FadeIn, Pressy } from '../components/motion';
import { Avatar, Button, Empty, Icon, Page, Section, Toggle, Txt, MiniSwitch } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useAction, useFormat, useGet } from '../hooks';
import { api } from '../lib/api';
import { openLink } from '../lib/links';
import { useOpenLive } from '../lib/live';
import { colors } from '../theme';

// The Cricket section (the client's request of 14 Dec 2026), on free sources: live scores and news from ESPNcricinfo,
// ICC highlights from YouTube, and DD Sports, the free public sports channel. Matches CricketPage on the website.

const FLAGS = {
  India: '🇮🇳', Australia: '🇦🇺', England: '🏴', 'South Africa': '🇿🇦', 'New Zealand': '🇳🇿', Pakistan: '🇵🇰', 'Sri Lanka': '🇱🇰',
  Bangladesh: '🇧🇩', 'West Indies': '🌴', Afghanistan: '🇦🇫', Zimbabwe: '🇿🇼', Ireland: '🇮🇪', Nepal: '🇳🇵', Netherlands: '🇳🇱',
  Scotland: '🏴', 'United Arab Emirates': '🇦🇪', UAE: '🇦🇪', Oman: '🇴🇲', Canada: '🇨🇦', 'United States of America': '🇺🇸', USA: '🇺🇸', Namibia: '🇳🇦',
};
/** A country's flag, for international teams (including their Women and Under-19 sides). */
const flagOf = name => FLAGS[name.replace(/\s+(Women|Under-19s|A)(\s.*)?$/i, '')] ?? null;

function Team({ team }) {
  const flag = flagOf(team.name);
  return (
    <View style={s.team}>
      {flag ? (
        <Txt style={s.flag}>{flag}</Txt>
      ) : (
        <Avatar person={{ display_name: team.name }} size={26} />
      )}
      <Txt kind="label" color={colors.cream} style={s.flex} numberOfLines={1}>
        {team.name}
      </Txt>
      {team.batting && <View style={s.battingDot} accessibilityLabel="batting" />}
      <Txt style={s.score} color={team.score ? colors.cream : colors.muted}>
        {team.score ?? '–'}
      </Txt>
    </View>
  );
}

/** One match: LIVE or its state, both teams with their scores, and a link to the full scorecard. */
export function MatchCard({ match, wide }) {
  const { t } = useApp();
  return (
    <Pressy
      accessibilityRole="link"
      accessibilityLabel={match.teams.map(team => `${team.name} ${team.score ?? ''}`).join(', ')}
      onPress={() => openLink(match.url, t('error.link'))}
      scaleTo={0.98}
      style={[s.match, wide && s.matchWide]}
    >
      <View style={s.matchHead}>
        {match.live ? (
          <View style={s.live}>
            <View style={s.liveDot} />
            <Txt style={s.liveText} color="#fff">
              {t('discover.live')}
            </Txt>
          </View>
        ) : (
          <Txt kind="small" color={colors.muted}>
            {t(match.started ? 'cricket.played' : 'cricket.upcoming')}
          </Txt>
        )}
        {match.women ? (
          <Txt kind="small" color={colors.muted}>
            {t('cricket.women')}
          </Txt>
        ) : null}
      </View>
      <Team team={match.teams[0]} />
      <Team team={match.teams[1]} />
      <View style={s.matchFoot}>
        <Txt kind="small" color={colors.accent} style={s.bold}>
          {t('cricket.scorecard')}
        </Txt>
        <Icon name="external-link" size={14} color={colors.accent} />
      </View>
    </Pressy>
  );
}

/** Turns cricket notifications on or off, for signed-in members. */
function CricketAlerts() {
  const { t, ready } = useApp();
  const path = '/notifications/preferences';
  const saved = useGet(path, { enabled: ready }).data?.items.find(x => x.category === 'cricket');
  const change = useAction(on => api.put(`${path}/cricket`, { in_app: on, push: on }), { refresh: [path] });
  if (!ready || !saved) return null;
  const on = change.isPending ? change.variables : saved.in_app || saved.push;
  return <Toggle label={t('cricket.alerts')} hint={t('cricket.alertsHint')} value={on} disabled={change.isPending} onChange={change.mutate} />;
}

/** Scores refresh every minute while the screen showing them is open. */
export function useCricket(enabled = true, language = 'en') {
  const focused = useIsFocused();
  return useGet(`/cricket?language=${language}`, { enabled, refetchInterval: focused && enabled ? 60_000 : false, placeholderData: keep => keep });
}

export function CricketScreen() {
  const { language: appLanguage } = useApp();
  // Highlights in Telugu, Hindi or English (the client's testing sheet, 19 Dec 2026).
  const [language, setLanguage] = useState(appLanguage === 'te' || appLanguage === 'hi' ? appLanguage : 'en');
  const result = useCricket(true, language);
  return (
    <Page result={result} style={s.page}>
      {result.data && <CricketBody data={result.data} language={language} onLanguage={setLanguage} />}
    </Page>
  );
}

/** The live scores, as a row of cards. Used by the Cricket screen and by Home in cricket mode. */
export function LiveScores({ data }) {
  const { t } = useApp();
  const live = data.matches.filter(m => m.live);
  const others = data.matches.filter(m => !m.live);
  return (
    <Section title={live.length ? t('cricket.live') : t('cricket.today')}>
      {data.matches.length === 0 ? (
        <Empty text={t('cricket.noMatches')} />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
          {[...live, ...others].slice(0, 20).map((match, i) => (
            <FadeIn key={match.id} index={i}>
              <MatchCard match={match} />
            </FadeIn>
          ))}
        </ScrollView>
      )}
    </Section>
  );
}

/** Free sports channels that play inside the app, such as DD Sports. */
export function SportsChannels({ data }) {
  const { t } = useApp();
  const openLive = useOpenLive();
  return data.channels.map(channel => (
    <Pressy key={channel.id} accessibilityRole="button" onPress={() => openLive(channel)} scaleTo={0.98}>
      <GoldCard style={s.channel}>
        <Avatar person={{ display_name: channel.name, avatar_url: channel.logo_url }} size={48} />
        <View style={s.flex}>
          <Txt kind="label" color={colors.cream}>
            {t('cricket.watch', { name: channel.name })}
          </Txt>
          <Txt kind="small" color={colors.muted}>
            {t('cricket.watchHint')}
          </Txt>
        </View>
        <View style={s.playRound}>
          <Icon name="play" size={22} color={colors.onAccent} />
        </View>
      </GoldCard>
    </Pressy>
  ));
}

/** Matches, alerts, live TV, highlights and news. On the Cricket screen, and on Home when it is switched to cricket. */
export function CricketBody({ data, language, onLanguage }) {
  const { t } = useApp();
  const { ago } = useFormat();
  const navigation = useNavigation();
  const openLive = useOpenLive();
  const live = data.matches.filter(m => m.live);
  const others = data.matches.filter(m => !m.live);
  return (
        <>
          <Section title={live.length ? t('cricket.live') : t('cricket.today')}>
            {data.matches.length === 0 ? (
              <Empty text={t('cricket.noMatches')} />
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
                {[...live, ...others].slice(0, 20).map((match, i) => (
                  <FadeIn key={match.id} index={i}>
                    <MatchCard match={match} />
                  </FadeIn>
                ))}
              </ScrollView>
            )}
          </Section>

          <CricketAlerts />

          {data.channels.map(channel => (
            <Pressy key={channel.id} accessibilityRole="button" onPress={() => openLive(channel)} scaleTo={0.98}>
              <GoldCard style={s.channel}>
                <Avatar person={{ display_name: channel.name, avatar_url: channel.logo_url }} size={48} />
                <View style={s.flex}>
                  <Txt kind="label" color={colors.cream}>
                    {t('cricket.watch', { name: channel.name })}
                  </Txt>
                  <Txt kind="small" color={colors.muted}>
                    {t('cricket.watchHint')}
                  </Txt>
                </View>
                <View style={s.playRound}>
                  <Icon name="play" size={22} color={colors.onAccent} />
                </View>
              </GoldCard>
            </Pressy>
          ))}

          {onLanguage && (
            <View style={s.highlightHead}>
              <Txt kind="heading" style={s.flex}>
                {t('cricket.highlights')}
              </Txt>
              <MiniSwitch
                label={t('switch.language')}
                options={[['te', t('switch.telugu')], ['hi', t('switch.hindi')], ['en', t('switch.english')]]}
                value={language}
                onChange={onLanguage}
              />
            </View>
          )}
          {data.videos.length === 0 && data.video_search ? (
            <Button
              kind="secondary"
              icon="search"
              title={t('cricket.searchHighlights')}
              onPress={() => navigation.navigate('Epaper', { paper: { id: data.video_search, name: t('cricket.highlights'), epaper_url: data.video_search, has_headlines: false } })}
            />
          ) : null}
          {data.videos.length > 0 && (
            <Section title={onLanguage ? '' : t('cricket.highlights')}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
                {data.videos.map(video => (
                  <Pressy
                    key={video.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('player.play')}: ${video.title}`}
                    onPress={() => navigation.navigate('Player', { id: video.id, title: video.title })}
                    style={s.video}
                  >
                    <Image source={{ uri: video.thumbnail }} style={s.videoThumb} />
                    <Txt kind="small" color={colors.cream} numberOfLines={2} style={s.bold}>
                      {video.title}
                    </Txt>
                  </Pressy>
                ))}
              </ScrollView>
            </Section>
          )}

          <Section title={t('cricket.news')}>
            {data.news.map(item => (
              <Pressy key={item.id} accessibilityRole="link" onPress={() => openLink(item.url, t('error.link'))} scaleTo={0.98} style={s.news}>
                {item.image ? <Image source={{ uri: item.image }} style={s.newsImage} /> : null}
                <View style={s.flex}>
                  <Txt kind="label" color={colors.cream} numberOfLines={2}>
                    {item.title}
                  </Txt>
                  {item.summary ? (
                    <Txt kind="small" color={colors.muted} numberOfLines={2}>
                      {item.summary}
                    </Txt>
                  ) : null}
                  {item.published_at ? (
                    <Txt kind="small" color={colors.muted}>
                      {ago(item.published_at)}
                    </Txt>
                  ) : null}
                </View>
              </Pressy>
            ))}
          </Section>

          <Txt kind="small" color={colors.muted} accessibilityRole="link" onPress={() => openLink(data.credit.url, t('error.link'))}>
            {t('cricket.credit', { name: data.credit.name })}
          </Txt>
        </>
  );
}

const s = StyleSheet.create({
  highlightHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  page: { gap: 18 },
  row: { gap: 10, paddingRight: 12 },
  match: {
    width: 270,
    gap: 8,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(245, 184, 58, 0.5)',
    backgroundColor: colors.cardNavy,
  },
  matchWide: { width: '100%' },
  matchHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 22 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: '#E03131' },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  liveText: { fontSize: 11, lineHeight: 14, fontWeight: '800' },
  team: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flag: { fontSize: 22, lineHeight: 28, width: 26, textAlign: 'center' },
  battingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
  score: { fontSize: 17, lineHeight: 22, fontWeight: '800' },
  matchFoot: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  channel: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  playRound: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
  video: { width: 200, gap: 6 },
  videoThumb: { width: 200, height: 112, borderRadius: 12, backgroundColor: '#000' },
  news: { flexDirection: 'row', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line },
  newsImage: { width: 96, height: 64, borderRadius: 10, backgroundColor: colors.raised },
});
