import { Alert } from '@app/lib/alert'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/appContext'
import { clock } from '../utils'
import { IconButton, Row, Txt } from './ui'

// Voice notes for film jobs (the client's testing sheet, 19 Dec 2026). Browsers record WebM or Ogg, Safari records MP4.

/** Plays a voice note from a link or a recording in the browser. */
export function VoicePlayer({ url, duration }) {
  const { t } = useApp()
  const audio = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(0)
  const [length, setLength] = useState(duration ?? 0)
  const toggle = () => {
    const a = audio.current
    if (!a) return
    if (a.paused) a.play().then(() => setPlaying(true), () => setPlaying(false))
    else a.pause()
  }
  return (
    <Row className="voice-player">
      <IconButton icon={playing ? 'pause' : 'play'} label={playing ? t('voice.pause') : t('voice.play')} filled onClick={toggle} />
      <span className="voice-track"><span style={{ width: `${length ? Math.min(100, (at / length) * 100) : 0}%` }} /></span>
      <Txt kind="small" color="muted">{clock(playing || at ? at : length)}</Txt>
      <audio ref={audio} src={url} preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onPause={() => setPlaying(false)}
        onEnded={(e) => { e.currentTarget.currentTime = 0; setAt(0); setPlaying(false) }} />
    </Row>
  )
}

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']

/**
 * Records a voice note of up to two minutes. value is null, a new recording { blob, url, duration },
 * or a saved one { media_id, url }. onChange gets the new value, or null when it is removed.
 */
export function VoiceRecorder({ value, onChange }) {
  const { t } = useApp()
  const [seconds, setSeconds] = useState(null) // null when not recording
  const recorder = useRef(null)
  useEffect(() => () => {
    const r = recorder.current
    if (r && r.state !== 'inactive') { r.onstop = null; r.stop() }
  }, [])
  useEffect(() => {
    if (seconds === null) return undefined
    const started = Date.now()
    const timer = setInterval(() => {
      const now = (Date.now() - started) / 1000
      setSeconds(now)
      if (now >= 120 && recorder.current?.state === 'recording') recorder.current.stop()
    }, 250)
    return () => clearInterval(timer)
  }, [seconds === null]) // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      Alert.alert(t('voice.mic'), t('voice.micHint'))
      return
    }
    try {
      const mimeType = TYPES.find((type) => window.MediaRecorder?.isTypeSupported?.(type))
      const r = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const chunks = []
      const began = Date.now()
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      r.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        setSeconds(null)
        const duration = Math.min(120, (Date.now() - began) / 1000)
        if (duration < 1 || !chunks.length) { Alert.alert(t('voice.short')); return }
        const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' })
        onChange({ blob, url: URL.createObjectURL(blob), duration })
      }
      recorder.current = r
      r.start()
      setSeconds(0)
    } catch {
      stream.getTracks().forEach((track) => track.stop())
      Alert.alert(t('voice.failed'))
    }
  }

  if (seconds !== null) {
    return (
      <Row className="voice-recorder">
        <span className="voice-dot" />
        <Txt className="flex">{t('voice.recording', { time: clock(seconds) })}</Txt>
        <IconButton icon="square" label={t('voice.stop')} filled onClick={() => recorder.current?.stop()} />
      </Row>
    )
  }
  if (value) {
    return (
      <Row className="voice-recorder">
        <span className="flex"><VoicePlayer url={value.url} duration={value.duration} /></span>
        <IconButton icon="trash-2" label={t('voice.remove')} onClick={() => onChange(null)} />
      </Row>
    )
  }
  return (
    <Row className="voice-recorder">
      <IconButton icon="mic" label={t('voice.record')} filled onClick={start} />
      <span className="flex">
        <Txt>{t('voice.record')}</Txt>
        <Txt kind="small" color="muted" as="div">{t('voice.limit')}</Txt>
      </span>
    </Row>
  )
}
