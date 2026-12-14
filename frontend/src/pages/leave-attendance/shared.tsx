import { QueryClient, useMutation } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { ApprovalStatus, AttendanceStatus, EmployeeRow, LeaveBalance, LeaveRequest, LeaveStatus, LeaveType, LeaveTypeConfig } from '../../api/types';
import { Field, Modal, Alert } from '../../components/ui';
import { fullName, label } from '../../lib/format';

export const LEAVE_STATUS_TONE: Record<LeaveStatus, 'amber' | 'green' | 'red' | undefined> = {
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: undefined,
};

export const APPROVAL_TONE: Record<ApprovalStatus, 'amber' | 'green' | 'red'> = {
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
};

export const ATT_STATUS_TONE: Record<AttendanceStatus, 'green' | 'red' | 'amber' | 'teal' | undefined> = {
  present: 'green',
  absent: 'red',
  late: 'amber',
  half_day: 'amber',
  on_leave: 'teal',
  holiday: 'teal',
  weekend: undefined,
};

export const LEAVE_TYPES: LeaveType[] = [
  'annual',
  'casual',
  'sick',
  'maternity',
  'paternity',
  'marriage',
  'bereavement',
  'compensatory',
  'unpaid',
  'study',
  'other',
];

export const ATT_STATUSES: AttendanceStatus[] = [
  'present',
  'absent',
  'late',
  'half_day',
  'on_leave',
  'holiday',
  'weekend',
];

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentYear(): number {
  return new Date().getFullYear();
}

export function invalidateLeaveSuite(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['leave'] });
  void qc.invalidateQueries({ queryKey: ['attendance'] });
  void qc.invalidateQueries({ queryKey: ['notifications'] });
}

export function LeaveRequestModal({
  mode,
  initial,
  balances,
  typeConfigs,
  employees,
  onClose,
}: {
  mode: 'self' | 'admin' | 'edit';
  initial?: LeaveRequest;
  balances?: LeaveBalance[];
  typeConfigs?: LeaveTypeConfig[];
  employees?: EmployeeRow[];
  onClose: () => void;
}) {
  const [qc] = useState(() => undefined as unknown as QueryClient);
  void qc;
  const [employeeId, setEmployeeId] = useState(initial?.employeeId ?? '');
  const [type, setType] = useState<LeaveType>(initial?.type ?? 'annual');
  const [fromDate, setFromDate] = useState(initial?.fromDate ?? todayIso());
  const [toDate, setToDate] = useState(initial?.toDate ?? todayIso());
  const [isHalfDay, setIsHalfDay] = useState(initial?.isHalfDay ?? false);
  const [halfDayPeriod, setHalfDayPeriod] = useState<'first_half' | 'second_half'>(initial?.halfDayPeriod ?? 'first_half');
  const [attachmentUrl, setAttachmentUrl] = useState(initial?.attachmentUrl ?? '');
  const [reason, setReason] = useState(initial?.reason ?? '');
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const selectedBalance = balances?.find((b) => b.type === type);
  const selectedConfig = typeConfigs?.find((c) => c.type === type);

  async function onFileChange(file: File | null) {
    if (!file) return;
    setUploading(true);
    setUploadErr(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post<{ attachmentUrl: string }>('/leave-attendance/attachments', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setAttachmentUrl(data.attachmentUrl);
    } catch (e) {
      setUploadErr(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }

  return (
    <LeaveRequestModalInner
      mode={mode}
      initial={initial}
      employeeId={employeeId}
      setEmployeeId={setEmployeeId}
      type={type}
      setType={setType}
      fromDate={fromDate}
      setFromDate={(v) => {
        setFromDate(v);
        if (isHalfDay || toDate < v) setToDate(v);
      }}
      toDate={isHalfDay ? fromDate : toDate}
      setToDate={setToDate}
      isHalfDay={isHalfDay}
      setIsHalfDay={(v) => {
        setIsHalfDay(v);
        if (v) setToDate(fromDate);
      }}
      halfDayPeriod={halfDayPeriod}
      setHalfDayPeriod={setHalfDayPeriod}
      attachmentUrl={attachmentUrl}
      setAttachmentUrl={setAttachmentUrl}
      reason={reason}
      setReason={setReason}
      uploading={uploading}
      uploadErr={uploadErr}
      onFileChange={onFileChange}
      selectedBalance={selectedBalance}
      selectedConfig={selectedConfig}
      employees={employees}
      onClose={onClose}
    />
  );
}

import { useQueryClient } from '@tanstack/react-query';

function LeaveRequestModalInner(props: {
  mode: 'self' | 'admin' | 'edit';
  initial?: LeaveRequest;
  employeeId: string;
  setEmployeeId: (v: string) => void;
  type: LeaveType;
  setType: (v: LeaveType) => void;
  fromDate: string;
  setFromDate: (v: string) => void;
  toDate: string;
  setToDate: (v: string) => void;
  isHalfDay: boolean;
  setIsHalfDay: (v: boolean) => void;
  halfDayPeriod: 'first_half' | 'second_half';
  setHalfDayPeriod: (v: 'first_half' | 'second_half') => void;
  attachmentUrl: string;
  setAttachmentUrl: (v: string) => void;
  reason: string;
  setReason: (v: string) => void;
  uploading: boolean;
  uploadErr: string | null;
  onFileChange: (f: File | null) => Promise<void>;
  selectedBalance?: LeaveBalance;
  selectedConfig?: LeaveTypeConfig;
  employees?: EmployeeRow[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const {
    mode,
    initial,
    employeeId,
    setEmployeeId,
    type,
    setType,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    isHalfDay,
    setIsHalfDay,
    halfDayPeriod,
    setHalfDayPeriod,
    attachmentUrl,
    reason,
    setReason,
    uploading,
    uploadErr,
    onFileChange,
    selectedBalance,
    selectedConfig,
    employees,
    onClose,
  } = props;

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        type,
        fromDate,
        toDate: isHalfDay ? fromDate : toDate,
        isHalfDay,
        halfDayPeriod: isHalfDay ? halfDayPeriod : undefined,
        attachmentUrl: attachmentUrl || undefined,
        reason: reason.trim() || undefined,
      };
      if (mode === 'edit' && initial) {
        await api.patch(`/leave-attendance/leave-requests/${initial.id}`, payload);
      } else if (mode === 'admin') {
        await api.post('/leave-attendance/leave-requests', { ...payload, employeeId });
      } else {
        await api.post('/leave-attendance/my/leave-requests', payload);
      }
    },
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  return (
    <Modal
      title={mode === 'edit' ? 'Edit Leave Request' : mode === 'admin' ? 'Create Leave Request (HR)' : 'Apply for Leave'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={save.isPending}>
            Cancel
          </button>
          <button
            type="submit"
            form="leave-req-form"
            className="btn primary"
            disabled={save.isPending || uploading || (mode === 'admin' && !employeeId)}
          >
            {save.isPending ? 'Saving…' : mode === 'edit' ? 'Update Request' : 'Submit Request'}
          </button>
        </>
      }
    >
      <form id="leave-req-form" className="form-grid" onSubmit={onSubmit}>
        {mode === 'admin' && (
          <Field label="Employee" htmlFor="lr-emp" full>
            <select id="lr-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
              <option value="">Select employee…</option>
              {(employees ?? []).map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {fullName(emp)} ({emp.employeeNo})
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label="Leave Type" htmlFor="lr-type">
          <select id="lr-type" value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Half Day" htmlFor="lr-half">
          <label className="check-inline" htmlFor="lr-half">
            <input
              id="lr-half"
              type="checkbox"
              checked={isHalfDay}
              onChange={(e) => setIsHalfDay(e.target.checked)}
            />
            <span>Apply for half day (0.5 day)</span>
          </label>
        </Field>

        {isHalfDay && (
          <Field label="Half-Day Session" htmlFor="lr-period" full>
            <select
              id="lr-period"
              value={halfDayPeriod}
              onChange={(e) => setHalfDayPeriod(e.target.value as 'first_half' | 'second_half')}
            >
              <option value="first_half">First Half (Morning)</option>
              <option value="second_half">Second Half (Afternoon)</option>
            </select>
          </Field>
        )}

        <Field label="From Date" htmlFor="lr-from">
          <input id="lr-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} required />
        </Field>

        <Field label="To Date" htmlFor="lr-to">
          <input
            id="lr-to"
            type="date"
            value={isHalfDay ? fromDate : toDate}
            min={fromDate}
            disabled={isHalfDay}
            onChange={(e) => setToDate(e.target.value)}
            required
          />
        </Field>

        {selectedBalance && (
          <div className="full muted small" style={{ background: 'var(--surface-2)', padding: '8px 12px', borderRadius: 6 }}>
            Available <strong>{selectedBalance.typeLabel}</strong> balance:{' '}
            <strong className="mono">{selectedBalance.balance}</strong> days (Entitled {selectedBalance.entitled}, Taken{' '}
            {selectedBalance.taken}). Holidays &amp; weekly offs are excluded automatically.
          </div>
        )}

        {selectedConfig?.requiresAttachment && (
          <div className="full small" style={{ color: 'var(--amber)' }}>
            This leave type requires supporting documentation (e.g. medical certificate).
          </div>
        )}

        <Field label="Supporting Attachment (PDF / Image)" htmlFor="lr-file" full>
          <input
            id="lr-file"
            type="file"
            accept=".pdf,image/png,image/jpeg,image/webp"
            onChange={(e) => void onFileChange(e.target.files?.[0] ?? null)}
          />
          {uploading && <span className="hint">Uploading attachment…</span>}
          {uploadErr && <span className="err">{uploadErr}</span>}
          {attachmentUrl && (
            <span className="hint">
              Uploaded:{' '}
              <a href={attachmentUrl} target="_blank" rel="noreferrer">
                View attachment
              </a>
            </span>
          )}
        </Field>

        <Field label="Reason" htmlFor="lr-reason" full>
          <textarea
            id="lr-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="Brief note for manager / HR…"
          />
        </Field>

        {save.isError && (
          <div className="full">
            <Alert>{errorMessage(save.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function ReviewDecisionModal({
  title,
  summary,
  endpoint,
  decisionField = 'reviewNote',
  onClose,
}: {
  title: string;
  summary: string;
  endpoint: string;
  decisionField?: 'reviewNote' | 'rejectionReason';
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'approved' | 'rejected'>('approved');
  const [note, setNote] = useState('');

  const mut = useMutation({
    mutationFn: async () => {
      const body =
        decisionField === 'rejectionReason'
          ? { status, rejectionReason: status === 'rejected' ? note.trim() || 'Rejected by approver' : undefined }
          : { status, reviewNote: note.trim() || undefined };
      await api.patch(endpoint, body);
    },
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Close
          </button>
          <button
            type="button"
            className={`btn ${status === 'rejected' ? 'solid-danger' : 'primary'}`}
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? 'Submitting…' : status === 'approved' ? 'Confirm Approval' : 'Confirm Rejection'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>{summary}</p>
      <div className="form-grid">
        <Field label="Decision" htmlFor="rev-status" full>
          <select id="rev-status" value={status} onChange={(e) => setStatus(e.target.value as 'approved' | 'rejected')}>
            <option value="approved">Approve</option>
            <option value="rejected">Reject</option>
          </select>
        </Field>
        <Field label={status === 'rejected' ? 'Reason / Note' : 'Optional Note'} htmlFor="rev-note" full>
          <textarea
            id="rev-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={400}
            placeholder={status === 'rejected' ? 'Explain why this request is rejected…' : 'Optional approval remarks…'}
          />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}
