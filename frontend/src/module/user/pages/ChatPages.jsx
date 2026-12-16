import { Alert } from '@app/lib/alert'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, query } from '../api/client'
import PagedList from '../components/PagedList'
import { PersonRow } from '../components/shared'
import { Avatar, Button, Icon, IconButton, Loading, Press, Problem, Row, Spinner, TextTabs, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useAction, useFormat, useGet, useMemberOnly, usePaged } from '../hooks'
import { shrinkPhoto } from '../utils'

// Friends and private chat (the client's request of 16 Dec 2026). Matches ChatScreens.js in the app.

const REFRESH = ['/profiles', '/friends', '/chats']

/** On someone's profile: add as a friend, answer their request, or write to them. */
export function FriendActions({ profile }) {
  const { t } = useApp()
  const memberOnly = useMemberOnly()
  const ask = useAction(() => api.put(`/friends/${profile.id}`, {}), { refresh: REFRESH })
  const remove = useAction(() => api.del(`/friends/${profile.id}`), { refresh: REFRESH })
  const decline = useAction(() => api.post(`/friends/requests/${profile.id}`, { accept: false }), { refresh: REFRESH })
  const status = profile.friend_status ?? 'none'
  const confirm = (title, hint) => Alert.alert(t(title), hint && t(hint, { name: profile.display_name }), [
    { text: t('common.cancel'), style: 'cancel' }, { text: t(title), style: 'destructive', onPress: () => remove.mutate() },
  ])
  if (status === 'friends') {
    return (
      <div className="profile-actions">
        <Button icon="message-circle" title={t('chat.message')} to={`/chats/${profile.id}`} className="profile-action" />
        <Button kind="secondary" icon="user-check" title={t('friend.friends')} busy={remove.isPending} onClick={() => confirm('friend.remove', 'friend.removeHint')} className="profile-action" />
      </div>
    )
  }
  if (status === 'asking') {
    return (
      <>
        <Txt kind="small" color="accent">{t('friend.wants', { name: profile.display_name })}</Txt>
        <div className="profile-actions">
          <Button icon="user-check" title={t('common.accept')} busy={ask.isPending} onClick={() => ask.mutate()} className="profile-action" />
          <Button kind="secondary" title={t('common.decline')} busy={decline.isPending} onClick={() => decline.mutate()} className="profile-action" />
        </div>
      </>
    )
  }
  return status === 'asked'
    ? <Button kind="secondary" icon="check" title={t('friend.asked')} busy={remove.isPending} onClick={() => confirm('friend.cancel')} />
    : <Button icon="user-plus" title={t('friend.add')} busy={ask.isPending} onClick={() => memberOnly(() => ask.mutate())} />
}

/** What a chat's last message says in the list. */
const preview = (t, last) => {
  if (!last) return ''
  const text = { photo: last.text || t('chat.photo'), sticker: t('chat.sticker'), deleted: t('chat.deleted') }[last.kind] ?? last.text
  return last.mine ? t('chat.you', { text }) : text
}

export function ChatsPage() {
  const { t } = useApp()
  const { ago } = useFormat()
  const [params, setParams] = useSearchParams()
  const tab = ['friends', 'requests'].includes(params.get('tab')) ? params.get('tab') : 'chats'
  const setTab = (next) => setParams({ tab: next }, { replace: true })
  const counts = useGet('/chats/unread', { refetchInterval: 15_000 }).data
  const answer = useAction(({ id, accept }) => api.post(`/friends/requests/${id}`, { accept }), { refresh: REFRESH })
  const chats = usePaged('/chats', {}, { enabled: tab === 'chats', refetchInterval: 10_000 })
  const friends = usePaged('/friends', {}, { enabled: tab === 'friends' })
  const requests = usePaged('/friends/requests', {}, { enabled: tab === 'requests' })
  return (
    <>
      <TextTabs value={tab} onChange={setTab} options={[
        { id: 'chats', name: t('chat.title') }, { id: 'friends', name: t('friend.friends') },
        { id: 'requests', name: counts?.requests ? `${t('friend.requests')} (${counts.requests})` : t('friend.requests') },
      ]} />
      {tab === 'chats' && (
        <PagedList result={chats} gap={false} empty={t('chat.empty')} emptyAction={<Button kind="secondary" icon="users-round" title={t('friend.see')} onClick={() => setTab('friends')} />}
          renderItem={(item) => (
            <Press to={`/chats/${item.person.id}`} className="chat-row">
              <Avatar person={item.person} size={50} />
              <span className="flex">
                <span className="chat-row-line"><Txt kind="label" color="cream" lines={1} className="flex">{item.person.display_name}</Txt><Txt className="chat-time" color={item.unread ? 'accent' : 'muted'}>{ago(item.last_at)}</Txt></span>
                <span className="chat-row-line">
                  <Txt kind="small" color={item.unread ? 'cream' : 'muted'} lines={1} className={`flex${item.unread ? ' bold' : ''}`}>{preview(t, item.last)}</Txt>
                  {item.unread > 0 && <span className="chat-count">{item.unread > 99 ? '99+' : item.unread}</span>}
                </span>
              </span>
            </Press>
          )} />
      )}
      {tab === 'friends' && (
        <PagedList result={friends} gap={false} empty={t('friend.empty')} emptyAction={<Button kind="secondary" icon="map-pin" title={t('nearby.title')} to="/nearby" />}
          renderItem={(person) => <PersonRow person={person}><IconButton icon="message-circle" color="accent" label={t('chat.with', { name: person.display_name })} to={`/chats/${person.id}`} /></PersonRow>} />
      )}
      {tab === 'requests' && (
        <PagedList result={requests} gap={false} empty={t('friend.noRequests')} renderItem={(person) => (
          <div>
            <PersonRow person={person} />
            <Row className="person-actions">
              <Button title={t('common.accept')} disabled={answer.isPending} onClick={() => answer.mutate({ id: person.id, accept: true })} />
              <Button kind="secondary" title={t('common.decline')} disabled={answer.isPending} onClick={() => answer.mutate({ id: person.id, accept: false })} />
            </Row>
          </div>
        )} />
      )}
    </>
  )
}

/** One message. A day line shows above the first message of each day. */
function Bubble({ message, day, time, seen, waiting, onOptions }) {
  const { t } = useApp()
  const { image, sticker, mine } = message
  return (
    <>
      {day ? <Txt className="chat-day" color="muted">{day}</Txt> : null}
      <div className={`chat-line${mine ? ' mine' : ''}`}>
        <div className={`chat-bubble${sticker ? ' is-sticker' : ''}${waiting ? ' waiting' : ''}`}>
          {image ? <img src={image.url} alt={t('chat.photo')} className="chat-image" style={image.width && image.height ? { aspectRatio: Math.max(0.6, image.width / image.height) } : undefined} /> : null}
          {sticker ? <img src={sticker.url} alt={sticker.name} className="chat-sticker" /> : null}
          {message.deleted ? <Txt kind="small" className="chat-deleted">{t('chat.deleted')}</Txt> : message.body ? <Txt className="chat-text">{message.body}</Txt> : null}
          <Txt className="chat-time">{waiting ? t('chat.sending') : seen ? `${time} · ${t('chat.seen')}` : time}</Txt>
        </div>
        {onOptions ? <IconButton icon="ellipsis-vertical" size={16} color="muted" label={t('chat.options')} onClick={onOptions} className="chat-options" /> : null}
      </div>
    </>
  )
}

export function ChatPage() {
  const { id } = useParams()
  return <Chat key={id} id={id} />
}

function Chat({ id }) {
  const { t, language } = useApp()
  const { date } = useFormat()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const path = `/chats/with/${id}`
  const chat = useGet(path, { refetchInterval: 6000 })
  const list = useInfiniteQuery({
    queryKey: ['list', `${path}/messages`],
    queryFn: ({ pageParam }) => api.get(`${path}/messages${query({ before: pageParam })}`),
    initialPageParam: undefined,
    getNextPageParam: (last) => (last.hasMore ? last.items.at(-1).id : undefined),
    refetchInterval: 3000,
  })
  // Oldest first, as they are shown.
  const messages = useMemo(() => {
    const seen = new Map()
    for (const page of list.data?.pages ?? []) for (const m of page.items) if (!seen.has(m.id)) seen.set(m.id, m)
    return [...seen.values()].reverse()
  }, [list.data])

  const [text, setText] = useState('')
  const [photo, setPhoto] = useState(null) // { uri } while uploading, then { uri, id }
  const [tray, setTray] = useState(false)
  const stickers = useGet('/stickers', { enabled: tray }).data?.items ?? []
  const file = useRef(null)
  const box = useRef(null)

  // Opening the chat, and every new message while it is open, marks it as read.
  const newest = messages.findLast((m) => !m.mine)?.id
  useEffect(() => {
    if (!newest) return
    api.post(`${path}/read`, {}).then(() => {
      queryClient.invalidateQueries({ queryKey: ['get', '/chats/unread'] })
      queryClient.invalidateQueries({ queryKey: ['list', '/chats'] })
    }).catch(() => {})
  }, [newest, path, queryClient])

  const send = useAction(({ body, image, sticker }) => api.post(`${path}/messages`, { body, ...(image && { media_id: image.id }), ...(sticker && { sticker_id: sticker.id }) }), {
    onSuccess: async () => { await list.refetch(); queryClient.invalidateQueries({ queryKey: ['list', '/chats'] }) },
  })

  // Stays at the newest message, unless someone scrolled up to read older ones.
  const atEnd = useRef(true)
  const last = messages.at(-1)?.id
  useLayoutEffect(() => { if (box.current && (atEnd.current || send.isPending)) box.current.scrollTop = box.current.scrollHeight }, [last, send.isPending, chat.data?.can_write])
  // Older messages are added above, so the place someone is reading stays where it was.
  const height = useRef(0)
  const first = messages[0]?.id
  useLayoutEffect(() => {
    const el = box.current
    if (el && !atEnd.current && height.current) el.scrollTop += el.scrollHeight - height.current
    height.current = 0
  }, [first])
  const loadOlder = () => { if (list.hasNextPage && !list.isFetchingNextPage) { height.current = box.current.scrollHeight; list.fetchNextPage() } }
  const scrolled = (e) => {
    const el = e.currentTarget
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    if (el.scrollTop < 200) loadOlder()
  }

  const upload = useAction(async (chosen) => api.upload(await shrinkPhoto(chosen), 'post'), { onSuccess: (media) => setPhoto((current) => current && { ...current, id: media.id }) })
  const choosePhoto = (chosen) => {
    if (!chosen) return
    setTray(false)
    setPhoto({ uri: URL.createObjectURL(chosen) })
    upload.mutate(chosen, { onError: () => setPhoto(null) })
  }
  const canSend = (text.trim() || photo?.id) && !upload.isPending && !send.isPending
  const sendText = () => {
    if (!canSend) return
    const message = { body: text.trim(), image: photo }
    setText(''); setPhoto(null); setTray(false)
    // A message that could not be sent goes back into the box.
    send.mutate(message, { onError: () => { setText(message.body); setPhoto(message.image) } })
  }
  const remove = useAction((messageId) => api.del(`/chats/messages/${messageId}`), { refresh: ['/chats'] })
  const options = (message) => (message.mine
    ? Alert.alert(t('chat.delete'), t('chat.deleteHint'), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('chat.delete'), style: 'destructive', onPress: () => remove.mutate(message.id) }])
    : Alert.alert(t('report.title'), t('chat.reportHint'), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('report.title'), style: 'destructive', onPress: () => navigate(`/report/message/${message.id}`) }]))

  const clock = useMemo(() => new Intl.DateTimeFormat({ te: 'te-IN', hi: 'hi-IN' }[language] ?? 'en-IN', { hour: 'numeric', minute: '2-digit' }), [language])
  if (chat.isPending || list.isPending) return <Loading />
  if (chat.error || (list.error && !list.data)) return <Problem error={chat.error ?? list.error} onRetry={() => (chat.error ? chat.refetch() : list.refetch())} />

  const { person } = chat.data
  const waiting = send.isPending ? send.variables : null
  const readUntil = chat.data.read_until ? new Date(chat.data.read_until) : null
  const lastMine = messages.findLast((m) => m.mine)
  return (
    <div className="chat">
      <Press to={`/u/${id}`} className="chat-person"><Avatar person={person} size={36} /><Txt kind="label" color="cream" as="h1" lines={1}>{person.display_name}</Txt></Press>
      <div className="chat-messages" ref={box} onScroll={scrolled} role="log" aria-live="polite">
        {list.isFetchingNextPage && <span className="chat-older"><Spinner /></span>}
        {!list.hasNextPage && <Txt kind="small" color="muted" className="chat-start">{t(messages.length ? 'chat.start' : 'chat.sayHello', { name: person.display_name })}</Txt>}
        {messages.map((m, i) => {
          const day = date(m.created_at)
          return (
            <Bubble key={m.id} message={m} day={!messages[i - 1] || date(messages[i - 1].created_at) !== day ? day : null} time={clock.format(new Date(m.created_at))}
              seen={m.id === lastMine?.id && readUntil !== null && readUntil >= new Date(m.created_at)} onOptions={m.deleted ? null : () => options(m)} />
          )
        })}
        {waiting && <Bubble waiting message={{ mine: true, body: waiting.body, image: waiting.image && { url: waiting.image.uri }, sticker: waiting.sticker }} />}
      </div>
      {chat.data.can_write ? (
        <form className="chat-composer" onSubmit={(e) => { e.preventDefault(); sendText() }}>
          {photo && (
            <Row className="comment-photo-preview">
              <img src={photo.uri} alt="" /><Txt kind="small" color="muted" className="flex">{photo.id ? '' : t('post.uploading')}</Txt>
              <IconButton icon="x" size={16} label={t('common.remove')} onClick={() => setPhoto(null)} />
            </Row>
          )}
          {tray && (
            <div className="sticker-tray">
              {stickers.length === 0 ? <Txt kind="small" color="muted">{t('comment.noStickers')}</Txt> : stickers.map((sticker) => (
                <Press key={sticker.id} label={t('comment.sendSticker', { name: sticker.name })} disabled={send.isPending} onClick={() => { setTray(false); send.mutate({ body: '', sticker }) }} className="sticker-choice"><img src={sticker.url} alt="" /></Press>
              ))}
            </div>
          )}
          <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { const [chosen] = e.target.files; e.target.value = ''; choosePhoto(chosen) }} />
          <Row>
            <IconButton icon="image-plus" size={20} color="muted" label={t('comment.addPhoto')} onClick={() => file.current.click()} />
            <IconButton icon="sticker" size={20} color={tray ? 'accent' : 'muted'} label={t('comment.stickers')} onClick={() => setTray(!tray)} />
            {/* Enter sends with a keyboard; Shift and Enter starts a new line. */}
            <textarea className="chat-input" rows={1} value={text} maxLength={2000} placeholder={t('chat.write')} aria-label={t('chat.write')} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendText() } }} />
            <button type="submit" className="chat-send" aria-label={t('comment.send')} disabled={!canSend}><Icon name="send" size={19} /></button>
          </Row>
        </form>
      ) : (
        <div className="chat-composer">
          <Txt kind="small" color="muted" className="centered">{t('chat.notFriends', { name: person.display_name })}</Txt>
          <Button kind="secondary" icon="user-round" title={t('room.profile')} to={`/u/${id}`} />
        </div>
      )}
    </div>
  )
}
