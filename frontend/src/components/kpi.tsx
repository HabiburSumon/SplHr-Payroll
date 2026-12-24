import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Kpi, Light } from '../api/types';
import { Alert, Badge, Loading } from './ui';
import { MONTHS, formatDateTime, num } from '../lib/format';

export const LIGHT_TONE: Record<Light, 'green' | 'amber' | 'red'> = { green: 'green', yellow: 'amber', red: 'red' };

export function LightBadge({ light, children }: { light: Light | null; children: ReactNode }) {
  return light ? <Badge tone={LIGHT_TONE[light]}>{children}</Badge> : <span className="muted">—</span>;
}

/** The KPI | Target | Actual | Status table every HR sheet uses. */
export function KpiTable({ kpis }: { kpis: Kpi[] }) {
  return (
    <div className="card table-wrap">
      <table>
        <thead>
          <tr><th>KPI</th><th>Target</th><th className="right">Actual</th><th>Status</th></tr>
        </thead>
        <tbody>
          {kpis.map((k) => (
            <tr key={k.key}>
              <td><strong>{k.item}</strong></td>
              <td className="muted">{k.target}</td>
              <td className="right mono">
                <strong>{num(k.actual, k.unit)}</strong>
                {k.unit && k.unit !== '%' && k.actual !== null ? <span className="muted"> {k.unit}</span> : null}
                {k.detail && <div className="muted small">{k.detail}</div>}
              </td>
              <td><LightBadge light={k.light}>{k.label}</LightBadge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MonthPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [y, m] = [Number(value.slice(0, 4)), Number(value.slice(5))];
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => thisYear + 1 - i);
  const set = (yy: number, mm: number) => onChange(`${yy}-${String(mm).padStart(2, '0')}`);
  return (
    <span className="actions" aria-label="Reporting month">
      <select aria-label="Month" value={m} onChange={(e) => set(y, Number(e.target.value))} style={{ width: 'auto' }}>
        {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
      </select>
      <select aria-label="Year" value={y} onChange={(e) => set(Number(e.target.value), m)} style={{ width: 'auto' }}>
        {years.map((yy) => <option key={yy}>{yy}</option>)}
      </select>
    </span>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="tabs">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}>{t.label}</button>
      ))}
    </div>
  );
}

/** Downloads a file from an authenticated endpoint (a plain link would not carry the token). */
export async function download(path: string, params: Record<string, unknown>, filename: string) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  const res = await api.get(path, { responseType: 'blob', params: clean });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data as BlobPart]);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportButton({ path, params, filename, label = 'Export to Excel' }: { path: string; params: Record<string, unknown>; filename: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <button className="btn" disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await download(path, params, filename); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); } }}>
        {busy ? 'Preparing…' : label}
      </button>
      {err && <span className="err small" role="alert">{err}</span>}
    </>
  );
}

const NOTE_FIELDS = [
  ['keyObservations', 'Key observations'],
  ['challenges', 'Challenges'],
  ['attentionAreas', 'Areas needing attention'],
  ['correctiveActions', 'Corrective actions'],
] as const;

/** The "Month-end review notes" block under each HR dashboard. */
export function ReviewNotes({ module, month, canEdit }: { module: 'recruitment' | 'probation' | 'training' | 'separation'; month: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['review', module, month], queryFn: async () => (await api.get<Record<string, string | null>>(`/reviews/${module}/${month}`)).data });
  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    if (q.data) setDraft(Object.fromEntries(NOTE_FIELDS.map(([k]) => [k, q.data![k] ?? ''])));
  }, [q.data]);
  const save = useMutation({
    mutationFn: async () => api.put(`/reviews/${module}/${month}`, draft),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['review', module, month] }),
  });
  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;
  const dirty = NOTE_FIELDS.some(([k]) => (draft[k] ?? '') !== (q.data![k] ?? ''));
  return (
    <section className="card card-pad">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12, gap: 12, flexWrap: 'wrap' }}>
        <h2>Month-end review notes</h2>
        {q.data?.updatedByEmail && <span className="muted small">Last saved by {q.data.updatedByEmail} on {formatDateTime(q.data.updatedAt)}</span>}
      </div>
      <div className="form-grid">
        {NOTE_FIELDS.map(([k, l]) => (
          <div className="field" key={k}>
            <label htmlFor={`note-${k}`}>{l}</label>
            <textarea id={`note-${k}`} value={draft[k] ?? ''} disabled={!canEdit} maxLength={5000} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />
          </div>
        ))}
      </div>
      {canEdit && (
        <div className="actions" style={{ marginTop: 14 }}>
          <button className="btn primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save notes'}</button>
          {save.isError && <span className="err">{errorMessage(save.error)}</span>}
          {save.isSuccess && !dirty && <span className="muted small">Saved</span>}
        </div>
      )}
    </section>
  );
}

/** Small ranked bar list used by the analysis tables. */
export function Bars({ rows, max }: { rows: { name: string; value: number }[]; max?: number }) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="grid" style={{ gap: 8 }}>
      {rows.map((r) => (
        <div key={r.name} style={{ display: 'grid', gridTemplateColumns: '180px 1fr 44px', alignItems: 'center', gap: 12 }}>
          <span>{r.name}</span>
          <div style={{ background: 'var(--primary-soft)', borderRadius: 6, height: 12 }} aria-hidden="true">
            <div style={{ width: `${(r.value / m) * 100}%`, background: 'var(--primary)', height: '100%', borderRadius: 6 }} />
          </div>
          <span className="mono right">{r.value}</span>
        </div>
      ))}
    </div>
  );
}
