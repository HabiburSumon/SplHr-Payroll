import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { PayComponent, PayrollSettings } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, ConfirmDialog, Empty, Field, Loading } from '../../components/ui';
import { label } from '../../lib/format';
import { ComponentModal } from './PayrollModals';

export default function PayComponentsTab() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const canWrite = can('payroll:write');

  const [editing, setEditing] = useState<PayComponent | null | 'new'>(null);
  const [deleting, setDeleting] = useState<PayComponent | null>(null);

  const q = useQuery({
    queryKey: ['payroll', 'components'],
    queryFn: async () => (await api.get<PayComponent[]>('/payroll/components')).data,
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => api.delete(`/payroll/components/${id}`),
    onSuccess: () => {
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['payroll', 'components'] });
    },
  });

  if (q.isLoading) return <Loading />;
  if (q.isError) return <Alert>{errorMessage(q.error)}</Alert>;

  const earnings = (q.data ?? []).filter((c) => c.category === 'earning');
  const deductions = (q.data ?? []).filter((c) => c.category === 'deduction');

  const renderTable = (title: string, rows: PayComponent[], tone: 'green' | 'red') => (
    <section className="card">
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="actions">
          <h2 style={{ fontSize: '1.02rem' }}>{title}</h2>
          <Badge tone={tone}>{rows.length}</Badge>
        </div>
      </div>
      {rows.length === 0 ? (
        <Empty>No components configured.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th>Calculation</th>
                <th>Default</th>
                <th>Taxable</th>
                <th>Status</th>
                {canWrite && <th className="right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="mono"><strong>{c.code}</strong></td>
                  <td>
                    <strong>{c.name}</strong>
                    {c.description && <div className="muted small">{c.description}</div>}
                  </td>
                  <td>{c.calcType === 'percentage' ? `% of ${label(c.percentBase ?? 'basic')}` : 'Fixed amount'}</td>
                  <td className="mono">{c.calcType === 'percentage' ? `${c.defaultValue}%` : `৳${Number(c.defaultValue).toLocaleString('en-US')}`}</td>
                  <td><Badge tone={c.isTaxable ? 'amber' : undefined}>{c.isTaxable ? 'Taxable' : 'Non-taxable'}</Badge></td>
                  <td><Badge tone={c.isActive ? 'green' : undefined}>{c.isActive ? 'Active' : 'Inactive'}</Badge></td>
                  {canWrite && (
                    <td className="right">
                      <span className="actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="btn sm" onClick={() => setEditing(c)}>Edit</button>
                        {!c.isSystem && (
                          <button type="button" className="btn sm danger" onClick={() => setDeleting(c)}>Delete</button>
                        )}
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  return (
    <div className="grid" style={{ gap: 18 }}>
      <FormulaSettingsCard canWrite={canWrite} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <p className="muted" style={{ margin: 0 }}>
          Configure fixed amounts or percentage-based earnings and deductions available across salary structures and pay runs.
        </p>
        {canWrite && (
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            + Add Component
          </button>
        )}
      </div>

      {renderTable('Earnings', earnings, 'green')}
      {renderTable('Deductions', deductions, 'red')}

      {editing && (
        <ComponentModal
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete pay component"
          message={`Delete "${deleting.name}" (${deleting.code})? Components used in salary structures cannot be deleted.`}
          confirmLabel="Delete"
          danger
          busy={delMut.isPending}
          error={delMut.isError ? errorMessage(delMut.error) : null}
          onConfirm={() => delMut.mutate(deleting.id)}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function FormulaSettingsCard({ canWrite }: { canWrite: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['payroll', 'settings'],
    queryFn: async () => (await api.get<PayrollSettings>('/payroll/settings')).data,
  });
  const [monthDivisor, setMonthDivisor] = useState('30');
  const [basicPercent, setBasicPercent] = useState('60');
  const [houseRentPercent, setHouseRentPercent] = useState('30');
  const [medicalPercent, setMedicalPercent] = useState('10');
  const [pfPercent, setPfPercent] = useState('7');
  const [beftnTxCode, setBeftnTxCode] = useState('22');

  useEffect(() => {
    if (!q.data) return;
    setMonthDivisor(String(q.data.monthDivisor));
    setBasicPercent(String(q.data.basicPercent));
    setHouseRentPercent(String(q.data.houseRentPercent));
    setMedicalPercent(String(q.data.medicalPercent));
    setPfPercent(String(q.data.pfPercent));
    setBeftnTxCode(q.data.beftnTxCode);
  }, [q.data]);

  const saveMut = useMutation({
    mutationFn: async () =>
      (await api.put<PayrollSettings>('/payroll/settings', {
        monthDivisor: Number(monthDivisor || 30),
        basicPercent: Number(basicPercent || 60),
        houseRentPercent: Number(houseRentPercent || 30),
        medicalPercent: Number(medicalPercent || 10),
        pfPercent: Number(pfPercent || 7),
        beftnTxCode: beftnTxCode.trim() || '22',
      })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['payroll', 'settings'] }),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMut.mutate();
  };

  const sumPct = Number(basicPercent || 0) + Number(houseRentPercent || 0) + Number(medicalPercent || 0);

  return (
    <section className="card card-pad">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <h2>Auto-Calculation Formula Rules</h2>
          <div className="muted small">
            Controls automatic salary breakdowns in Pay Runs and exports (defaults: 60% Basic, 30% House Rent, 10% Medical, 7% PF, 30-day divisor).
          </div>
        </div>
        <Badge tone={Math.abs(sumPct - 100) < 0.01 ? 'green' : 'amber'}>
          Earnings split: {sumPct}%
        </Badge>
      </div>
      <form onSubmit={onSubmit} className="grid" style={{ gap: 12 }}>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field htmlFor="ps-div" label="Month Divisor (days)">
            <input id="ps-div" type="number" min="1" max="31" disabled={!canWrite} value={monthDivisor} onChange={(e) => setMonthDivisor(e.target.value)} />
          </Field>
          <Field htmlFor="ps-basic" label="Basic (%)">
            <input id="ps-basic" type="number" min="0" max="100" step="0.5" disabled={!canWrite} value={basicPercent} onChange={(e) => setBasicPercent(e.target.value)} />
          </Field>
          <Field htmlFor="ps-hra" label="House Rent (%)">
            <input id="ps-hra" type="number" min="0" max="100" step="0.5" disabled={!canWrite} value={houseRentPercent} onChange={(e) => setHouseRentPercent(e.target.value)} />
          </Field>
          <Field htmlFor="ps-med" label="Medical (%)">
            <input id="ps-med" type="number" min="0" max="100" step="0.5" disabled={!canWrite} value={medicalPercent} onChange={(e) => setMedicalPercent(e.target.value)} />
          </Field>
          <Field htmlFor="ps-pf" label="PF Rate (%)">
            <input id="ps-pf" type="number" min="0" max="50" step="0.5" disabled={!canWrite} value={pfPercent} onChange={(e) => setPfPercent(e.target.value)} />
          </Field>
          <Field htmlFor="ps-tx" label="BEFTN Tx Code">
            <input id="ps-tx" maxLength={10} disabled={!canWrite} value={beftnTxCode} onChange={(e) => setBeftnTxCode(e.target.value)} />
          </Field>
        </div>
        {saveMut.isError && <Alert>{errorMessage(saveMut.error)}</Alert>}
        {saveMut.isSuccess && <Alert kind="success">Formula settings saved.</Alert>}
        {canWrite && (
          <div className="actions">
            <button type="submit" className="btn primary" disabled={saveMut.isPending}>
              {saveMut.isPending ? 'Saving…' : 'Save Formula Settings'}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
