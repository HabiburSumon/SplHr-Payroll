import { useState } from 'react';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { download } from '../../components/kpi';
import { Alert, Field } from '../../components/ui';
import { LetterheadPreview } from '../../export/letterhead/LetterheadPreview';
import { thisMonth } from '../../lib/format';
import { useBusinesses, useDepartments } from '../../lib/hooks';

const REPORTS = [
  { id: 'summary', name: 'Monthly Payroll Summary', desc: 'Complete employee-wise Gross, Deductions, Net Pay, and status.' },
  { id: 'bank_advice', name: 'Bank Disbursement Sheet', desc: 'Bank name, branch, account holder, account number, and transfer amount.' },
  { id: 'tax_ait', name: 'Income Tax / AIT Report', desc: 'Employee TIN, taxable gross earnings, and monthly AIT deductions.' },
  { id: 'pf_report', name: 'Provident Fund (PF) Report', desc: 'Basic salary, employee PF deduction, employer match, and total contribution.' },
  { id: 'department_cost', name: 'Department-wise Payroll Cost', desc: 'Aggregated headcount, gross, deductions, and net payroll cost per department.' },
] as const;

type ReportId = (typeof REPORTS)[number]['id'];
type ExportFmt = 'pdf' | 'docx' | 'xlsx' | 'xlsx_raw' | 'csv';

export default function ReportsTab() {
  const { can } = useAuth();
  const businesses = useBusinesses(can('org:read'));
  const departments = useDepartments();

  const [report, setReport] = useState<ReportId>('summary');
  const [month, setMonth] = useState(thisMonth());
  const [businessId, setBusinessId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [letterhead, setLetterhead] = useState(true);
  const [busy, setBusy] = useState<ExportFmt | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const selectedMeta = REPORTS.find((r) => r.id === report)!;

  async function runExport(fmt: ExportFmt) {
    setBusy(fmt);
    setErr(null);
    const ext = fmt === 'xlsx_raw' ? 'xlsx' : fmt;
    try {
      await download(
        '/payroll/reports/export',
        {
          report,
          format: fmt,
          month: month || undefined,
          businessId: businessId || undefined,
          departmentId: departmentId || undefined,
          letterhead,
        },
        `payroll-${report}-${month || 'all'}.${ext}`,
      );
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid" style={{ gap: 18 }}>
      <section className="card card-pad">
        <h2 style={{ marginBottom: 14 }}>Export Payroll Reports &amp; Disbursement Sheets</h2>
        <div className="form-grid">
          <Field htmlFor="rpt-type" label="Report type">
            <select id="rpt-type" value={report} onChange={(e) => setReport(e.target.value as ReportId)}>
              {REPORTS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field htmlFor="rpt-month" label="Payroll month" hint="Leave empty to include all months">
            <input id="rpt-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
          {businesses.data && businesses.data.length > 0 && (
            <Field htmlFor="rpt-biz" label="Business">
              <select id="rpt-biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
                <option value="">All businesses</option>
                {businesses.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          )}
          <Field htmlFor="rpt-dept" label="Department">
            <select id="rpt-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        </div>

        <p className="muted small" style={{ margin: '12px 0' }}>{selectedMeta.desc}</p>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={letterhead} onChange={(e) => setLetterhead(e.target.checked)} style={{ width: 'auto' }} />
            Include Smart Properties Limited Letterhead (Pad) — repeating header &amp; footer
          </label>
          <div className="actions">
            <button type="button" className="btn primary" disabled={busy !== null} onClick={() => runExport('pdf')}>
              {busy === 'pdf' ? 'Generating…' : 'Export PDF'}
            </button>
            <button type="button" className="btn" disabled={busy !== null} onClick={() => runExport('docx')}>
              {busy === 'docx' ? 'Generating…' : 'Export DOCX'}
            </button>
            <button type="button" className="btn" disabled={busy !== null} onClick={() => runExport('xlsx')}>
              {busy === 'xlsx' ? 'Generating…' : 'Styled Excel (.xlsx)'}
            </button>
            <button type="button" className="btn" disabled={busy !== null} onClick={() => runExport('xlsx_raw')}>
              {busy === 'xlsx_raw' ? 'Generating…' : 'Raw Excel'}
            </button>
            <button type="button" className="btn" disabled={busy !== null} onClick={() => runExport('csv')}>
              {busy === 'csv' ? 'Generating…' : 'Raw CSV'}
            </button>
          </div>
        </div>

        {err && <div style={{ marginTop: 12 }}><Alert>{err}</Alert></div>}
      </section>

      <section className="card card-pad">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
          <h3>Letterhead Template Preview</h3>
          <span className="muted small">{letterhead ? 'Official Pad Enabled (1.45in top / 1.05in bottom safe zones)' : 'Plain / No Pad Mode'}</span>
        </div>
        <LetterheadPreview plain={!letterhead}>
          <div style={{ padding: '12px 0' }}>
            <h3 style={{ color: '#16386f', marginBottom: 4 }}>{selectedMeta.name}</h3>
            <div className="muted small">Period: {month || 'All Periods'} &nbsp;|&nbsp; Auto-paginated with repeated table headers, carry-over subtotals &amp; &ldquo;Page X of Y&rdquo;.</div>
          </div>
        </LetterheadPreview>
      </section>
    </div>
  );
}
