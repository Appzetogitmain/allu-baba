import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Avatar, Choices, Empty, Icon, Page, Press, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useFormat, useGet } from '../hooks'

// Newspapers, in the steps of the client's reference (16 Dec 2026): sections by state and language, today's papers as
// front pages, and each paper's own official e-paper site. Browsers don't let most of those sites open inside another
// page, so here they open in a new tab; the app has its own reader. Matches PaperScreens.js in the app.

const usePapers = () => useGet('/newspapers', { staleTime: 5 * 60_000 })
/** Sections for the member's language first. */
const inOrder = (sections, language) => (language === 'hi' ? [...sections].sort((a, b) => Number(b.key === 'hi') - Number(a.key === 'hi')) : sections)

/** A coloured tile for each section, on Movie News. */
export function PaperSections() {
  const { t, language } = useApp()
  const { date } = useFormat()
  const data = usePapers().data
  if (!data?.sections.length) return null
  return (
    <div className="papers">
      <div className="papers-head">
        <Icon name="newspaper" size={22} color="accent" /><Txt kind="heading" as="h2" className="flex">{t('movienews.newspapers')}</Txt>
        <span className="papers-date"><Txt kind="small" color="accent">{date(data.date)}</Txt></span>
      </div>
      <div className="paper-tiles">
        {inOrder(data.sections, language).map(({ key, papers }) => (
          <Press key={key} to={`/papers?section=${key}`} label={t(`papers.${key}`)} className={`paper-tile paper-tile-${key}`}>
            <Txt className="paper-tile-title">{t(`papers.${key}`)}</Txt>
            <Txt className="paper-tile-count">{t('papers.count', { n: papers.length })}</Txt>
            <span className="paper-tile-logos">{papers.slice(0, 4).map((p) => <span key={p.id}><Avatar person={{ display_name: p.name, avatar_url: p.logo_url }} size={32} /></span>)}</span>
          </Press>
        ))}
      </div>
    </div>
  )
}

/** A paper drawn like a front page: its own logo at the top, the date, and the top story from its public feed. */
function FrontPage({ paper, day }) {
  const { t } = useApp()
  const target = paper.epaper_url ? { href: paper.epaper_url } : paper.has_headlines ? { to: `/newspapers/${paper.id}` } : { href: paper.url }
  const access = paper.access === 'login' || paper.access === 'subscription' ? t(`papers.access.${paper.access}`) : null
  return (
    <div className="front-page">
      <Press {...target} label={access ? `${paper.name}, ${access}` : paper.name} className="front-sheet">
        <span className="front-masthead">{paper.logo_url ? <img src={paper.logo_url} alt="" /> : null}<Txt className="front-name" lines={2}>{paper.name}</Txt></span>
        <span className="front-rule">{day}</span>
        {paper.top?.image ? <img src={paper.top.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="front-picture" onError={(e) => { e.currentTarget.hidden = true }} /> : null}
        {paper.top ? <Txt className="front-story" lines={(paper.top.image ? 3 : 8) - (access ? 1 : 0)}>{paper.top.title}</Txt> : <span className="front-lines" aria-hidden="true" />}
        {access ? <span className="front-access"><Icon name={paper.access === 'login' ? 'lock' : 'crown'} size={12} color="accent" />{access}</span> : null}
      </Press>
      <div className="front-foot">
        <Press {...target} className="front-action"><Icon name={paper.epaper_url ? 'book-open' : 'file-text'} size={15} color="accent" /><Txt kind="small" color="cream" lines={1}>{t(paper.epaper_url ? 'papers.read' : 'movienews.headlines')}</Txt></Press>
        {paper.epaper_url && paper.has_headlines ? <Press to={`/newspapers/${paper.id}`} label={`${t('movienews.headlines')}, ${paper.name}`} className="front-more"><Icon name="file-text" size={16} color="muted" /></Press> : null}
      </div>
    </div>
  )
}

/** Today's papers in one section, with the other sections one tap away. */
/** The given day (YYYY-MM-DD) and the days before it, newest first. */
const lastDays = (today, n) => {
  if (!today) return []
  const start = new Date(`${today}T00:00:00Z`).getTime()
  return Array.from({ length: n }, (_, i) => new Date(start - i * 86_400_000).toISOString().slice(0, 10))
}

export function PapersPage() {
  const { t, language } = useApp()
  const { date } = useFormat()
  const [params, setParams] = useSearchParams()
  const result = usePapers()
  const sections = inOrder(result.data?.sections ?? [], language)
  const section = sections.find((x) => x.key === params.get('section')) ?? sections[0]
  // The day to read (the client's testing sheet, 19 Dec 2026). Papers with an address for each day open that day.
  const days = lastDays(result.data?.date, 7)
  const [day, setDay] = useState(0)
  const onDay = (paper) => {
    if (!day || !paper.epaper_date_url) return paper
    const [yyyy, mm, dd] = days[day].split('-')
    return { ...paper, epaper_url: paper.epaper_date_url.replace('{yyyy}', yyyy).replace('{mm}', mm).replace('{dd}', dd) }
  }
  return (
    <Page result={result}>
      {section ? (
        <>
          <Choices scroll options={sections.map(({ key }) => ({ id: key, name: t(`papers.${key}`) }))} value={section.key} onChange={(key) => setParams({ section: key }, { replace: true })} />
          {days.length > 0 && <Choices scroll label={t('papers.date')} options={days.map((d, i) => ({ id: i, name: i === 0 ? t('papers.today') : i === 1 ? t('papers.yesterday') : date(d) }))} value={day} onChange={setDay} />}
          <div className="front-pages">{section.papers.map((paper) => <FrontPage key={paper.id} paper={onDay(paper)} day={date(days[day] ?? result.data.date)} />)}</div>
          <Txt kind="small" color="muted">{t('papers.note')}</Txt>
        </>
      ) : <Empty text={t('papers.empty')} />}
    </Page>
  )
}
