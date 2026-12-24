import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Page, SalaryStructureEmployeeRow } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Empty, Loading, Pagination } from '../../components/ui';
import { bdt, formatDate, label } from '../../lib/format';
import { useBusinesses, useDebounced, useDepartments } from '../../lib/hooks';
import { AssignSalaryModal } from './PayrollModals';

const EMP_STATUS_TONE = { active: 'green', on_notice: 'amber', separated: 'red', inactive: undefined } as const;

export default function SalaryStructuresTab() {
  const { can } = useAuth();
  const canWrite = can('payroll:write');

  const businesses = useBusinesses(can('org:read'));
  const departments = useDepartments();

  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [businessId, setBusinessId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [employmentType, setEmploymentType] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const [modal, setModal] = useState<{ mode: 'single' | 'bulk'; row?: SalaryStructureEmployeeRow | null } | null>(null);

  const q = useQuery({
    queryKey: ['payroll', 'structures', { search, businessId, departmentId, employmentType, status, page }],
    queryFn: async () =>
      (
        await api.get<Page<SalaryStructureEmployeeRow>>('/payroll/structures', {
          params: {
            search: search || undefined,
            businessId: businessId || undefined,
            departmentId: departmentId || undefined,
            employmentType: employmentType || undefined,
            status: status || undefined,
            page,
            limit: 20,
          },
        })
      ).data,
    placeholderData: (p) => p,
  });

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card">
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <div className="actions">
            <input
              type="search"
              placeholder="Search name, ID, email"
              aria-label="Search salary structures"
              value={searchText}
              onChange={(e) => { setSearchText(e.target.value); setPage(1); }}
            />
            {businesses.data && businesses.data.length > 0 && (
              <select aria-label="Business" value={businessId} onChange={(e) => { setBusinessId(e.target.value); setPage(1); }}>
                <option value="">All businesses</option>
                {businesses.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            <select aria-label="Department" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }}>
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select aria-label="Employment type" value={employmentType} onChange={(e) => { setEmploymentType(e.target.value); setPage(1); }}>
              <option value="">Any type</option>
              {['permanent', 'probation', 'contractual', 'part_time', 'intern'].map((t) => (
                <option key={t} value={t}>{label(t)}</option>
              ))}
            </select>
            <select aria-label="Employee status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">Any status</option>
              {['active', 'on_notice', 'separated', 'inactive'].map((s) => (
                <option key={s} value={s}>{label(s)}</option>
              ))}
            </select>
          </div>
          {canWrite && (
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal({ mode: 'bulk' })}>Bulk Assign</button>
              <button type="button" className="btn primary" onClick={() => setModal({ mode: 'single' })}>+ Assign Salary</button>
            </div>
          )}
        </div>

        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div>
        ) : q.data!.data.length === 0 ? (
          <Empty>No employees match your filters.</Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Employee</th>
                    <th>Department / Designation</th>
                    <th>Status</th>
                    <th className="right">Gross</th>
                    <th className="right">Basic</th>
                    <th className="right">Deductions</th>
                    <th className="right">Net Pay</th>
                    <th>Effective</th>
                    {canWrite && <th className="right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {q.data!.data.map((row) => (
                    <tr key={row.employee.id}>
                      <td className="mono">{row.employee.employeeNo}</td>
                      <td>
                        <strong>{row.employee.name}</strong>
                        <div className="muted small">{row.employee.email ?? '—'}</div>
                      </td>
                      <td>
                        {row.employee.department?.name ?? '—'}
                        {row.employee.business && <span className="muted small"> ({row.employee.business.code})</span>}
                        <div className="muted small">
                          {row.employee.designation?.name ?? '—'}
                        </div>
                      </td>
                      <td>
                        <Badge tone={EMP_STATUS_TONE[row.employee.status]}>{label(row.employee.status)}</Badge>
                        <div className="muted small">{label(row.employee.employmentType)}</div>
                      </td>
                      <td className="right mono">{row.structure ? bdt(row.structure.grossSalary) : <span className="muted">—</span>}</td>
                      <td className="right mono">{row.structure ? bdt(row.structure.basicSalary) : <span className="muted">—</span>}</td>
                      <td className="right mono" style={{ color: row.structure ? 'var(--danger)' : undefined }}>
                        {row.structure ? bdt(row.structure.totalDeductions) : <span className="muted">—</span>}
                      </td>
                      <td className="right mono">
                        {row.structure ? <strong>{bdt(row.structure.netSalary)}</strong> : <Badge tone="amber">Not set</Badge>}
                      </td>
                      <td>
                        {row.structure ? formatDate(row.structure.effectiveFrom) : '—'}
                        {row.structure && <div className="muted small">{label(row.structure.paymentMethod)}</div>}
                      </td>
                      {canWrite && (
                        <td className="right">
                          <button type="button" className="btn sm" onClick={() => setModal({ mode: 'single', row })}>
                            {row.structure ? 'Override' : 'Assign'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination {...q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>

      {modal && (
        <AssignSalaryModal
          mode={modal.mode}
          targetRow={modal.row}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
