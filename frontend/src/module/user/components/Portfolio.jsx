import { useApp } from '../context/appContext'
import { useGet } from '../hooks'
import { Button, Txt } from './ui'

/** The portfolio on someone's profile: a row of photos and the resume. Shows nothing when it is empty. Matches PortfolioStrip in the app. */
export default function PortfolioStrip({ id }) {
  const { t } = useApp()
  const data = useGet(`/profiles/${id}/portfolio`).data
  if (!data || (!data.images.length && !data.resume)) return null
  return (
    <div className="portfolio-strip">
      <Txt kind="heading" as="h2">{t('portfolio.title')}</Txt>
      {data.images.length > 0 && (
        <div className="portfolio-row">
          {data.images.map((img) => (
            <a key={img.id} href={img.url} target="_blank" rel="noopener noreferrer" aria-label={t('portfolio.photos')}>
              <img src={img.url} alt="" className="portfolio-thumb" />
            </a>
          ))}
        </div>
      )}
      {data.resume && <Button kind="secondary" icon="file-text" title={t('portfolio.openResume')} href={data.resume.url} />}
    </div>
  )
}
