import { useEffect, useRef, useState } from 'react'
import ChannelGrid from '../components/ChannelGrid'
import { inLanguage } from '../utils'
import { useParams } from 'react-router-dom'
import { Avatar, Button, Icon, Page, Spinner, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useGet } from '../hooks'

// Live TV, Live News and radio play here on the site (the client's request of 14 Dec 2026), instead of opening the
// channel's website. Safari plays HLS itself; other browsers use hls.js, loaded only on this page.
// Matches LivePlayerScreen in the app.

export function LivePlayerPage() {
  const { t } = useApp()
  const { kind, id } = useParams()
  const result = useGet(`/live-links?kind=${kind}`)
  const item = result.data?.items.find((x) => x.id === id)
  const radio = item?.kind === 'fm'
  const media = useRef(null)
  const [state, setState] = useState('loading') // loading, playing, paused, failed
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const el = media.current
    if (!item?.stream_url || !el) return undefined
    let hls = null
    let stopped = false
    const fail = () => { if (!stopped) setState('failed') }
    const play = () => el.play().catch(() => setState('paused'))
    setState('loading')
    if (item.stream_type !== 'hls' || el.canPlayType('application/vnd.apple.mpegurl')) {
      el.src = item.stream_url
      play()
    } else {
      import('hls.js').then(({ default: Hls }) => {
        if (stopped) return
        if (!Hls.isSupported()) return fail()
        hls = new Hls({ lowLatencyMode: true })
        hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) fail() })
        hls.loadSource(item.stream_url)
        hls.attachMedia(el)
        hls.on(Hls.Events.MANIFEST_PARSED, play)
      }, fail)
    }
    // Some streams only play in the app (their servers don't allow browsers). After 20 seconds without picture, say so.
    const stall = setTimeout(() => { if (!stopped && !(el.currentTime > 0)) fail() }, 20_000)
    return () => { stopped = true; clearTimeout(stall); hls?.destroy(); el.removeAttribute('src'); el.load() }
  }, [item?.stream_url, item?.stream_type, attempt])

  if (!item) return <Page result={result}>{result.data && <Txt color="muted">{t('live.empty')}</Txt>}</Page>
  const events = {
    onPlaying: () => setState('playing'), onWaiting: () => setState('loading'), onPause: () => setState('paused'), onError: () => setState('failed'),
  }
  const problem = state === 'failed' && (
    <div className="live-problem">
      <Txt color="onImage" className="centered">{t('live.playError')}</Txt>
      <Button kind="secondary" icon="refresh-cw" title={t('common.retry')} onClick={() => setAttempt((n) => n + 1)} />
      {item.url ? <Button kind="secondary" icon="external-link" title={t('live.openSite')} href={item.url} /> : null}
    </div>
  )
  const badge = <span className="live-badge"><span className="live-dot" />{t('discover.live')}</span>

  if (radio) {
    return (
      <Page className="radio-page">
        <audio ref={media} {...events} />
        <span className="radio-art"><Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={160} /></span>
        <Txt kind="title" color="cream" as="h1" className="centered">{item.name}</Txt>
        {item.group ? <Txt color="muted" className="centered">{item.group}</Txt> : null}
        {badge}
        {problem || (
          <button type="button" className="radio-play" aria-label={t(state === 'playing' ? 'live.pause' : 'live.play')}
            onClick={() => (media.current.paused ? media.current.play() : media.current.pause())}>
            {state === 'loading' ? <Spinner /> : <Icon name={state === 'playing' ? 'pause' : 'play'} size={40} color="onAccent" />}
          </button>
        )}
      </Page>
    )
  }
  return (
    <Page>
      <div className="live-screen">
        <video ref={media} controls playsInline {...events} />
        {state === 'loading' && <span className="live-spinner"><Spinner /></span>}
        {problem}
      </div>
      <div className="live-info">
        <Avatar person={{ display_name: item.name, avatar_url: item.logo_url }} size={52} />
        <span className="flex"><Txt kind="label" color="cream">{item.name}</Txt>{item.group ? <Txt kind="small" color="muted">{item.group}</Txt> : null}</span>
        {badge}
      </div>
      {/* The other channels below, so the next one is one tap away (the client's testing sheet, 19 Dec 2026). */}
      <section className="live-group">
        <Txt kind="heading" as="h2">{t('live.more')}</Txt>
        <ChannelGrid items={inLanguage(result.data.items, item.language ?? (/hindi/i.test(item.group ?? '') ? 'hi' : 'te')).filter((x) => x.id !== item.id && !/sport/i.test(x.group ?? ''))} />
      </section>
    </Page>
  )
}
