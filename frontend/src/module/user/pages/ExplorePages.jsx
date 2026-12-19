import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api, query } from '../api/client'
import { GoldCard, Logo, Pill, Script } from '../components/brand'
import BannerSlider from '../components/BannerSlider'
import LogoGrid from '../components/LogoGrid'
import PagedList from '../components/PagedList'
import PostCard from '../components/PostCard'
import ChannelGrid from '../components/ChannelGrid'
import { Art, Avatar, Button, Empty, Icon, Loading, MenuItem, MiniSwitch, Page, Press, Problem, TextTabs, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useAction, useDelayed, useFormat, useGet, useMemberOnly, usePaged, usePlanOnly } from '../hooks'
import { compact, groupName, inLanguage } from '../utils'

// Discover, Book Tickets and Clubs from the client's Excel sheet (3 Dec 2026).
// Matches mobile/src/screens/ExploreScreens.js, so change both together.

function Tile({ tone, icon, title, hint, live, to }) {
  const { t } = useApp()
  return (
    <Press to={to} label={title} className={`tile tile-${tone}`}>
      <span className="tile-icon"><Icon name={icon} size={34} color="cream" /></span>
      <span className="flex">
        {live && <span className="tile-live">{t('discover.live')}</span>}
        <Txt className="tile-title" lines={2}>{title}</Txt>
        <Txt className="tile-hint" lines={1}>{hint}</Txt>
      </span>
      <span className="tile-arrow"><Icon name="chevron-right" size={16} /></span>
    </Press>
  )
}

export function DiscoverPage() {
  const { t, settings } = useApp()
  const tiles = [
    ['tv', 'tv', 'LiveTv', '/live/tv', true], ['radio', 'radio', 'LiveRadio', '/live/fm', true], ['news', 'newspaper', 'LiveNews', '/live/news'],
    ['movienews', 'file-text', 'MovieNews', '/movie-news'], ['papers', 'newspaper', 'Papers', '/papers'], ['videos', 'clapperboard', 'MovieVideos', '/watch'], ['movies', 'film', 'Movies', '/movies'],
    ['ott', 'tv-minimal-play', 'OttPlatforms', '/ott'], ['jobs', 'briefcase-business', 'Jobs', '/jobs'], ['cricket', 'trophy', 'Cricket', '/cricket', true],
    ['membership', 'crown', 'Membership', '/membership'], ['referral', 'gift', 'Referral', '/points'],
  ]
  return (
    <Page className="page-flush">
      <div className="discover-hero">
        <span className="discover-logo"><Logo size={26} /></span>
        <div className="discover-hero-text">
          <Txt className="discover-title" color="cream">{t('discover.hero')}</Txt>
          <Script size={22}>{t('discover.heroWith')}</Script>
          <span className="discover-tag"><Txt kind="small" color="onAccent" className="bold">{t('discover.heroTag')}</Txt></span>
        </div>
      </div>
      <div className="tiles">
        {tiles.map(([tone, icon, key, to, live]) => (
          <Tile key={key} tone={tone} icon={icon} live={live} to={to} title={t(`discover.${key}`)} hint={t(`discover.${key}Hint`)} />
        ))}
      </div>
      <div className="discover-more">
        <Txt kind="heading" as="h2" className="padded-x">{t('discover.more')}</Txt>
        <MenuItem icon="map-pin" title={t('nearby.title')} detail={t('nearby.hint')} to="/nearby" />
        {settings.rooms_enabled ? <MenuItem icon="mic" title={t('room.title')} detail={t('room.hint')} to="/rooms" /> : null}
        <MenuItem icon="trophy" title={t('discover.FanOfTheDay')} detail={t('discover.FanOfTheDayHint')} to="/fan-of-the-day" />
        <MenuItem icon="newspaper" title={t('discover.News')} detail={t('discover.NewsHint')} to="/news" />
      </div>
    </Page>
  )
}

const Logomark = ({ item, size = 46 }) => <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={size} />

/**
 * Live TV, Live News and Live Radio (the client's testing sheet, 19 Dec 2026): a Telugu / Hindi switch, then the
 * channels three to a row. Live TV leaves out Sports, which has its own place under Cricket. Matches LiveScreen.
 */
export function LivePage() {
  const { t, language: appLanguage } = useApp()
  const { kind } = useParams()
  const [language, setLanguage] = useState(appLanguage === 'hi' ? 'hi' : 'te')
  const result = useGet(`/live-links?kind=${kind}`)
  const items = inLanguage(result.data?.items ?? [], language).filter((x) => kind !== 'tv' || !/sport/i.test(x.group ?? ''))
  const groups = [...new Set(items.map((x) => x.group || ''))]
  return (
    <Page result={result}>
      <MiniSwitch label={t('switch.language')} options={[['te', t('switch.telugu')], ['hi', t('switch.hindi')]]} value={language} onChange={setLanguage} />
      {items.length === 0 && <Empty text={t('live.empty')} />}
      {groups.map((group) => (
        <section key={group} className="live-group">
          {group ? <Txt kind="heading" as="h2">{groupName(group)}</Txt> : null}
          <ChannelGrid items={items.filter((x) => (x.group || '') === group)} />
        </section>
      ))}
    </Page>
  )
}

/**
 * Movie News (the client's testing sheet, 19 Dec 2026): a Telugu / Hindi switch, then Tollywood or Bollywood film news
 * websites, or the latest film stories from the newspapers in that language. Matches MovieNewsScreen in the app.
 */
export function MovieNewsPage() {
  const { t, language: appLanguage } = useApp()
  const { ago } = useFormat()
  const [tab, setTab] = useState('websites')
  const [language, setLanguage] = useState(appLanguage === 'hi' ? 'hi' : 'te')
  const sites = useGet('/live-links?kind=website')
  const news = useGet(`/film-news?language=${language}`, { enabled: tab === 'articles' })
  const items = inLanguage(sites.data?.items ?? [], language)
  return (
    <>
      <TextTabs options={['websites', 'articles'].map((id) => ({ id, name: t(`movienews.${id}`) }))} value={tab} onChange={setTab} />
      <Page result={tab === 'articles' ? news : sites}>
        <MiniSwitch label={t('switch.language')} options={[['te', t('switch.telugu')], ['hi', t('switch.hindi')]]} value={language} onChange={setLanguage} />
        {tab === 'websites' ? (
          <section className="live-group">
            <Txt kind="heading" as="h2">{t(language === 'hi' ? 'movienews.bollywood' : 'movienews.tollywood')}</Txt>
            <LogoGrid items={items} target={(site) => ({ href: site.url })} />
          </section>
        ) : (
          <>
            {news.data?.items.length === 0 && <Empty text={t('movienews.noHeadlines')} />}
            {(news.data?.items ?? []).map((item) => (
              <Press key={item.id} href={item.url} className="headline">
                {item.image ? <img src={item.image} alt="" loading="lazy" className="headline-image" /> : null}
                <span className="flex"><Txt kind="label" color="cream" lines={3}>{item.title}</Txt><Txt kind="small" color="muted" lines={1}>{item.published_at ? `${item.source} · ${ago(item.published_at)}` : item.source}</Txt></span>
              </Press>
            ))}
          </>
        )}
      </Page>
    </>
  )
}

/** One newspaper: its latest film headlines. Each story opens on the newspaper's own site. */
export function NewspaperPage() {
  const { t } = useApp()
  const { ago } = useFormat()
  const { id } = useParams()
  const result = useGet(`/newspapers/${id}`)
  const paper = result.data
  return (
    <Page result={result}>
      {paper && (
        <>
          <GoldCard className="paper">
            <Logomark item={paper} size={52} />
            <span className="flex"><Txt kind="label" color="cream" as="h1">{paper.name}</Txt><Txt kind="small" color="muted">{paper.group}</Txt></span>
            <Pill on icon="external-link" title={t('movienews.visit')} label={t('movienews.openPaper', { name: paper.name })} href={paper.url} />
          </GoldCard>
          {paper.items.length === 0 && <Empty text={t('movienews.noHeadlines')} />}
          <div>
            {paper.items.map((item) => (
              <Press key={item.id} href={item.url} className="headline">
                {/* Some papers refuse pictures to other sites, so a missing one is simply left out. */}
                {item.image ? <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true }} /> : null}
                <span className="flex"><Txt kind="label" color="cream" lines={3}>{item.title}</Txt>{item.published_at ? <Txt kind="small" color="muted">{ago(item.published_at)}</Txt> : null}</span>
              </Press>
            ))}
          </div>
          {paper.items.length > 0 && <Txt kind="small" color="muted">{t('movienews.credit', { name: paper.name })}</Txt>}
        </>
      )}
    </Page>
  )
}

// The client wants a poster tap to go straight to booking: the link for the chosen city first, BookMyShow before
// other sites, and the movie page only when there is no link at all.
const bookingLink = (movie, city) => {
  const score = (l) => (city && l.city === city ? 2 : l.city ? -1 : 0) + (/bookmyshow/i.test(l.provider) ? 1 : 0)
  return [...(movie.ticket_links ?? [])].sort((a, b) => score(b) - score(a))[0]?.url
}

/** Book Tickets: popular movies, then the booking apps for your city. Booking happens on their own sites. */
export function BookTicketsPage() {
  const { t, pick, user, ready } = useApp()
  const [city, setCity] = useState(ready && user.city ? user.city : '')
  const cities = useGet('/tickets/cities').data?.items ?? []
  const movies = useGet(`/tickets${query({ limit: 20, city: city || undefined })}`)
  const providers = useGet(`/tickets/providers${query({ city: city || undefined })}`).data?.items ?? []
  const allCities = [...new Set([...(user?.city ? [user.city] : []), ...cities])]
  return (
    <Page className="page-flush">
      {/* The client's notes: smaller, like Home, with the pictures from the admin panel and no search box. */}
      <div className="ticket-head">
        <Txt kind="small" color="muted">{t('tickets.subtitle')}</Txt>
      </div>
      <BannerSlider placement="tickets" className="banner-slider-inset" />
      {allCities.length > 0 && (
        <div className="city-row">
          <Pill on={!city} title={t('tickets.allCities')} onClick={() => setCity('')} />
          {allCities.map((c) => <Pill key={c} on={c === city} icon="map-pin" title={c} onClick={() => setCity(c)} />)}
        </div>
      )}
      <div className="section-head">
        <Txt kind="heading" as="h2" className="flex">{t('tickets.popular')}</Txt>
        <Press to="/movies" className="view-all"><Txt kind="small" color="accent" className="bold">{t('home.viewAll')}</Txt><Icon name="arrow-right" size={16} color="accent" /></Press>
      </div>
      {movies.isPending ? <Loading /> : (
        <div className="poster-row">
          {(movies.data?.items ?? []).map((movie) => (
            <Press key={movie.id} {...(bookingLink(movie, city) ? { href: bookingLink(movie, city) } : { to: `/movies/${movie.id}` })} className="poster-card"><Art url={movie.poster_url} title={pick(movie, 'title')} seed={movie.id} className="poster-art" /></Press>
          ))}
          {movies.data?.items?.length === 0 && <Txt color="muted">{t('tickets.empty')}</Txt>}
        </div>
      )}
      <div className="section-head"><Txt kind="heading" as="h2">{t('tickets.sites')}</Txt></div>
      <div className="providers">
        {providers.map((p) => (
          <Press key={p.id} href={p.url ?? undefined} disabled={!p.url} className="provider">
            <span className="provider-logo">{p.logo_url ? <img src={p.logo_url} alt="" /> : <Txt className="provider-initial" color="onAccent">{p.name.charAt(0)}</Txt>}</span>
            <span className="flex"><Txt kind="label" color="cream">{p.name}</Txt><Txt kind="small" color="muted" lines={2}>{p.description}</Txt></span>
            <Icon name="external-link" size={18} color="accent" />
          </Press>
        ))}
      </div>
      <Txt kind="small" color="muted" className="padded">{t('tickets.note')}</Txt>
    </Page>
  )
}

/** The Clubs tab: search, then the categories such as Hero and Movie Lovers. */
export function ClubCategoriesPage() {
  const { t, pick } = useApp()
  const navigate = useNavigate()
  const planOnly = usePlanOnly('club_creation_requires_subscription')
  const [text, setText] = useState('')
  const q = useDelayed(text.trim())
  const categories = useGet('/club-categories')
  const found = usePaged('/fan-clubs', { q }, { enabled: q.length >= 2 })
  const header = (
    <div className="clubs-header">
      <div className="clubs-brand">
        <Logo size={30} tagline="Fans • Connect • Celebrate" />
        <span className="flex"><Txt kind="title" color="cream" as="h1">{t('clubs.title')}</Txt><Txt kind="small" color="muted">{t('clubs.subtitle')}</Txt></span>
      </div>
      <label className="pill-search pill-search-flush">
        <Icon name="search" size={20} color="muted" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('clubs.search')} aria-label={t('clubs.search')} />
      </label>
      <div className="club-actions">
        <Pill icon="users-round" title={t('club.mine')} to="/clubs/mine" />
        <Pill icon="plus" title={t('club.create')} onClick={() => planOnly(() => navigate('/clubs/new'))} />
      </div>
      {q.length < 2 && <BannerSlider placement="clubs" className="banner-slider-clubs" />}
    </div>
  )
  if (q.length >= 2) {
    return (
      <PagedList result={found} header={header} empty={t('club.empty')} renderItem={(club) => (
        <Press to={`/clubs/${club.id}`} className="group-row">
          <Art url={club.photo_url} title={club.name} seed={club.id} bare className="group-art" />
          <span className="flex"><Txt kind="label" color="cream">{club.name}</Txt><Txt kind="small" color="muted">{t(club.member_count === 1 ? 'clubs.member' : 'clubs.members', { n: compact(club.member_count) })}</Txt></span>
          <Icon name="chevron-right" size={18} color="muted" />
        </Press>
      )} />
    )
  }
  return (
    <Page result={categories} className="page-flush">
      {header}
      <div className="categories">
        {(categories.data?.items ?? []).map((c) => (
          <Press key={c.id} to={`/club-categories/${c.id}`} className="category">
            <Art url={c.banner_url} title={pick(c, 'name')} seed={c.key ?? c.id} bare className="category-art" />
            <Txt className="category-name" color="cream" lines={1}>{pick(c, 'name')}</Txt>
            <Txt className="category-members" color="muted" lines={1}>{t(c.member_count === 1 ? 'clubs.member' : 'clubs.members', { n: compact(c.member_count) })}</Txt>
          </Press>
        ))}
      </div>
    </Page>
  )
}

/** A category page: banner, stats, its own club, then Top stars, Popular Groups or Recent posts. */
export function ClubCategoryPage() {
  const { t, pick, ready } = useApp()
  const memberOnly = useMemberOnly()
  const planOnly = usePlanOnly('club_creation_requires_subscription')
  const navigate = useNavigate()
  const { id } = useParams()
  const [tab, setTab] = useState('top')
  const result = useGet(`/club-categories/${id}`)
  const posts = usePaged(`/club-categories/${id}/posts`, {}, { enabled: tab === 'recent' })
  const join = useAction((clubId) => api.put(`/fan-clubs/${clubId}/membership`), { refresh: [`/club-categories/${id}`, '/fan-clubs'] })
  if (result.isPending) return <Loading />
  if (result.error) return <Problem error={result.error} onRetry={result.refetch} />
  const c = result.data
  const joined = ready && c.club?.membership?.status === 'active'
  const header = (
    <div>
      <div className="cat-hero" style={c.banner_url ? { backgroundImage: `url(${c.banner_url})` } : undefined}>
        <Script size={30}>{t('clubs.categoryClub', { name: pick(c, 'name') })}</Script>
        {c.tagline ? <Txt kind="small" color="cream" className="bold">{c.tagline}</Txt> : null}
      </div>
      <div className="cat-body">
        <GoldCard className="cat-stats">
          {[['users-round', compact(c.member_count), 'clubs.membersLabel'], ['square-pen', compact(c.post_count), 'clubs.posts'], ['circle', compact(c.online_count), 'clubs.online']].map(([icon, value, label], i) => (
            <div key={label} className="stat">
              <Icon name={icon} size={20} color={i === 2 ? 'good' : 'accent'} />
              <Txt className="stat-value" color="cream">{value}</Txt>
              <Txt kind="small" color="muted">{t(label)}</Txt>
            </div>
          ))}
        </GoldCard>
        {c.club && (
          joined
            ? <Button icon="check" title={t('clubs.joined')} to={`/clubs/${c.club.id}`} />
            : <Button icon="users-round" title={t('clubs.join')} busy={join.isPending} onClick={() => memberOnly(() => join.mutate(c.club.id))} />
        )}
        <Pill icon="plus" title={t('clubs.startGroup')} onClick={() => planOnly(() => navigate(`/clubs/new?category=${c.id}`))} className="start-group" />
        <TextTabs options={['top', 'groups', 'recent'].map((x) => ({ id: x, name: t(`clubs.${x}`) }))} value={tab} onChange={setTab} />
      </div>
    </div>
  )
  if (tab === 'recent') return <PagedList result={posts} gap={false} header={header} renderItem={(post) => <PostCard post={post} />} empty={t('club.noPosts')} />
  const list = tab === 'top' ? c.top : c.groups
  return (
    <Page className="page-flush">
      {header}
      {list.length === 0 && <Empty text={t(tab === 'top' ? 'clubs.noTop' : 'clubs.noGroups')} />}
      {tab === 'top' ? (
        <div className="star-grid">
          {list.map((club) => (
            <Press key={club.id} to={`/clubs/${club.id}`} className="star-tile">
              <Art url={club.photo_url} title={pick(club.star, 'name')} seed={club.id} bare className="star-art" />
              <Txt className="star-name" color="cream" lines={1}>{pick(club.star, 'name')}</Txt>
              <Txt className="star-members" color="muted">{t(club.member_count === 1 ? 'clubs.member' : 'clubs.members', { n: compact(club.member_count) })}</Txt>
            </Press>
          ))}
        </div>
      ) : (
        <div>
          {list.map((club) => (
            <Press key={club.id} to={`/clubs/${club.id}`} className="group-row">
              <Art url={club.photo_url} title={club.name} seed={club.id} bare className="group-art" />
              <span className="flex"><Txt kind="label" color="cream">{club.name}</Txt><Txt kind="small" color="muted">{t(club.member_count === 1 ? 'clubs.member' : 'clubs.members', { n: compact(club.member_count) })}</Txt></span>
              <Icon name="chevron-right" size={18} color="muted" />
            </Press>
          ))}
        </div>
      )}
    </Page>
  )
}
