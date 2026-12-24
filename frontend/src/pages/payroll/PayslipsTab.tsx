import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { Page, Payslip } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Empty, Loading, Pagination } from '../../components/ui';
import { bdt, formatDate, label } from '../../lib/format';
import { useBusinesses, useDebounced, useDepartments } from '../../lib/hooks';
import { PAY_STATUS_TONE, PayFlags, PayslipModal } from './PayrollModals';

export default function PayslipsTab({ isOwnOnly }: { isOwnOnly: boolean }) {
  const { can } = useAuth();
  const businesses = useBusinesses(!isOwnOnly && can('org:read'));
  const departments = useDepartments(!isOwnOnly);

  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [month, setMonth] = useState('');
  const [businessId, setBusinessId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [employmentType, setEmploymentType] = useState('');
  const [employeeStatus, setEmployeeStatus] = useState('');
  const [payStatus, setPayStatus] = useState('');
  const [page, setPage] = useState(1);

  const [viewing, setViewing] = useState<Payslip | null>(null);

  const q = useQuery({
    queryKey: ['payroll', 'payslips', { search, month, businessId, departmentId, employmentType, employeeStatus, payStatus, page }],
    queryFn: async () =>
      (
        await api.get<Page<Payslip>>('/payroll/payslips', {
          params: {
            search: search || undefined,
            month: month || undefined,
            businessId: businessId || undefined,
            departmentId: departmentId || undefined,
            employmentType: employmentType || undefined,
            employeeStatus: employeeStatus || undefined,
            payStatus: payStatus || undefined,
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
        <div className="toolbar">
          {!isOwnOnly && (
            <input
              type="search"
              placeholder="Search name, ID, email, payslip #"
              aria-label="Search payslips"
              value={searchText}
              onChange={(e) => { setSearchText(e.target.value); setPage(1); }}
            />
          )}
          <input type="month" aria-label="Month" value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} style={{ width: 'auto' }} />
          {!isOwnOnly && businesses.data && businesses.data.length > 0 && (
            <select aria-label="Business" value={businessId} onChange={(e) => { setBusinessId(e.target.value); setPage(1); }}>
              <option value="">All businesses</option>
              {businesses.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {!isOwnOnly && (
            <select aria-label="Department" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }}>
              <option value="">All departments</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          {!isOwnOnly && (
            <select aria-label="Employment type" value={employmentType} onChange={(e) => { setEmploymentType(e.target.value); setPage(1); }}>
              <option value="">Any type</option>
              {['permanent', 'probation', 'contractual', 'part_time', 'intern'].map((t) => <option key={t} value={t}>{label(t)}</option>)}
            </select>
          )}
          {!isOwnOnly && (
            <select aria-label="Employee status" value={employeeStatus} onChange={(e) => { setEmployeeStatus(e.target.value); setPage(1); }}>
              <option value="">Any emp status</option>
              {['active', 'on_notice', 'separated', 'inactive'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
          )}
          <select aria-label="Pay status" value={payStatus} onChange={(e) => { setPayStatus(e.target.value); setPage(1); }}>
            <option value="">Any pay status</option>
            {(isOwnOnly ? ['approved', 'paid', 'locked'] : ['draft', 'under_review', 'approved', 'paid', 'locked']).map((s) => (
              <option key={s} value={s}>{label(s)}</option>
            ))}
          </select>
        </div>

        {q.isLoading ? (
          <Loading />
        ) : q.isError ? (
          <div style={{ padding: 16 }}><Alert>{errorMessage(q.error)}</Alert></div>
        ) : q.data!.data.length === 0 ? (
          <Empty>No payslips found for the selected filters.</Empty>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Payslip #</th>
                    <th>Period</th>
                    <th>Employee</th>
                    <th>Department</th>
                    <th className="right">Gross</th>
                    <th className="right">Deductions</th>
                    <th className="right">Net Pay</th>
                    <th>Payment</th>
                    <th>Status</th>
                    <th className="right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data!.data.map((s) => (
                    <tr key={s.id} className="row-link" onClick={() => setViewing(s)} style={{ cursor: 'pointer' }}>
                      <td className="mono"><strong>{s.payslipNo}</strong></td>
                      <td>{s.monthLabel}</td>
                      <td>
                        <strong>{s.snapshot.name}</strong>
                        <div className="muted small mono">{s.snapshot.employeeNo}</div>
                        <PayFlags flags={s.flags} />
                      </td>
                      <td>
                        {s.snapshot.department ?? '—'}
                        <div className="muted small">{s.snapshot.designation ?? '—'}</div>
                      </td>
                      <td className="right mono">{bdt(s.grossEarnings)}</td>
                      <td className="right mono" style={{ color: 'var(--danger)' }}>{bdt(s.totalDeductions)}</td>
                      <td className="right mono"><strong>{bdt(s.netPay)}</strong></td>
                      <td>
                        <div>{s.paymentMethodLabel}</div>
                        <div className="muted small">{s.paymentDate ? formatDate(s.paymentDate) : 'Pending'}</div>
                      </td>
                      <td><Badge tone={PAY_STATUS_TONE[s.payStatus]}>{s.payStatusLabel}</Badge></td>
                      <td className="right" onClick={(ev) => ev.stopPropagation()}>
                        <button type="button" className="btn sm primary" onClick={() => setViewing(s)}>
                          View / Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination {...q.data!.meta} onPage={setPage} />
          </>
        )}
      </div>

      {viewing && <PayslipModal slip={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
