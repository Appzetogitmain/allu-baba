import { Alert } from '@app/lib/alert'
import { useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import PagedList from '../components/PagedList'
import PostCard from '../components/PostCard'
import { PersonRow } from '../components/shared'
import { Verified } from '../components/brand'
import { Avatar, Button, Choices, Field, Icon, IconButton, Loading, Page, Press, Problem, Row, Status, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useAction, useDelayed, useFormat, useGet, useGoBack, useMemberOnly, usePaged } from '../hooks'
import { shrinkPhoto } from '../utils'

const renderPost = (post) => <PostCard post={post} />

export function SavedPage() {
  const { t } = useApp()
  return <PagedList result={usePaged('/posts/saved')} gap={false} renderItem={renderPost} empty={t('post.noSaved')} />
}

export function SearchPage() {
  const [params] = useSearchParams()
  const tag = params.get('tag')
  // A new topic starts a new search.
  return <Search key={tag} tag={tag} />
}

/**
 * ALLU BABA Search: one box, like Google, that finds people, clubs and posts together (the client's testing sheet,
 * 19 Dec 2026). Matches SearchScreen in the app.
 */
function Search({ tag }) {
  const { t } = useApp()
  const [text, setText] = useState(tag ? `#${tag}` : '')
  const q = useDelayed(text.trim())
  const isTag = q.startsWith('#')
  const enabled = q.length >= 2
  const name = encodeURIComponent(q.replace(/^[#@]/, ''))
  const posts = usePaged('/posts', isTag ? { tag: q.slice(1) } : { q }, { enabled })
  const people = useGet(`/profiles?limit=5&q=${name}`, { enabled: enabled && !isTag }).data?.items ?? []
  const clubs = useGet(`/fan-clubs?limit=5&q=${name}`, { enabled: enabled && !isTag }).data?.items ?? []
  return (
    <div className="screen">
      <div className="search-panel">
        <label className="search-box">
          <Icon name="search" size={20} color="accent" />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('search.allu')} autoFocus={!tag} maxLength={50} aria-label={t('search.allu')} />
        </label>
      </div>
      {!enabled ? <Txt color="muted" className="padded">{t('search.start')}</Txt> : (
        <PagedList result={posts} gap={false} renderItem={renderPost} empty={people.length || clubs.length ? null : t('search.none')}
          header={(
            <div className="search-groups">
              {people.length > 0 && <div><Txt kind="label" color="cream" as="h2" className="search-head">{t('search.people')}</Txt>{people.map((person) => <PersonRow key={person.id} person={person} />)}</div>}
              {clubs.length > 0 && (
                <div>
                  <Txt kind="label" color="cream" as="h2" className="search-head">{t('tabs.Clubs')}</Txt>
                  {clubs.map((club) => (
                    <Press key={club.id} to={`/clubs/${club.id}`} className="search-club">
                      <Avatar person={{ display_name: club.name, avatar_url: club.photo_url }} size={40} />
                      <span className="flex"><Txt kind="label" color="cream" lines={1}>{club.name}</Txt><Txt kind="small" color="muted">{t('club.members', { n: club.member_count })}</Txt></span>
                    </Press>
                  ))}
                </div>
              )}
              {posts.items.length > 0 && <Txt kind="label" color="cream" as="h2" className="search-head">{t('search.posts')}</Txt>}
            </div>
          )} />
      )}
    </div>
  )
}

function Comment({ comment, postId, onReply, isReply }) {
  const { t } = useApp()
  const { ago } = useFormat()
  const navigate = useNavigate()
  const memberOnly = useMemberOnly()
  const [open, setOpen] = useState(false)
  const replies = usePaged(`/posts/${postId}/comments`, { parent_id: comment.id }, { enabled: open })
  const remove = useAction(() => api.del(`/comments/${comment.id}`), { refresh: [`/posts/${postId}`] })
  const like = useAction(
    () => (comment.my_reaction ? api.del(`/reactions/comment/${comment.id}`) : api.put(`/reactions/comment/${comment.id}`, { reaction: 'like' })),
    { refresh: [`/posts/${postId}/comments`] })

  const menu = () => (comment.is_mine
    ? Alert.alert(t('comment.delete'), undefined, [
      { text: t('common.cancel'), style: 'cancel' }, { text: t('common.delete'), style: 'destructive', onPress: () => remove.mutate() },
    ])
    : memberOnly(() => navigate(`/report/comment/${comment.id}`)))

  return (
    <div className={`comment${isReply ? ' comment-reply' : ''}`}>
      <Row className="top">
        <Press to={`/u/${comment.author.id}`} label={comment.author.display_name}><Avatar person={comment.author} size={34} /></Press>
        <div className="flex">
          <Txt kind="small">
            <span className="bold">{comment.author.display_name}</span>{comment.author.verified && <> <Verified size={14} label={t('post.verified')} /></>}{'  '}<span className="muted">{ago(comment.created_at)}</span>
          </Txt>
          {comment.body ? <Txt>{comment.body}</Txt> : null}
          {comment.image ? <img src={comment.image.url} alt={t('comment.photo')} className="comment-image" loading="lazy"
            style={{ aspectRatio: comment.image.width && comment.image.height ? `${comment.image.width} / ${comment.image.height}` : '1' }} /> : null}
          {comment.sticker ? <img src={comment.sticker.url} alt={comment.sticker.name} className="comment-sticker" loading="lazy" /> : null}
          {comment.status === 'pending' && <Status value="pending" />}
        </div>
        <IconButton icon={comment.is_mine ? 'trash-2' : 'flag'} size={17} color="muted" label={t(comment.is_mine ? 'comment.delete' : 'report.title')} onClick={menu} />
      </Row>
      {comment.status === 'published' && (
        <Row className="comment-actions">
          <Press className="text-button" aria-pressed={Boolean(comment.my_reaction)} disabled={like.isPending} onClick={() => memberOnly(() => like.mutate())}>
            <Txt kind="small" color={comment.my_reaction ? 'accent' : 'muted'}>{t('reaction.like')} {comment.reaction_count > 0 ? comment.reaction_count : ''}</Txt>
          </Press>
          <Press className="text-button" onClick={() => memberOnly(() => onReply(comment))}><Txt kind="small" color="muted">{t('comment.reply')}</Txt></Press>
          {comment.reply_count > 0 && (
            <Press className="text-button" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Txt kind="small" color="accent">{open ? t('comment.hide') : t('comment.show', { n: comment.reply_count })}</Txt>
            </Press>
          )}
        </Row>
      )}
      {open && replies.items.map((item) => <Comment key={item.id} comment={item} postId={postId} onReply={onReply} isReply />)}
      {open && replies.hasNextPage && (
        <Button kind="secondary" title={t('common.more')} busy={replies.isFetchingNextPage} onClick={() => replies.fetchNextPage()} />
      )}
    </div>
  )
}

export function PostPage() {
  const { t } = useApp()
  const { id } = useParams()
  const memberOnly = useMemberOnly()
  const post = useGet(`/posts/${id}`)
  const comments = usePaged(`/posts/${id}/comments`, {}, { enabled: Boolean(post.data) })
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState(null)
  // A photo to send with the comment: { uri } while uploading, then { uri, id }.
  const [photo, setPhoto] = useState(null)
  const [tray, setTray] = useState(false)
  const stickers = useGet('/stickers', { enabled: tray }).data?.items ?? []
  const fileInput = useRef(null)

  const send = useAction((stickerId) => api.post(`/posts/${id}/comments`, {
    body: stickerId ? '' : text.trim(),
    ...(replyTo && { parent_id: replyTo.id }),
    ...(stickerId ? { sticker_id: stickerId } : photo?.id && { media_id: photo.id }),
  }), {
    refresh: [`/posts/${id}`],
    onSuccess: (result, stickerId) => {
      if (!stickerId) { setText(''); setPhoto(null) }
      setTray(false)
      setReplyTo(null)
      if (result.status === 'pending') Alert.alert(t('post.inReview'))
    },
  })
  const upload = useAction(async (file) => api.upload(await shrinkPhoto(file), 'post'), {
    onSuccess: (media) => setPhoto((current) => current && { ...current, id: media.id }),
    onError: () => setPhoto(null),
  })
  const choosePhoto = (file) => {
    if (!file) return
    setTray(false)
    setPhoto({ uri: URL.createObjectURL(file) })
    upload.mutate(file)
  }
  const canSend = (text.trim() || photo?.id) && !upload.isPending && !send.isPending

  if (post.isPending) return <Loading />
  if (post.error) return <Problem error={post.error} onRetry={post.refetch} />
  return (
    <div className="screen">
      <PagedList result={comments} gap={false} empty={t('comment.empty')} header={<PostCard post={post.data} detail />}
        renderItem={(comment) => <Comment comment={comment} postId={id} onReply={setReplyTo} />} />
      {post.data.status === 'published' && (
        <form className="composer" onSubmit={(e) => { e.preventDefault(); if (canSend) memberOnly(() => send.mutate()) }}>
          {replyTo && (
            <Row>
              <Txt kind="small" color="muted" className="flex">{t('comment.replying', { name: replyTo.author.display_name })}</Txt>
              <IconButton icon="x" size={18} label={t('common.cancel')} onClick={() => setReplyTo(null)} />
            </Row>
          )}
          {photo && (
            <Row className="comment-photo-preview">
              <img src={photo.uri} alt="" />
              {!photo.id && <Txt kind="small" color="muted">{t('post.uploading')}</Txt>}
              <IconButton icon="x" size={16} label={t('common.remove')} onClick={() => setPhoto(null)} />
            </Row>
          )}
          {tray && (
            <div className="sticker-tray">
              {stickers.length === 0 ? <Txt kind="small" color="muted">{t('comment.noStickers')}</Txt> : stickers.map((sticker) => (
                <Press key={sticker.id} label={t('comment.sendSticker', { name: sticker.name })} disabled={send.isPending}
                  onClick={() => memberOnly(() => send.mutate(sticker.id))} className="sticker-choice">
                  <img src={sticker.url} alt="" />
                </Press>
              ))}
            </div>
          )}
          <input ref={fileInput} type="file" hidden accept="image/jpeg,image/png,image/webp"
            onChange={(e) => { const [file] = e.target.files; e.target.value = ''; choosePhoto(file) }} />
          <Row>
            <IconButton icon="image-plus" size={20} color="muted" label={t('comment.addPhoto')} onClick={() => memberOnly(() => fileInput.current.click())} />
            <IconButton icon="sticker" size={20} color={tray ? 'accent' : 'muted'} label={t('comment.stickers')} onClick={() => memberOnly(() => setTray(!tray))} />
            <textarea className="comment-input" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('comment.write')} aria-label={t('comment.write')} maxLength={1000} />
            <IconButton type="submit" icon="send" color={canSend ? 'accent' : 'muted'} label={t('comment.send')} />
          </Row>
        </form>
      )}
    </div>
  )
}



export { CreatePostPage } from './CreatePostPage'

const REPORT_REASONS = ['spam', 'harassment', 'hate', 'nudity', 'violence', 'impersonation', 'scam', 'copyright', 'other']

export function ReportPage() {
  const { t } = useApp()
  const goBack = useGoBack()
  const { type, id } = useParams()
  const [category, setCategory] = useState('')
  const [details, setDetails] = useState('')
  const send = useAction(() => api.post('/reports', { target_type: type, target_id: id, category, details: details.trim() }), {
    onSuccess: () => {
      goBack()
      Alert.alert(t('report.thanks'), t('report.thanksHint'))
    },
  })
  return (
    <Page>
      <Choices label={t('report.why')} options={REPORT_REASONS.map((key) => ({ id: key, name: t(`report.${key}`) }))} value={category} onChange={setCategory} />
      <Field label={t('report.details')} value={details} onChange={setDetails} multiline maxLength={1000} hint={t('common.optional')} />
      <Button title={t('report.send')} busy={send.isPending} disabled={!category} onClick={() => send.mutate()} />
    </Page>
  )
}
