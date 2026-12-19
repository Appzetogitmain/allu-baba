import { Alert } from '@app/lib/alert'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/client'
import PagedList from '../components/PagedList'
import { VoicePlayer, VoiceRecorder } from '../components/VoiceNote'
import { Avatar, Button, Choices, Field, Icon, IconButton, Loading, Notice, Page, Press, Problem, Row, Section, Status, Toggle, Txt } from '../components/ui'
import { useApp } from '../context/appContext'
import { useAction, useFormat, useGet, useGoBack, useJobCategories, usePaged, usePlanOnly, useStartChat } from '../hooks'
import { inDays, time12 } from '../utils'

// Film jobs as the client's testing sheet (19 Dec 2026) describes them: day jobs on a shoot posted by an agent,
// each with a Job ID. Fans apply with their name and age, and say whether the amount and timing suit them.

function JobRow({ job, mine }) {
  const { t, pick } = useApp()
  const { date } = useFormat()
  return (
    <Press to={`/jobs/${job.id}`} className="job">
      <Row className="job-top">
        {job.job_no ? <Txt kind="small" color="accent" className="strong">#{job.job_no}</Txt> : null}
        <Txt kind="small" color="muted" className="flex">{pick(job, 'category')}</Txt>
        {mine && <Status value={job.status} />}
      </Row>
      <Txt kind="heading">{job.movie}</Txt>
      <Txt>{[job.amount, date(job.work_date)].filter(Boolean).join(' · ')}</Txt>
      <Txt kind="small" color="muted">
        {[job.location, job.pickup_time && t('jobs.pickup', { time: time12(job.pickup_time), drop: time12(job.drop_time) })].filter(Boolean).join(' · ')}
      </Txt>
      {mine && <Txt kind="small" color="accent">{t('jobs.appliedCount', { count: job.applicants ?? 0 })}</Txt>}
      {mine && job.review_reason ? <Txt kind="small">{job.review_reason}</Txt> : null}
    </Press>
  )
}

export function JobsPage() {
  const { t, settings } = useApp()
  const planOnly = usePlanOnly('job_posting_requires_subscription')
  const categories = useJobCategories()
  const navigate = useNavigate()
  const [category, setCategory] = useState('')
  return (
    <PagedList grid result={usePaged('/jobs', { category_id: category })}
      empty={t('jobs.empty')} renderItem={(job) => <JobRow job={job} />}
      header={
        <div>
          {settings.job_submissions_enabled && (
            <div className="tools"><Button icon="plus" title={t('jobs.submit')} onClick={() => planOnly(() => navigate('/jobs/new'))} /></div>
          )}
          <Choices scroll optional options={categories} value={category} onChange={setCategory} />
        </div>
      } />
  )
}

/** Jobs the member applied for. */
export function AppliedJobsPage() {
  const { t } = useApp()
  return <PagedList result={usePaged('/jobs/applied')} empty={t('applied.empty')} renderItem={(job) => <JobRow job={job} />} />
}

export function MyJobsPage() {
  const { t } = useApp()
  return <PagedList result={usePaged('/jobs/mine')} empty={t('jobs.noneMine')} renderItem={(job) => <JobRow job={job} mine />} />
}

const Detail = ({ icon, label, value }) => (value ? (
  <Row className="job-detail">
    <Icon name={icon} size={20} color="accent" />
    <span className="flex"><Txt kind="small" color="muted" as="div">{label}</Txt><Txt as="div">{value}</Txt></span>
  </Row>
) : null)

const Answer = ({ ok, label }) => (
  <Row className="job-answer"><Icon name={ok ? 'circle-check' : 'circle-x'} size={16} color={ok ? 'good' : 'bad'} /><Txt kind="small">{label}</Txt></Row>
)

/** Who applied, for the agent who posted the job. */
function Applicants({ job }) {
  const { t } = useApp()
  const { ago } = useFormat()
  const startChat = useStartChat()
  const items = useGet(`/jobs/${job.id}/applicants`).data?.items ?? []
  return (
    <Section title={t('jobs.applicants', { count: job.applicants ?? items.length })}>
      {!items.length && <Txt color="muted">{t('jobs.noApplicants')}</Txt>}
      {items.map((a) => (
        <Row key={a.id} className="job-applicant">
          <Press to={a.user ? `/u/${a.user.id}` : undefined} label={a.name}><Avatar person={a.user ?? { display_name: a.name }} size={44} /></Press>
          <span className="flex">
            <Txt className="strong" as="div">{a.name}</Txt>
            <Txt kind="small" color="muted" as="div">
              {[t('jobs.years', { age: a.age }), a.user?.username && `@${a.user.username}`, ago(a.applied_at)].filter(Boolean).join(' · ')}
            </Txt>
            <Row className="job-answers"><Answer ok={a.amount_ok} label={t('jobs.amountOk')} /><Answer ok={a.timing_ok} label={t('jobs.timingOk')} /></Row>
          </span>
          {a.user && <IconButton icon="message-circle" label={t('chat.message')} onClick={() => startChat(a.user)} />}
        </Row>
      ))}
    </Section>
  )
}

/** The apply form: name, age, and whether the amount and timing suit you. */
function ApplyForm({ job }) {
  const { t, user } = useApp()
  const planOnly = usePlanOnly('job_contact_requires_subscription')
  const [editing, setEditing] = useState(!job.applied)
  const [form, setForm] = useState({
    name: job.applied?.name ?? user?.display_name ?? '', age: job.applied?.age ? String(job.applied.age) : '',
    amount_ok: job.applied?.amount_ok ?? false, timing_ok: job.applied?.timing_ok ?? false,
  })
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }))
  const apply = useAction(() => api.post(`/jobs/${job.id}/apply`, { ...form, name: form.name.trim(), age: Number(form.age) }), {
    refresh: [`/jobs/${job.id}`, '/jobs/applied'], onSuccess: () => setEditing(false),
  })
  const age = Number(form.age)
  const complete = form.name.trim().length >= 2 && Number.isInteger(age) && age >= 14 && age <= 90
  if (!editing && job.applied) {
    return (
      <Section title={t('jobs.applyTitle')}>
        <Row className="job-applied"><Icon name="circle-check" size={22} color="good" /><Txt kind="heading" color="good">{t('jobs.applied')}</Txt></Row>
        <Txt as="div">{job.applied.name} · {t('jobs.years', { age: job.applied.age })}</Txt>
        <Row className="job-answers"><Answer ok={job.applied.amount_ok} label={t('jobs.amountOk')} /><Answer ok={job.applied.timing_ok} label={t('jobs.timingOk')} /></Row>
        <Txt kind="small" color="muted" as="div">{t('jobs.appliedHint')}</Txt>
        <Button kind="secondary" title={t('jobs.applyAgain')} onClick={() => setEditing(true)} />
      </Section>
    )
  }
  return (
    <Section title={t('jobs.applyTitle')}>
      <Field label={t('jobs.name')} value={form.name} onChange={set('name')} maxLength={80} />
      <Field label={t('jobs.age')} value={form.age} onChange={(v) => set('age')(v.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" maxLength={2} />
      <Toggle label={t('jobs.amountOk')} hint={job.amount} value={form.amount_ok} onChange={set('amount_ok')} />
      <Toggle label={t('jobs.timingOk')} hint={job.pickup_time ? t('jobs.pickup', { time: time12(job.pickup_time), drop: time12(job.drop_time) }) : undefined}
        value={form.timing_ok} onChange={set('timing_ok')} />
      <Button icon="send" title={t('jobs.applyNow')} busy={apply.isPending} disabled={!complete} onClick={() => planOnly(() => apply.mutate())} />
    </Section>
  )
}

export function JobPage() {
  const { t, pick } = useApp()
  const { date } = useFormat()
  const { id } = useParams()
  const result = useGet(`/jobs/${id}`)
  const job = result.data
  const close = useAction(() => api.post(`/jobs/${id}/close`), { refresh: ['/jobs'] })
  const reopen = useAction(() => api.post(`/jobs/${id}/reopen`), { refresh: ['/jobs'] })
  const confirmClose = () => Alert.alert(t('jobs.close'), t('jobs.closeHint'), [
    { text: t('common.cancel'), style: 'cancel' }, { text: t('jobs.close'), style: 'destructive', onPress: () => close.mutate() },
  ])
  return (
    <Page result={result}>
      {job && (
        <>
          <Row className="job-top">
            {job.job_no ? <Txt color="accent" className="strong">{t('jobs.id', { no: job.job_no })}</Txt> : null}
            <span className="flex" />
            {job.is_mine && <Status value={job.status} />}
          </Row>
          <Txt kind="title" as="h1">{job.movie}</Txt>
          <Txt color="muted">{pick(job, 'category')}</Txt>
          {job.is_mine && job.review_reason ? <Notice>{job.review_reason}</Notice> : null}
          <div className="job-details">
            <Detail icon="calendar" label={t('jobs.date')} value={date(job.work_date)} />
            <Detail icon="map-pin" label={t('jobs.location')} value={job.location} />
            <Detail icon="indian-rupee" label={t('jobs.amount')} value={job.amount} />
            <Detail icon="car" label={t('jobs.pickupPoint')} value={job.pickup_point} />
            <Detail icon="clock" label={`${t('jobs.pickupTime')} · ${t('jobs.dropTime')}`}
              value={job.pickup_time ? `${time12(job.pickup_time)} → ${time12(job.drop_time)}` : ''} />
            <Detail icon="user-round" label={t('jobs.agent')} value={job.agent} />
          </div>
          {job.description ? <Txt as="p">{job.description}</Txt> : null}
          {job.voice_url ? <Section title={t('jobs.voice')}><VoicePlayer url={job.voice_url} /></Section> : null}
          <Notice>{t('jobs.safety')}</Notice>
          {job.is_mine ? (
            <>
              <Applicants job={job} />
              {['pending', 'correction_requested'].includes(job.status) && <Button title={t('jobs.edit')} to={`/jobs/${id}/edit`} />}
              {['pending', 'correction_requested', 'approved'].includes(job.status) && <Button kind="danger" title={t('jobs.close')} busy={close.isPending} onClick={confirmClose} />}
              {job.status === 'closed' && job.can_reopen && <Button title={t('jobs.reopen')} busy={reopen.isPending} onClick={() => reopen.mutate()} />}
            </>
          ) : (
            <>
              {job.status === 'approved' && <ApplyForm key={job.applied?.applied_at ?? 'new'} job={job} />}
              <Button kind="secondary" icon="flag" title={t('jobs.report')} to={`/report/job/${id}`} />
            </>
          )}
        </>
      )}
    </Page>
  )
}

// Half-hour steps from 4 AM to 11:30 PM.
const TIMES = Array.from({ length: 40 }, (_, i) => `${String(4 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
const FIELDS = ['category_id', 'movie', 'agent', 'amount', 'work_date', 'location', 'pickup_point', 'pickup_time', 'drop_time', 'description']

function JobForm({ job }) {
  const { t, user } = useApp()
  const { date } = useFormat()
  const goBack = useGoBack()
  const categories = useJobCategories()
  const [form, setForm] = useState({ ...Object.fromEntries(FIELDS.map((key) => [key, job?.[key] ?? ''])), agent: job?.agent ?? user?.display_name ?? '' })
  const [voice, setVoice] = useState(job?.voice_url ? { media_id: job.voice_media_id, url: job.voice_url } : null)
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }))
  const save = useAction(async () => {
    let voice_media_id = voice?.media_id ?? null
    if (voice?.blob) {
      const ext = /mp4/.test(voice.blob.type) ? 'm4a' : /ogg/.test(voice.blob.type) ? 'ogg' : 'webm'
      voice_media_id = (await api.upload(new File([voice.blob], `voice-note.${ext}`, { type: voice.blob.type }), 'voice')).id
    }
    const body = { ...form, voice_media_id }
    return job ? api.put(`/jobs/${job.id}`, body) : api.post('/jobs', body)
  }, {
    refresh: ['/jobs'],
    onSuccess: (saved) => {
      goBack()
      Alert.alert(t('jobs.sent', { no: saved?.job_no ?? job?.job_no ?? '' }), t('jobs.sentHint'))
    },
  })
  const days = Array.from({ length: 30 }, (_, i) => inDays(i))
  if (form.work_date && !days.includes(form.work_date)) days.unshift(form.work_date)
  const dayName = (d) => (d === inDays(0) ? t('papers.today') : d === inDays(1) ? t('jobs.tomorrow') : date(d))
  const times = TIMES.map((id) => ({ id, name: time12(id) }))
  const complete = form.category_id && form.work_date && form.pickup_time && form.drop_time && form.movie.trim().length >= 2 &&
    form.agent.trim().length >= 2 && form.amount.trim().length >= 1 && form.location.trim().length >= 2
  const optional = t('common.optional')
  return (
    <Page>
      <Txt color="muted">{t('jobs.formHint')}</Txt>
      <Choices label={t('jobs.category')} options={categories} value={form.category_id} onChange={set('category_id')} />
      <Field label={t('jobs.movie')} value={form.movie} onChange={set('movie')} maxLength={120} />
      <Field label={t('jobs.agent')} value={form.agent} onChange={set('agent')} maxLength={80} />
      <Field label={t('jobs.amount')} value={form.amount} onChange={set('amount')} maxLength={60} placeholder={t('jobs.amountHint')} />
      <Choices scroll label={t('jobs.date')} options={days.map((d) => ({ id: d, name: dayName(d) }))} value={form.work_date} onChange={set('work_date')} />
      <Field label={t('jobs.location')} value={form.location} onChange={set('location')} maxLength={120} />
      <Field label={t('jobs.pickupPoint')} value={form.pickup_point} onChange={set('pickup_point')} maxLength={120} hint={optional} />
      <Choices scroll label={t('jobs.pickupTime')} options={times} value={form.pickup_time} onChange={set('pickup_time')} />
      <Choices scroll label={t('jobs.dropTime')} options={times} value={form.drop_time} onChange={set('drop_time')} />
      <Field label={t('jobs.description')} value={form.description} onChange={set('description')} multiline maxLength={2000} hint={optional} />
      <div className="field"><Txt kind="label">{t('jobs.voice')}</Txt><VoiceRecorder value={voice} onChange={setVoice} /></div>
      <Button title={t('jobs.send')} busy={save.isPending} disabled={!complete} onClick={() => save.mutate()} />
    </Page>
  )
}

export const NewJobPage = () => <JobForm />

export function EditJobPage() {
  const { id } = useParams()
  const job = useGet(`/jobs/${id}`)
  if (job.isPending) return <Loading />
  if (job.error) return <Problem error={job.error} onRetry={job.refetch} />
  return <JobForm job={job.data} />
}
