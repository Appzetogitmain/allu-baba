import { Alert } from '@app/lib/alert'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../api/client'
import { Button, Empty, FileButton, Icon, IconButton, Page, Row, Section, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useErrorText, useGet } from '../hooks'

// My Portfolio (the client's testing sheet, 19 Dec 2026): photos of the member's work and a PDF resume.
// Optional, shown on their profile and shareable. Matches mobile/src/screens/PortfolioScreen.js.

const MAX_PHOTOS = 12

export function PortfolioPage() {
  const { t, user } = useApp()
  const errorText = useErrorText()
  const queryClient = useQueryClient()
  const path = `/profiles/${user.id}/portfolio`
  const result = useGet(path, { refetchOnMount: 'always' })
  const data = result.data
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const save = async (images, resume) => {
    const saved = await api.put('/users/me/portfolio', { image_ids: images.map((i) => i.id), resume_media_id: resume?.media_id ?? null, resume_name: resume?.name ?? '' })
    queryClient.setQueryData(['get', path], saved)
  }
  const run = async (action) => {
    setBusy(true)
    try { await action() } catch (e) { Alert.alert(errorText(e)) } finally { setBusy(false) }
  }
  const addPhotos = (files) => run(async () => {
    const room = MAX_PHOTOS - data.images.length
    if (room <= 0) return Alert.alert(t('portfolio.full'))
    const uploaded = []
    for (const file of files.slice(0, room)) uploaded.push(await api.upload(file, 'portfolio'))
    await save([...data.images, ...uploaded], data.resume)
  })
  const addResume = ([file]) => run(async () => {
    if (file.size > 5 * 1024 * 1024) return Alert.alert(t('portfolio.tooBig'))
    const uploaded = await api.upload(file, 'resume')
    await save(data.images, { media_id: uploaded.id, name: file.name })
  })
  const link = `${window.location.origin}/u/${user.username}/portfolio`
  const share = async () => {
    const text = t('portfolio.shareText', { name: user.display_name, link })
    if (navigator.share) { navigator.share({ text }).catch(() => {}); return }
    await navigator.clipboard?.writeText(link).catch(() => {})
    setCopied(true)
  }
  return (
    <Page result={result}>
      {data && (
        <>
          <Txt color="muted" as="p">{t('portfolio.hint')}</Txt>
          <Section title={t('portfolio.photos')}>
            <div className="portfolio-grid">
              {data.images.map((img) => (
                <div key={img.id} className="portfolio-cell">
                  <img src={img.url} alt="" />
                  <IconButton icon="x" size={16} label={t('portfolio.removePhoto')} className="portfolio-remove"
                    onClick={() => run(() => save(data.images.filter((i) => i.id !== img.id), data.resume))} />
                </div>
              ))}
            </div>
            {data.images.length < MAX_PHOTOS && (
              <FileButton kind="secondary" icon="image-plus" title={t('portfolio.addPhotos')} busy={busy} accept="image/jpeg,image/png,image/webp" multiple onFiles={addPhotos} />
            )}
          </Section>
          <Section title={t('portfolio.resume')}>
            {data.resume ? (
              <>
                <Row className="portfolio-resume"><Icon name="file-text" size={28} color="accent" /><Txt className="flex">{data.resume.name}</Txt></Row>
                <Row className="portfolio-buttons">
                  <Button className="flex" kind="secondary" title={t('portfolio.openResume')} href={data.resume.url} />
                  <FileButton kind="secondary" title={t('portfolio.replace')} busy={busy} accept="application/pdf" onFiles={addResume} />
                  <Button kind="danger" title={t('portfolio.remove')} onClick={() => run(() => save(data.images, null))} />
                </Row>
              </>
            ) : <FileButton kind="secondary" icon="file-text" title={t('portfolio.addResume')} busy={busy} accept="application/pdf" onFiles={addResume} />}
          </Section>
          <Button icon="share-2" title={copied ? t('web.copied') : t('portfolio.share')} onClick={share} />
        </>
      )}
    </Page>
  )
}

/** Someone's portfolio on its own page, for the link they share. */
export function PublicPortfolioPage() {
  const { t } = useApp()
  const { id } = useParams()
  const profile = useGet(`/profiles/${id}`)
  const result = useGet(`/profiles/${id}/portfolio`)
  const data = result.data
  return (
    <Page result={result}>
      {profile.data && <Txt kind="title" as="h1">{profile.data.display_name}</Txt>}
      {data && !data.images.length && !data.resume && <Empty text={t('portfolio.empty')} />}
      {data?.images.length > 0 && (
        <div className="portfolio-grid">
          {data.images.map((img) => <a key={img.id} href={img.url} target="_blank" rel="noopener noreferrer" className="portfolio-cell"><img src={img.url} alt="" /></a>)}
        </div>
      )}
      {data?.resume && <Button icon="file-text" title={t('portfolio.openResume')} href={data.resume.url} />}
    </Page>
  )
}
