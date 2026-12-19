import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import PagedList from '../components/PagedList';
import { VoicePlayer, VoiceRecorder } from '../components/VoiceNote';
import {
  Avatar,
  Button,
  Choices,
  Field,
  Icon,
  IconButton,
  Notice,
  Page,
  Row,
  Section,
  Status,
  Toggle,
  Txt,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import {
  useAction,
  useFormat,
  useGet,
  useMemberOnly,
  usePlanOnly,
  usePaged,
} from '../hooks';
import { Alert } from '../lib/alert';
import { api } from '../lib/api';
import { colors } from '../theme';
import { useStartChat } from './startChat';

// Film jobs as the client's testing sheet (19 Dec 2026) describes them: day jobs on a shoot posted by an agent,
// each with a Job ID. Fans apply with their name and age, and say whether the amount and timing suit them.

function useCategories() {
  const { pick } = useApp();
  return (useGet('/jobs/categories').data?.items ?? []).map(c => ({
    id: c.id,
    name: pick(c, 'name'),
  }));
}

/** 06:30 → 6:30 AM */
export const time12 = value => {
  if (!value) return '';
  const [h, m] = value.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function JobRow({ job, mine }) {
  const { t, pick } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  return (
    <Pressable
      accessibilityRole="button"
      style={s.job}
      onPress={() => navigation.navigate('Job', { id: job.id })}
    >
      <Row style={s.jobTop}>
        {job.job_no ? (
          <Txt kind="small" color={colors.accent} style={s.strong}>
            #{job.job_no}
          </Txt>
        ) : null}
        <Txt kind="small" color={colors.muted} style={s.flex}>
          {pick(job, 'category')}
        </Txt>
        {mine && <Status value={job.status} />}
      </Row>
      <Txt kind="heading">{job.movie}</Txt>
      <Txt>
        {[job.amount, date(job.work_date)].filter(Boolean).join(' · ')}
      </Txt>
      <Txt kind="small" color={colors.muted}>
        {[job.location, job.pickup_time && t('jobs.pickup', { time: time12(job.pickup_time), drop: time12(job.drop_time) })].filter(Boolean).join(' · ')}
      </Txt>
      {mine && (
        <Txt kind="small" color={colors.accent}>
          {t('jobs.appliedCount', { count: job.applicants ?? 0 })}
        </Txt>
      )}
      {mine && job.review_reason ? (
        <Txt kind="small">{job.review_reason}</Txt>
      ) : null}
    </Pressable>
  );
}

export function JobsScreen() {
  const { t, settings } = useApp();
  const navigation = useNavigation();
  const planOnly = usePlanOnly('job_posting_requires_subscription');
  const categories = useCategories();
  const [category, setCategory] = useState('');
  return (
    <PagedList
      result={usePaged('/jobs', { category_id: category })}
      empty={t('jobs.empty')}
      renderItem={({ item }) => <JobRow job={item} />}
      header={
        <View>
          {settings.job_submissions_enabled && (
            <View style={s.tools}>
              <Button
                icon="plus"
                title={t('jobs.submit')}
                onPress={() => planOnly(() => navigation.navigate('JobForm'))}
              />
            </View>
          )}
          <Choices
            scroll
            optional
            options={categories}
            value={category}
            onChange={setCategory}
          />
        </View>
      }
    />
  );
}

/** Jobs the member applied for. */
export function AppliedJobsScreen() {
  const { t } = useApp();
  return (
    <PagedList
      result={usePaged('/jobs/applied')}
      empty={t('applied.empty')}
      renderItem={({ item }) => <JobRow job={item} />}
    />
  );
}

export function MyJobsScreen() {
  const { t } = useApp();
  return (
    <PagedList
      result={usePaged('/jobs/mine')}
      empty={t('jobs.noneMine')}
      renderItem={({ item }) => <JobRow job={item} mine />}
    />
  );
}

const Detail = ({ icon, label, value }) =>
  value ? (
    <Row style={s.detail}>
      <Icon name={icon} size={20} color={colors.accent} />
      <View style={s.flex}>
        <Txt kind="small" color={colors.muted}>
          {label}
        </Txt>
        <Txt>{value}</Txt>
      </View>
    </Row>
  ) : null;

const Answer = ({ ok, label }) => (
  <Row style={s.answer}>
    <Icon name={ok ? 'circle-check' : 'circle-x'} size={16} color={ok ? colors.good : colors.bad} />
    <Txt kind="small">{label}</Txt>
  </Row>
);

/** Who applied, for the agent who posted the job. */
function Applicants({ job }) {
  const { t } = useApp();
  const { ago } = useFormat();
  const navigation = useNavigation();
  const startChat = useStartChat();
  const result = useGet(`/jobs/${job.id}/applicants`);
  const items = result.data?.items ?? [];
  return (
    <Section title={t('jobs.applicants', { count: job.applicants ?? items.length })}>
      {!items.length && <Txt color={colors.muted}>{t('jobs.noApplicants')}</Txt>}
      {items.map(a => (
        <Row key={a.id} style={s.applicant}>
          <Pressable
            accessibilityRole="button"
            onPress={() => a.user && navigation.navigate('Profile', { id: a.user.id })}
          >
            <Avatar person={a.user ?? { display_name: a.name }} size={44} />
          </Pressable>
          <View style={s.flex}>
            <Txt style={s.strong}>{a.name}</Txt>
            <Txt kind="small" color={colors.muted}>
              {[t('jobs.years', { age: a.age }), a.user?.username && `@${a.user.username}`, ago(a.applied_at)].filter(Boolean).join(' · ')}
            </Txt>
            <Row style={s.answers}>
              <Answer ok={a.amount_ok} label={t('jobs.amountOk')} />
              <Answer ok={a.timing_ok} label={t('jobs.timingOk')} />
            </Row>
          </View>
          {a.user && (
            <IconButton icon="message-circle" label={t('chat.message')} onPress={() => startChat(a.user)} />
          )}
        </Row>
      ))}
    </Section>
  );
}

/** The apply form: name, age, and whether the amount and timing suit you. */
function ApplyForm({ job }) {
  const { t, user } = useApp();
  const planOnly = usePlanOnly('job_contact_requires_subscription');
  const [editing, setEditing] = useState(!job.applied);
  const [form, setForm] = useState({
    name: job.applied?.name ?? user?.display_name ?? '',
    age: job.applied?.age ? String(job.applied.age) : '',
    amount_ok: job.applied?.amount_ok ?? false,
    timing_ok: job.applied?.timing_ok ?? false,
  });
  const set = key => value => setForm(current => ({ ...current, [key]: value }));
  const apply = useAction(
    () => api.post(`/jobs/${job.id}/apply`, { ...form, name: form.name.trim(), age: Number(form.age) }),
    { refresh: [`/jobs/${job.id}`, '/jobs/applied'], onSuccess: () => setEditing(false) },
  );
  const age = Number(form.age);
  const complete = form.name.trim().length >= 2 && Number.isInteger(age) && age >= 14 && age <= 90;
  if (!editing && job.applied) {
    return (
      <Section title={t('jobs.applyTitle')}>
        <Row style={s.applied}>
          <Icon name="circle-check" size={22} color={colors.good} />
          <Txt kind="heading" color={colors.good}>
            {t('jobs.applied')}
          </Txt>
        </Row>
        <Txt>
          {job.applied.name} · {t('jobs.years', { age: job.applied.age })}
        </Txt>
        <Row style={s.answers}>
          <Answer ok={job.applied.amount_ok} label={t('jobs.amountOk')} />
          <Answer ok={job.applied.timing_ok} label={t('jobs.timingOk')} />
        </Row>
        <Txt kind="small" color={colors.muted}>
          {t('jobs.appliedHint')}
        </Txt>
        <Button kind="secondary" title={t('jobs.applyAgain')} onPress={() => setEditing(true)} />
      </Section>
    );
  }
  return (
    <Section title={t('jobs.applyTitle')}>
      <Field label={t('jobs.name')} value={form.name} onChangeText={set('name')} maxLength={80} />
      <Field
        label={t('jobs.age')}
        value={form.age}
        onChangeText={v => set('age')(v.replace(/\D/g, '').slice(0, 2))}
        keyboardType="number-pad"
        maxLength={2}
      />
      <Toggle label={t('jobs.amountOk')} hint={job.amount} value={form.amount_ok} onChange={set('amount_ok')} />
      <Toggle
        label={t('jobs.timingOk')}
        hint={job.pickup_time ? t('jobs.pickup', { time: time12(job.pickup_time), drop: time12(job.drop_time) }) : undefined}
        value={form.timing_ok}
        onChange={set('timing_ok')}
      />
      <Button
        icon="send"
        title={t('jobs.applyNow')}
        busy={apply.isPending}
        disabled={!complete}
        onPress={() => planOnly(() => apply.mutate())}
      />
    </Section>
  );
}

export function JobScreen() {
  const { t, pick } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  const memberOnly = useMemberOnly();
  const { id } = useRoute().params;
  const result = useGet(`/jobs/${id}`);
  const job = result.data;
  const close = useAction(() => api.post(`/jobs/${id}/close`), { refresh: ['/jobs'] });
  const reopen = useAction(() => api.post(`/jobs/${id}/reopen`), { refresh: ['/jobs'] });
  const confirmClose = () =>
    Alert.alert(t('jobs.close'), t('jobs.closeHint'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('jobs.close'), style: 'destructive', onPress: () => close.mutate() },
    ]);
  return (
    <Page result={result}>
      {job && (
        <>
          <Row style={s.jobTop}>
            {job.job_no ? (
              <Txt color={colors.accent} style={s.strong}>
                {t('jobs.id', { no: job.job_no })}
              </Txt>
            ) : null}
            <View style={s.flex} />
            {job.is_mine && <Status value={job.status} />}
          </Row>
          <Txt kind="title" accessibilityRole="header">
            {job.movie}
          </Txt>
          <Txt color={colors.muted}>{pick(job, 'category')}</Txt>
          {job.is_mine && job.review_reason ? <Notice>{job.review_reason}</Notice> : null}
          <View style={s.details}>
            <Detail icon="calendar" label={t('jobs.date')} value={date(job.work_date)} />
            <Detail icon="map-pin" label={t('jobs.location')} value={job.location} />
            <Detail icon="indian-rupee" label={t('jobs.amount')} value={job.amount} />
            <Detail icon="car" label={t('jobs.pickupPoint')} value={job.pickup_point} />
            <Detail
              icon="clock"
              label={`${t('jobs.pickupTime')} · ${t('jobs.dropTime')}`}
              value={job.pickup_time ? `${time12(job.pickup_time)} → ${time12(job.drop_time)}` : ''}
            />
            <Detail icon="user-round" label={t('jobs.agent')} value={job.agent} />
          </View>
          {job.description ? <Txt>{job.description}</Txt> : null}
          {job.voice_url ? (
            <Section title={t('jobs.voice')}>
              <VoicePlayer url={job.voice_url} />
            </Section>
          ) : null}
          <Notice>{t('jobs.safety')}</Notice>
          {job.is_mine ? (
            <>
              <Applicants job={job} />
              {['pending', 'correction_requested'].includes(job.status) && (
                <Button title={t('jobs.edit')} onPress={() => navigation.navigate('JobForm', { job })} />
              )}
              {['pending', 'correction_requested', 'approved'].includes(job.status) && (
                <Button kind="danger" title={t('jobs.close')} busy={close.isPending} onPress={confirmClose} />
              )}
              {job.status === 'closed' && job.can_reopen && (
                <Button title={t('jobs.reopen')} busy={reopen.isPending} onPress={() => reopen.mutate()} />
              )}
            </>
          ) : (
            <>
              {job.status === 'approved' && <ApplyForm key={job.applied?.applied_at ?? 'new'} job={job} />}
              <Button
                kind="secondary"
                icon="flag"
                title={t('jobs.report')}
                onPress={() => memberOnly(() => navigation.navigate('Report', { type: 'job', id }))}
              />
            </>
          )}
        </>
      )}
    </Page>
  );
}

/** Returns the date this many days from today, as YYYY-MM-DD in the phone's time zone. */
function inDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Half-hour steps from 4 AM to 11:30 PM.
const TIMES = Array.from({ length: 40 }, (_, i) => `${String(4 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export function JobFormScreen() {
  const { t, user } = useApp();
  const { date } = useFormat();
  const navigation = useNavigation();
  const job = useRoute().params?.job;
  const categories = useCategories();
  const [form, setForm] = useState({
    category_id: job?.category_id ?? '',
    movie: job?.movie ?? '',
    agent: job?.agent ?? user?.display_name ?? '',
    amount: job?.amount ?? '',
    work_date: job?.work_date ?? '',
    location: job?.location ?? '',
    pickup_point: job?.pickup_point ?? '',
    pickup_time: job?.pickup_time ?? '',
    drop_time: job?.drop_time ?? '',
    description: job?.description ?? '',
  });
  const [voice, setVoice] = useState(job?.voice_url ? { media_id: job.voice_media_id, url: job.voice_url } : null);
  const set = key => value => setForm(current => ({ ...current, [key]: value }));
  const save = useAction(
    async () => {
      let voice_media_id = voice?.media_id ?? null;
      if (voice?.uri) {
        voice_media_id = (await api.upload({ uri: voice.uri, type: 'audio/mp4', fileName: 'voice-note.m4a' }, 'voice')).id;
      }
      const body = { ...form, voice_media_id };
      return job ? api.put(`/jobs/${job.id}`, body) : api.post('/jobs', body);
    },
    {
      refresh: ['/jobs'],
      onSuccess: saved => {
        navigation.goBack();
        Alert.alert(t('jobs.sent', { no: saved?.job_no ?? job?.job_no ?? '' }), t('jobs.sentHint'));
      },
    },
  );
  const days = Array.from({ length: 30 }, (_, i) => inDays(i));
  if (form.work_date && !days.includes(form.work_date)) days.unshift(form.work_date);
  const dayName = d => (d === days[0] && !job ? t('papers.today') : d === inDays(1) ? t('jobs.tomorrow') : date(d));
  const times = TIMES.map(id => ({ id, name: time12(id) }));
  const complete =
    form.category_id &&
    form.work_date &&
    form.pickup_time &&
    form.drop_time &&
    form.movie.trim().length >= 2 &&
    form.agent.trim().length >= 2 &&
    form.amount.trim().length >= 1 &&
    form.location.trim().length >= 2;
  const optional = t('common.optional');
  return (
    <Page>
      <Txt color={colors.muted}>{t('jobs.formHint')}</Txt>
      <Choices label={t('jobs.category')} options={categories} value={form.category_id} onChange={set('category_id')} />
      <Field label={t('jobs.movie')} value={form.movie} onChangeText={set('movie')} maxLength={120} />
      <Field label={t('jobs.agent')} value={form.agent} onChangeText={set('agent')} maxLength={80} />
      <Field label={t('jobs.amount')} value={form.amount} onChangeText={set('amount')} maxLength={60} placeholder={t('jobs.amountHint')} />
      <Choices
        scroll
        label={t('jobs.date')}
        options={days.map(d => ({ id: d, name: dayName(d) }))}
        value={form.work_date}
        onChange={set('work_date')}
      />
      <Field label={t('jobs.location')} value={form.location} onChangeText={set('location')} maxLength={120} />
      <Field label={t('jobs.pickupPoint')} value={form.pickup_point} onChangeText={set('pickup_point')} maxLength={120} hint={optional} />
      <Choices scroll label={t('jobs.pickupTime')} options={times} value={form.pickup_time} onChange={set('pickup_time')} />
      <Choices scroll label={t('jobs.dropTime')} options={times} value={form.drop_time} onChange={set('drop_time')} />
      <Field
        label={t('jobs.description')}
        value={form.description}
        onChangeText={set('description')}
        multiline
        maxLength={2000}
        hint={optional}
      />
      <View style={s.voice}>
        <Txt kind="label">{t('jobs.voice')}</Txt>
        <VoiceRecorder value={voice} onChange={setVoice} />
      </View>
      <Button title={t('jobs.send')} busy={save.isPending} disabled={!complete} onPress={() => save.mutate()} />
    </Page>
  );
}

const s = StyleSheet.create({
  tools: { padding: 16, paddingBottom: 8, gap: 10 },
  job: { padding: 16, gap: 4, backgroundColor: colors.surface },
  jobTop: { gap: 8, alignItems: 'center' },
  strong: { fontWeight: '700' },
  flex: { flex: 1 },
  details: { gap: 12, paddingVertical: 4 },
  detail: { gap: 12, alignItems: 'center' },
  answers: { gap: 14, flexWrap: 'wrap' },
  answer: { gap: 4, alignItems: 'center' },
  applied: { gap: 8, alignItems: 'center' },
  applicant: { gap: 12, alignItems: 'center', paddingVertical: 6 },
  voice: { gap: 8 },
});
