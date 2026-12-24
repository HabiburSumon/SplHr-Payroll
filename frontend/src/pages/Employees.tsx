import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { EmployeeRow, ImportReport, Page } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Badge, Empty, Loading, Modal, PageHeader, Pagination } from '../components/ui';
import { Tabs } from '../components/kpi';
import { DocxImportPanel } from './employees/DocxImportPanel';
import { formatDate, fullName, label } from '../lib/format';
import { useBusinesses, useDebounced, useDepartments } from '../lib/hooks';

const STATUS_TONE = { active: 'green', on_notice: 'amber', separated: 'red', inactive: undefined } as const;

export default function Employees() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [searchText, setSearchText] = useState(params.get('search') ?? '');
  const search = useDebounced(searchText);
  const page = Number(params.get('page') ?? 1);
  const filters = {
    businessId: params.get('businessId') ?? '',
    departmentId: params.get('departmentId') ?? '',
    status: params.get('status') ?? '',
    employmentType: params.get('employmentType') ?? '',
    sortBy: params.get('sortBy') ?? 'employeeNo',
    sortDir: params.get('sortDir') ?? 'asc',
  };
  const [showImport, setShowImport] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const departments = useDepartments();
  const businesses = useBusinesses(can('org:read'));

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.set('page', '1');
    setParams(next, { replace: true });
  };

  const query = { ...filters, search: search || undefined, page, limit: 20 };
  const list = useQuery({
    queryKey: ['employees', 'list', query],
    queryFn: async () =>
      (await api.get<Page<EmployeeRow>>('/employees', { params: Object.fromEntries(Object.entries(query).filter(([, v]) => v !== '' && v !== undefined)) })).data,
    placeholderData: (prev) => prev,
  });

  async function exportXlsx() {
    setExportError(null);
    try {
      const res = await api.get('/employees/export', {
        responseType: 'blob',
        params: Object.fromEntries(Object.entries({ ...filters, search: search || undefined }).filter(([, v]) => v)),
      });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'employees.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(errorMessage(e));
    }
  }

  const sortBy = (col: string) => {
    const next = new URLSearchParams(params);
    next.set('sortBy', col);
    next.set('sortDir', filters.sortBy === col && filters.sortDir === 'asc' ? 'desc' : 'asc');
    setParams(next, { replace: true });
  };
  const arrow = (col: string) => (filters.sortBy === col ? (filters.sortDir === 'asc' ? ' ▲' : ' ▼') : '');

  return (
    <>
      <PageHeader title="Employees" sub="Search, filter and manage employee records.">
        {can('employee:export') && (
          <button className="btn" onClick={exportXlsx}>
            Export
          </button>
        )}
        {can('employee:import') && (
          <button className="btn" onClick={() => setShowImport(true)}>
            Import
          </button>
        )}
        {can('employee:create') && (
          <Link className="btn primary" to="/employees/new">
            Add employee
          </Link>
        )}
      </PageHeader>
      {exportError && <Alert>{exportError}</Alert>}
      <div className="card">
        <div className="toolbar">
          <input type="search" placeholder="Search name, ID, email, phone" aria-label="Search employees" value={searchText} onChange={(e) => { setSearchText(e.target.value); setParam('page', '1'); }} />
          {businesses.data && businesses.data.length > 0 && (
            <select aria-label="Business" value={filters.businessId} onChange={(e) => setParam('businessId', e.target.value)}>
              <option value="">All businesses</option>
              {businesses.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          <select aria-label="Department" value={filters.departmentId} onChange={(e) => setParam('departmentId', e.target.value)}>
            <option value="">All departments</option>
            {departments.data?.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <select aria-label="Status" value={filters.status} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">Any status</option>
            {['active', 'on_notice', 'separated', 'inactive'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          <select aria-label="Employment type" value={filters.employmentType} onChange={(e) => setParam('employmentType', e.target.value)}>
            <option value="">Any type</option>
            {['permanent', 'probation', 'contractual', 'part_time', 'intern'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
        {list.isLoading ? (
          <Loading />
        ) : list.isError ? (
          <div style={{ padding: 16 }}><Alert>{errorMessage(list.error)}</Alert></div>
        ) : list.data!.data.length === 0 ? (
          <Empty>No employees match your filters.</Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th><button className="sort" onClick={() => sortBy('employeeNo')}>ID{arrow('employeeNo')}</button></th>
                    <th><button className="sort" onClick={() => sortBy('name')}>Name{arrow('name')}</button></th>
                    <th><button className="sort" onClick={() => sortBy('department')}>Department{arrow('department')}</button></th>
                    <th>Designation</th>
                    <th>Type</th>
                    <th><button className="sort" onClick={() => sortBy('status')}>Status{arrow('status')}</button></th>
                    <th><button className="sort" onClick={() => sortBy('joiningDate')}>Joined{arrow('joiningDate')}</button></th>
                  </tr>
                </thead>
                <tbody>
                  {list.data!.data.map((e) => (
                    <tr key={e.id} className="row-link" onClick={() => nav(`/employees/${e.id}`)} style={{ cursor: 'pointer' }}>
                      <td className="mono">{e.employeeNo}</td>
                      <td>
                        <Link to={`/employees/${e.id}`} onClick={(ev) => ev.stopPropagation()}><strong>{fullName(e)}</strong></Link>
                        <div className="muted small">{e.workEmail ?? '—'}</div>
                      </td>
                      <td>{e.department?.name ?? '—'}{e.business && <div className="muted small">{e.business.code}</div>}</td>
                      <td>{e.designation?.name ?? '—'}</td>
                      <td>{label(e.employmentType)}</td>
                      <td><Badge tone={STATUS_TONE[e.status]}>{label(e.status)}</Badge></td>
                      <td>{formatDate(e.joiningDate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination {...list.data!.meta} onPage={(p) => setParam('page', String(p))} />
          </>
        )}
      </div>
      {showImport && <ImportDialog onClose={() => setShowImport(false)} />}
    </>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'docx' | 'excel'>('docx');
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  const run = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const form = new FormData();
      form.append('file', file!);
      return (await api.post<ImportReport>('/employees/import', form, { params: { dryRun } })).data;
    },
    onSuccess: (r) => {
      setReport(r);
      if (!r.dryRun && r.created > 0) qc.invalidateQueries({ queryKey: ['employees'] });
    },
  });

  async function template() {
    const res = await api.get('/employees/import/template', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'employee-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  }

  const done = report && !report.dryRun && report.created > 0;
  return (
    <Modal
      title="Import employees"
      onClose={onClose}
      wide
      footer={
        mode === 'excel' ? (
          <>
            <button className="btn" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
            {!done && (
              <>
                <button className="btn" disabled={!file || run.isPending} onClick={() => run.mutate(true)}>Check file</button>
                <button className="btn primary" disabled={!file || run.isPending || (report !== null && report.errors.length > 0)} onClick={() => run.mutate(false)}>
                  {run.isPending ? 'Working…' : 'Import'}
                </button>
              </>
            )}
          </>
        ) : undefined
      }
    >
      <Tabs
        tabs={[
          { id: 'docx' as const, label: 'Word (.docx) — SPL Format' },
          { id: 'excel' as const, label: 'Excel / CSV' },
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === 'docx' ? (
        <DocxImportPanel onClose={onClose} />
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            Upload an Excel (.xlsx) or CSV file, up to 2000 rows. Required columns: <code>firstName</code>, <code>employmentType</code>, <code>joiningDate</code>.{' '}
            <button className="btn sm" onClick={template}>Download template</button>
          </p>
          <p className="muted small">Nothing is saved unless every row is valid. Use “Check file” first to see problems.</p>
          <input
            ref={input}
            type="file"
            accept=".xlsx,.csv"
            aria-label="File to import"
            onChange={(e: ChangeEvent<HTMLInputElement>) => { setFile(e.target.files?.[0] ?? null); setReport(null); run.reset(); }}
          />
          {run.isError && <div style={{ marginTop: 14 }}><Alert>{errorMessage(run.error)}</Alert></div>}
          {report && (
            <div style={{ marginTop: 16 }}>
              {report.errors.length === 0 ? (
                <Alert kind="success">
                  {report.dryRun ? `${report.valid} of ${report.total} rows are valid and ready to import.` : `Imported ${report.created} employees.`}
                </Alert>
              ) : (
                <>
                  <Alert>{report.errors.length} row(s) have problems. Fix them and upload again; nothing was imported.</Alert>
                  <div className="table-wrap" style={{ marginTop: 10, maxHeight: 260, overflow: 'auto' }}>
                    <table>
                      <thead><tr><th>Row</th><th>Problem</th></tr></thead>
                      <tbody>
                        {report.errors.map((e) => (
                          <tr key={e.row}><td className="mono">{e.row || '—'}</td><td>{e.messages.join('; ')}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
