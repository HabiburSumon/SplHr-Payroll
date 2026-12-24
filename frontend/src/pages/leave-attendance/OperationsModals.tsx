import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type {
  AttendanceRecord,
  AttendanceSource,
  AttendanceStatus,
  Department,
  EmployeeRow,
  HolidayRow,
  LeaveType,
  LeaveTypeConfig,
  OvertimeRuleRow,
  ShiftRow,
} from '../../api/types';
import { Alert, Field, Modal } from '../../components/ui';
import { fullName, label } from '../../lib/format';
import { ATT_STATUSES, currentYear, invalidateLeaveSuite, LEAVE_TYPES, todayIso } from './shared';

export function AttendanceModal({
  record,
  employees,
  onClose,
}: {
  record?: AttendanceRecord;
  employees: EmployeeRow[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [employeeId, setEmployeeId] = useState(record?.employeeId ?? '');
  const [date, setDate] = useState(record?.date ?? todayIso());
  const [status, setStatus] = useState<AttendanceStatus>(record?.status ?? 'present');
  const [source, setSource] = useState<AttendanceSource>(record?.source ?? 'manual');
  const [checkIn, setCheckIn] = useState(record?.checkIn ?? '09:00');
  const [checkOut, setCheckOut] = useState(record?.checkOut ?? '18:00');
  const [remarks, setRemarks] = useState(record?.remarks ?? '');

  const mut = useMutation({
    mutationFn: async () => {
      if (record) {
        await api.patch(`/leave-attendance/attendance/${record.id}`, {
          status,
          checkIn: checkIn || null,
          checkOut: checkOut || null,
          remarks: remarks.trim() || undefined,
        });
      } else {
        await api.post('/leave-attendance/attendance', {
          employeeId,
          date,
          status,
          source,
          checkIn: checkIn || undefined,
          checkOut: checkOut || undefined,
          remarks: remarks.trim() || undefined,
        });
      }
    },
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title={record ? 'Edit Attendance Record' : 'Manual Attendance Entry'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={mut.isPending}>
            Cancel
          </button>
          <button type="submit" form="att-form" className="btn primary" disabled={mut.isPending || (!record && !employeeId)}>
            {mut.isPending ? 'Saving…' : record ? 'Update' : 'Save Attendance'}
          </button>
        </>
      }
    >
      <form id="att-form" className="form-grid" onSubmit={onSubmit}>
        {!record && (
          <Field label="Employee" htmlFor="att-emp" full>
            <select id="att-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
              <option value="">Select employee…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {fullName(e)} ({e.employeeNo})
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Date" htmlFor="att-date">
          <input id="att-date" type="date" value={date} disabled={!!record} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Status" htmlFor="att-status">
          <select id="att-status" value={status} onChange={(e) => setStatus(e.target.value as AttendanceStatus)}>
            {ATT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </Field>
        {!record && (
          <Field label="Source" htmlFor="att-src" full>
            <select id="att-src" value={source} onChange={(e) => setSource(e.target.value as AttendanceSource)}>
              <option value="manual">Manual Entry</option>
              <option value="biometric">Biometric / RFID</option>
              <option value="web">Web Check-In</option>
            </select>
          </Field>
        )}
        <Field label="Check-In (HH:mm)" htmlFor="att-in">
          <input id="att-in" type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
        </Field>
        <Field label="Check-Out (HH:mm)" htmlFor="att-out">
          <input id="att-out" type="time" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
        </Field>
        <Field label="Remarks" htmlFor="att-rem" full>
          <textarea id="att-rem" value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={400} />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function BiometricImportModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [raw, setRaw] = useState(`EMP-0001,${todayIso()},09:05,18:10,ZK-DOOR-1`);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [parseErr, setParseErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () => {
      setParseErr(null);
      const trimmed = raw.trim();
      if (!trimmed) throw new Error('Enter CSV lines or JSON punch array');
      let punches: { employeeNo: string; date: string; checkIn?: string; checkOut?: string; deviceId?: string }[] = [];
      if (trimmed.startsWith('[')) {
        punches = JSON.parse(trimmed);
      } else {
        const lines = trimmed.split(/\r?\n/).filter((l) => l.trim() && !l.toLowerCase().startsWith('employeeno,'));
        punches = lines.map((line, i) => {
          const [employeeNo, date, checkIn, checkOut, deviceId] = line.split(',').map((c) => c?.trim() ?? '');
          if (!employeeNo || !date) throw new Error(`Line ${i + 1}: expected employeeNo,YYYY-MM-DD,HH:mm,HH:mm,deviceId`);
          return {
            employeeNo,
            date,
            checkIn: checkIn || undefined,
            checkOut: checkOut || undefined,
            deviceId: deviceId || undefined,
          };
        });
      }
      return (await api.post<{ imported: number; failed: number }>('/leave-attendance/attendance/biometric-import', { punches })).data;
    },
    onSuccess: (res) => {
      invalidateLeaveSuite(qc);
      setResultMsg(`Imported ${res.imported} punch(es), ${res.failed} failed.`);
    },
    onError: (e) => setParseErr(errorMessage(e)),
  });

  function onFile(file: File | null) {
    if (!file) return;
    void file.text().then(setRaw);
  }

  return (
    <Modal
      title="Biometric / RFID Attendance Import"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn primary" disabled={mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? 'Importing…' : 'Import Punches'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Upload CSV / JSON File (Optional)" htmlFor="bio-file" full>
          <input id="bio-file" type="file" accept=".csv,.txt,.json" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
          <span className="hint">CSV format per line: employeeNo,YYYY-MM-DD,checkIn(HH:mm),checkOut(HH:mm),deviceId</span>
        </Field>
        <Field label="Punch Data" htmlFor="bio-raw" full>
          <textarea
            id="bio-raw"
            rows={7}
            className="mono small"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
        </Field>
        {parseErr && (
          <div className="full">
            <Alert>{parseErr}</Alert>
          </div>
        )}
        {resultMsg && (
          <div className="full">
            <Alert kind="info">{resultMsg}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function ShiftModal({
  shift,
  onSaved,
  onClose,
}: {
  shift?: ShiftRow;
  onSaved?: (recalculated?: number) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [code, setCode] = useState(shift?.code ?? '');
  const [name, setName] = useState(shift?.name ?? '');
  const [startTime, setStartTime] = useState(shift?.startTime ?? '09:00');
  const [endTime, setEndTime] = useState(shift?.endTime ?? '18:00');
  const [graceMinutes, setGraceMinutes] = useState(String(shift?.graceMinutes ?? 15));
  const [breakMinutes, setBreakMinutes] = useState(String(shift?.breakMinutes ?? 60));
  const [weeklyOffDays, setWeeklyOffDays] = useState<number[]>(shift?.weeklyOffDays ?? [5, 6]);
  const [isNightShift, setIsNightShift] = useState(shift?.isNightShift ?? false);
  const [isRotating, setIsRotating] = useState(shift?.isRotating ?? false);
  const [isActive, setIsActive] = useState(shift?.isActive ?? true);

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        startTime,
        endTime,
        graceMinutes: Number(graceMinutes),
        breakMinutes: Number(breakMinutes),
        weeklyOffDays,
        isNightShift,
        isRotating,
        isActive,
      };
      if (shift) {
        return (await api.patch<{ recalculated?: number }>(`/leave-attendance/shifts/${shift.id}`, payload)).data;
      }
      return (await api.post<{ recalculated?: number }>('/leave-attendance/shifts', payload)).data;
    },
    onSuccess: (res) => {
      invalidateLeaveSuite(qc);
      onSaved?.(res?.recalculated);
      onClose();
    },
  });

  function toggleOff(day: number) {
    setWeeklyOffDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()));
  }

  return (
    <Modal
      title={shift ? 'Edit Shift' : 'Create Shift'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="shift-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Saving…' : 'Save Shift'}
          </button>
        </>
      }
    >
      <form
        id="shift-form"
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
      >
        <Field label="Shift Code" htmlFor="sh-code">
          <input id="sh-code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="DAY / NIGHT" />
        </Field>
        <Field label="Shift Name" htmlFor="sh-name">
          <input id="sh-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Start Time" htmlFor="sh-start">
          <input id="sh-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
        </Field>
        <Field label="End Time" htmlFor="sh-end">
          <input id="sh-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
        </Field>
        <Field label="Grace Minutes" htmlFor="sh-grace">
          <input id="sh-grace" type="number" min={0} max={180} value={graceMinutes} onChange={(e) => setGraceMinutes(e.target.value)} />
        </Field>
        <Field label="Break Minutes" htmlFor="sh-brk">
          <input id="sh-brk" type="number" min={0} max={240} value={breakMinutes} onChange={(e) => setBreakMinutes(e.target.value)} />
        </Field>
        <Field label="Weekly Off Days (Weekend)" htmlFor="sh-off" full hint="Default weekly weekend: Friday & Saturday">
          <div className="la-subnav" id="sh-off">
            {WEEKDAYS.map((w, i) => (
              <label key={w} className="check-inline">
                <input type="checkbox" checked={weeklyOffDays.includes(i)} onChange={() => toggleOff(i)} />
                <span>{w}</span>
              </label>
            ))}
          </div>
        </Field>
        <div className="full actions">
          <label className="check-inline">
            <input type="checkbox" checked={isNightShift} onChange={(e) => setIsNightShift(e.target.checked)} />
            <span>Night Shift</span>
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={isRotating} onChange={(e) => setIsRotating(e.target.checked)} />
            <span>Rotating</span>
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active</span>
          </label>
        </div>
        {shift && (
          <div className="full">
            <Alert kind="info">
              Saving changes to start/end time, grace, break, or weekly off days automatically recalculates existing employee attendance statuses, late/early minutes, work hours, and overtime.
            </Alert>
          </div>
        )}
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function BulkAssignShiftModal({
  shifts,
  departments,
  employees,
  onSaved,
  onClose,
}: {
  shifts: ShiftRow[];
  departments: Department[];
  employees: EmployeeRow[];
  onSaved?: (res: { assigned: number; recalculated?: number }) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [shiftId, setShiftId] = useState(shifts[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso());
  const [effectiveTo, setEffectiveTo] = useState('');
  const [remarks, setRemarks] = useState('');

  const mut = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ assigned: number; recalculated?: number }>('/leave-attendance/shift-assignments/bulk', {
          shiftId,
          departmentId: departmentId || undefined,
          employeeIds: selectedIds.length ? selectedIds : undefined,
          effectiveFrom,
          effectiveTo: effectiveTo || undefined,
          remarks: remarks.trim() || undefined,
        })
      ).data,
    onSuccess: (res) => {
      invalidateLeaveSuite(qc);
      onSaved?.(res);
      onClose();
    },
  });

  function toggleEmp(id: string) {
    setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  return (
    <Modal
      title="Bulk Assign Shift"
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="bulk-sh-form"
            className="btn primary"
            disabled={mut.isPending || !shiftId || (!departmentId && !selectedIds.length)}
          >
            {mut.isPending ? 'Assigning…' : 'Assign Shift'}
          </button>
        </>
      }
    >
      <form
        id="bulk-sh-form"
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
      >
        <Field label="Shift" htmlFor="bs-shift" full>
          <select id="bs-shift" value={shiftId} onChange={(e) => setShiftId(e.target.value)} required>
            <option value="">Select shift…</option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.startTime}–{s.endTime})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Entire Department (Optional)" htmlFor="bs-dept" full>
          <select id="bs-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">Select employees below instead…</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Effective From" htmlFor="bs-from">
          <input id="bs-from" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
        </Field>
        <Field label="Effective To (Optional)" htmlFor="bs-to">
          <input id="bs-to" type="date" value={effectiveTo} min={effectiveFrom} onChange={(e) => setEffectiveTo(e.target.value)} />
        </Field>
        {!departmentId && (
          <Field label="Select Employees" htmlFor="bs-emps" full>
            <div className="la-emp-checklist" id="bs-emps">
              {employees.map((e) => (
                <label key={e.id} className="check-inline">
                  <input type="checkbox" checked={selectedIds.includes(e.id)} onChange={() => toggleEmp(e.id)} />
                  <span>
                    {fullName(e)} ({e.employeeNo})
                  </span>
                </label>
              ))}
            </div>
          </Field>
        )}
        <Field label="Remarks" htmlFor="bs-rem" full>
          <input id="bs-rem" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function HolidayModal({ holiday, onClose }: { holiday?: HolidayRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(holiday?.name ?? '');
  const [date, setDate] = useState(holiday?.date ?? todayIso());
  const [type, setType] = useState<'national' | 'festival' | 'company'>(holiday?.type ?? 'national');
  const [location, setLocation] = useState(holiday?.location ?? '');
  const [isWorkingHoliday, setIsWorkingHoliday] = useState(holiday?.isWorkingHoliday ?? false);
  const [description, setDescription] = useState(holiday?.description ?? '');

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        date,
        type,
        location: location.trim() || undefined,
        isWorkingHoliday,
        description: description.trim() || undefined,
      };
      if (holiday) await api.patch(`/leave-attendance/holidays/${holiday.id}`, payload);
      else await api.post('/leave-attendance/holidays', payload);
    },
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  return (
    <Modal
      title={holiday ? 'Edit Holiday' : 'Add Holiday'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="hol-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Saving…' : 'Save Holiday'}
          </button>
        </>
      }
    >
      <form
        id="hol-form"
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
      >
        <Field label="Holiday Name" htmlFor="hol-name" full>
          <input id="hol-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Date" htmlFor="hol-date">
          <input id="hol-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Type" htmlFor="hol-type">
          <select id="hol-type" value={type} onChange={(e) => setType(e.target.value as 'national' | 'festival' | 'company')}>
            <option value="national">National Holiday</option>
            <option value="festival">Festival Holiday</option>
            <option value="company">Company Holiday</option>
          </select>
        </Field>
        <Field label="Location (Leave blank for all)" htmlFor="hol-loc">
          <input id="hol-loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Dhaka HQ" />
        </Field>
        <Field label="Options" htmlFor="hol-work">
          <label className="check-inline" htmlFor="hol-work">
            <input type="checkbox" id="hol-work" checked={isWorkingHoliday} onChange={(e) => setIsWorkingHoliday(e.target.checked)} />
            <span>Working Holiday</span>
          </label>
        </Field>
        <Field label="Description" htmlFor="hol-desc" full>
          <textarea id="hol-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function LeaveTypeConfigModal({ cfg, onClose }: { cfg?: LeaveTypeConfig; onClose: () => void }) {
  const qc = useQueryClient();
  const [type, setType] = useState<LeaveType>(cfg?.type ?? 'annual');
  const [name, setName] = useState(cfg?.name ?? '');
  const [isPaid, setIsPaid] = useState(cfg?.isPaid ?? true);
  const [yearlyEntitlement, setYearlyEntitlement] = useState(String(cfg?.yearlyEntitlement ?? 10));
  const [accrualMethod, setAccrualMethod] = useState<'annual_upfront' | 'monthly'>(cfg?.accrualMethod ?? 'annual_upfront');
  const [carryForwardLimit, setCarryForwardLimit] = useState(String(cfg?.carryForwardLimit ?? 0));
  const [encashable, setEncashable] = useState(cfg?.encashable ?? false);
  const [encashmentLimit, setEncashmentLimit] = useState(String(cfg?.encashmentLimit ?? 0));
  const [eligibleGender, setEligibleGender] = useState<'all' | 'female' | 'male'>(cfg?.eligibleGender ?? 'all');
  const [minServiceMonths, setMinServiceMonths] = useState(String(cfg?.minServiceMonths ?? 0));
  const [allowNegativeBalance, setAllowNegativeBalance] = useState(cfg?.allowNegativeBalance ?? false);
  const [requiresAttachment, setRequiresAttachment] = useState(cfg?.requiresAttachment ?? false);
  const [employeeGroup, setEmployeeGroup] = useState(cfg?.employeeGroup ?? '');
  const [isActive, setIsActive] = useState(cfg?.isActive ?? true);

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        type,
        name: name.trim(),
        isPaid,
        yearlyEntitlement: Number(yearlyEntitlement),
        accrualMethod,
        carryForwardLimit: Number(carryForwardLimit),
        encashable,
        encashmentLimit: Number(encashmentLimit),
        eligibleGender,
        minServiceMonths: Number(minServiceMonths),
        allowNegativeBalance,
        requiresAttachment,
        employeeGroup: employeeGroup.trim() || undefined,
        isActive,
      };
      if (cfg) await api.patch(`/leave-attendance/leave-types/${cfg.id}`, payload);
      else await api.post('/leave-attendance/leave-types', payload);
    },
    onSuccess: () => {
      invalidateLeaveSuite(qc);
      onClose();
    },
  });

  return (
    <Modal
      title={cfg ? 'Edit Leave Type Policy' : 'New Leave Type Policy'}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="ltc-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Saving…' : 'Save Policy'}
          </button>
        </>
      }
    >
      <form
        id="ltc-form"
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
      >
        <Field label="Leave Type" htmlFor="ltc-type">
          <select id="ltc-type" value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Policy Name" htmlFor="ltc-name">
          <input id="ltc-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Yearly Entitlement (Days)" htmlFor="ltc-ent">
          <input id="ltc-ent" type="number" min={0} step="0.5" value={yearlyEntitlement} onChange={(e) => setYearlyEntitlement(e.target.value)} />
        </Field>
        <Field label="Accrual Method" htmlFor="ltc-acc">
          <select id="ltc-acc" value={accrualMethod} onChange={(e) => setAccrualMethod(e.target.value as 'annual_upfront' | 'monthly')}>
            <option value="annual_upfront">Annual Upfront</option>
            <option value="monthly">Monthly Accrual</option>
          </select>
        </Field>
        <Field label="Carry Forward Limit" htmlFor="ltc-cf">
          <input id="ltc-cf" type="number" min={0} step="0.5" value={carryForwardLimit} onChange={(e) => setCarryForwardLimit(e.target.value)} />
        </Field>
        <Field label="Encashment Limit" htmlFor="ltc-enc">
          <input id="ltc-enc" type="number" min={0} step="0.5" value={encashmentLimit} onChange={(e) => setEncashmentLimit(e.target.value)} />
        </Field>
        <Field label="Eligible Gender" htmlFor="ltc-gen">
          <select id="ltc-gen" value={eligibleGender} onChange={(e) => setEligibleGender(e.target.value as 'all' | 'female' | 'male')}>
            <option value="all">All</option>
            <option value="female">Female Only</option>
            <option value="male">Male Only</option>
          </select>
        </Field>
        <Field label="Min Service Months" htmlFor="ltc-minm">
          <input id="ltc-minm" type="number" min={0} value={minServiceMonths} onChange={(e) => setMinServiceMonths(e.target.value)} />
        </Field>
        <Field label="Employee Group Tag (Optional)" htmlFor="ltc-grp" full>
          <input id="ltc-grp" value={employeeGroup} onChange={(e) => setEmployeeGroup(e.target.value)} placeholder="e.g. Executive, Factory" />
        </Field>
        <div className="full actions" style={{ flexWrap: 'wrap' }}>
          <label className="check-inline">
            <input type="checkbox" checked={isPaid} onChange={(e) => setIsPaid(e.target.checked)} />
            <span>Paid Leave</span>
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={encashable} onChange={(e) => setEncashable(e.target.checked)} />
            <span>Encashable</span>
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={allowNegativeBalance} onChange={(e) => setAllowNegativeBalance(e.target.checked)} />
            <span>Allow Negative Balance</span>
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={requiresAttachment} onChange={(e) => setRequiresAttachment(e.target.checked)} />
            <span>Requires Attachment</span>
          </label>
          <label className="check-inline">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active</span>
          </label>
        </div>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}

export function ProvisionBalancesModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [year, setYear] = useState(String(currentYear()));
  const [carryForwardFromPrevious, setCarryForward] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () =>
      (await api.post<{ created: number }>('/leave-attendance/leave-balances/provision', {
        year: Number(year),
        carryForwardFromPrevious,
      })).data,
    onSuccess: (res) => {
      invalidateLeaveSuite(qc);
      setMsg(`Provisioned ${res.created} new balance record(s) for ${year}.`);
    },
  });

  return (
    <Modal
      title="Provision Yearly Leave Balances"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn primary" disabled={mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? 'Running…' : 'Run Provisioning'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Target Year" htmlFor="prov-yr" full>
          <input id="prov-yr" type="number" min={2020} max={2050} value={year} onChange={(e) => setYear(e.target.value)} />
        </Field>
        <div className="full">
          <label className="check-inline">
            <input type="checkbox" checked={carryForwardFromPrevious} onChange={(e) => setCarryForward(e.target.checked)} />
            <span>Carry forward unused balances (capped by policy limit) from {Number(year) - 1}</span>
          </label>
        </div>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
        {msg && (
          <div className="full">
            <Alert kind="info">{msg}</Alert>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function OvertimeRuleModal({
  rule,
  onSaved,
  onClose,
}: {
  rule?: OvertimeRuleRow;
  onSaved?: (recalculated?: number) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(rule?.name ?? '');
  const [employmentType, setEmploymentType] = useState(rule?.employmentType ?? '');
  const [weekdayRate, setWeekdayRate] = useState(String(rule?.weekdayRate ?? 1.5));
  const [weekendRate, setWeekendRate] = useState(String(rule?.weekendRate ?? 2.0));
  const [holidayRate, setHolidayRate] = useState(String(rule?.holidayRate ?? 2.5));
  const [dailyLimitHours, setDailyLimitHours] = useState(String(rule?.dailyLimitHours ?? 4));
  const [weeklyLimitHours, setWeeklyLimitHours] = useState(String(rule?.weeklyLimitHours ?? 16));
  const [monthlyLimitHours, setMonthlyLimitHours] = useState(String(rule?.monthlyLimitHours ?? 48));
  const [lateThresholdCount, setLateThresholdCount] = useState(String(rule?.lateThresholdCount ?? 3));
  const [lateDeductionType, setLateDeductionType] = useState<'none' | 'leave' | 'salary'>(rule?.lateDeductionType ?? 'leave');
  const [lateDeductionDays, setLateDeductionDays] = useState(String(rule?.lateDeductionDays ?? 1));
  const [autoCalculate, setAutoCalculate] = useState(rule?.autoCalculate ?? true);

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        employmentType: employmentType || undefined,
        weekdayRate: Number(weekdayRate),
        weekendRate: Number(weekendRate),
        holidayRate: Number(holidayRate),
        dailyLimitHours: Number(dailyLimitHours),
        weeklyLimitHours: Number(weeklyLimitHours),
        monthlyLimitHours: Number(monthlyLimitHours),
        lateThresholdCount: Number(lateThresholdCount),
        lateDeductionType,
        lateDeductionDays: Number(lateDeductionDays),
        autoCalculate,
        isActive: true,
      };
      if (rule) {
        return (await api.patch<{ recalculated?: number }>(`/leave-attendance/overtime-rules/${rule.id}`, payload)).data;
      }
      return (await api.post<{ recalculated?: number }>('/leave-attendance/overtime-rules', payload)).data;
    },
    onSuccess: (res) => {
      invalidateLeaveSuite(qc);
      onSaved?.(res?.recalculated);
      onClose();
    },
  });

  return (
    <Modal
      title={rule ? 'Edit Overtime & Late Policy' : 'New Overtime & Late Policy'}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="otr-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Saving…' : 'Save Policy'}
          </button>
        </>
      }
    >
      <form
        id="otr-form"
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
      >
        <Field label="Policy Name" htmlFor="otr-name">
          <input id="otr-name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Employment Type Scope" htmlFor="otr-emp">
          <select id="otr-emp" value={employmentType} onChange={(e) => setEmploymentType(e.target.value)}>
            <option value="">Default (All Categories)</option>
            <option value="permanent">Permanent</option>
            <option value="probation">Probation</option>
            <option value="contractual">Contractual</option>
            <option value="part_time">Part-time</option>
            <option value="intern">Intern</option>
          </select>
        </Field>
        <Field label="Weekday OT Rate (x)" htmlFor="otr-wd">
          <input id="otr-wd" type="number" step="0.1" min={1} value={weekdayRate} onChange={(e) => setWeekdayRate(e.target.value)} />
        </Field>
        <Field label="Weekend OT Rate (x)" htmlFor="otr-we">
          <input id="otr-we" type="number" step="0.1" min={1} value={weekendRate} onChange={(e) => setWeekendRate(e.target.value)} />
        </Field>
        <Field label="Holiday OT Rate (x)" htmlFor="otr-hol">
          <input id="otr-hol" type="number" step="0.1" min={1} value={holidayRate} onChange={(e) => setHolidayRate(e.target.value)} />
        </Field>
        <Field label="Daily OT Cap (hrs)" htmlFor="otr-dc">
          <input id="otr-dc" type="number" step="0.5" min={0} value={dailyLimitHours} onChange={(e) => setDailyLimitHours(e.target.value)} />
        </Field>
        <Field label="Weekly OT Cap (hrs)" htmlFor="otr-wc">
          <input id="otr-wc" type="number" step="1" min={0} value={weeklyLimitHours} onChange={(e) => setWeeklyLimitHours(e.target.value)} />
        </Field>
        <Field label="Monthly OT Cap (hrs)" htmlFor="otr-mc">
          <input id="otr-mc" type="number" step="1" min={0} value={monthlyLimitHours} onChange={(e) => setMonthlyLimitHours(e.target.value)} />
        </Field>
        <Field label="N Late Days Threshold" htmlFor="otr-lt">
          <input id="otr-lt" type="number" min={1} max={31} value={lateThresholdCount} onChange={(e) => setLateThresholdCount(e.target.value)} />
        </Field>
        <Field label="Late Deduction Type" htmlFor="otr-ldt">
          <select id="otr-ldt" value={lateDeductionType} onChange={(e) => setLateDeductionType(e.target.value as 'none' | 'leave' | 'salary')}>
            <option value="none">No Deduction</option>
            <option value="leave">Deduct Leave Days</option>
            <option value="salary">Salary Deduction Days</option>
          </select>
        </Field>
        <Field label="Days Deducted per N Lates" htmlFor="otr-ldd">
          <input id="otr-ldd" type="number" step="0.5" min={0} value={lateDeductionDays} onChange={(e) => setLateDeductionDays(e.target.value)} />
        </Field>
        <div className="full">
          <label className="check-inline">
            <input type="checkbox" checked={autoCalculate} onChange={(e) => setAutoCalculate(e.target.checked)} />
            <span>Auto-calculate overtime from attendance punches beyond shift end</span>
          </label>
        </div>
        {mut.isError && (
          <div className="full">
            <Alert>{errorMessage(mut.error)}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}
