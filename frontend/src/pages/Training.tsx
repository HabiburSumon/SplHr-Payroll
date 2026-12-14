import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Business, HoursRow, Page, TrainingDashboard, TrainingSession } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { ExportButton, KpiTable, LightBadge, MonthPicker, ReviewNotes, Tabs } from '../components/kpi';
import { formatDate, label, monthLabel, thisMonth } from '../lib/format';
import { useDebounced, useDepartments, useEmployeeOptions } from '../lib/hooks';

const CATEGORIES = ['compliance', 'technical', 'leadership', 'soft_skills', 'safety', 'erp_hris', 'other'];
const STATUS_TONE = { completed: 'green', planned: 'teal', cancelled: undefined } as const;

export default function Training() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'sessions' | 'hours' | 'dashboard'>('sessions');
  return (
    <>
      <PageHeader title="Training" sub="Training sessions, employee hours against the yearly target, and training KPIs.">
        {can('training:export') && tab === 'sessions' && <ExportButton path="/training/export" params={{}} filename="training-tracker.xlsx" />}
      </PageHeader>
      <Tabs tabs={[{ id: 'sessions', label: 'Sessions' }, { id: 'hours', label: 'Employee hours' }, { id: 'dashboard', label: 'KPI dashboard' }]} value={tab} onChange={setTab} />
      {tab === 'sessions' ? <Sessions /> : tab === 'hours' ? <Hours /> : <Dashboard />}
    </>
  );
}

function Sessions() {
  const { can } = useAuth();
  const write = can('training:write');
  const [text, setText] = useState('');
  const search = useDebounced(text);
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<TrainingSession | 'new' | null>(null);
  const q = useQuery({
    queryKey: ['training-sessions', search, category, status, page],
    queryFn: async () => (await api.get<Page<TrainingSession>>('/training/sessions', { params: { search: search || undefined, category: category || undefined, status: status || undefined, page, limit: 20 } })).data,
    placeholderData: (p) => p,
  });
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <input type="search" aria-label="Search sessions" placeholder="Search topic, trainer, session no" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} />
          <select aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select>
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Any status</option>{['planned', 'completed', 'cancelled'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select>
          <span style={{ flex: 1 }} />
          {write && <button className="btn primary" onClick={() => setEditing('new')}>Add session</button>}
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div> : q.data!.data.length === 0 ? <Empty>No training sessions yet.</Empty> : (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>No.</th><th>Topic</th><th>Category</th><th>Date</th><th className="right">Hours</th><th>Trainer</th><th>Type</th><th className="right">Present / enrolled</th><th>Status</th></tr></thead>
              <tbody>{q.data!.data.map((s) => (
                <tr key={s.id} className="row-link" style={{ cursor: 'pointer' }} onClick={() => setOpen(s.id)}>
                  <td className="mono">{s.sessionNo}</td>
                  <td><button className="btn ghost sm" style={{ padding: 0, fontWeight: 650, textAlign: 'left' }}>{s.topic}</button></td>
                  <td>{label(s.category)}</td><td>{formatDate(s.trainingDate)}</td><td className="right mono">{s.durationHours}</td><td>{s.trainer}</td>
                  <td>{label(s.source)} · {label(s.nature)}</td><td className="right mono">{s.present} / {s.enrolled}</td><td><Badge tone={STATUS_TONE[s.status]}>{label(s.status)}</Badge></td>
                </tr>
              ))}</tbody>
            </table></div>
            <Pagination {...q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
      {open && <SessionDetail id={open} onClose={() => setOpen(null)} onEdit={(s) => { setOpen(null); setEditing(s); }} />}
      {editing && <SessionModal s={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function SessionModal({ s, onClose }: { s: TrainingSession | null; onClose: () => void }) {
  const qc = useQueryClient();
  const businesses = useQuery({ queryKey: ['businesses'], queryFn: async () => (await api.get<Business[]>('/businesses')).data });
  const [d, setD] = useState({
    topic: s?.topic ?? '', category: s?.category ?? 'technical', trainingDate: s?.trainingDate ?? new Date().toISOString().slice(0, 10), durationHours: String(s?.durationHours ?? 2),
    trainer: s?.trainer ?? '', source: s?.source ?? 'internal', nature: s?.nature ?? 'development', status: s?.status ?? 'planned', businessId: '', businessImpact: s?.businessImpact ?? '', remarks: s?.remarks ?? '',
  });
  const set = (k: string, v: string) => setD((p) => ({ ...p, [k]: v }));
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...d, durationHours: Number(d.durationHours), businessId: d.businessId || undefined, businessImpact: d.businessImpact || undefined, remarks: d.remarks || undefined };
      return s ? api.patch(`/training/sessions/${s.id}`, body) : api.post('/training/sessions', body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['training-sessions'] }); qc.invalidateQueries({ queryKey: ['training-session'] }); qc.invalidateQueries({ queryKey: ['training-dashboard'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={s ? `Edit ${s.sessionNo}` : 'Add training session'} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="sess-form" type="submit" disabled={save.isPending || d.topic.length < 3 || d.trainer.length < 2}>{save.isPending ? 'Saving…' : 'Save'}</button></>}>
      <form id="sess-form" className="form-grid" onSubmit={submit}>
        <div className="field full"><label htmlFor="t-topic">Topic *</label><input id="t-topic" value={d.topic} onChange={(e) => set('topic', e.target.value)} /></div>
        <div className="field"><label htmlFor="t-cat">Category</label><select id="t-cat" value={d.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></div>
        <div className="field"><label htmlFor="t-date">Date *</label><input id="t-date" type="date" value={d.trainingDate} onChange={(e) => set('trainingDate', e.target.value)} /></div>
        <div className="field"><label htmlFor="t-hrs">Duration (hours) *</label><input id="t-hrs" type="number" min={0.25} max={80} step={0.25} value={d.durationHours} onChange={(e) => set('durationHours', e.target.value)} /></div>
        <div className="field"><label htmlFor="t-trn">Trainer / institute *</label><input id="t-trn" value={d.trainer} onChange={(e) => set('trainer', e.target.value)} /></div>
        <div className="field"><label htmlFor="t-src">Internal / external</label><select id="t-src" value={d.source} onChange={(e) => set('source', e.target.value)}><option value="internal">Internal</option><option value="external">External</option></select></div>
        <div className="field"><label htmlFor="t-nat">Mandatory / development</label><select id="t-nat" value={d.nature} onChange={(e) => set('nature', e.target.value)}><option value="mandatory">Mandatory</option><option value="development">Development</option></select></div>
        <div className="field"><label htmlFor="t-st">Status</label><select id="t-st" value={d.status} onChange={(e) => set('status', e.target.value)}><option value="planned">Planned</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select><span className="hint">Only completed sessions count towards hours and KPIs.</span></div>
        <div className="field"><label htmlFor="t-biz">Business (optional)</label><select id="t-biz" value={d.businessId} onChange={(e) => set('businessId', e.target.value)}><option value="">—</option>{businesses.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
        <div className="field full"><label htmlFor="t-imp">Business impact</label><textarea id="t-imp" value={d.businessImpact} onChange={(e) => set('businessImpact', e.target.value)} /></div>
        <div className="field full"><label htmlFor="t-rm">Remarks</label><textarea id="t-rm" value={d.remarks} onChange={(e) => set('remarks', e.target.value)} /></div>
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

type PartRow = NonNullable<TrainingSession['participants']>[number];

function SessionDetail({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (s: TrainingSession) => void }) {
  const { can } = useAuth();
  const write = can('training:write');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['training-session', id], queryFn: async () => (await api.get<TrainingSession>(`/training/sessions/${id}`)).data });
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['training-session', id] }); qc.invalidateQueries({ queryKey: ['training-sessions'] }); qc.invalidateQueries({ queryKey: ['training-dashboard'] }); qc.invalidateQueries({ queryKey: ['training-hours'] }); };
  const complete = useMutation({ mutationFn: async () => api.patch(`/training/sessions/${id}`, { status: 'completed' }), onSuccess: refresh });
  const del = useMutation({ mutationFn: async () => api.delete(`/training/sessions/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['training-sessions'] }); onClose(); } });
  const s = q.data;
  return (
    <Modal title={s ? `${s.sessionNo} · ${s.topic}` : 'Training session'} onClose={onClose} wide footer={<button className="btn" onClick={onClose}>Close</button>}>
      {q.isLoading ? <Loading /> : q.isError || !s ? <Alert>{errorMessage(q.error, 'Session not found or not accessible.')}</Alert> : (
        <div className="grid">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <Badge tone={STATUS_TONE[s.status]}>{label(s.status)}</Badge>
            <span>{label(s.category)} · {formatDate(s.trainingDate)} · {s.durationHours} hrs · {s.trainer} · {label(s.source)} · {label(s.nature)}</span>
            <span style={{ flex: 1 }} />
            {write && (
              <span className="actions">
                {s.status === 'planned' && <button className="btn sm primary" disabled={complete.isPending} onClick={() => complete.mutate()}>Mark completed</button>}
                <button className="btn sm" onClick={() => onEdit(s)}>Edit</button>
                {s.status !== 'completed' && <button className="btn sm danger" onClick={() => setDeleting(true)}>Delete</button>}
              </span>
            )}
          </div>
          {complete.isError && <Alert>{errorMessage(complete.error)}</Alert>}
          {s.businessImpact && <p style={{ margin: 0 }}><strong>Business impact:</strong> {s.businessImpact}</p>}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>Participants ({s.participants?.length ?? 0})</h3>
            {write && <button className="btn sm" onClick={() => setAdding(true)}>Add participants</button>}
          </div>
          {!s.participants?.length ? <p className="muted" style={{ margin: 0 }}>Nobody enrolled yet.</p> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Employee</th><th>Attendance</th><th>Pre</th><th>Post</th><th>Feedback</th><th>Evaluation</th><th /></tr></thead>
              <tbody>{s.participants.map((p) => <ParticipantRow key={p.id + p.attendance} sessionId={id} p={p} write={write} onSaved={refresh} />)}</tbody>
            </table></div>
          )}
        </div>
      )}
      {adding && <AddParticipants sessionId={id} onClose={() => { setAdding(false); refresh(); }} />}
      {deleting && <ConfirmDialog danger title="Delete session" confirmLabel="Delete" busy={del.isPending} error={del.isError ? errorMessage(del.error) : null} message="Delete this session and its participant list?" onConfirm={() => del.mutate()} onClose={() => setDeleting(false)} />}
    </Modal>
  );
}

function ParticipantRow({ sessionId, p, write, onSaved }: { sessionId: string; p: PartRow; write: boolean; onSaved: () => void }) {
  const [v, setV] = useState({ attendance: p.attendance, preScore: p.preScore?.toString() ?? '', postScore: p.postScore?.toString() ?? '', feedbackScore: p.feedbackScore?.toString() ?? '', evaluation: p.evaluation ?? '' });
  const dirty = v.attendance !== p.attendance || v.preScore !== (p.preScore?.toString() ?? '') || v.postScore !== (p.postScore?.toString() ?? '') || v.feedbackScore !== (p.feedbackScore?.toString() ?? '') || v.evaluation !== (p.evaluation ?? '');
  const save = useMutation({
    mutationFn: async () => api.patch(`/training/sessions/${sessionId}/participants/${p.id}`, {
      attendance: v.attendance,
      ...(v.attendance === 'present' ? { ...(v.preScore !== '' ? { preScore: Number(v.preScore) } : {}), ...(v.postScore !== '' ? { postScore: Number(v.postScore) } : {}), ...(v.feedbackScore !== '' ? { feedbackScore: Number(v.feedbackScore) } : {}), ...(v.evaluation ? { evaluation: v.evaluation } : {}) } : {}),
    }),
    onSuccess: onSaved,
  });
  const remove = useMutation({ mutationFn: async () => api.delete(`/training/sessions/${sessionId}/participants/${p.id}`), onSuccess: onSaved });
  const absent = v.attendance === 'absent';
  const num = (k: 'preScore' | 'postScore' | 'feedbackScore') => (
    <input aria-label={`${p.name} ${k}`} type="number" min={0} max={100} value={absent ? '' : v[k]} disabled={!write || absent} style={{ width: 72 }} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} />
  );
  return (
    <tr>
      <td><strong>{p.name}</strong> <span className="muted mono small">{p.employeeNo}</span><div className="muted small">{p.department}</div></td>
      <td><select aria-label={`${p.name} attendance`} value={v.attendance} disabled={!write} style={{ width: 'auto' }} onChange={(e) => setV((x) => ({ ...x, attendance: e.target.value as 'present' | 'absent' }))}><option value="present">Present</option><option value="absent">Absent</option></select></td>
      <td>{num('preScore')}</td><td>{num('postScore')}</td><td>{num('feedbackScore')}</td>
      <td>
        <select aria-label={`${p.name} evaluation`} value={absent ? '' : v.evaluation} disabled={!write || absent} style={{ width: 'auto' }} onChange={(e) => setV((x) => ({ ...x, evaluation: e.target.value }))}>
          <option value="">{p.suggestedEvaluation ? `Suggested: ${label(p.suggestedEvaluation)}` : '—'}</option>
          {['excellent', 'good', 'average', 'need_improvement'].map((x) => <option key={x} value={x}>{label(x)}</option>)}
        </select>
      </td>
      <td className="right">{write && <span className="actions" style={{ justifyContent: 'flex-end' }}>
        <button className="btn sm primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>Save</button>
        <button className="btn sm danger" disabled={remove.isPending} onClick={() => remove.mutate()} aria-label={`Remove ${p.name}`}>✕</button>
      </span>}{save.isError && <div className="err small">{errorMessage(save.error)}</div>}</td>
    </tr>
  );
}

function AddParticipants({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const departments = useDepartments();
  const people = useEmployeeOptions();
  const [dept, setDept] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const add = useMutation({ mutationFn: async () => (await api.post<{ added: number; alreadyEnrolled: number }>(`/training/sessions/${sessionId}/participants`, dept ? { departmentId: dept } : { employeeIds: picked })).data });
  const shown = (people.data ?? []).filter((p) => `${p.firstName} ${p.lastName ?? ''} ${p.employeeNo}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 60);
  return (
    <Modal title="Add participants" onClose={onClose}
      footer={add.isSuccess ? <button className="btn primary" onClick={onClose}>Done</button> : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={add.isPending || (!dept && picked.length === 0)} onClick={() => add.mutate()}>{add.isPending ? 'Adding…' : dept ? 'Enrol whole department' : `Add ${picked.length} selected`}</button></>}>
      {add.isSuccess ? <Alert kind="success">Added {add.data.added} participant(s){add.data.alreadyEnrolled ? `; ${add.data.alreadyEnrolled} were already enrolled` : ''}.</Alert> : (
        <div className="grid">
          <div className="field"><label htmlFor="ap-dept">Enrol a whole department</label>
            <select id="ap-dept" value={dept} onChange={(e) => setDept(e.target.value)}><option value="">— or pick people below —</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
          {!dept && (
            <>
              <input type="search" aria-label="Filter people" placeholder="Filter by name or ID" value={filter} onChange={(e) => setFilter(e.target.value)} />
              <div style={{ maxHeight: 260, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 8 }}>
                {shown.map((p) => (
                  <label key={p.id} className="check" style={{ padding: '4px 0' }}>
                    <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((i) => i !== p.id)))} />
                    {p.firstName} {p.lastName} <span className="muted mono small">{p.employeeNo}</span>
                  </label>
                ))}
              </div>
            </>
          )}
          {add.isError && <Alert>{errorMessage(add.error)}</Alert>}
        </div>
      )}
    </Modal>
  );
}

function Hours() {
  const { can } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const [text, setText] = useState('');
  const search = useDebounced(text);
  const [dept, setDept] = useState('');
  const [light, setLight] = useState('');
  const [page, setPage] = useState(1);
  const departments = useDepartments(can('department:read'));
  const q = useQuery({
    queryKey: ['training-hours', month, search, dept, light, page],
    queryFn: async () => (await api.get<Page<HoursRow> & { target: number; expected: number }>('/training/employee-summary', { params: { month, search: search || undefined, departmentId: dept || undefined, light: light || undefined, page, limit: 25 } })).data,
    placeholderData: (p) => p,
  });
  return (
    <div className="card">
      <div className="toolbar">
        <MonthPicker value={month} onChange={(m) => { setMonth(m); setPage(1); }} />
        <input type="search" aria-label="Search" placeholder="Search name or ID" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} />
        {departments.data && <select aria-label="Department" value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }}><option value="">All departments</option>{departments.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
        <select aria-label="Status" value={light} onChange={(e) => { setLight(e.target.value); setPage(1); }}><option value="">Any status</option><option value="green">On track</option><option value="yellow">Slightly behind</option><option value="red">Behind</option></select>
        {q.data && <span className="muted small">Target {q.data.target} hrs/year · expected by {monthLabel(month)}: {q.data.expected} hrs</span>}
      </div>
      {q.isLoading ? <Loading /> : q.isError ? <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div> : q.data!.data.length === 0 ? <Empty>No employees found.</Empty> : (
        <>
          <div className="table-wrap"><table>
            <thead><tr><th>Employee</th><th>Department</th><th className="right">This month</th><th className="right">Year to date</th><th style={{ width: 160 }}>Progress</th><th className="right">Gap</th><th>Status</th></tr></thead>
            <tbody>{q.data!.data.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.name}</strong> <span className="muted mono small">{r.employeeNo}</span></td><td>{r.department ?? '—'}</td>
                <td className="right mono">{r.monthHours}</td><td className="right mono">{r.ytdHours}</td>
                <td><div style={{ background: 'var(--primary-soft)', borderRadius: 6, height: 10 }} aria-hidden="true"><div style={{ width: `${Math.min(100, (r.ytdHours / r.targetHours) * 100)}%`, height: '100%', borderRadius: 6, background: r.light === 'green' ? 'var(--success)' : r.light === 'yellow' ? 'var(--accent)' : 'var(--danger)' }} /></div></td>
                <td className="right mono">{r.gap}</td><td><LightBadge light={r.light}>{r.status}</LightBadge></td>
              </tr>
            ))}</tbody>
          </table></div>
          <Pagination {...q.data!.meta} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function Dashboard() {
  const { can } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const q = useQuery({ queryKey: ['training-dashboard', month], queryFn: async () => (await api.get<TrainingDashboard>('/training/dashboard', { params: { month } })).data });
  return (
    <div className="grid">
      <div className="actions"><MonthPicker value={month} onChange={setMonth} />{q.data && <span className="muted small">Session KPIs are for the month; hours, coverage and department tables are year to date ({q.data.window.analysis}).</span>}</div>
      {q.isLoading ? <Loading /> : q.isError ? <Alert>{errorMessage(q.error)}</Alert> : (
        <>
          <KpiTable kpis={q.data!.kpis} />
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Department analysis</h2>
            {q.data!.departments.length === 0 ? <p className="muted" style={{ margin: 0 }}>No data.</p> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Department</th><th className="right">Employees</th><th className="right">Trained</th><th className="right">Coverage</th><th className="right">Total hours</th><th className="right">Avg hours / trained</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>{q.data!.departments.map((d) => (
                  <tr key={d.department}><td>{d.department}</td><td className="right mono">{d.totalEmployees}</td><td className="right mono">{d.trained}</td><td className="right mono">{d.coveragePct === null ? '—' : `${d.coveragePct}%`}</td>
                    <td className="right mono">{d.totalHours}</td><td className="right mono">{d.avgHoursPerEmployee}</td><td><LightBadge light={d.light}>{d.status}</LightBadge></td><td className="muted small">{d.action}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <div className="grid cols-2">
            <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Category tracker</h2>
              {q.data!.categories.length === 0 ? <p className="muted" style={{ margin: 0 }}>No data.</p> : (
                <table><thead><tr><th>Category</th><th className="right">Sessions</th><th className="right">Attendees</th><th className="right">Hours</th><th className="right">Int / Ext</th></tr></thead>
                  <tbody>{q.data!.categories.map((c) => <tr key={c.category}><td>{c.label}</td><td className="right mono">{c.sessions}</td><td className="right mono">{c.participants}</td><td className="right mono">{c.hours}</td><td className="right mono">{c.internal} / {c.external}</td></tr>)}</tbody></table>
              )}
            </section>
            <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Totals (year to date)</h2>
              <dl className="dl" style={{ gridTemplateColumns: '200px 1fr' }}>
                <dt>Employees</dt><dd className="mono">{q.data!.totals.employees}</dd><dt>Employees trained</dt><dd className="mono">{q.data!.totals.trainedYtd}</dd><dt>Training hours delivered</dt><dd className="mono">{q.data!.totals.hoursYtd}</dd>
              </dl>
            </section>
          </div>
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Effectiveness of this month’s sessions</h2>
            {q.data!.effectiveness.length === 0 ? <p className="muted" style={{ margin: 0 }}>No completed sessions with attendees this month.</p> : (
              <div className="table-wrap"><table>
                <thead><tr><th>Topic</th><th className="right">Attendees</th><th className="right">Feedback</th><th className="right">Pre → post</th><th>Knowledge gain</th><th>Business impact</th><th>Follow-up</th></tr></thead>
                <tbody>{q.data!.effectiveness.map((e) => (
                  <tr key={e.sessionId}><td>{e.topic}</td><td className="right mono">{e.participants}</td><td className="right mono">{e.feedbackScore === null ? '—' : `${e.feedbackScore}%`}</td>
                    <td className="right mono">{e.avgPreScore ?? '—'} → {e.avgPostScore ?? '—'}</td><td>{e.knowledgeImprovement}{e.avgGain !== null && <span className="muted small"> (+{e.avgGain})</span>}</td>
                    <td className="small">{e.businessImpact ?? '—'}</td><td>{e.followUpRequired ? <Badge tone="amber">Required</Badge> : <span className="muted">No</span>}</td></tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <ReviewNotes module="training" month={month} canEdit={can('training:write')} />
        </>
      )}
    </div>
  );
}
