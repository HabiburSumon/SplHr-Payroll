import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { api, errorMessage } from '../api/client';
import type { EmployeeDetail } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Field, Loading, PageHeader } from '../components/ui';
import { fullName, label } from '../lib/format';
import { useBusinesses, useDepartments, useDesignations, useEmployeeOptions } from '../lib/hooks';

const optional = z.string().trim().optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date').or(z.literal(''));
const money = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, 'Enter a valid amount').or(z.literal('')).optional();
const schema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(100),
  lastName: optional,
  dateOfBirth: date.optional(),
  gender: z.enum(['male', 'female', 'other', '']).optional(),
  bloodGroup: optional,
  religion: z.string().trim().max(50, 'Religion is too long').optional(),
  maritalStatus: z.enum(['single', 'married', '']).optional(),
  spouseName: z.string().trim().max(150, 'Spouse name is too long').optional(),
  personalEmail: z.string().trim().email('Enter a valid email').or(z.literal('')).optional(),
  workEmail: z.string().trim().email('Enter a valid email').or(z.literal('')).optional(),
  phone: z.string().trim().regex(/^\+?[0-9][0-9\s-]{6,19}$/, 'Enter a valid phone number').or(z.literal('')).optional(),
  emergencyContactName: optional,
  emergencyContactPhone: z.string().trim().regex(/^\+?[0-9][0-9\s-]{6,19}$/, 'Enter a valid phone number').or(z.literal('')).optional(),
  emergencyContactRelation: optional,
  presentAddress: optional,
  permanentAddress: optional,
  nid: z.string().trim().regex(/^(\d{10}|\d{13}|\d{17})$/, 'NID must be 10, 13 or 17 digits').or(z.literal('')).optional(),
  tin: z.string().trim().regex(/^\d{9,14}$/, 'TIN must be 9 to 14 digits').or(z.literal('')).optional(),
  bankName: optional,
  bankBranch: optional,
  bankAccountName: optional,
  bankAccountNumber: z.string().trim().regex(/^[0-9A-Za-z-]{6,34}$/, 'Account number looks invalid').or(z.literal('')).optional(),
  routingBranchCode: z.string().trim().regex(/^\d{9}$/, 'Routing code must be 9 digits').or(z.literal('')).optional(),
  pfEnabled: z.boolean().optional(),
  defaultSalary: money,
  defaultCashAmount: money,
  defaultIncomeTax: money,
  projectLocation: optional,
  employmentType: z.enum(['permanent', 'probation', 'contractual', 'part_time', 'intern']),
  status: z.enum(['active', 'on_notice', 'separated', 'inactive']),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date is required'),
  probationEndDate: date.optional(),
  confirmationDate: date.optional(),
  workLocation: optional,
  businessId: optional,
  departmentId: optional,
  designationId: optional,
  managerId: optional,
});
type FormValues = z.infer<typeof schema>;

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const RELIGIONS = ['Islam', 'Hinduism', 'Christianity', 'Buddhism', 'Other'];
const SECRET_KEYS = ['nid', 'bankAccountNumber'] as const;
const NUM_KEYS = ['defaultSalary', 'defaultCashAmount', 'defaultIncomeTax'] as const;

/** Mirrors backend `probationEnd(joiningDate, 6)`: adds 6 calendar months (clamped to month end) minus 1 day. */
function computeProbationEnd(joiningDate: string, months = 6): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) return '';
  const [y, m, d] = joiningDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  dt.setUTCMonth(dt.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, lastDay));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/** Create: omit empty values. Edit: send null for cleared values so they actually clear. */
function toPayload(values: FormValues, mode: 'create' | 'edit', dirty: Record<string, unknown>, canSecrets: boolean) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (mode === 'edit' && !dirty[k]) continue;
    if ((SECRET_KEYS as readonly string[]).includes(k) && !canSecrets && mode === 'edit') continue;
    if ((NUM_KEYS as readonly string[]).includes(k)) {
      out[k] = v === '' || v === undefined ? (mode === 'edit' ? 0 : undefined) : Number(v);
      continue;
    }
    if (k === 'spouseName' && values.maritalStatus !== 'married') {
      out[k] = mode === 'edit' ? null : undefined;
      continue;
    }
    out[k] = v === '' || v === undefined ? (mode === 'edit' ? null : undefined) : v;
  }
  return out;
}

export default function EmployeeForm() {
  const { id } = useParams();
  const mode = id ? 'edit' : 'create';
  const nav = useNavigate();
  const qc = useQueryClient();
  const { can } = useAuth();
  const canSecrets = can('employee:view-sensitive');
  const [formError, setFormError] = useState<string | null>(null);

  const existing = useQuery({
    queryKey: ['employee', id],
    enabled: mode === 'edit',
    queryFn: async () => (await api.get<EmployeeDetail>(`/employees/${id}`)).data,
  });
  const departments = useDepartments();
  const businesses = useBusinesses(can('org:read'));
  const people = useEmployeeOptions();

  const { register, handleSubmit, reset, watch, setValue, formState: { errors, dirtyFields, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: (() => {
      const jd = new Date().toISOString().slice(0, 10);
      return { employmentType: 'probation', status: 'active', joiningDate: jd, probationEndDate: computeProbationEnd(jd, 6) };
    })(),
  });
  const joiningDate = watch('joiningDate');
  const probEndVal = watch('probationEndDate');
  const empTypeVal = watch('employmentType');
  const maritalStatusVal = watch('maritalStatus');
  const deptId = watch('departmentId');
  const designations = useDesignations(deptId || undefined);

  useEffect(() => {
    const e = existing.data;
    if (!e) return;
    reset({
      firstName: e.firstName, lastName: e.lastName ?? '', dateOfBirth: e.dateOfBirth ?? '', gender: e.gender ?? '', bloodGroup: e.bloodGroup ?? '',
      religion: e.religion ?? '', maritalStatus: e.maritalStatus ?? '', spouseName: e.spouseName ?? '',
      personalEmail: e.personalEmail ?? '', workEmail: e.workEmail ?? '', phone: e.phone ?? '',
      emergencyContactName: e.emergencyContactName ?? '', emergencyContactPhone: e.emergencyContactPhone ?? '', emergencyContactRelation: e.emergencyContactRelation ?? '',
      presentAddress: e.presentAddress ?? '', permanentAddress: e.permanentAddress ?? '',
      nid: canSecrets ? (e.nid ?? '') : '', tin: e.tin ?? '',
      bankName: e.bankName ?? '', bankBranch: e.bankBranch ?? '', bankAccountName: e.bankAccountName ?? '',
      bankAccountNumber: canSecrets ? (e.bankAccountNumber ?? '') : '',
      routingBranchCode: e.routingBranchCode ?? '',
      pfEnabled: !!e.pfEnabled,
      defaultSalary: e.defaultSalary ? String(e.defaultSalary) : '',
      defaultCashAmount: e.defaultCashAmount ? String(e.defaultCashAmount) : '',
      defaultIncomeTax: e.defaultIncomeTax ? String(e.defaultIncomeTax) : '',
      projectLocation: e.projectLocation ?? '',
      employmentType: e.employmentType, status: e.status, joiningDate: e.joiningDate,
      probationEndDate: e.probationEndDate ?? '', confirmationDate: e.confirmationDate ?? '', workLocation: e.workLocation ?? '',
      businessId: e.businessId ?? '',
      departmentId: e.departmentId ?? '', designationId: e.designationId ?? '', managerId: e.managerId ?? '',
    });
  }, [existing.data, reset, canSecrets]);

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = toPayload(values, mode, dirtyFields as Record<string, unknown>, canSecrets);
      if (mode === 'edit' && Object.keys(payload).length === 0) return existing.data!;
      return (mode === 'create' ? await api.post<EmployeeDetail>('/employees', payload) : await api.patch<EmployeeDetail>(`/employees/${id}`, payload)).data;
    },
    onSuccess: (e) => {
      qc.invalidateQueries({ queryKey: ['employees'] });
      qc.invalidateQueries({ queryKey: ['employee', e.id] });
      qc.invalidateQueries({ queryKey: ['departments'] });
      nav(`/employees/${e.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  if (mode === 'edit' && existing.isLoading) return <Loading />;
  if (mode === 'edit' && existing.isError) return <Alert>{errorMessage(existing.error, 'Employee not found or not accessible.')}</Alert>;

  const err = (k: keyof FormValues) => errors[k]?.message as string | undefined;
  const inp = (k: keyof FormValues, type = 'text', extra: object = {}) => ({ id: k, type, 'aria-invalid': !!errors[k], ...register(k), ...extra });
  const managers = (people.data ?? []).filter((p) => p.id !== id);

  return (
    <form onSubmit={handleSubmit((v) => { setFormError(null); save.mutate(v); })} noValidate>
      <PageHeader title={mode === 'create' ? 'Add employee' : `Edit ${existing.data ? fullName(existing.data) : 'employee'}`} sub={existing.data?.employeeNo}>
        <Link className="btn" to={id ? `/employees/${id}` : '/employees'}>Cancel</Link>
        <button className="btn primary" type="submit" disabled={isSubmitting || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </PageHeader>
      {formError && <div style={{ marginBottom: 16 }}><Alert>{formError}</Alert></div>}
      {Object.keys(errors).length > 0 && <div style={{ marginBottom: 16 }}><Alert>Please fix the highlighted fields.</Alert></div>}

      <fieldset>
        <legend>Personal</legend>
        <div className="form-grid">
          <Field label="First name *" htmlFor="firstName" error={err('firstName')}><input {...inp('firstName')} autoFocus /></Field>
          <Field label="Last name" htmlFor="lastName"><input {...inp('lastName')} /></Field>
          <Field label="Date of birth" htmlFor="dateOfBirth" error={err('dateOfBirth')}><input {...inp('dateOfBirth', 'date')} /></Field>
          <Field label="Gender" htmlFor="gender">
            <select {...inp('gender')}><option value="">—</option>{['male', 'female', 'other'].map((g) => <option key={g} value={g}>{label(g)}</option>)}</select>
          </Field>
          <Field label="Blood group" htmlFor="bloodGroup">
            <select {...inp('bloodGroup')}><option value="">—</option>{BLOOD.map((b) => <option key={b}>{b}</option>)}</select>
          </Field>
          <Field label="Religion" htmlFor="religion" error={err('religion')}>
            <input {...inp('religion')} list="religion-options" placeholder="e.g. Islam, Hinduism" />
            <datalist id="religion-options">
              {RELIGIONS.map((r) => <option key={r} value={r} />)}
            </datalist>
          </Field>
          <Field label="Marital status" htmlFor="maritalStatus" error={err('maritalStatus')}>
            <select
              {...register('maritalStatus', {
                onChange: (ev) => {
                  if (ev.target.value !== 'married') {
                    setValue('spouseName', '', { shouldDirty: true, shouldValidate: true });
                  }
                },
              })}
              id="maritalStatus"
            >
              <option value="">—</option>
              <option value="single">Single</option>
              <option value="married">Married</option>
            </select>
          </Field>
          {maritalStatusVal === 'married' && (
            <Field label="Spouse name (optional)" htmlFor="spouseName" error={err('spouseName')}>
              <input {...inp('spouseName')} placeholder="Enter spouse full name" />
            </Field>
          )}
          <Field label="National ID (NID)" htmlFor="nid" error={err('nid')} hint={mode === 'edit' && !canSecrets ? 'Hidden. You can replace it but not read it.' : 'Stored encrypted. 10, 13 or 17 digits.'}>
            <input {...inp('nid', 'text', { autoComplete: 'off', inputMode: 'numeric' })} />
          </Field>
          <Field label="TIN" htmlFor="tin" error={err('tin')}><input {...inp('tin', 'text', { inputMode: 'numeric' })} /></Field>
        </div>
      </fieldset>

      <fieldset>
        <legend>Contact</legend>
        <div className="form-grid">
          <Field label="Work email" htmlFor="workEmail" error={err('workEmail')}><input {...inp('workEmail', 'email')} /></Field>
          <Field label="Personal email" htmlFor="personalEmail" error={err('personalEmail')}><input {...inp('personalEmail', 'email')} /></Field>
          <Field label="Phone" htmlFor="phone" error={err('phone')}><input {...inp('phone', 'tel')} /></Field>
          <span />
          <Field label="Present address" htmlFor="presentAddress" full><textarea {...inp('presentAddress')} /></Field>
          <Field label="Permanent address" htmlFor="permanentAddress" full><textarea {...inp('permanentAddress')} /></Field>
          <Field label="Emergency contact name" htmlFor="emergencyContactName"><input {...inp('emergencyContactName')} /></Field>
          <Field label="Emergency contact phone" htmlFor="emergencyContactPhone" error={err('emergencyContactPhone')}><input {...inp('emergencyContactPhone', 'tel')} /></Field>
          <Field label="Relationship" htmlFor="emergencyContactRelation"><input {...inp('emergencyContactRelation')} /></Field>
        </div>
      </fieldset>

      <fieldset>
        <legend>Employment</legend>
        <div className="form-grid">
          <Field label="Employment type *" htmlFor="employmentType">
            <select {...inp('employmentType')}>{['permanent', 'probation', 'contractual', 'part_time', 'intern'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</select>
          </Field>
          <Field label="Status" htmlFor="status">
            <select {...inp('status')}>{['active', 'on_notice', 'separated', 'inactive'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</select>
          </Field>
          <Field label="Joining date *" htmlFor="joiningDate" error={err('joiningDate')}>
            <input
              {...register('joiningDate', {
                onChange: (ev) => {
                  const val = ev.target.value as string;
                  const nextEnd = computeProbationEnd(val, 6);
                  if (nextEnd) setValue('probationEndDate', nextEnd, { shouldDirty: true, shouldValidate: true });
                },
              })}
              id="joiningDate"
              type="date"
              aria-invalid={!!errors.joiningDate}
            />
          </Field>
          <Field label="Work location" htmlFor="workLocation"><input {...inp('workLocation')} /></Field>
          <Field
            label="Probation ends"
            htmlFor="probationEndDate"
            error={err('probationEndDate')}
            hint={
              probEndVal && empTypeVal === 'probation' && probEndVal <= new Date().toISOString().slice(0, 10)
                ? '6 months completed — will auto-confirm as Permanent on save.'
                : joiningDate
                  ? 'Auto-set to 6 months after joining date.'
                  : undefined
            }
          >
            <input {...inp('probationEndDate', 'date')} />
          </Field>
          <Field label="Confirmation date" htmlFor="confirmationDate" error={err('confirmationDate')}><input {...inp('confirmationDate', 'date')} /></Field>
          {businesses.data && (
            <Field label="Business" htmlFor="businessId" hint={mode === 'create' ? 'Sets the employee ID prefix, e.g. SPL-001.' : 'The employee ID does not change if the business changes.'}>
              <select {...register('businessId')} id="businessId"><option value="">—</option>{businesses.data.filter((b) => b.isActive).map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}</select>
            </Field>
          )}
          <Field label="Department" htmlFor="departmentId">
            <select {...register('departmentId', { onChange: () => setValue('designationId', '', { shouldDirty: true }) })} id="departmentId">
              <option value="">—</option>{departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Designation" htmlFor="designationId" hint="Only designations for the chosen department are listed.">
            <select {...inp('designationId')}><option value="">—</option>{designations.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </Field>
          <Field label="Reports to" htmlFor="managerId">
            <select {...inp('managerId')}><option value="">—</option>{managers.map((m) => <option key={m.id} value={m.id}>{fullName(m)} ({m.employeeNo})</option>)}</select>
          </Field>
        </div>
      </fieldset>

      <fieldset>
        <legend>Bank &amp; Payroll Defaults (BEFTN / Auto-Calc)</legend>
        <div className="form-grid">
          <Field label="Bank" htmlFor="bankName"><input {...inp('bankName')} /></Field>
          <Field label="Branch" htmlFor="bankBranch"><input {...inp('bankBranch')} /></Field>
          <Field label="Account name" htmlFor="bankAccountName"><input {...inp('bankAccountName')} /></Field>
          <Field label="Account number" htmlFor="bankAccountNumber" error={err('bankAccountNumber')} hint="Stored encrypted.">
            <input {...inp('bankAccountNumber', 'text', { autoComplete: 'off' })} />
          </Field>
          <Field label="BEFTN Routing Branch Code (9 digits)" htmlFor="routingBranchCode" error={err('routingBranchCode')}>
            <input {...inp('routingBranchCode', 'text', { maxLength: 9, inputMode: 'numeric', placeholder: 'e.g. 090261234' })} />
          </Field>
          <Field label="Project Location (Payroll Sheet)" htmlFor="projectLocation" hint="e.g. Head Office/Overhead, Mirpur-10 Project">
            <input {...inp('projectLocation')} />
          </Field>
          <Field label="Default Salary (BDT)" htmlFor="defaultSalary">
            <input {...inp('defaultSalary', 'number', { min: 0, step: '0.01' })} />
          </Field>
          <Field label="Default Cash Split (BDT)" htmlFor="defaultCashAmount">
            <input {...inp('defaultCashAmount', 'number', { min: 0, step: '0.01' })} />
          </Field>
          <Field label="Default Income Tax / AIT (BDT)" htmlFor="defaultIncomeTax">
            <input {...inp('defaultIncomeTax', 'number', { min: 0, step: '0.01' })} />
          </Field>
          <div className="field" style={{ justifyContent: 'flex-end' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
              <input type="checkbox" {...register('pfEnabled')} style={{ width: 'auto' }} />
              Provident Fund (PF) Enabled (auto 7% + company match)
            </label>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
