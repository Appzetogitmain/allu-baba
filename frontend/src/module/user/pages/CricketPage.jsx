import { useNavigate } from 'react-router-dom'
import { GoldCard } from '../components/brand'
import { Avatar, Empty, Icon, Page, Press, Section, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useFormat, useGet } from '../hooks'
import { liveTarget } from '../utils'

// The Cricket section (the client's request of 14 Dec 2026), on free sources: live scores and news from ESPNcricinfo,
// ICC highlights from YouTube, and DD Sports, the free public sports channel. Matches CricketScreen in the app.

const FLAGS = {
  India: '🇮🇳', Australia: '🇦🇺', England: '🏴', 'South Africa': '🇿🇦', 'New Zealand': '🇳🇿', Pakistan: '🇵🇰', 'Sri Lanka': '🇱🇰',
  Bangladesh: '🇧🇩', 'West Indies': '🌴', Afghanistan: '🇦🇫', Zimbabwe: '🇿🇼', Ireland: '🇮🇪', Nepal: '🇳🇵', Netherlands: '🇳🇱',
  Scotland: '🏴', 'United Arab Emirates': '🇦🇪', UAE: '🇦🇪', Oman: '🇴🇲', Canada: '🇨🇦', 'United States of America': '🇺🇸', USA: '🇺🇸', Namibia: '🇳🇦',
}
const flagOf = (name) => FLAGS[name.replace(/\s+(Women|Under-19s|A)(\s.*)?$/i, '')] ?? null

function Team({ team }) {
  const flag = flagOf(team.name)
  return (
    <span className="cricket-team">
      {flag ? <span className="cricket-flag" aria-hidden="true">{flag}</span> : <Avatar person={{ display_name: team.name }} size={26} />}
      <Txt kind="label" color="cream" className="flex" lines={1}>{team.name}</Txt>
      {team.batting && <span className="cricket-batting" aria-label="batting" />}
      <Txt className="cricket-score" color={team.score ? 'cream' : 'muted'}>{team.score ?? '–'}</Txt>
    </span>
  )
}

/** One match: LIVE or its state, both teams with their scores, and a link to the full scorecard. */
export function MatchCard({ match, wide }) {
  const { t } = useApp()
  return (
    <Press href={match.url} label={match.teams.map((team) => `${team.name} ${team.score ?? ''}`).join(', ')} className={`cricket-match${wide ? ' wide' : ''}`}>
      <span className="cricket-match-head">
        {match.live
          ? <span className="live-badge"><span className="live-dot" />{t('discover.live')}</span>
          : <Txt kind="small" color="muted">{t(match.started ? 'cricket.played' : 'cricket.upcoming')}</Txt>}
        {match.women ? <Txt kind="small" color="muted">{t('cricket.women')}</Txt> : null}
      </span>
      <Team team={match.teams[0]} />
      <Team team={match.teams[1]} />
      <span className="cricket-match-foot"><Txt kind="small" color="accent" className="bold">{t('cricket.scorecard')}</Txt><Icon name="external-link" size={14} color="accent" /></span>
    </Press>
  )
}

export function CricketPage() {
  const { t } = useApp()
  const { ago } = useFormat()
  const navigate = useNavigate()
  // Scores refresh every minute while this page is open.
  const result = useGet('/cricket', { refetchInterval: 60_000 })
  const data = result.data
  const live = data?.matches.filter((m) => m.live) ?? []
  const others = data?.matches.filter((m) => !m.live) ?? []
  return (
    <Page result={result} className="cricket-page">
      {data && (
        <>
          <Section title={live.length ? t('cricket.live') : t('cricket.today')}>
            {data.matches.length === 0 ? <Empty text={t('cricket.noMatches')} /> : (
              <div className="cricket-row">{[...live, ...others].slice(0, 20).map((match) => <MatchCard key={match.id} match={match} />)}</div>
            )}
          </Section>

          {data.channels.map((channel) => (
            <Press key={channel.id} {...liveTarget(channel)} className="cricket-channel-link">
              <GoldCard className="cricket-channel">
                <Avatar person={{ display_name: channel.name, avatar_url: channel.logo_url }} size={48} />
                <span className="flex"><Txt kind="label" color="cream">{t('cricket.watch', { name: channel.name })}</Txt><Txt kind="small" color="muted">{t('cricket.watchHint')}</Txt></span>
                <span className="cricket-play"><Icon name="play" size={22} color="onAccent" /></span>
              </GoldCard>
            </Press>
          ))}

          {data.videos.length > 0 && (
            <Section title={t('cricket.highlights')}>
              <div className="video-strip">
                {data.videos.map((video) => (
                  <Press key={video.id} label={`${t('player.play')}: ${video.title}`} onClick={() => navigate(`/play/${video.id}`, { state: { title: video.title } })} className="video-card">
                    <span className="video-card-thumb"><img src={video.thumbnail} alt="" loading="lazy" /></span>
                    <Txt kind="small" color="cream" lines={2} className="bold">{video.title}</Txt>
                  </Press>
                ))}
              </div>
            </Section>
          )}

          <Section title={t('cricket.news')}>
            {data.news.map((item) => (
              <Press key={item.id} href={item.url} className="cricket-news">
                {item.image ? <img src={item.image} alt="" loading="lazy" /> : null}
                <span className="flex">
                  <Txt kind="label" color="cream" lines={2}>{item.title}</Txt>
                  {item.summary ? <Txt kind="small" color="muted" lines={2}>{item.summary}</Txt> : null}
                  {item.published_at ? <Txt kind="small" color="muted">{ago(item.published_at)}</Txt> : null}
                </span>
              </Press>
            ))}
          </Section>

          <Press href={data.credit.url} className="inline-link"><Txt kind="small" color="muted">{t('cricket.credit', { name: data.credit.name })}</Txt></Press>
        </>
      )}
    </Page>
  )
}
