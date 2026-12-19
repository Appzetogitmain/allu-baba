import { Alert } from '@app/lib/alert'
import { connectVoice, micRefused, NO_VOICE } from '@app/lib/roomVoice'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/client'
import { GoldCard, Verified } from '../components/brand'
import { Avatar, Button, Empty, Field, Icon, Loading, Page, Press, Row, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useAction, useErrorText, useGet, useMemberOnly } from '../hooks'

// Fan meeting rooms (the client's request of 16 Dec 2026): a fan club admin opens a voice room, fans come in and listen,
// and whoever has a seat can talk. Others ask for a seat; a seat someone leaves is free for the next fan.
// Matches RoomScreens.js in the app, so change both together.

const REFRESH = 4000
const LiveBadge = () => { const { t } = useApp(); return <span className="live-badge"><span className="live-dot" />{t('discover.live')}</span> }

/** A live room in a list: the club, the title, the host, and how many are in. */
export function RoomCard({ room }) {
  const { t } = useApp()
  const navigate = useNavigate()
  const memberOnly = useMemberOnly()
  return (
    <Press onClick={() => memberOnly(() => navigate(`/rooms/${room.id}`))} label={`${room.title}, ${room.club.name}`} className="room-card-link">
      <GoldCard className="room-card">
        <span className="room-card-ring"><Avatar person={{ display_name: room.club.name, avatar_url: room.club.photo_url }} size={52} /></span>
        <span className="flex">
          <span className="room-card-top"><LiveBadge /><Txt kind="small" color="muted" lines={1} className="flex">{room.club.name}</Txt></span>
          <Txt kind="label" color="cream" lines={1}>{room.title}</Txt>
          <Txt kind="small" color="muted" lines={1}>{t('room.inside', { n: room.people, host: room.host?.display_name ?? '' })}</Txt>
        </span>
        <span className="room-card-go"><Icon name="headphones" size={20} color="onAccent" /></span>
      </GoldCard>
    </Press>
  )
}

/** On a club's page: its live room, or the button to start one for the club's admins. */
export function ClubRoom({ club }) {
  const { t, settings } = useApp()
  const { membership } = club
  const isMember = membership?.status === 'active'
  const canStart = isMember && membership.role === 'admin' && membership.permissions.includes('publish')
  const room = useGet(`/rooms?club_id=${club.id}`, { enabled: Boolean(settings.rooms_enabled), refetchInterval: 30_000 }).data?.items?.[0]
  if (!settings.rooms_enabled) return null
  if (room && isMember) return <RoomCard room={room} />
  return canStart ? <Button kind="secondary" icon="mic" title={t('room.start')} to={`/clubs/${club.id}/room`} /> : null
}

/** On Home: meetings that are live right now, in this member's clubs first. */
export function LiveRooms() {
  const { t, settings } = useApp()
  const rooms = useGet('/rooms', { enabled: Boolean(settings.rooms_enabled), refetchInterval: 60_000 }).data?.items ?? []
  if (!settings.rooms_enabled || !rooms.length) return null
  return (
    <section className="home-section">
      <div className="section-head"><Icon name="mic" size={19} color="cream" /><Txt kind="label" color="cream" className="flex" as="h2">{t('room.live')}</Txt></div>
      <div className="home-rooms">{rooms.slice(0, 3).map((room) => <RoomCard key={room.id} room={room} />)}</div>
    </section>
  )
}

/** Every live room this member can see. */
export function RoomsPage() {
  const { t } = useApp()
  const result = useGet('/rooms', { refetchInterval: 20_000 })
  const items = result.data?.items ?? []
  return (
    <Page result={result}>
      <Txt color="muted">{t('room.about')}</Txt>
      {items.map((room) => <RoomCard key={room.id} room={room} />)}
      {items.length === 0 && <Empty text={t('room.none')} />}
    </Page>
  )
}

export function StartRoomPage() {
  const { t } = useApp()
  const { id } = useParams()
  const navigate = useNavigate()
  const club = useGet(`/fan-clubs/${id}`)
  const [title, setTitle] = useState('')
  // One seat: only the host and one fan talk at a time; others raise a hand (the client's testing sheet, 19 Dec 2026).
  const start = useAction(() => api.post(`/fan-clubs/${id}/rooms`, { title: title.trim(), seats: 1 }), {
    refresh: ['/rooms'], onSuccess: (room) => navigate(`/rooms/${room.id}`, { replace: true }),
  })
  return (
    <Page result={club}>
      <Txt color="muted">{t('room.startHint', { club: club.data?.name ?? '' })}</Txt>
      <Field label={t('room.topic')} placeholder={t('room.topicHint')} value={title} onChange={setTitle} maxLength={80} />
      <Txt kind="small" color="muted">{t('room.seatsHint')}</Txt>
      <Button icon="mic" title={t('room.startNow')} busy={start.isPending} disabled={title.trim().length < 3} onClick={() => start.mutate()} />
    </Page>
  )
}

/** Plays everyone's voice through hidden audio elements. LiveKit is loaded only when someone opens a room. */
async function joinVoice(pass, onChange) {
  const { Room, RoomEvent } = await import('livekit-client')
  const sounds = new Set()
  const voice = connectVoice({ Room, RoomEvent }, pass, onChange, {
    onTrack: (track) => { if (track.kind === 'audio') { const el = track.attach(); sounds.add(el); document.body.append(el) } },
    onTrackGone: (track) => track.detach().forEach((el) => { el.remove(); sounds.delete(el) }),
  })
  return { ...voice, close: async () => { await voice.close(); sounds.forEach((el) => el.remove()) } }
}

/** Enters the room, keeps it up to date, and carries the voices. over is the reason once it is finished. */
function useMeeting(id) {
  const [room, setRoom] = useState(null)
  const [voice, setVoice] = useState(NO_VOICE)
  const [over, setOver] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const line = useRef(null)
  const canSpeak = useRef(undefined)

  const finish = useCallback((reason) => {
    line.current?.close()
    line.current = null
    setOver((current) => current ?? reason)
  }, [])
  // A failed update is tried again a few seconds later, unless the server says that the meeting is over for us.
  const failed = useCallback((error) => {
    if (['ROOM_ENDED', 'REMOVED_FROM_ROOM', 'CLUB_MEMBERS_ONLY'].includes(error?.code)) finish(error)
  }, [finish])

  useEffect(() => {
    let gone = false
    let timer
    const update = async () => {
      try {
        const next = await api.post(`/rooms/${id}/update`, canSpeak.current === undefined ? {} : { can_speak: canSpeak.current })
        if (!gone) setRoom(next)
      } catch (error) { if (!gone) failed(error) }
      if (!gone) timer = setTimeout(update, REFRESH)
    }
    ;(async () => {
      try {
        const { voice: pass, ...state } = await api.post(`/rooms/${id}/enter`, {})
        if (gone) return
        setRoom(state)
        timer = setTimeout(update, REFRESH)
        const joined = await joinVoice(pass, (next) => {
          if (gone) return
          canSpeak.current = next.status === 'connected' ? next.canSpeak : undefined
          setVoice(next)
        })
        if (gone) joined.close()
        else line.current = joined
      } catch (error) { if (!gone) finish(error) }
    })()
    return () => {
      gone = true
      clearTimeout(timer)
      line.current?.close()
      line.current = null
      canSpeak.current = undefined
    }
  }, [id, attempt, failed, finish])

  // Leaving the page frees the seat straight away.
  useEffect(() => () => { api.post(`/rooms/${id}/leave`, {}).catch(() => {}) }, [id])

  return {
    room, voice, over, setRoom, finish, failed, setMic: (on) => line.current?.setMic(on), startAudio: () => line.current?.startAudio(),
    reconnect: () => { setOver(null); setVoice(NO_VOICE); setAttempt((n) => n + 1) },
  }
}

/** One seat: the person sitting there, glowing while they talk, or an empty chair to ask for. */
function Seat({ person, n, speaking, muted, isMe, onClick, label }) {
  const { t } = useApp()
  return (
    <Press label={label} onClick={onClick} className="room-seat">
      <span className={`room-seat-ring${person ? ' taken' : ''}${speaking ? ' speaking' : ''}`}>
        {person ? <Avatar person={person} size={60} /> : <Icon name="armchair" size={28} color="accent" />}
        {person && muted ? <span className="room-muted"><Icon name="mic-off" size={12} /></span> : null}
      </span>
      <Txt className="room-seat-name" color={person ? 'cream' : 'muted'} lines={1}>{person ? (isMe ? t('room.you') : person.display_name) : t('room.seatN', { n: n + 1 })}</Txt>
    </Press>
  )
}

export function RoomPage() {
  const { t, user } = useApp()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const { id } = useParams()
  const { room, voice, over, setRoom, finish, failed, setMic, reconnect } = useMeeting(id)
  const [micBusy, setMicBusy] = useState(false)
  // Every button sends its change and shows the room as the server returns it.
  const act = useAction((run) => run(), { onSuccess: (next) => next && setRoom(next), refresh: ['/rooms'], quiet: true })
  const send = (run) => act.mutate(run, { onError: (error) => { failed(error); Alert.alert(errorText(error)) } })

  const clubId = over?.code === 'CLUB_MEMBERS_ONLY' ? over.details?.club_id : null
  const join = useAction(() => api.put(`/fan-clubs/${clubId}/membership`), {
    refresh: ['/fan-clubs'],
    // A private club's admins have to say yes first.
    onSuccess: ({ status }) => (status === 'active' ? reconnect() : navigate(`/clubs/${clubId}`, { replace: true })),
  })

  if (over) {
    return (
      <Empty text={over.code === 'ROOM_ENDED' ? t('room.ended') : errorText(over)}>
        {clubId ? <Button icon="user-plus" title={t('room.join')} busy={join.isPending} onClick={() => join.mutate()} /> : null}
        {over.code === 'REMOVED_FROM_ROOM' ? null : <Button kind="secondary" title={t('room.more')} to="/rooms" />}
      </Empty>
    )
  }
  if (!room) return <Loading />

  const mine = room.me
  const seated = mine.is_host || mine.seat !== null
  // With one seat the mic passes to the new fan, so it's never "full" (the client's testing sheet, 19 Dec 2026).
  const full = room.seats.length > 1 && room.seats.every(Boolean)
  const toggleMic = async () => {
    setMicBusy(true)
    try { await setMic(!voice.micOn) } catch (error) { Alert.alert(t(micRefused(error) ? 'room.micBlocked' : 'room.micFailed')) }
    setMicBusy(false)
  }
  const ask = () => send(() => api.put(`/rooms/${id}/seat-request`, {}))
  const decide = (person, action) => send(() => api.post(`/rooms/${id}/people/${person.id}`, { action }))
  // Opens in a new tab, because leaving this page leaves the meeting.
  const openPerson = (person) => window.open(`/u/${person.id}`, '_blank', 'noopener')
  const endForAll = () => Alert.alert(t('room.endTitle'), t('room.endHint'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('room.end'), style: 'destructive', onPress: () => send(async () => { await api.post(`/rooms/${id}/end`, {}); finish({ code: 'ROOM_ENDED' }); return null }) },
  ])
  const manage = (person, extra) => Alert.alert(person.display_name, undefined, [
    { text: t('room.profile'), onPress: () => openPerson(person) }, ...extra,
    { text: t('room.remove'), style: 'destructive', onPress: () => decide(person, 'remove') }, { text: t('common.cancel'), style: 'cancel' },
  ])
  const pressSeat = (person) => {
    if (!person) {
      if (seated) return
      if (mine.asked) Alert.alert(t('room.asked'), t('room.askedHint'))
      else ask()
    } else if (person.id !== user.id) {
      if (mine.can_manage) manage(person, [{ text: t('room.unseat'), onPress: () => decide(person, 'unseat') }])
      else openPerson(person)
    }
  }
  const pressListener = (person) => { if (person.id !== user.id) { if (mine.can_manage) manage(person, []); else openPerson(person) } }
  const isMuted = (person) => (person.id === user.id ? !voice.micOn : voice.muted.includes(person.id))

  return (
    <div className="room-page">
      <div className="room-content">
        <Row className="room-head"><LiveBadge /><Txt kind="small" color="accent" lines={1} className="flex">{room.club.name}</Txt></Row>
        <Txt kind="title" as="h1">{room.title}</Txt>
        {voice.status !== 'connected' && (
          <div className="room-status" role="status">
            <Txt kind="small" color={voice.status === 'failed' ? 'bad' : 'wait'} className="flex">{t(`room.voice.${voice.status}`)}</Txt>
            {voice.status === 'failed' && <Button kind="secondary" icon="refresh-cw" title={t('common.retry')} onClick={reconnect} />}
          </div>
        )}
        {room.host && (
          <Press onClick={() => room.host.id !== user.id && openPerson(room.host)} className="room-host">
            <span className={`room-host-ring${voice.speaking.includes(room.host.id) ? ' speaking' : ''}`}>
              <Avatar person={room.host} size={84} />
              {isMuted(room.host) ? <span className="room-muted"><Icon name="mic-off" size={13} /></span> : null}
            </span>
            <span className="room-host-name"><Txt kind="label" color="cream" lines={1}>{room.host.id === user.id ? t('room.you') : room.host.display_name}</Txt>{room.host.verified && <Verified size={16} />}</span>
            <Txt kind="small" color="accent">{t(room.host_here ? 'room.host' : 'room.hostAway')}</Txt>
          </Press>
        )}
        <div className="room-seats">
          {room.seats.map((person, n) => (
            <Seat key={n} n={n} person={person} isMe={person?.id === user.id} speaking={Boolean(person) && voice.speaking.includes(person.id)} muted={Boolean(person) && isMuted(person)}
              label={person ? person.display_name : t('room.freeSeat', { n: n + 1 })} onClick={() => pressSeat(person)} />
          ))}
        </div>
        {room.requests.length > 0 && (
          <GoldCard className="room-requests">
            <Txt kind="label" color="cream">{t('room.requests', { n: room.requests.length })}</Txt>
            {room.requests.map((person) => (
              <Row key={person.id}>
                <Avatar person={person} size={38} />
                <Txt color="cream" lines={1} className="flex">{person.display_name}</Txt>
                <Press label={t('room.decline', { name: person.display_name })} onClick={() => decide(person, 'decline')} className="room-answer"><Icon name="x" size={18} /></Press>
                <Press label={t('room.accept', { name: person.display_name })} onClick={() => (full ? Alert.alert(t('error.SEATS_FULL')) : decide(person, 'accept'))} className="room-answer yes"><Icon name="check" size={18} /></Press>
              </Row>
            ))}
          </GoldCard>
        )}
        <div className="room-listeners">
          <Txt kind="label" color="cream" as="h2">{t('room.listeners', { n: room.listener_count })}</Txt>
          <div className="room-listener-grid">
            {room.listeners.map((person) => (
              <Press key={person.id} label={person.display_name} onClick={() => pressListener(person)} className="room-listener">
                <Avatar person={person} size={42} />
                <Txt className="room-seat-name" color="muted" lines={1}>{person.id === user.id ? t('room.you') : person.display_name}</Txt>
              </Press>
            ))}
          </div>
        </div>
      </div>
      <div className="room-bar">
        {mine.is_host
          ? <Button kind="danger" icon="x" title={t('room.end')} onClick={endForAll} />
          : <Button kind="secondary" icon="log-out" title={t('room.leave')} onClick={() => navigate(`/clubs/${room.club.id}`, { replace: true })} />}
        {seated ? (
          <>
            {!mine.is_host && <Button kind="secondary" icon="armchair" title={t('room.getUp')} busy={act.isPending} onClick={() => send(() => api.del(`/rooms/${id}/seat`))} />}
            <Button kind={voice.micOn ? 'primary' : 'secondary'} icon={voice.micOn ? 'mic' : 'mic-off'} title={t(voice.micOn ? 'room.micOn' : 'room.micOff')} busy={micBusy} disabled={!voice.canSpeak} onClick={toggleMic} />
          </>
        ) : mine.asked
          ? <Button kind="secondary" icon="hand" title={t('room.cancelAsk')} busy={act.isPending} onClick={() => send(() => api.del(`/rooms/${id}/seat-request`))} />
          : <Button icon="hand" title={t('room.ask')} busy={act.isPending} onClick={ask} />}
      </div>
    </div>
  )
}
