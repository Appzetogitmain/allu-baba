import { useState } from 'react'
import { api } from '../api/client'
import ListPage from '../components/ListPage'
import { options } from '../config/resources'
import { useAuth, useGet } from '../hooks'
import { date, dateTime, label } from '../utils/format'

const reason = { name: 'reason', label: 'Reason', type: 'textarea', required: true, max: 500, hint: 'Saved in the audit log. For jobs, the submitter also sees it.' }

export function JobsPage() {
  const decide = (job, status, text, danger, intro) => ({
    label: text, danger, dialog: { title: `${text}: ${job.title}`, intro, fields: [reason], success: 'Job updated', onSubmit: (body) => api.post(`/admin/jobs/${job.id}/decision`, { ...body, status }) },
  })
  return (
    <ListPage title="Film jobs" description="Warnings come from automatic rules and can be wrong. Read each job before deciding." path="/admin/jobs" search="Search by movie or agent"
      filters={[{ name: 'status', label: 'Status', options: ['pending', 'correction_requested', 'approved', 'rejected', 'closed', 'expired'] }]}
      columns={[
        { key: 'job_no', label: 'Job ID', render: (j) => (j.job_no ? `#${j.job_no}` : '') },
        { key: 'title', label: 'Job', render: (j) => <><strong>{j.movie ?? j.title}</strong><br /><small>{j.agent ?? j.organisation}</small></> }, { key: 'category', label: 'Category' }, { key: 'location', label: 'Location' },
        { key: 'risk_flags', label: 'Warnings', render: (j) => j.risk_flags.length ? <span className="warn">{j.risk_flags.map(label).join(', ')}</span> : 'None' },
        { key: 'open_reports', label: 'Reports', type: 'number' }, { key: 'deadline', label: 'Date', type: 'date' }, { key: 'status', label: 'Status', type: 'status' },
      ]}
      details={(j) => [
        ['Amount', j.amount ?? j.compensation], ['Pickup and drop place', j.pickup_point], ['Pickup and drop time', j.pickup_time ? `${j.pickup_time} to ${j.drop_time}` : ''],
        ['Description', j.description], ['Voice note', j.voice_url ? <audio controls preload="none" src={j.voice_url} /> : ''],
        ...(j.apply_value ? [['How to apply', `${label(j.apply_method)}: ${j.apply_value}`]] : []),
        ['Submitted by', j.submitter], ['Submitted', dateTime(j.created_at)], ['Review reason', j.review_reason],
      ]}
      actions={(j) => ({
        pending: [decide(j, 'approved', 'Approve'), decide(j, 'correction_requested', 'Ask for changes'), decide(j, 'rejected', 'Reject', true)],
        correction_requested: [decide(j, 'rejected', 'Reject', true)],
        approved: [decide(j, 'closed', 'Close'), decide(j, 'expired', 'Expire', false, 'Use this if the job is out of date before its date.'), decide(j, 'rejected', 'Take down', true)],
      }[j.status] ?? [])} />
  )
}

/** Sale/Purchase listings that members post (the client's testing sheet, 19 Dec 2026). Admins can take them down. */
export function MarketPage() {
  const decide = (item, status, text, danger) => ({
    label: text, danger, dialog: { title: `${text}: ${item.title}`, fields: [reason], success: 'Listing updated', onSubmit: (body) => api.post(`/admin/market/${item.id}/decision`, { ...body, status }) },
  })
  return (
    <ListPage title="Sale/Purchase" description="One-day OTT seats and social accounts that members list. ALLU BABA only shows them; switch the whole section off in Settings with market_enabled."
      path="/admin/market" search="Search by title"
      filters={[{ name: 'status', label: 'Status', options: ['open', 'closed', 'removed'] }, { name: 'kind', label: 'Type', options: ['ott_seat', 'social'] }]}
      columns={[
        { key: 'title', label: 'Listing', render: (x) => <><strong>{x.title}</strong><br /><small>{x.platform_name}</small></> },
        { key: 'side', label: 'Side', render: (x) => (x.side === 'sell' ? 'For sale' : 'Wanted') }, { key: 'price', label: 'Price (₹)', type: 'number' },
        { key: 'seller', label: 'Member' }, { key: 'created_at', label: 'Posted', type: 'date' }, { key: 'status', label: 'Status', type: 'status' },
      ]}
      details={(x) => [['Type', label(x.kind)], ['Day', x.day && date(x.day)], ['Followers', x.followers], ['Link', x.link], ['Details', x.description], ['Removed because', x.removed_reason]]}
      actions={(x) => (x.status === 'removed' ? [decide(x, 'open', 'Put back')] : [decide(x, 'removed', 'Take down', true)])} />
  )
}

function History({ id }) {
  const [open, setOpen] = useState(false)
  const { data, error } = useGet(`/admin/news/${id}/history`, { enabled: open })
  if (!open) return <button className="link" onClick={() => setOpen(true)}>Show history</button>
  if (error) return error.message
  if (!data) return 'Loading…'
  return (
    <ul className="plain">
      {data.items.map((h) => <li key={h.id}>{dateTime(h.created_at)}: {label(h.action)} by {h.actor ?? 'Unknown'}{h.reason && ` (${h.reason})`}</li>)}
    </ul>
  )
}

export function NewsPage() {
  const { can } = useAuth()
  const publisher = can('news_publish')
  const fields = [
    { name: 'source_id', label: 'Publisher', type: 'remote', source: '/admin/options/news-sources', nullable: true, hint: 'Leave blank for news written by the ALLU BABA team.' },
    { name: 'source_url', label: 'Original article', url: true, nullable: true, max: 1000, hint: 'Needed when you choose a publisher. Must be on one of its approved domains.' },
    { name: 'title', label: 'Headline', required: true, max: 200 }, { name: 'title_te', label: 'Headline in Telugu', max: 200 },
    { name: 'summary', label: 'Your own summary', type: 'textarea', max: 5000, hint: 'Write it in your own words. Summaries of outside articles can be up to 800 characters. Team news can be longer. Needed before review.' },
    { name: 'summary_te', label: 'Your own summary in Telugu', type: 'textarea', max: 5000 },
    { name: 'category', label: 'Category', type: 'select', required: true, options: [...options('announcement', 'update', 'trailer', 'release_date', 'box_office', 'celebrity', 'industry'), { id: 'ott', name: 'OTT' }] },
    { name: 'is_featured', label: 'Feature this story', type: 'checkbox' },
  ]
  const decide = (n, status, text, danger) => ({
    label: text, danger, dialog: {
      title: `${text}: ${n.title}`, intro: status === 'published' ? 'Check the facts, that the summary is original, and that you may link to the source.' : undefined,
      fields: [...(status === 'published' ? [{ name: 'notify_members', label: 'Notify members who allow news alerts', type: 'checkbox' }] : []), reason],
      success: 'News updated', onSubmit: (body) => api.post(`/admin/news/${n.id}/decision`, { ...body, status }),
    },
  })
  return (
    <ListPage title="Cinema news" description="Editors write summaries and send them for review. Only a Super Admin can publish them." path="/admin/news" search="Search headlines"
      filters={[{ name: 'status', label: 'Status', options: ['draft', 'pending_review', 'published', 'rejected', 'unpublished', 'removed'] }]}
      create={() => ({ title: 'Add news', fields, submitLabel: 'Save draft', success: 'Draft saved', onSubmit: (body) => api.post('/admin/news', body) })}
      columns={[
        { key: 'title', label: 'Headline', render: (n) => <>{n.title}{n.duplicate_title && <><br /><small className="warn">Possible duplicate: {n.duplicate_title}</small></>}</> },
        { key: 'publisher', label: 'Publisher' }, { key: 'category', label: 'Category', type: 'label' }, { key: 'status', label: 'Status', type: 'status' }, { key: 'created_at', label: 'Added', type: 'date' },
      ]}
      details={(n) => [
        ['Summary', n.summary || 'Not written yet'], ['Telugu summary', n.summary_te], ['Original article', n.source_url ? <a key="source" href={n.source_url} target="_blank" rel="noreferrer">{n.source_url}</a> : 'None. Written by the ALLU BABA team.'],
        ['Added by', n.author], ['Published', n.published_at && date(n.published_at)], ['History', <History key="history" id={n.id} />],
      ]}
      actions={(n) => [
        n.status !== 'removed' && (n.status !== 'published' || publisher) && { label: n.status === 'published' ? 'Correct' : 'Edit', dialog: {
          title: n.status === 'published' ? 'Correct published news' : 'Edit news', initial: n, submitLabel: 'Save', success: n.status === 'published' ? 'Correction published' : 'Saved as a draft',
          intro: n.status === 'published' ? 'Changes go live right away, and the story is marked as corrected.' : ['draft'].includes(n.status) ? undefined : 'Saving turns this back into a draft, so it must be reviewed again.',
          fields: n.status === 'published' ? [...fields, reason] : fields, onSubmit: (body) => api.put(`/admin/news/${n.id}`, body),
        } },
        n.status === 'draft' && n.summary && { label: 'Send for review', dialog: { title: 'Send this story for review?', intro: n.title, success: 'Sent for review', onSubmit: () => api.post(`/admin/news/${n.id}/submit`) } },
        ...(publisher ? {
          pending_review: [decide(n, 'published', 'Publish'), decide(n, 'rejected', 'Reject', true)],
          published: [decide(n, 'unpublished', 'Unpublish'), decide(n, 'removed', 'Remove', true)],
          unpublished: [decide(n, 'removed', 'Remove', true)], draft: [decide(n, 'removed', 'Remove', true)], rejected: [decide(n, 'removed', 'Remove', true)],
        }[n.status] ?? [] : []),
      ]} />
  )
}
