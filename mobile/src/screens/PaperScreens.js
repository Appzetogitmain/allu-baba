import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';
import { Pressy } from '../components/motion';
import { Avatar, Button, Choices, Empty, Icon, IconButton, Page, Row, Txt } from '../components/ui';
import { useApp } from '../context/AppContext';
import { useFormat, useGet } from '../hooks';
import { openLink } from '../lib/links';
import { colors, gradients } from '../theme';

// Newspapers, in the three steps of the client's reference (16 Dec 2026): sections by state and language, today's papers
// as front pages, and the paper itself opening inside the app. Each paper is its own official e-paper site, so it is
// always today's edition and stays with its publisher. Matches PaperPages.jsx on the website.

const LOOK = {
  ap: ['map-pin', gradients.news],
  ts: ['map-pin', gradients.radio],
  hi: ['newspaper', gradients.videos],
  en: ['newspaper', gradients.ott],
};
export const usePapers = () => useGet('/newspapers', { staleTime: 5 * 60000 });

/** Sections for the member's language first. */
const inOrder = (sections, language) => (language === 'hi' ? [...sections].sort((a, b) => Number(b.key === 'hi') - Number(a.key === 'hi')) : sections);

/** A coloured tile for each section, on Movie News. */
export function PaperSections() {
  const { t, language } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  const data = usePapers().data;
  if (!data?.sections.length) return null;
  return (
    <View style={s.block}>
      <Row>
        <Icon name="newspaper" size={22} color={colors.accent} />
        <Txt kind="heading" accessibilityRole="header" style={s.flex}>
          {t('movienews.newspapers')}
        </Txt>
        <View style={s.date}>
          <Txt kind="small" color={colors.accent}>
            {date(data.date)}
          </Txt>
        </View>
      </Row>
      <View style={s.tiles}>
        {inOrder(data.sections, language).map(({ key, papers }) => (
          <Pressy key={key} accessibilityRole="button" accessibilityLabel={t(`papers.${key}`)} onPress={() => navigation.navigate('Papers', { section: key })} scaleTo={0.96} style={[s.tile, { backgroundImage: LOOK[key][1] }]}>
            <Txt style={s.tileTitle} color="#fff">
              {t(`papers.${key}`)}
            </Txt>
            <Txt style={s.tileCount} color="rgba(255,255,255,0.85)">
              {t('papers.count', { n: papers.length })}
            </Txt>
            <View style={s.tileLogos}>
              {papers.slice(0, 4).map((p, i) => (
                <View key={p.id} style={[s.tileLogo, i > 0 && s.tileOver]}>
                  <Avatar person={{ display_name: p.name, avatar_url: p.logo_url }} size={32} />
                </View>
              ))}
            </View>
          </Pressy>
        ))}
      </View>
    </View>
  );
}

/** A paper drawn like a front page: its own logo at the top, the date, and the top story from its public feed. */
function FrontPage({ paper, day, onPress }) {
  const { t } = useApp();
  return (
    <Pressy accessibilityRole="button" accessibilityLabel={paper.access === 'login' || paper.access === 'subscription' ? `${paper.name}, ${t(`papers.access.${paper.access}`)}` : paper.name} onPress={onPress} scaleTo={0.97} style={s.paper}>
      <View style={s.sheet}>
        <View style={s.masthead}>
          {paper.logo_url ? <Image source={{ uri: paper.logo_url }} style={s.logo} resizeMode="contain" /> : null}
          <Txt style={s.paperName} color="#1A1206" numberOfLines={2}>
            {paper.name}
          </Txt>
        </View>
        <View style={s.rule}>
          <Txt style={s.small} color="#6B5B3E">
            {day}
          </Txt>
        </View>
        {paper.top?.image ? <Image source={{ uri: paper.top.image }} style={s.picture} /> : null}
        {paper.top ? (
          <Txt style={s.story} color="#1A1206" numberOfLines={(paper.top.image ? 3 : 8) - (paper.access === 'login' || paper.access === 'subscription' ? 1 : 0)}>
            {paper.top.title}
          </Txt>
        ) : (
          <View style={s.plain}>
            {[96, 88, 92, 70, 94, 84, 90, 60].map((width, i) => (
              <View key={i} style={[s.line, { width: `${width}%` }]} />
            ))}
          </View>
        )}
      </View>
      {paper.access === 'login' || paper.access === 'subscription' ? (
        <View style={s.access}>
          <Icon name={paper.access === 'login' ? 'lock' : 'crown'} size={12} color={colors.accent} />
          <Txt style={s.accessText} color={colors.accent}>
            {t(`papers.access.${paper.access}`)}
          </Txt>
        </View>
      ) : null}
      <View style={s.foot}>
        <Icon name={paper.epaper_url ? 'book-open' : 'file-text'} size={15} color={colors.accent} />
        <Txt kind="small" color={colors.cream} numberOfLines={1} style={s.footText}>
          {t(paper.epaper_url ? 'papers.read' : 'movienews.headlines')}
        </Txt>
      </View>
    </Pressy>
  );
}

/** Today's papers in one section, with the other sections one tap away. */
/** The given day (YYYY-MM-DD) and the days before it, newest first. */
const lastDays = (today, n) => {
  if (!today) return [];
  const start = new Date(`${today}T00:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) => new Date(start - i * 86_400_000).toISOString().slice(0, 10));
};

export function PapersScreen() {
  const { t, language } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  const result = usePapers();
  const sections = inOrder(result.data?.sections ?? [], language);
  const [chosen, setChosen] = useState(useRoute().params?.section ?? null);
  const section = sections.find(x => x.key === chosen) ?? sections[0];
  // The day to read (the client's testing sheet, 19 Dec 2026). Papers with an address for each day open that day;
  // the others open today's e-paper, where the date can be changed on the paper's own page.
  const days = lastDays(result.data?.date, 7);
  const [day, setDay] = useState(0);
  const onDay = paper => {
    if (!day || !paper.epaper_date_url) return paper;
    const [yyyy, mm, dd] = days[day].split('-');
    return { ...paper, epaper_url: paper.epaper_date_url.replace('{yyyy}', yyyy).replace('{mm}', mm).replace('{dd}', dd) };
  };
  const open = paper =>
    paper.epaper_url
      ? navigation.navigate('Epaper', { paper: onDay(paper) })
      : paper.has_headlines
        ? navigation.navigate('Newspaper', { id: paper.id, name: paper.name })
        : openLink(paper.url, t('error.link'));
  return (
    <Page result={result}>
      {section ? (
        <>
          <Choices scroll options={sections.map(({ key }) => ({ id: key, name: t(`papers.${key}`) }))} value={section.key} onChange={setChosen} />
          {days.length > 0 && (
            <Choices
              scroll
              label={t('papers.date')}
              options={days.map((d, i) => ({ id: i, name: i === 0 ? t('papers.today') : i === 1 ? t('papers.yesterday') : date(d) }))}
              value={day}
              onChange={setDay}
            />
          )}
          <View style={s.grid}>
            {section.papers.map(paper => (
              <FrontPage key={paper.id} paper={paper} day={date(days[day] ?? result.data.date)} onPress={() => open(paper)} />
            ))}
          </View>
          <Txt kind="small" color={colors.muted}>
            {t('papers.note')}
          </Txt>
        </>
      ) : (
        <Empty text={t('papers.empty')} />
      )}
    </Page>
  );
}

/** The paper's own e-paper site, inside the app. Back goes a page back in the paper first. */
export function EpaperScreen() {
  const { t } = useApp();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { paper } = useRoute().params;
  const web = useRef(null);
  const canGoBack = useRef(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    navigation.setOptions({
      title: paper.name,
      // The header calls this; it isn't a component.
      // eslint-disable-next-line react/no-unstable-nested-components
      headerRight: () => (
        <Row style={s.actions}>
          {paper.has_headlines ? <IconButton icon="file-text" color={colors.cream} label={t('movienews.headlines')} onPress={() => navigation.navigate('Newspaper', { id: paper.id, name: paper.name })} /> : null}
          <IconButton icon="external-link" color={colors.cream} label={t('papers.browser')} onPress={() => openLink(paper.epaper_url, t('error.link'))} />
        </Row>
      ),
    });
  }, [navigation, paper, t]);

  useFocusEffect(
    useCallback(() => {
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!canGoBack.current) return false;
        web.current?.goBack();
        return true;
      });
      return () => back.remove();
    }, []),
  );

  return (
    <View style={[s.reader, { paddingBottom: insets.bottom }]}>
      {failed ? (
        <ScrollView contentContainerStyle={s.failed}>
          <Empty text={t('papers.failed', { name: paper.name })}>
            <Button
              kind="secondary"
              icon="refresh-cw"
              title={t('common.retry')}
              onPress={() => {
                setFailed(false);
                setLoading(true);
              }}
            />
            <Button kind="secondary" icon="external-link" title={t('papers.browser')} onPress={() => openLink(paper.epaper_url, t('error.link'))} />
          </Empty>
        </ScrollView>
      ) : (
        <WebView
          ref={web}
          source={{ uri: paper.epaper_url }}
          javaScriptEnabled
          domStorageEnabled
          builtInZoomControls
          displayZoomControls={false}
          setSupportMultipleWindows={false}
          onNavigationStateChange={state => {
            canGoBack.current = state.canGoBack;
          }}
          onLoadProgress={({ nativeEvent }) => nativeEvent.progress > 0.6 && setLoading(false)}
          onLoadEnd={() => setLoading(false)}
          onError={() => setFailed(true)}
          // Only web pages open here. Links to other apps are left alone.
          onShouldStartLoadWithRequest={req => /^(https?:|about:|blob:|data:)/i.test(req.url)}
          style={s.web}
        />
      )}
      {loading && !failed && (
        <View style={s.loading} pointerEvents="none">
          <ActivityIndicator size="large" color={colors.accent} />
          <Txt kind="small" color={colors.muted}>
            {t('papers.opening', { name: paper.name })}
          </Txt>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: 14, marginTop: 10, paddingTop: 18, borderTopWidth: 1, borderTopColor: colors.line },
  date: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48.5%', minHeight: 124, padding: 14, gap: 2, borderRadius: 18, overflow: 'hidden', backgroundColor: colors.raised },
  tileTitle: { fontSize: 17, lineHeight: 24, fontWeight: '800' },
  tileCount: { fontSize: 12, lineHeight: 16 },
  tileLogos: { flexDirection: 'row', marginTop: 'auto', paddingTop: 10 },
  tileLogo: { borderRadius: 18, borderWidth: 2, borderColor: '#fff', backgroundColor: '#fff' },
  tileOver: { marginLeft: -9 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  paper: { width: '48%', borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: 1, borderColor: 'rgba(245, 184, 58, 0.5)' },
  sheet: { height: 236, padding: 10, gap: 7, backgroundColor: '#FBF7EC' },
  masthead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46 },
  logo: { width: 46, height: 46, borderRadius: 6 },
  paperName: { flex: 1, fontSize: 15, lineHeight: 19, fontWeight: '800' },
  rule: { alignItems: 'center', borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#B9A77F', paddingVertical: 2 },
  small: { fontSize: 10, lineHeight: 13 },
  picture: { width: '100%', height: 74, borderRadius: 3, backgroundColor: '#E6DDC6' },
  story: { fontSize: 13, lineHeight: 19, fontWeight: '700' },
  plain: { flex: 1, gap: 9, paddingTop: 8 },
  line: { height: 5, borderRadius: 2, backgroundColor: '#DDD2B8' },
  access: {
    position: 'absolute',
    right: 8,
    bottom: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: colors.onAccent,
  },
  accessText: { fontSize: 11, lineHeight: 15, fontWeight: '700' },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, paddingHorizontal: 8 },
  footText: { flexShrink: 1, fontWeight: '700' },
  actions: { gap: 0 },
  reader: { flex: 1, backgroundColor: colors.page },
  web: { flex: 1, backgroundColor: '#fff' },
  failed: { flexGrow: 1, justifyContent: 'center' },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: colors.page },
});
