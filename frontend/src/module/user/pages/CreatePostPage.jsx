import { Alert } from '@app/lib/alert'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import { BrandIcon, GoldCard, Verified } from '../components/brand'
import { Stars } from '../components/PostCard'
import { Avatar, Button, Choices, Icon, IconButton, Loading, Notice, Press, Problem, Toggle, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useAction, useErrorText, useGet, useGoBack } from '../hooks'
import { shrinkPhoto } from '../utils'

// Create Post from the client's Excel sheet: where it goes, gallery, camera, links, previews and drafts.
// Matches mobile/src/screens/CreatePost.js, so change both together.

const LIMIT = 2000
const DRAFT = 'post_draft'
const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT) ?? 'null') } catch { return null } }
const writeDraft = (draft) => { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); return true } catch { return false } }
const clearDraft = () => { try { localStorage.removeItem(DRAFT) } catch { /* storage can be blocked */ } }

function Choice({ icon, title, onClick, disabled }) {
  return (
    <Press onClick={onClick} disabled={disabled} label={title} className="create-choice">
      <Icon name={icon} size={24} color="accent" />
      <Txt className="create-choice-text" color="cream">{title}</Txt>
    </Press>
  )
}

function CreatePost({ startClub, startMovie, editing, field }) {
  const { t, pick, user } = useApp()
  const goBack = useGoBack()
  const errorText = useErrorText()
  const fromDraft = !startClub && !startMovie && !editing ? readDraft() : null
  const [club, setClub] = useState(startClub)
  const [body, setBody] = useState(editing?.body ?? fromDraft?.body ?? '')
  const [link, setLink] = useState(editing?.link_url ?? fromDraft?.link ?? '')
  const [movie, setMovie] = useState(startMovie ?? editing?.movie?.id ?? '')
  // 'poll' or 'review' when the post is one of those.
  const [mode, setMode] = useState(editing?.kind === 'review' ? 'review' : null)
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState(['', ''])
  const [rating, setRating] = useState(editing?.rating ?? 0)
  const [announcement, setAnnouncement] = useState(false)
  const [files, setFiles] = useState(fromDraft?.files ?? []) // { key, uri, kind, id, error }
  const [saved, setSaved] = useState(false)
  const gallery = useRef(null)
  // Publish asks where the post goes: everyone, or one of your clubs (the client's testing sheet, 19 Dec 2026).
  const [asking, setAsking] = useState(false)
  const [movieSearch, setMovieSearch] = useState('')
  const [picked, setPicked] = useState(null)
  const movies = useGet('/movies?limit=20').data?.items ?? []
  const myClubs = (useGet('/fan-clubs?mine=true&limit=50').data?.items ?? []).filter((c) => c.membership?.status === 'active')
  const clubsHere = myClubs.filter((c) => (c.field ?? 'movies') === field)
  const found = useGet(`/movies?limit=6&q=${encodeURIComponent(movieSearch.trim())}`, { enabled: mode === 'review' && movieSearch.trim().length >= 2 }).data?.items ?? []
  const movieName = picked && picked.id === movie ? pick(picked, 'title') : pick(movies.find((m) => m.id === movie) ?? {}, 'title')
  // The club of your favourite star is chosen when Publish asks (Everyone is one tap away).
  const starClub = user?.fan_of?.club_id
  useEffect(() => {
    if (startClub || editing || club) return
    const own = clubsHere.find((c) => c.id === starClub)
    if (own) setClub(own)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [starClub, clubsHere.length])
  const uploading = files.some((f) => !f.id && !f.error)
  const hasVideo = files.some((f) => f.kind === 'video')

  // Saves a draft a moment after typing stops.
  useEffect(() => {
    if (editing) return undefined
    const timer = setTimeout(() => {
      const kept = files.filter((f) => f.id).map(({ key, kind, id, uri }) => ({ key, kind, id, uri: uri.startsWith('blob:') ? '' : uri }))
      if (body || link || kept.length) setSaved(writeDraft({ body, link, files: kept }))
    }, 800)
    return () => clearTimeout(timer)
  }, [body, link, files, editing])

  // One at a time, because the server limits how many uploads it handles at once.
  async function addFiles(all) {
    // A post has one video or up to six photos.
    const videos = all.filter((file) => file.type.startsWith('video'))
    let chosen = all
    if (videos.length && (videos.length < all.length || files.length || videos.length > 1)) {
      Alert.alert(t('create.mixHint'))
      chosen = all.length > videos.length && !hasVideo ? all.filter((file) => !file.type.startsWith('video')) : files.length ? [] : videos.slice(0, 1)
    }
    const added = chosen.slice(0, 6 - files.length).map((file, i) => ({
      key: `${Date.now()}-${i}`, uri: URL.createObjectURL(file), kind: file.type.startsWith('video') ? 'video' : 'photo', file,
    }))
    setFiles((all) => [...all, ...added])
    for (const { key, file } of added) {
      const update = (change) => setFiles((all) => all.map((f) => (f.key === key ? { ...f, ...change } : f)))
      try {
        const media = await api.upload(await shrinkPhoto(file), 'post')
        update({ id: media.id, uri: media.url ?? '' })
      } catch (error) {
        update({ error })
      }
    }
  }
  const input = (ref, accept, extra = {}) => (
    <input ref={ref} type="file" hidden accept={accept} {...extra}
      onChange={(e) => { const chosen = [...e.target.files]; e.target.value = ''; if (chosen.length) addFiles(chosen) }} />
  )

  const filled = answers.map((a) => a.trim()).filter(Boolean)
  const publish = useAction(() => (editing
    ? api.patch(`/posts/${editing.id}`, { body: body.trim(), link_url: link.trim() || null, ...(editing.kind === 'review' && rating && { rating }) })
    : api.post('/posts', {
      body: body.trim(),
      media_ids: files.filter((f) => f.id).map((f) => f.id),
      ...(link.trim() && { link_url: link.trim() }),
      ...(movie && { movie_id: movie }),
      ...(club && { club_id: club.id, is_announcement: announcement }),
      ...(mode === 'poll' && { poll: { question: question.trim(), options: filled } }),
      ...(mode === 'review' && { rating }),
      field,
    })), {
    refresh: ['/posts', '/profiles', '/points', '/club-categories'],
    onSuccess: (post) => {
      clearDraft()
      goBack()
      if (post.status === 'pending') Alert.alert(t('post.inReview'))
    },
  })
  const failed = files.find((f) => f.error)
  const ready = mode === 'poll' ? filled.length >= 2
    : mode === 'review' ? Boolean(movie && rating && body.trim())
      : body.trim() || link.trim() || files.some((f) => f.id)
  const canAnnounce = club?.membership?.role === 'admin' && club.membership.permissions?.includes('publish')

  return (
    <div className="create-post">
      {saved && <span className="draft-saved"><Icon name="circle-check" size={16} color="good" /><Txt kind="small">{t('create.draftSaved')}</Txt></span>}
      <GoldCard className="create-editor">
        <div className="create-author">
          <span className="avatar-ring"><Avatar person={user} size={40} /></span>
          <span className="flex">
            <span className="create-name"><Txt kind="label" color="cream" lines={1}>{user?.display_name}</Txt>{user?.subscription?.verified_badge && <Verified size={16} label={t('post.verified')} />}</span>
            <Txt kind="small" color="muted" lines={1}>@{user?.username}{user?.designation ? <span className="hashtag">{'  ·  '}{pick(user.designation, 'name')}</span> : null}</Txt>
          </span>
        </div>
        <textarea className="create-input" value={body} onChange={(e) => setBody(e.target.value)} placeholder={t(mode === 'review' ? 'create.reviewPlaceholder' : 'create.placeholder')} maxLength={LIMIT}
          autoFocus aria-label={t('create.placeholder')} />
        <Txt kind="small" color="muted" className="create-counter">{body.length}/{LIMIT}</Txt>
      </GoldCard>

      {!editing && (
        <div className="create-choices">
          {/* One button for photos and videos. On phones the browser offers the camera too (the client's testing sheet). */}
          <Choice icon="image-plus" title={t('create.media')} disabled={uploading || files.length >= 6 || hasVideo || mode === 'poll'} onClick={() => gallery.current.click()} />
          <Choice icon="chart-bar" title={t('create.poll')} disabled={files.length > 0} onClick={() => setMode(mode === 'poll' ? null : 'poll')} />
          <Choice icon="clapperboard" title={t('create.review')} onClick={() => setMode(mode === 'review' ? null : 'review')} />
        </div>
      )}

      {mode === 'poll' && (
        <GoldCard className="create-extra">
          <Txt kind="label" color="cream">{t('create.poll')}</Txt>
          <input className="create-answer" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('create.pollQuestion')} maxLength={200} aria-label={t('create.pollQuestion')} />
          {answers.map((answer, i) => (
            <div key={i} className="create-answer-row">
              <input className="create-answer flex" value={answer} onChange={(e) => setAnswers((all) => all.map((a, j) => (j === i ? e.target.value : a)))}
                placeholder={t('create.pollAnswer', { n: i + 1 })} maxLength={80} aria-label={t('create.pollAnswer', { n: i + 1 })} />
              {answers.length > 2 && <IconButton icon="x" size={16} color="muted" label={t('common.remove')} onClick={() => setAnswers((all) => all.filter((_, j) => j !== i))} />}
            </div>
          ))}
          {answers.length < 4 && <Button kind="secondary" icon="plus" title={t('create.pollAdd')} onClick={() => setAnswers((all) => [...all, ''])} />}
        </GoldCard>
      )}

      {mode === 'review' && (
        <GoldCard className="create-extra">
          <Txt kind="label" color="cream">{t('create.reviewStars')}</Txt>
          <div className="star-picker" role="radiogroup">
            {[1, 2, 3, 4, 5].map((n) => (
              <Press key={n} role="radio" aria-checked={rating === n} label={`${n} / 5`} onClick={() => setRating(n)} className={n <= rating ? 'star-pick on' : 'star-pick'}>★</Press>
            ))}
          </div>
          {rating ? <Stars value={rating} size={14} /> : null}
          {!editing && (
            <>
              <Txt kind="label" color="cream">{t('create.reviewFilm')}</Txt>
              {movie && movieName ? (
                <Press onClick={() => setMovie('')} className="film-chosen"><Icon name="clapperboard" size={18} color="accent" /><Txt kind="label" color="cream" lines={1} className="flex">{movieName}</Txt><Icon name="x" size={16} color="muted" /></Press>
              ) : (
                <>
                  <input className="create-answer" value={movieSearch} onChange={(e) => setMovieSearch(e.target.value)} placeholder={t('create.reviewFilmHint')} aria-label={t('create.reviewFilm')} />
                  {found.map((m) => <Press key={m.id} onClick={() => { setMovie(m.id); setPicked(m); setMovieSearch('') }} className="film-option"><Txt color="cream" lines={1}>{pick(m, 'title')}</Txt></Press>)}
                </>
              )}
            </>
          )}
        </GoldCard>
      )}
      {input(gallery, 'image/jpeg,image/png,image/webp,video/mp4', { multiple: true })}

      {/* One link, Instagram or YouTube, like the registration form (the client's testing sheet). */}
      {mode !== 'poll' && (
        <label className="create-link-row">
          <BrandIcon name="instagram" size={22} /><BrandIcon name="youtube" size={22} />
          <input className="create-link-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder={t('create.linkHint')}
            inputMode="url" autoCapitalize="none" spellCheck={false} aria-label={t('post.link')} />
        </label>
      )}

      {files.length > 0 && (
        <GoldCard className="create-previews">
          {files.map((file) => (
            <div key={file.key} className="create-preview">
              {file.kind === 'photo' && file.uri ? <img src={file.uri} alt="" /> : <span className="create-video"><Icon name="play" size={28} color="cream" /></span>}
              {!file.id && !file.error && <span className="create-uploading"><Txt kind="small" color="onImage">{t('post.uploading')}</Txt></span>}
              <span className="create-remove"><IconButton icon="x" size={16} color="cream" label={t('common.remove')} onClick={() => setFiles((all) => all.filter((f) => f.key !== file.key))} /></span>
            </div>
          ))}
        </GoldCard>
      )}
      {failed && <Notice bad>{errorText(failed.error)}</Notice>}

      {!editing && movies.length > 0 && <Choices scroll optional label={t('post.movie')} options={movies.map((m) => ({ id: m.id, name: pick(m, 'title') }))} value={movie} onChange={setMovie} />}
      {canAnnounce && <Toggle label={t('club.makeAnnouncement')} hint={t('club.makeAnnouncementHint')} value={announcement} onChange={setAnnouncement} />}

      <Button icon={editing ? 'check' : 'send'} title={t(editing ? 'common.save' : 'create.publish')} busy={publish.isPending} disabled={!ready || uploading}
        onClick={() => (editing || startClub ? publish.mutate() : setAsking(true))} className="create-publish" />
      {asking && (
        <div className="sheet-wrap" role="dialog" aria-modal="true" aria-label={t('create.postWhere')}>
          <button type="button" className="sheet-shade" aria-label={t('common.close')} onClick={() => setAsking(false)} />
          <div className="sheet">
            <Txt kind="heading" color="cream" as="h2">{t('create.postWhere')}</Txt>
            <div className="where-list" role="radiogroup">
              {[null, ...clubsHere].map((c) => {
                const on = (club?.id ?? null) === (c?.id ?? null)
                return (
                  <Press key={c?.id ?? 'everyone'} role="radio" aria-checked={on} onClick={() => setClub(c)} className={on ? 'where where-on' : 'where'}>
                    <Icon name={c ? 'users-round' : 'globe'} size={18} color={on ? 'accent' : 'cream'} />
                    <Txt color={on ? 'accent' : 'cream'} className="flex" lines={1}>{c ? c.name : t('create.everyone')}</Txt>
                    {on && <Icon name="check" size={18} color="accent" />}
                  </Press>
                )
              })}
            </div>
            <Button icon="send" title={t('create.publish')} busy={publish.isPending} onClick={() => { setAsking(false); publish.mutate() }} />
          </div>
        </div>
      )}
      {!editing && <Button kind="secondary" icon="save" title={t('create.saveDraft')} disabled={!ready} onClick={() => { writeDraft({ body, link, files: files.filter((f) => f.id) }); goBack() }} className="create-draft" />}
    </div>
  )
}

export function CreatePostPage() {
  const [params] = useSearchParams()
  // Editing one of your posts (from its menu): only the text, link and stars can change.
  const edit = useLocation().state?.edit ?? null
  const clubId = params.get('club')
  const club = useGet(`/fan-clubs/${clubId}`, { enabled: Boolean(clubId) })
  if (clubId && club.isPending) return <Loading />
  if (clubId && club.error) return <Problem error={club.error} onRetry={club.refetch} />
  return <CreatePost startClub={clubId ? club.data : null} startMovie={params.get('movie')} editing={edit} field={params.get('field') === 'cricket' ? 'cricket' : 'movies'} />
}
