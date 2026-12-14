import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Business, Page, RecruitmentDashboard, Requisition } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Empty, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { Bars, ExportButton, KpiTable, MonthPicker, ReviewNotes, Tabs } from '../components/kpi';
import { formatDate, label, thisMonth } from '../lib/format';
import { useDebounced, useDepartments } from '../lib/hooks';

const STATUSES = ['open', 'pipeline', 'offer_sent', 'joined', 'closed', 'hold', 'cancelled'];
const SOURCES = ['bdjobs', 'linkedin', 'referral', 'internal_reference', 'agency', 'other'];
const DELAYS = ['salary_mismatch', 'candidate_unavailable', 'slow_interview_panel', 'skill_shortage', 'budget_pending', 'delayed_approval', 'other'];
const TONE: Record<string, 'green' | 'amber' | 'red' | 'teal' | undefined> = { joined: 'green', closed: 'green', open: 'teal', pipeline: 'teal', offer_sent: 'amber', hold: 'amber', cancelled: undefined };

export default function Recruitment() {
  const { can } = useAuth();
  const [tab, setTab] = useState<'tracker' | 'dashboard'>('tracker');
  return (
    <>
      <PageHeader title="Recruitment" sub="Requisition tracker and monthly recruitment KPIs.">
        {can('recruitment:export') && tab === 'tracker' && <ExportButton path="/recruitment/export" params={{}} filename="recruitment-kpi-tracker.xlsx" />}
      </PageHeader>
      <Tabs tabs={[{ id: 'tracker', label: 'Tracker' }, { id: 'dashboard', label: 'KPI dashboard' }]} value={tab} onChange={setTab} />
      {tab === 'tracker' ? <Tracker /> : <Dashboard />}
    </>
  );
}

function Tracker() {
  const { can } = useAuth();
  const write = can('recruitment:write');
  const [text, setText] = useState('');
  const search = useDebounced(text);
  const [status, setStatus] = useState('');
  const [dept, setDept] = useState('');
  const [critical, setCritical] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Requisition | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Requisition | null>(null);
  const qc = useQueryClient();
  const departments = useDepartments();
  const q = useQuery({
    queryKey: ['requisitions', search, status, dept, critical, page],
    queryFn: async () => (await api.get<Page<Requisition>>('/recruitment/requisitions', { params: { search: search || undefined, status: status || undefined, departmentId: dept || undefined, critical: critical || undefined, page, limit: 20 } })).data,
    placeholderData: (p) => p,
  });
  const del = useMutation({
    mutationFn: async (r: Requisition) => api.delete(`/recruitment/requisitions/${r.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['requisitions'] }); setDeleting(null); },
  });
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <input type="search" aria-label="Search requisitions" placeholder="Search position, owner, requisition no" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} />
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
          <select aria-label="Department" value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }}><option value="">All departments</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <select aria-label="Critical" value={critical} onChange={(e) => { setCritical(e.target.value); setPage(1); }}><option value="">All positions</option><option value="true">Critical only</option></select>
          <span style={{ flex: 1 }} />
          {write && <button className="btn primary" onClick={() => setEditing('new')}>Add requisition</button>}
        </div>
        {q.isLoading ? <Loading /> : q.isError ? <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div> : q.data!.data.length === 0 ? <Empty>No requisitions yet.</Empty> : (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>No.</th><th>Raised</th><th>Position</th><th>Department</th><th className="right">Qty</th><th>Owner</th><th>Source</th><th>Status</th><th>Days to fill</th><th>Delay reason</th><th /></tr></thead>
                <tbody>
                  {q.data!.data.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.reqNo}</td>
                      <td>{formatDate(r.requisitionDate)}</td>
                      <td><strong>{r.position}</strong> {r.critical && <Badge tone="red">Critical</Badge>}<div className="muted small">{[r.business?.code, r.unit?.name, r.gradeLevel].filter(Boolean).join(' · ')}</div></td>
                      <td>{r.department.name}</td>
                      <td className="right mono">{r.vacancyQty}</td>
                      <td>{r.recruitmentOwner ?? '—'}</td>
                      <td>{label(r.source)}</td>
                      <td><Badge tone={TONE[r.status]}>{label(r.status)}</Badge></td>
                      <td className="mono">{r.totalDaysLabel}{r.ageDays !== null && r.ageDays > 30 && <> <Badge tone="red">{r.ageDays}d old</Badge></>}</td>
                      <td>{label(r.delayReason)}</td>
                      <td className="right">{write && <span className="actions" style={{ justifyContent: 'flex-end' }}><button className="btn sm" onClick={() => setEditing(r)}>Edit</button><button className="btn sm danger" onClick={() => setDeleting(r)}>Delete</button></span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination {...q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>
      {editing && <RequisitionModal r={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && <ConfirmDialog danger title="Delete requisition" confirmLabel="Delete" busy={del.isPending} error={del.isError ? errorMessage(del.error) : null} message={`Delete ${deleting.reqNo} (${deleting.position})? Use status “Cancelled” if the vacancy was simply withdrawn.`} onConfirm={() => del.mutate(deleting)} onClose={() => { setDeleting(null); del.reset(); }} />}
    </>
  );
}

type Draft = Record<string, string | boolean>;

function RequisitionModal({ r, onClose }: { r: Requisition | null; onClose: () => void }) {
  const qc = useQueryClient();
  const departments = useDepartments();
  const businesses = useQuery({ queryKey: ['businesses'], queryFn: async () => (await api.get<Business[]>('/businesses')).data });
  const init = useMemo<Draft>(() => ({
    requisitionDate: r?.requisitionDate ?? new Date().toISOString().slice(0, 10), businessId: r?.businessId ?? '', unitId: r?.unitId ?? '', departmentId: r?.departmentId ?? '',
    position: r?.position ?? '', gradeLevel: r?.gradeLevel ?? '', vacancyQty: String(r?.vacancyQty ?? 1), requestedBy: r?.requestedBy ?? '', recruitmentOwner: r?.recruitmentOwner ?? '',
    critical: r?.critical ?? false, source: r?.source ?? '', jobCircularDate: r?.jobCircularDate ?? '', cvShortlistedDate: r?.cvShortlistedDate ?? '', firstInterviewDate: r?.firstInterviewDate ?? '',
    secondInterviewDate: r?.secondInterviewDate ?? '', offerDate: r?.offerDate ?? '', offerDecision: r?.offerDecision ?? '', joiningDate: r?.joiningDate ?? '', status: r?.status ?? 'open',
    delayReason: r?.delayReason ?? '', remarks: r?.remarks ?? '',
  }), [r]);
  const [d, setD] = useState<Draft>(init);
  const set = (k: string, v: string | boolean) => setD((p) => ({ ...p, [k]: v, ...(k === 'businessId' ? { unitId: '' } : {}) }));
  const units = businesses.data?.find((b) => b.id === d.businessId)?.units.filter((u) => u.isActive) ?? [];
  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(d)) {
        if (r && v === init[k]) continue;
        body[k] = k === 'vacancyQty' ? Number(v) : v === '' ? (r ? null : undefined) : v;
      }
      return r ? api.patch(`/recruitment/requisitions/${r.id}`, body) : api.post('/recruitment/requisitions', body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['requisitions'] }); qc.invalidateQueries({ queryKey: ['recruitment-dashboard'] }); onClose(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  const T = (k: string, text: string, type = 'text', extra: object = {}) => (
    <div className="field"><label htmlFor={`r-${k}`}>{text}</label><input id={`r-${k}`} type={type} value={String(d[k] ?? '')} onChange={(e) => set(k, e.target.value)} {...extra} /></div>
  );
  return (
    <Modal title={r ? `Edit ${r.reqNo}` : 'Add requisition'} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" form="req-form" type="submit" disabled={save.isPending || !d.departmentId || !d.position || !d.requestedBy}>{save.isPending ? 'Saving…' : 'Save'}</button></>}>
      <form id="req-form" onSubmit={submit}>
        <div className="form-grid">
          {T('requisitionDate', 'Requisition date *', 'date')}
          <div className="field"><label htmlFor="r-dept">Department *</label>
            <select id="r-dept" value={String(d.departmentId)} onChange={(e) => set('departmentId', e.target.value)}><option value="">Select</option>{departments.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          <div className="field"><label htmlFor="r-biz">Business</label>
            <select id="r-biz" value={String(d.businessId)} onChange={(e) => set('businessId', e.target.value)}><option value="">—</option>{businesses.data?.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code})</option>)}</select></div>
          <div className="field"><label htmlFor="r-unit">Unit</label>
            <select id="r-unit" value={String(d.unitId)} onChange={(e) => set('unitId', e.target.value)} disabled={!d.businessId}><option value="">—</option>{units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
          {T('position', 'Position *')}
          {T('gradeLevel', 'Grade / level', 'text', { placeholder: 'Executive, Mid-Level, Senior' })}
          {T('vacancyQty', 'Vacancy quantity *', 'number', { min: 1 })}
          {T('requestedBy', 'Requested by *')}
          {T('recruitmentOwner', 'Recruitment owner')}
          <div className="field"><label htmlFor="r-src">Source</label>
            <select id="r-src" value={String(d.source)} onChange={(e) => set('source', e.target.value)}><option value="">—</option>{SOURCES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></div>
          <label className="check full"><input type="checkbox" checked={!!d.critical} onChange={(e) => set('critical', e.target.checked)} /> Critical position (counts in “Open Critical Positions”)</label>
        </div>
        <h3 style={{ margin: '20px 0 10px' }}>Hiring pipeline</h3>
        <div className="form-grid">
          {T('jobCircularDate', 'Job circular date', 'date')}
          {T('cvShortlistedDate', 'CV shortlisted', 'date')}
          {T('firstInterviewDate', '1st interview', 'date')}
          {T('secondInterviewDate', '2nd interview', 'date')}
          {T('offerDate', 'Offer date', 'date')}
          <div className="field"><label htmlFor="r-od">Offer accept / reject</label>
            <select id="r-od" value={String(d.offerDecision)} onChange={(e) => set('offerDecision', e.target.value)}><option value="">—</option>{['pending', 'accepted', 'rejected'].map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></div>
          {T('joiningDate', 'Joining date', 'date')}
          <div className="field"><label htmlFor="r-st">Status</label>
            <select id="r-st" value={String(d.status)} onChange={(e) => set('status', e.target.value)}>{STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></div>
          <div className="field"><label htmlFor="r-dl">Delay reason</label>
            <select id="r-dl" value={String(d.delayReason)} onChange={(e) => set('delayReason', e.target.value)}><option value="">None</option>{DELAYS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select></div>
          <div className="field full"><label htmlFor="r-rm">Remarks</label><textarea id="r-rm" value={String(d.remarks)} onChange={(e) => set('remarks', e.target.value)} /></div>
        </div>
      </form>
      {save.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(save.error)}</Alert></div>}
    </Modal>
  );
}

function Dashboard() {
  const { can } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const q = useQuery({ queryKey: ['recruitment-dashboard', month], queryFn: async () => (await api.get<RecruitmentDashboard>('/recruitment/dashboard', { params: { month } })).data });
  return (
    <div className="grid">
      <div className="actions"><MonthPicker value={month} onChange={setMonth} />{q.data && <span className="muted small">KPIs for the month; analysis tables cover {q.data.window.analysis}.</span>}</div>
      {q.isLoading ? <Loading /> : q.isError ? <Alert>{errorMessage(q.error)}</Alert> : (
        <>
          <KpiTable kpis={q.data!.kpis} />
          <section className="card card-pad">
            <h2 style={{ marginBottom: 14 }}>Open position aging <span className="muted small">as of {formatDate(q.data!.asOf)}</span></h2>
            <div className="grid cols-4">
              {q.data!.aging.map((b) => (
                <div key={b.key} className="card stat" style={b.key === '45+' && b.positions > 0 ? { borderColor: 'var(--danger)' } : undefined}>
                  <div className="n mono">{b.positions}</div><div className="l">{b.label} · {b.vacancies} vacancies</div>
                </div>
              ))}
            </div>
            {q.data!.aging.some((b) => b.items.length) && (
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table>
                  <thead><tr><th>No.</th><th>Position</th><th>Department</th><th>Owner</th><th className="right">Age</th><th>Status</th></tr></thead>
                  <tbody>
                    {q.data!.aging.flatMap((b) => b.items).sort((a, b) => b.ageDays - a.ageDays).map((i) => (
                      <tr key={i.id}><td className="mono">{i.reqNo}</td><td>{i.position} {i.critical && <Badge tone="red">Critical</Badge>}</td><td>{i.department}</td><td>{i.owner || '—'}</td><td className="right mono">{i.ageDays} days</td><td>{i.filledOn ? <span className="muted">Open then · filled {formatDate(i.filledOn)}</span> : label(i.status)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Source effectiveness</h2><GroupTable rows={q.data!.sources} first="Source" format={label} /></section>
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>Delay reasons</h2>
            {q.data!.delayReasons.length === 0 ? <p className="muted" style={{ margin: 0 }}>No delay reasons recorded.</p> : <Bars rows={q.data!.delayReasons.map((d) => ({ name: label(d.reason), value: d.total }))} />}</section>
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>By department</h2><GroupTable rows={q.data!.departments} first="Department" /></section>
          <section className="card card-pad"><h2 style={{ marginBottom: 14 }}>By recruitment owner</h2><GroupTable rows={q.data!.owners} first="Owner" /></section>
          <ReviewNotes module="recruitment" month={month} canEdit={can('recruitment:write')} />
        </>
      )}
    </div>
  );
}

function GroupTable({ rows, first, format }: { rows: RecruitmentDashboard['sources']; first: string; format?: (v: string) => string }) {
  if (!rows.length) return <p className="muted" style={{ margin: 0 }}>No data for this period.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>{first}</th><th className="right">Reqs</th><th className="right">Open</th><th className="right">Delayed</th><th className="right">Joined</th><th className="right">Offer acc.</th><th className="right">Avg days</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{format ? format(r.name) : r.name}</td><td className="right mono">{r.requisitions}</td><td className="right mono">{r.open}</td>
              <td className="right mono">{r.delayed || '—'}</td><td className="right mono">{r.joined}</td>
              <td className="right mono">{r.offerAcceptancePct === null ? '—' : `${r.offerAcceptancePct}%`}</td><td className="right mono">{r.avgDaysToFill ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
