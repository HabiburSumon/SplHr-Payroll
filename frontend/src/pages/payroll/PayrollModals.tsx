import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type {
  Page,
  PayCalcType,
  PayComponent,
  PayComponentCategory,
  PayRun,
  PaymentMethod,
  PayrollImportReport,
  PayrollSettings,
  PayrollSheetType,
  Payslip,
  PayslipItem,
  PercentBase,
  SalaryStructureEmployeeRow,
} from '../../api/types';
import { download } from '../../components/kpi';
import { Alert, Badge, Field, Modal } from '../../components/ui';
import { LetterheadPreview } from '../../export/letterhead/LetterheadPreview';
import { printHtmlWithLetterhead } from '../../export/letterhead/smartPropertiesPad';
import { bdt, formatDate, label, takaInWords, thisMonth } from '../../lib/format';
import { useBusinesses, useDepartments, useEmployeeOptions } from '../../lib/hooks';

export const PAY_STATUS_TONE = {
  draft: undefined,
  under_review: 'amber',
  approved: 'teal',
  paid: 'green',
  locked: 'green',
} as const;

const FLAG_LABELS: Record<string, { text: string; tone?: 'green' | 'amber' | 'red' | 'teal' }> = {
  on_notice: { text: 'On notice', tone: 'amber' },
  probation: { text: 'Probation', tone: 'teal' },
  separated: { text: 'Separated', tone: 'red' },
  final_settlement: { text: 'Final Settlement', tone: 'red' },
};

export function PayFlags({ flags }: { flags?: string[] }) {
  if (!flags?.length) return null;
  return (
    <div className="payroll-flags">
      {flags.map((f) => {
        const meta = FLAG_LABELS[f] ?? { text: label(f) };
        return <Badge key={f} tone={meta.tone}>{meta.text}</Badge>;
      })}
    </div>
  );
}

// ------------------------------------------------------------------ Add/Edit Pay Component

export function ComponentModal({
  initial,
  onClose,
}: {
  initial?: PayComponent | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const isEdit = !!initial;
  const [code, setCode] = useState(initial?.code ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<PayComponentCategory>(initial?.category ?? 'earning');
  const [calcType, setCalcType] = useState<PayCalcType>(initial?.calcType ?? 'fixed');
  const [defaultValue, setDefaultValue] = useState(String(initial?.defaultValue ?? 0));
  const [percentBase, setPercentBase] = useState<PercentBase>(initial?.percentBase ?? 'basic');
  const [isTaxable, setIsTaxable] = useState(initial?.isTaxable ?? true);
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 80));
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [description, setDescription] = useState(initial?.description ?? '');

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        calcType,
        defaultValue: Number(defaultValue || 0),
        percentBase: calcType === 'percentage' ? percentBase : null,
        isTaxable,
        sortOrder: Number(sortOrder || 100),
        isActive,
        description: description.trim() || null,
      };
      if (isEdit) return api.patch(`/payroll/components/${initial!.id}`, payload);
      return api.post('/payroll/components', { ...payload, code: code.trim().toUpperCase(), category });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['payroll', 'components'] });
      onClose();
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    mut.mutate();
  }

  return (
    <Modal
      title={isEdit ? `Edit component — ${initial!.code}` : 'Add pay component'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="pc-form" className="btn primary" disabled={mut.isPending}>
            {mut.isPending ? 'Saving…' : isEdit ? 'Save changes' : 'Create component'}
          </button>
        </>
      }
    >
      <form id="pc-form" className="form-grid" onSubmit={submit}>
        <Field htmlFor="pc-code" label="Code" hint="Uppercase, e.g. MOBILE_ALLOW">
          <input id="pc-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={isEdit} required maxLength={30} pattern="[A-Z0-9_]{2,30}" />
        </Field>
        <Field htmlFor="pc-name" label="Name">
          <input id="pc-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </Field>
        <Field htmlFor="pc-cat" label="Category">
          <select id="pc-cat" value={category} onChange={(e) => setCategory(e.target.value as PayComponentCategory)} disabled={isEdit}>
            <option value="earning">Earning</option>
            <option value="deduction">Deduction</option>
          </select>
        </Field>
        <Field htmlFor="pc-calc" label="Calculation type">
          <select id="pc-calc" value={calcType} onChange={(e) => setCalcType(e.target.value as PayCalcType)}>
            <option value="fixed">Fixed Amount (BDT)</option>
            <option value="percentage">Percentage (%)</option>
          </select>
        </Field>
        <Field htmlFor="pc-val" label={calcType === 'percentage' ? 'Default percentage (%)' : 'Default amount (BDT)'}>
          <input id="pc-val" type="number" step="0.01" min="0" value={defaultValue} onChange={(e) => setDefaultValue(e.target.value)} required />
        </Field>
        {calcType === 'percentage' ? (
          <Field htmlFor="pc-base" label="Percentage of">
            <select id="pc-base" value={percentBase} onChange={(e) => setPercentBase(e.target.value as PercentBase)}>
              <option value="basic">Basic Salary</option>
              <option value="gross">Gross Salary</option>
            </select>
          </Field>
        ) : (
          <Field htmlFor="pc-sort" label="Display order">
            <input id="pc-sort" type="number" min="0" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
          </Field>
        )}
        <div className="field full" style={{ flexDirection: 'row', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={isTaxable} onChange={(e) => setIsTaxable(e.target.checked)} style={{ width: 'auto' }} />
            Taxable component
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} style={{ width: 'auto' }} />
            Active
          </label>
        </div>
        <Field htmlFor="pc-desc" label="Description" full>
          <textarea id="pc-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} />
        </Field>
        {mut.isError && <div className="full"><Alert>{errorMessage(mut.error)}</Alert></div>}
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Assign / Bulk Assign Salary Modal

interface EditableLine {
  componentId: string;
  code: string;
  name: string;
  category: PayComponentCategory;
  calcType: PayCalcType;
  rateOrAmount: number;
  percentBase: PercentBase | null;
  isTaxable: boolean;
}

export function AssignSalaryModal({
  mode,
  targetRow,
  onClose,
}: {
  mode: 'single' | 'bulk';
  targetRow?: SalaryStructureEmployeeRow | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const compsQ = useQuery({
    queryKey: ['payroll', 'components'],
    queryFn: async () => (await api.get<PayComponent[]>('/payroll/components', { params: { activeOnly: 'true' } })).data,
  });
  const deptsQ = useDepartments();
  const empsQ = useEmployeeOptions(mode === 'single' && !targetRow);

  const [employeeId, setEmployeeId] = useState(targetRow?.employee.id ?? '');
  const [departmentId, setDepartmentId] = useState('');
  const [grossSalary, setGrossSalary] = useState(String(targetRow?.structure?.grossSalary ?? 50000));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(targetRow?.structure?.paymentMethod ?? 'bank_transfer');
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(targetRow?.structure?.notes ?? '');
  const [lines, setLines] = useState<EditableLine[]>([]);

  useEffect(() => {
    if (!compsQ.data) return;
    if (targetRow?.structure?.items?.length) {
      setLines(
        targetRow.structure.items.map((it) => ({
          componentId: it.componentId,
          code: it.code,
          name: it.name,
          category: it.category,
          calcType: it.calcType,
          rateOrAmount: it.rateOrAmount,
          percentBase: it.percentBase,
          isTaxable: it.isTaxable,
        })),
      );
      return;
    }
    const defaults = compsQ.data.filter((c) => ['BASIC', 'HRA', 'MED', 'CONV', 'PF', 'TAX'].includes(c.code));
    setLines(
      defaults.map((c) => ({
        componentId: c.id,
        code: c.code,
        name: c.name,
        category: c.category,
        calcType: c.calcType,
        rateOrAmount: c.defaultValue,
        percentBase: c.percentBase,
        isTaxable: c.isTaxable,
      })),
    );
  }, [compsQ.data, targetRow]);

  const preview = useMemo(() => {
    const g = Math.max(0, Number(grossSalary || 0));
    const basicRow = lines.find((l) => l.code === 'BASIC');
    const basic = basicRow
      ? basicRow.calcType === 'percentage'
        ? (g * basicRow.rateOrAmount) / 100
        : basicRow.rateOrAmount
      : g * 0.5;
    const computed = lines.map((l) => {
      if (l.code === 'BASIC') return { ...l, amount: basic };
      if (l.calcType === 'percentage') {
        return { ...l, amount: ((l.percentBase === 'gross' ? g : basic) * l.rateOrAmount) / 100 };
      }
      return { ...l, amount: l.rateOrAmount };
    });
    const earn = computed.filter((x) => x.category === 'earning').reduce((s, x) => s + x.amount, 0);
    const ded = computed.filter((x) => x.category === 'deduction').reduce((s, x) => s + x.amount, 0);
    return { computed, basic, earn, ded, net: earn - ded };
  }, [grossSalary, lines]);

  const addMissingComponent = (compId: string) => {
    const comp = compsQ.data?.find((c) => c.id === compId);
    if (!comp || lines.some((l) => l.componentId === comp.id)) return;
    setLines((prev) => [
      ...prev,
      {
        componentId: comp.id,
        code: comp.code,
        name: comp.name,
        category: comp.category,
        calcType: comp.calcType,
        rateOrAmount: comp.defaultValue,
        percentBase: comp.percentBase,
        isTaxable: comp.isTaxable,
      },
    ]);
  };

  const mut = useMutation({
    mutationFn: async () => {
      const payload = {
        grossSalary: Number(grossSalary || 0),
        paymentMethod,
        effectiveFrom,
        notes: notes.trim() || null,
        items: lines.map((l) => ({
          componentId: l.componentId,
          calcType: l.calcType,
          rateOrAmount: Number(l.rateOrAmount || 0),
          percentBase: l.calcType === 'percentage' ? l.percentBase ?? 'basic' : null,
          isTaxable: l.isTaxable,
        })),
      };
      if (mode === 'bulk') {
        return api.post('/payroll/structures/bulk', {
          ...payload,
          departmentId: departmentId || undefined,
        });
      }
      return api.post('/payroll/structures', { ...payload, employeeId });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });

  const unusedComps = (compsQ.data ?? []).filter((c) => !lines.some((l) => l.componentId === c.id));

  return (
    <Modal
      title={
        mode === 'bulk'
          ? 'Bulk assign salary structure'
          : targetRow
            ? `Assign salary — ${targetRow.employee.name} (${targetRow.employee.employeeNo})`
            : 'Assign salary structure'
      }
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn primary"
            disabled={mut.isPending || (mode === 'single' && !employeeId) || lines.length === 0}
            onClick={() => mut.mutate()}
          >
            {mut.isPending ? 'Saving…' : mode === 'bulk' ? 'Assign to matching employees' : 'Save salary structure'}
          </button>
        </>
      }
    >
      <div className="form-grid" style={{ marginBottom: 16 }}>
        {mode === 'single' ? (
          targetRow ? (
            <Field htmlFor="ss-emp" label="Employee">
              <input id="ss-emp" value={`${targetRow.employee.employeeNo} — ${targetRow.employee.name}`} disabled />
            </Field>
          ) : (
            <Field htmlFor="ss-emp" label="Employee">
              <select id="ss-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                <option value="">Select employee…</option>
                {empsQ.data?.map((e) => (
                  <option key={e.id} value={e.id}>{e.employeeNo} — {e.firstName} {e.lastName ?? ''}</option>
                ))}
              </select>
            </Field>
          )
        ) : (
          <Field htmlFor="ss-dept" label="Department (optional)" hint="Leave blank to apply to all active employees">
            <select id="ss-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
              <option value="">All departments</option>
              {deptsQ.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
        )}

        <Field htmlFor="ss-gross" label="Target Gross Salary (BDT)">
          <input id="ss-gross" type="number" min="0" step="100" value={grossSalary} onChange={(e) => setGrossSalary(e.target.value)} />
        </Field>
        <Field htmlFor="ss-method" label="Payment method">
          <select id="ss-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="cash">Cash</option>
            <option value="cheque">Cheque</option>
            <option value="mobile_banking">Mobile Banking</option>
          </select>
        </Field>
        <Field htmlFor="ss-eff" label="Effective date">
          <input id="ss-eff" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
        </Field>
      </div>

      <div className="table-wrap" style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
        <table>
          <thead>
            <tr>
              <th>Component</th>
              <th>Type</th>
              <th>Calculation</th>
              <th>Rate / Amount</th>
              <th className="right">Computed (BDT)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, idx) => {
              const compAmt = preview.computed[idx]?.amount ?? 0;
              return (
                <tr key={l.componentId}>
                  <td><strong>{l.name}</strong> <span className="muted small mono">{l.code}</span></td>
                  <td><Badge tone={l.category === 'earning' ? 'green' : 'red'}>{label(l.category)}</Badge></td>
                  <td>
                    <select
                      aria-label={`${l.name} calculation`}
                      value={l.calcType === 'percentage' ? `pct_${l.percentBase ?? 'basic'}` : 'fixed'}
                      onChange={(e) => {
                        const v = e.target.value;
                        setLines((prev) =>
                          prev.map((row, ri) =>
                            ri === idx
                              ? v === 'fixed'
                                ? { ...row, calcType: 'fixed', percentBase: null }
                                : { ...row, calcType: 'percentage', percentBase: v === 'pct_gross' ? 'gross' : 'basic' }
                              : row,
                          ),
                        );
                      }}
                      style={{ minWidth: 120 }}
                    >
                      <option value="fixed">Fixed</option>
                      <option value="pct_basic">% of Basic</option>
                      <option value="pct_gross">% of Gross</option>
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`${l.name} value`}
                      value={l.rateOrAmount}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, ri) => (ri === idx ? { ...row, rateOrAmount: Number(e.target.value || 0) } : row)),
                        )
                      }
                      style={{ width: 110 }}
                    />
                  </td>
                  <td className="right mono"><strong>{bdt(compAmt)}</strong></td>
                  <td>
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => setLines((prev) => prev.filter((_, ri) => ri !== idx))}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {unusedComps.length > 0 && (
        <div className="actions" style={{ marginTop: 10 }}>
          <select aria-label="Add component" defaultValue="" onChange={(e) => { if (e.target.value) { addMissingComponent(e.target.value); e.target.value = ''; } }} style={{ width: 'auto' }}>
            <option value="">+ Add another component…</option>
            {unusedComps.map((c) => <option key={c.id} value={c.id}>{c.name} ({label(c.category)})</option>)}
          </select>
        </div>
      )}

      <div className="card card-pad" style={{ marginTop: 14, background: 'var(--surface-2)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div><span className="muted small">Basic:</span> <strong className="mono">{bdt(preview.basic)}</strong></div>
        <div><span className="muted small">Gross Earnings:</span> <strong className="mono">{bdt(preview.earn)}</strong></div>
        <div><span className="muted small">Deductions:</span> <strong className="mono" style={{ color: 'var(--danger)' }}>{bdt(preview.ded)}</strong></div>
        <div><span className="muted small">Net Pay:</span> <strong className="mono" style={{ color: 'var(--success)' }}>{bdt(preview.net)}</strong></div>
      </div>

      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="ss-notes">Notes</label>
        <input id="ss-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional revision or effective note" />
      </div>
      {mut.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(mut.error)}</Alert></div>}
    </Modal>
  );
}

// ------------------------------------------------------------------ Run Payroll Modal

export const SHEET_TYPE_META: Record<PayrollSheetType, { title: string; badge: string; tone: 'teal' | 'green' | 'amber'; description: string }> = {
  beftn: {
    title: 'BEFTN Salary Sheet',
    badge: 'BEFTN',
    tone: 'teal',
    description: 'Includes only eligible employees with a positive bank transfer amount (Bank Transfer / BEFTN).',
  },
  project_wise: {
    title: 'Project Wise Salary Sheet',
    badge: 'Project Wise',
    tone: 'green',
    description: 'Includes all eligible employees across projects/departments with full bank and cash splits.',
  },
  cash: {
    title: 'Cash Salary Sheet',
    badge: 'Cash',
    tone: 'amber',
    description: 'Select only the employees who receive part (or all) of their salary in Cash. The remaining balance stays in BEFTN Bank automatically.',
  },
};

export function runSheetType(run: Pick<PayRun, 'runNo'>): PayrollSheetType {
  if (run.runNo.startsWith('PR-BEFTN-')) return 'beftn';
  if (run.runNo.startsWith('PR-CASH-')) return 'cash';
  return 'project_wise';
}

export function RunPayrollModal({
  defaultSheetType = 'project_wise',
  onCreated,
  onClose,
}: {
  defaultSheetType?: PayrollSheetType;
  onCreated: (run: PayRun, sheetType: PayrollSheetType) => void;
  onClose: () => void;
}) {
  const businesses = useBusinesses();
  const departments = useDepartments();

  const [sheetType, setSheetType] = useState<PayrollSheetType>(defaultSheetType);
  const [month, setMonth] = useState(thisMonth());
  const [businessId, setBusinessId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [workingDays, setWorkingDays] = useState('22');
  const [monthDivisor, setMonthDivisor] = useState('30');
  const [includeOnNotice, setIncludeOnNotice] = useState(true);
  const [includeSeparatedSettlement, setIncludeSeparatedSettlement] = useState(true);
  const [includeConveyance, setIncludeConveyance] = useState(true);
  const [conveyanceTaxable, setConveyanceTaxable] = useState(false);
  const [notes, setNotes] = useState('');

  // Per-employee Bank + Cash split state (used for Cash Salary Sheet)
  const [splitSearch, setSplitSearch] = useState('');
  const [saveCashDefaults, setSaveCashDefaults] = useState(true);
  const [splitEnabled, setSplitEnabled] = useState<Record<string, boolean>>({});
  const [splitCash, setSplitCash] = useState<Record<string, string>>({});
  const [splitInitDone, setSplitInitDone] = useState(false);

  const structsQ = useQuery({
    queryKey: ['payroll', 'structures', 'cash-picker', { businessId, departmentId }],
    enabled: sheetType === 'cash',
    queryFn: async () => {
      const all: SalaryStructureEmployeeRow[] = [];
      let page = 1;
      let totalPages = 1;
      while (page <= totalPages && page <= 10) {
        const res = (
          await api.get<Page<SalaryStructureEmployeeRow>>('/payroll/structures', {
            params: {
              page,
              limit: 100,
              businessId: businessId || undefined,
              departmentId: departmentId || undefined,
            },
          })
        ).data;
        all.push(...res.data);
        totalPages = res.meta.totalPages || 1;
        page += 1;
      }
      return { data: all, meta: { page: 1, limit: all.length, total: all.length, totalPages: 1 } };
    },
  });

  const eligibleRows = useMemo(() => {
    const rows = structsQ.data?.data ?? [];
    return rows.filter((r) => {
      if (r.employee.status === 'inactive') return false;
      const sal = Number(r.employee.defaultSalary ?? 0);
      return sal > 0 || !!r.structure;
    });
  }, [structsQ.data]);

  // Pre-select employees who already have a saved defaultCashAmount > 0
  useEffect(() => {
    if (sheetType !== 'cash' || splitInitDone || !structsQ.data) return;
    const initEnabled: Record<string, boolean> = {};
    const initCash: Record<string, string> = {};
    for (const r of eligibleRows) {
      const defCash = Number(r.employee.defaultCashAmount ?? 0);
      if (defCash > 0) {
        initEnabled[r.employee.id] = true;
        initCash[r.employee.id] = String(defCash);
      }
    }
    setSplitEnabled(initEnabled);
    setSplitCash(initCash);
    setSplitInitDone(true);
  }, [sheetType, splitInitDone, structsQ.data, eligibleRows]);

  const estNetOf = (r: SalaryStructureEmployeeRow) => {
    if (r.structure && r.structure.netSalary > 0) return Number(r.structure.netSalary);
    const sal = Number(r.employee.defaultSalary ?? 0);
    if (sal <= 0) return 0;
    const pf = r.employee.pfEnabled ? sal * 0.07 : 0;
    const tax = Number(r.employee.defaultIncomeTax ?? 0);
    return Math.max(0, Math.round(sal - pf - tax));
  };

  const filteredSplitRows = useMemo(() => {
    const tokens = splitSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return eligibleRows;
    return eligibleRows.filter((r) => {
      const empNo = r.employee.employeeNo ?? '';
      const compactNo = empNo.replace(/[-\s_]/g, '');
      const hay = `${empNo} ${compactNo} ${r.employee.name ?? ''} ${r.employee.email ?? ''} ${r.employee.department?.name ?? ''} ${r.employee.designation?.name ?? ''}`.toLowerCase();
      return tokens.every((t) => hay.includes(t) || hay.includes(t.replace(/[-\s_]/g, '')));
    });
  }, [eligibleRows, splitSearch]);

  const selectedSplits = useMemo(() => {
    return eligibleRows
      .filter((r) => splitEnabled[r.employee.id])
      .map((r) => {
        const net = estNetOf(r);
        const cash = Math.max(0, Number(splitCash[r.employee.id] || 0));
        return { row: r, net, cash, bank: Math.max(0, net - cash), over: net > 0 && cash > net };
      });
  }, [eligibleRows, splitEnabled, splitCash]);

  const selectedCashValid = selectedSplits.filter((s) => s.cash > 0 && !s.over);
  const totalSelectedCash = selectedSplits.reduce((a, s) => a + s.cash, 0);
  const totalSelectedBank = selectedSplits.reduce((a, s) => a + s.bank, 0);
  const hasOverSplit = selectedSplits.some((s) => s.over);

  const mut = useMutation({
    mutationFn: async () =>
      (
        await api.post<PayRun>('/payroll/pay-runs', {
          month,
          sheetType,
          cashSplits:
            sheetType === 'cash'
              ? selectedCashValid.map((s) => ({ employeeId: s.row.employee.id, cashAmount: s.cash }))
              : undefined,
          saveCashDefaults: sheetType === 'cash' ? saveCashDefaults : undefined,
          businessId: businessId || undefined,
          departmentId: departmentId || undefined,
          paymentDate: paymentDate || undefined,
          workingDays: Number(workingDays || 22),
          monthDivisor: Number(monthDivisor || 30),
          includeOnNotice,
          includeSeparatedSettlement,
          includeConveyance,
          conveyanceTaxable,
          notes: notes.trim() || undefined,
        })
      ).data,
    onSuccess: (run) => onCreated(run, sheetType),
  });

  const meta = SHEET_TYPE_META[sheetType];
  const cashSubmitBlocked = sheetType === 'cash' && (selectedCashValid.length === 0 || hasOverSplit);

  return (
    <Modal
      title={`Create Monthly ${meta.title}`}
      wide={sheetType === 'cash'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={mut.isPending || cashSubmitBlocked} onClick={() => mut.mutate()}>
            {mut.isPending ? 'Generating sheet…' : `Create ${meta.badge} Sheet`}
          </button>
        </>
      }
    >
      <div className="actions" role="tablist" aria-label="Salary sheet type" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        {(['beftn', 'project_wise', 'cash'] as PayrollSheetType[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={sheetType === t}
            className={`btn sm${sheetType === t ? ' primary' : ''}`}
            onClick={() => setSheetType(t)}
          >
            {SHEET_TYPE_META[t].title}
          </button>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        {meta.description} Inactive employees are excluded automatically.
      </p>
      <div className="form-grid">
        <Field htmlFor="pr-month" label="Payroll month">
          <input id="pr-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />
        </Field>
        <Field htmlFor="pr-wdays" label="Working days">
          <input id="pr-wdays" type="number" min="1" max="31" value={workingDays} onChange={(e) => setWorkingDays(e.target.value)} />
        </Field>
        <Field htmlFor="pr-div" label="Salary divisor (days)" hint="Default 30 days">
          <input id="pr-div" type="number" min="1" max="31" value={monthDivisor} onChange={(e) => setMonthDivisor(e.target.value)} />
        </Field>
        <Field htmlFor="pr-biz" label="Business">
          <select id="pr-biz" value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
            <option value="">All businesses</option>
            {businesses.data?.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.code})</option>)}
          </select>
        </Field>
        <Field htmlFor="pr-dept" label="Department">
          <select id="pr-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">All departments</option>
            {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field htmlFor="pr-pdate" label="Planned payment date">
          <input id="pr-pdate" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
        </Field>

        {sheetType === 'cash' && (
          <div className="field full" style={{ gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <label style={{ margin: 0 }}>Select Employees with Cash + Bank Split</label>
              <input
                type="search"
                value={splitSearch}
                onChange={(e) => setSplitSearch(e.target.value)}
                placeholder="Search ID, name, dept, designation…"
                style={{ maxWidth: 260 }}
              />
            </div>
            {structsQ.isError && <Alert>{errorMessage(structsQ.error)}</Alert>}
            <div className="card table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 38 }}></th>
                    <th>Employee</th>
                    <th className="right">Est. Net Pay</th>
                    <th className="right">Cash Amount (BDT)</th>
                    <th className="right">Bank (BEFTN)</th>
                  </tr>
                </thead>
                <tbody>
                  {structsQ.isLoading ? (
                    <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 14 }}>Loading employees…</td></tr>
                  ) : filteredSplitRows.length === 0 ? (
                    <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 14 }}>No eligible employees found.</td></tr>
                  ) : (
                    filteredSplitRows.map((r) => {
                      const id = r.employee.id;
                      const checked = !!splitEnabled[id];
                      const net = estNetOf(r);
                      const cashVal = checked ? Number(splitCash[id] || 0) : 0;
                      const bankVal = Math.max(0, net - cashVal);
                      const over = checked && net > 0 && cashVal > net;
                      return (
                        <tr key={id} style={checked ? { background: 'var(--surface-2)' } : undefined}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${r.employee.name} for cash split`}
                              checked={checked}
                              onChange={(e) => {
                                const on = e.target.checked;
                                setSplitEnabled((p) => ({ ...p, [id]: on }));
                                if (on && !splitCash[id]) {
                                  const defCash = Number(r.employee.defaultCashAmount ?? 0);
                                  setSplitCash((p) => ({ ...p, [id]: defCash > 0 ? String(defCash) : '' }));
                                }
                              }}
                              style={{ width: 'auto' }}
                            />
                          </td>
                          <td>
                            <strong>{r.employee.name}</strong> <span className="mono muted small">({r.employee.employeeNo})</span>
                            <div className="muted small">{r.employee.department?.name ?? '—'} · {r.employee.designation?.name ?? '—'}</div>
                          </td>
                          <td className="right mono">{bdt(net)}</td>
                          <td className="right">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              disabled={!checked}
                              aria-label={`Cash amount for ${r.employee.name}`}
                              placeholder="0"
                              value={checked ? (splitCash[id] ?? '') : ''}
                              onChange={(e) => setSplitCash((p) => ({ ...p, [id]: e.target.value }))}
                              style={{ width: 120, textAlign: 'right', borderColor: over ? 'var(--danger)' : undefined }}
                            />
                            {over && <div className="small" style={{ color: 'var(--danger)' }}>Exceeds Net Pay</div>}
                          </td>
                          <td className="right mono" style={{ color: checked ? 'var(--accent)' : 'var(--muted)' }}>
                            {checked ? bdt(bankVal) : bdt(net)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500, margin: 0 }}>
                <input type="checkbox" checked={saveCashDefaults} onChange={(e) => setSaveCashDefaults(e.target.checked)} style={{ width: 'auto' }} />
                Save these Cash amounts to employee profiles for future months
              </label>
              <span className="small mono">
                Selected: <strong>{selectedCashValid.length}</strong> · Cash: <strong>{bdt(totalSelectedCash)}</strong> · Bank: <strong>{bdt(totalSelectedBank)}</strong>
              </span>
            </div>
          </div>
        )}

        <div className="field full" style={{ gap: 8 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={includeOnNotice} onChange={(e) => setIncludeOnNotice(e.target.checked)} style={{ width: 'auto' }} />
            Include &ldquo;On notice&rdquo; employees (flagged for Final Settlement)
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={includeSeparatedSettlement} onChange={(e) => setIncludeSeparatedSettlement(e.target.checked)} style={{ width: 'auto' }} />
            Include &ldquo;Separated&rdquo; employees exiting this month (Final Settlement)
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={includeConveyance} onChange={(e) => setIncludeConveyance(e.target.checked)} style={{ width: 'auto' }} />
            Include Movement &amp; Conveyance reimbursements
          </label>
          {includeConveyance && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500, marginLeft: 24 }}>
              <input type="checkbox" checked={conveyanceTaxable} onChange={(e) => setConveyanceTaxable(e.target.checked)} style={{ width: 'auto' }} />
              Mark conveyance reimbursement as taxable
            </label>
          )}
        </div>
        <Field htmlFor="pr-notes" label="Notes" full>
          <textarea id="pr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Optional batch notes" />
        </Field>
      </div>
      {mut.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(mut.error)}</Alert></div>}
    </Modal>
  );
}

// ------------------------------------------------------------------ Inline Payslip Adjustment Modal

export function AdjustPayslipModal({
  slip,
  onClose,
}: {
  slip: Payslip;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [items, setItems] = useState<PayslipItem[]>(() =>
    slip.items.map((it) => ({
      componentId: it.componentId ?? null,
      code: it.code,
      name: it.name,
      category: it.category,
      amount: Number(it.amount),
      isTaxable: it.isTaxable,
      note: it.note ?? null,
    })),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(slip.paymentMethod);
  const [isFinalSettlement, setIsFinalSettlement] = useState(slip.isFinalSettlement);
  const [notes, setNotes] = useState(slip.notes ?? '');

  const gross = items.filter((i) => i.category === 'earning').reduce((s, i) => s + Number(i.amount || 0), 0);
  const ded = items.filter((i) => i.category === 'deduction').reduce((s, i) => s + Number(i.amount || 0), 0);

  const mut = useMutation({
    mutationFn: async () =>
      api.patch(`/payroll/payslips/${slip.id}/adjustments`, {
        paymentMethod,
        isFinalSettlement,
        notes: notes.trim() || null,
        items: items.map((i) => ({
          componentId: i.componentId || null,
          code: i.code || 'OTHER',
          name: i.name || 'Adjustment',
          category: i.category,
          amount: Number(i.amount || 0),
          isTaxable: i.isTaxable,
          note: i.note || null,
        })),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });

  return (
    <Modal
      title={`Adjust payslip — ${slip.snapshot.name} (${slip.snapshot.employeeNo})`}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={mut.isPending} onClick={() => mut.mutate()}>
            {mut.isPending ? 'Saving…' : 'Save adjustments'}
          </button>
        </>
      }
    >
      <div className="form-grid" style={{ marginBottom: 14 }}>
        <Field htmlFor="adj-method" label="Payment method">
          <select id="adj-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="cash">Cash</option>
            <option value="cheque">Cheque</option>
            <option value="mobile_banking">Mobile Banking</option>
          </select>
        </Field>
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
            <input type="checkbox" checked={isFinalSettlement} onChange={(e) => setIsFinalSettlement(e.target.checked)} style={{ width: 'auto' }} />
            Flag as Final Settlement
          </label>
        </div>
      </div>

      <div className="table-wrap" style={{ border: '1px solid var(--border)', borderRadius: 8 }}>
        <table>
          <thead>
            <tr>
              <th>Line Item</th>
              <th>Type</th>
              <th>Amount (BDT)</th>
              <th>Note</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={idx}>
                <td>
                  <input
                    value={it.name}
                    onChange={(e) => setItems((p) => p.map((r, ri) => (ri === idx ? { ...r, name: e.target.value } : r)))}
                  />
                </td>
                <td>
                  <select
                    value={it.category}
                    onChange={(e) => setItems((p) => p.map((r, ri) => (ri === idx ? { ...r, category: e.target.value as PayComponentCategory } : r)))}
                    style={{ width: 120 }}
                  >
                    <option value="earning">Earning</option>
                    <option value="deduction">Deduction</option>
                  </select>
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={it.amount}
                    onChange={(e) => setItems((p) => p.map((r, ri) => (ri === idx ? { ...r, amount: Number(e.target.value || 0) } : r)))}
                    style={{ width: 120 }}
                  />
                </td>
                <td>
                  <input
                    value={it.note ?? ''}
                    placeholder="Reason / note"
                    onChange={(e) => setItems((p) => p.map((r, ri) => (ri === idx ? { ...r, note: e.target.value } : r)))}
                  />
                </td>
                <td>
                  <button type="button" className="btn ghost sm" onClick={() => setItems((p) => p.filter((_, ri) => ri !== idx))}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="actions" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="btn sm"
          onClick={() => setItems((p) => [...p, { componentId: null, code: 'BONUS', name: 'Bonus / Adjustment', category: 'earning', amount: 0, isTaxable: true }])}
        >
          + Add Earning
        </button>
        <button
          type="button"
          className="btn sm"
          onClick={() => setItems((p) => [...p, { componentId: null, code: 'OTHER_DED', name: 'Adjustment Deduction', category: 'deduction', amount: 0, isTaxable: false }])}
        >
          + Add Deduction
        </button>
      </div>

      <div className="card card-pad" style={{ marginTop: 14, background: 'var(--surface-2)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>Gross: <strong className="mono">{bdt(gross)}</strong></div>
        <div>Deductions: <strong className="mono" style={{ color: 'var(--danger)' }}>{bdt(ded)}</strong></div>
        <div>Net Payable: <strong className="mono" style={{ color: 'var(--success)' }}>{bdt(gross - ded)}</strong></div>
      </div>

      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="adj-notes">Payslip remarks</label>
        <textarea id="adj-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {mut.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(mut.error)}</Alert></div>}
    </Modal>
  );
}

// ------------------------------------------------------------------ Import Adjustments CSV Modal

export function ImportAdjustmentsModal({
  payRunId,
  runNo,
  onClose,
}: {
  payRunId: string;
  runNo: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<PayrollImportReport | null>(null);

  const run = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const form = new FormData();
      form.append('file', file!);
      return (await api.post<PayrollImportReport>(`/payroll/pay-runs/${payRunId}/import-adjustments`, form, { params: { dryRun } })).data;
    },
    onSuccess: (r) => {
      setReport(r);
      if (!r.dryRun && r.applied > 0) void qc.invalidateQueries({ queryKey: ['payroll'] });
    },
  });

  const downloadTemplate = () => {
    const csv = 'employeeNo,code,name,category,amount,note\r\nEMP-000001,BONUS,Performance Bonus,earning,5000,Q4 bonus\r\nEMP-000001,LOAN,Advance Recovery,deduction,2000,Installment 1/3\r\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adjustments-template-${runNo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const done = report && !report.dryRun && report.applied > 0;

  return (
    <Modal
      title={`Import adjustments — ${runNo}`}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
          {!done && (
            <>
              <button type="button" className="btn" disabled={!file || run.isPending} onClick={() => run.mutate(true)}>Check file</button>
              <button type="button" className="btn primary" disabled={!file || run.isPending || (report !== null && report.errors.length > 0)} onClick={() => run.mutate(false)}>
                {run.isPending ? 'Importing…' : 'Apply adjustments'}
              </button>
            </>
          )}
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        Upload a CSV or Excel (.xlsx) file with columns <code>employeeNo</code>, <code>code</code>, <code>amount</code> (optional: <code>name</code>, <code>category</code>, <code>note</code>).{' '}
        <button type="button" className="btn sm" onClick={downloadTemplate}>Download CSV template</button>
      </p>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.xlsx"
        onChange={(e: ChangeEvent<HTMLInputElement>) => { setFile(e.target.files?.[0] ?? null); setReport(null); run.reset(); }}
      />
      {run.isError && <div style={{ marginTop: 12 }}><Alert>{errorMessage(run.error)}</Alert></div>}
      {report && (
        <div style={{ marginTop: 14 }}>
          {report.errors.length === 0 ? (
            <Alert kind="success">
              {report.dryRun ? `${report.valid} of ${report.total} adjustment row(s) are valid.` : `Applied ${report.applied} adjustment(s) to ${runNo}.`}
            </Alert>
          ) : (
            <>
              <Alert>{report.errors.length} row(s) have errors. Nothing was applied.</Alert>
              <div className="table-wrap" style={{ marginTop: 10, maxHeight: 240, overflow: 'auto' }}>
                <table>
                  <thead><tr><th>Row</th><th>Problem</th></tr></thead>
                  <tbody>
                    {report.errors.map((e) => (
                      <tr key={e.row}><td className="mono">{e.row}</td><td>{e.messages.join('; ')}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ Payslip Viewer Modal (with SPL Letterhead + Plain toggle)

export function PayslipModal({
  slip,
  onClose,
}: {
  slip: Payslip;
  onClose: () => void;
}) {
  const [plain, setPlain] = useState(false);
  const [busy, setBusy] = useState<'pdf' | 'docx' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const downloadFile = async (fmt: 'pdf' | 'docx') => {
    setBusy(fmt);
    setErr(null);
    try {
      await download(
        `/payroll/payslips/${slip.id}/${fmt}`,
        { letterhead: !plain },
        `payslip-${slip.snapshot.employeeNo}-${slip.month}.${fmt}`,
      );
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const handlePrint = () => {
    const html = printRef.current?.innerHTML ?? '';
    printHtmlWithLetterhead({
      title: `Payslip - ${slip.snapshot.employeeNo} - ${slip.monthLabel}`,
      bodyHtml: html,
      letterhead: !plain,
      orientation: 'portrait',
    });
  };

  return (
    <Modal
      title={`Payslip — ${slip.payslipNo}`}
      wide
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.88rem', fontWeight: 500 }}>
            <input type="checkbox" checked={plain} onChange={(e) => setPlain(e.target.checked)} style={{ width: 'auto' }} />
            Plain / No Pad
          </label>
          <div className="actions">
            <button type="button" className="btn" onClick={handlePrint}>Print</button>
            <button type="button" className="btn" disabled={busy !== null} onClick={() => downloadFile('docx')}>
              {busy === 'docx' ? 'Preparing…' : 'Download DOCX'}
            </button>
            <button type="button" className="btn primary" disabled={busy !== null} onClick={() => downloadFile('pdf')}>
              {busy === 'pdf' ? 'Preparing…' : 'Download PDF'}
            </button>
          </div>
        </div>
      }
    >
      {err && <div style={{ marginBottom: 12 }}><Alert>{err}</Alert></div>}
      <LetterheadPreview plain={plain}>
        <div ref={printRef}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f1f5f9', padding: '10px 14px', borderRadius: 6, border: '1px solid #cbd5e1', marginBottom: 14 }}>
            <div>
              <strong style={{ fontSize: '1.05rem', color: '#16386f' }}>
                SALARY PAYSLIP{slip.isFinalSettlement ? ' — FINAL SETTLEMENT' : ''}
              </strong>
              <div className="small muted">Pay Period: {slip.monthLabel} &nbsp;|&nbsp; Ref: {slip.payslipNo} &nbsp;|&nbsp; Run: {slip.payRunNo}</div>
            </div>
            <Badge tone={PAY_STATUS_TONE[slip.payStatus]}>{slip.payStatusLabel}</Badge>
          </div>

          <div className="form-grid" style={{ gap: '8px 18px', background: '#f8fafc', padding: 12, borderRadius: 6, border: '1px solid #e2e8f0', fontSize: '0.88rem' }}>
            <div><span className="muted">Employee ID:</span> <strong className="mono">{slip.snapshot.employeeNo}</strong></div>
            <div><span className="muted">Name:</span> <strong>{slip.snapshot.name}</strong></div>
            <div><span className="muted">Business / Dept:</span> {slip.snapshot.business ?? 'SPL'} / {slip.snapshot.department ?? '—'}</div>
            <div><span className="muted">Designation:</span> {slip.snapshot.designation ?? '—'}</div>
            <div><span className="muted">Employment:</span> {label(slip.snapshot.employmentType)} ({label(slip.snapshot.employeeStatus)})</div>
            <div><span className="muted">Joined:</span> {formatDate(slip.snapshot.joiningDate)}</div>
            <div><span className="muted">Payment Method:</span> <strong>{slip.paymentMethodLabel}</strong></div>
            <div><span className="muted">Payment Date:</span> {slip.paymentDate ? formatDate(slip.paymentDate) : 'Pending'}</div>
            <div><span className="muted">Bank / Branch:</span> {slip.snapshot.bankName ?? '—'}{slip.snapshot.bankBranch ? `, ${slip.snapshot.bankBranch}` : ''}</div>
            <div><span className="muted">Account No.:</span> <span className="mono">{slip.snapshot.bankAccountMasked ?? '—'}</span></div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, padding: '8px 12px', marginTop: 10, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: '0.82rem' }}>
            <span>Working: <strong>{slip.workingDays}</strong></span>
            <span>Present: <strong>{slip.presentDays}</strong></span>
            <span>Unpaid Leave: <strong>{slip.unpaidLeaveDays}</strong></span>
            <span>Absent: <strong>{slip.absentDays}</strong></span>
            <span>Late: <strong>{slip.lateDays}</strong></span>
            <span>OT Hours: <strong>{slip.overtimeHours}</strong></span>
          </div>

          <div className="payslip-cols">
            <table style={{ border: '1px solid #cbd5e1' }}>
              <thead>
                <tr>
                  <th style={{ background: '#0e7447', color: '#fff' }}>Earnings</th>
                  <th className="right" style={{ background: '#0e7447', color: '#fff' }}>Amount (BDT)</th>
                </tr>
              </thead>
              <tbody>
                {slip.earnings.map((e, i) => (
                  <tr key={i}>
                    <td>{e.name}{e.note && <div className="muted small">{e.note}</div>}</td>
                    <td className="right mono">{bdt(e.amount)}</td>
                  </tr>
                ))}
                <tr style={{ background: '#f1f5f9', fontWeight: 700 }}>
                  <td>Gross Earnings</td>
                  <td className="right mono">{bdt(slip.grossEarnings)}</td>
                </tr>
              </tbody>
            </table>

            <table style={{ border: '1px solid #cbd5e1' }}>
              <thead>
                <tr>
                  <th style={{ background: '#b42318', color: '#fff' }}>Deductions</th>
                  <th className="right" style={{ background: '#b42318', color: '#fff' }}>Amount (BDT)</th>
                </tr>
              </thead>
              <tbody>
                {slip.deductions.length === 0 ? (
                  <tr><td colSpan={2} className="muted">No deductions</td></tr>
                ) : (
                  slip.deductions.map((d, i) => (
                    <tr key={i}>
                      <td>{d.name}{d.note && <div className="muted small">{d.note}</div>}</td>
                      <td className="right mono">{bdt(d.amount)}</td>
                    </tr>
                  ))
                )}
                <tr style={{ background: '#f1f5f9', fontWeight: 700 }}>
                  <td>Total Deductions</td>
                  <td className="right mono">{bdt(slip.totalDeductions)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="payslip-net-bar">
            <div>
              <div style={{ fontSize: '0.78rem', opacity: 0.85, letterSpacing: '0.06em' }}>NET PAYABLE</div>
              <div style={{ fontSize: '0.84rem', fontStyle: 'italic', opacity: 0.92 }}>In Words: {slip.amountInWords}</div>
            </div>
            <div className="mono" style={{ fontSize: '1.45rem', fontWeight: 700 }}>{bdt(slip.netPay)}</div>
          </div>

          {slip.notes && <p className="small muted" style={{ marginTop: 10 }}><strong>Remarks:</strong> {slip.notes}</p>}

          <div className="payslip-sigs">
            <div className="payslip-sig-line"><strong>Prepared By</strong><div className="muted small">HR &amp; Payroll Department</div></div>
            <div className="payslip-sig-line"><strong>Checked By</strong><div className="muted small">Accounts &amp; Finance</div></div>
            <div className="payslip-sig-line"><strong>Received By</strong><div className="muted small">{slip.snapshot.name}</div></div>
          </div>
        </div>
      </LetterheadPreview>
    </Modal>
  );
}

// ------------------------------------------------------------------ Live Formula Edit Modal (Salary-first UX)

export function FormulaEditModal({
  slip,
  monthDivisor = 30,
  onClose,
}: {
  slip: Payslip;
  monthDivisor?: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const settingsQ = useQuery({
    queryKey: ['payroll', 'settings'],
    queryFn: async () => (await api.get<PayrollSettings>('/payroll/settings')).data,
  });
  const cfg = settingsQ.data ?? {
    id: 1,
    monthDivisor,
    basicPercent: 60,
    houseRentPercent: 30,
    medicalPercent: 10,
    pfPercent: 7,
    beftnTxCode: '22',
  };
  const divisor = monthDivisor || cfg.monthDivisor || 30;

  const [salary, setSalary] = useState(String(slip.salary || slip.grossEarnings || 0));
  const [payableDays, setPayableDays] = useState(String(slip.payableDays ?? divisor));
  const [splAllowance, setSplAllowance] = useState(String(slip.splAllowance ?? 0));
  const [conveyance, setConveyance] = useState(String(slip.conveyanceAmount ?? 0));
  const [arrear, setArrear] = useState(String(slip.arrearAmount ?? 0));
  const [others, setOthers] = useState(String(slip.othersAmount ?? 0));
  const [pfEnabled, setPfEnabled] = useState(!!slip.pfEnabled);
  const [loanAdvance, setLoanAdvance] = useState(String(slip.loanAdvance ?? 0));
  const [incomeTax, setIncomeTax] = useState(String(slip.incomeTax ?? 0));
  const [administrative, setAdministrative] = useState(String(slip.administrativeDeduction ?? 0));
  const [cashAmount, setCashAmount] = useState(String(slip.cashAmount ?? 0));
  const [mobileBill, setMobileBill] = useState(String(slip.mobileBill ?? 0));
  const [notes, setNotes] = useState(slip.notes ?? '');

  // Live auto-calculation matching Project Wise Salary.xlsx, BEFTN Salary.xlsx, Cash Salary.xlsx
  const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const sal = Math.max(0, Number(salary || 0));
  const pDays = Math.max(0, Math.min(31, Number(payableDays || 0)));
  const daySal = (sal / Math.max(1, divisor)) * pDays;
  const basic = r2(daySal * (Number(cfg.basicPercent) / 100));
  const houseRent = r2(daySal * (Number(cfg.houseRentPercent) / 100));
  const medical = r2(daySal * (Number(cfg.medicalPercent) / 100));
  const grossSalary = r2(basic + houseRent + medical + Number(conveyance || 0) + Number(arrear || 0) + Number(others || 0));
  const pfEmployee = pfEnabled ? r2(sal * (Number(cfg.pfPercent) / 100)) : 0;
  const totalDeduction = r2(pfEmployee + Number(loanAdvance || 0) + Number(incomeTax || 0) + Number(administrative || 0));
  const salaryPayable = r2(grossSalary - totalDeduction);
  const cash = Math.max(0, r2(Number(cashAmount || 0)));
  const bankAmount = r2(salaryPayable - cash);
  const splitValid = Math.abs(r2(cash + bankAmount) - salaryPayable) < 0.01;

  const mut = useMutation({
    mutationFn: async () =>
      api.patch(`/payroll/payslips/${slip.id}/formula`, {
        salary: sal,
        payableDays: pDays,
        splAllowance: Number(splAllowance || 0),
        conveyance: Number(conveyance || 0),
        arrear: Number(arrear || 0),
        others: Number(others || 0),
        pfEnabled,
        loanAdvance: Number(loanAdvance || 0),
        incomeTax: Number(incomeTax || 0),
        administrative: Number(administrative || 0),
        cashAmount: cash,
        mobileBill: Number(mobileBill || 0),
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['payroll'] });
      onClose();
    },
  });

  return (
    <Modal
      title={`Auto-Calculate Salary — ${slip.snapshot.name} (${slip.snapshot.employeeNo})`}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={mut.isPending || !splitValid} onClick={() => mut.mutate()}>
            {mut.isPending ? 'Saving…' : 'Save & Recalculate'}
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Enter <strong>Salary</strong> (and optional overrides). Basic ({cfg.basicPercent}%), House Rent ({cfg.houseRentPercent}%), Medical ({cfg.medicalPercent}%), PF ({cfg.pfPercent}%), Gross, Total Deduction, Net Payable, and Bank Split calculate live using divisor <strong>{divisor} days</strong>.
      </p>

      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', background: '#eef2ff', padding: 14, borderRadius: 10, border: '1px solid #c7d2fe', marginBottom: 14 }}>
        <Field htmlFor="fm-sal" label="Salary (Editable Base)">
          <input id="fm-sal" type="number" min="0" step="100" value={salary} onChange={(e) => setSalary(e.target.value)} autoFocus style={{ fontWeight: 700, borderColor: '#2f4cdd' }} />
        </Field>
        <Field htmlFor="fm-days" label={`Payable Days (/${divisor})`}>
          <input id="fm-days" type="number" min="0" max="31" step="0.5" value={payableDays} onChange={(e) => setPayableDays(e.target.value)} />
        </Field>
        <Field htmlFor="fm-cash" label="Cash Amount (Split)">
          <input id="fm-cash" type="number" min="0" step="100" value={cashAmount} onChange={(e) => setCashAmount(e.target.value)} />
        </Field>
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600 }}>
            <input type="checkbox" checked={pfEnabled} onChange={(e) => setPfEnabled(e.target.checked)} style={{ width: 'auto' }} />
            PF Enabled ({cfg.pfPercent}%)
          </label>
        </div>
      </div>

      <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 14 }}>
        <Field htmlFor="fm-conv" label="Conveyance (BDT)">
          <input id="fm-conv" type="number" min="0" value={conveyance} onChange={(e) => setConveyance(e.target.value)} />
        </Field>
        <Field htmlFor="fm-arr" label="Arrear (BDT)">
          <input id="fm-arr" type="number" min="0" value={arrear} onChange={(e) => setArrear(e.target.value)} />
        </Field>
        <Field htmlFor="fm-oth" label="Others Earning (BDT)">
          <input id="fm-oth" type="number" min="0" value={others} onChange={(e) => setOthers(e.target.value)} />
        </Field>
        <Field htmlFor="fm-spl" label="Spl. Allowance">
          <input id="fm-spl" type="number" min="0" value={splAllowance} onChange={(e) => setSplAllowance(e.target.value)} />
        </Field>
        <Field htmlFor="fm-tax" label="Income Tax / AIT">
          <input id="fm-tax" type="number" min="0" value={incomeTax} onChange={(e) => setIncomeTax(e.target.value)} />
        </Field>
        <Field htmlFor="fm-loan" label="Loan & Advance">
          <input id="fm-loan" type="number" min="0" value={loanAdvance} onChange={(e) => setLoanAdvance(e.target.value)} />
        </Field>
        <Field htmlFor="fm-adm" label="Administrative">
          <input id="fm-adm" type="number" min="0" value={administrative} onChange={(e) => setAdministrative(e.target.value)} />
        </Field>
        <Field htmlFor="fm-mob" label="Mobile Bill (Cash Sheet)">
          <input id="fm-mob" type="number" min="0" value={mobileBill} onChange={(e) => setMobileBill(e.target.value)} />
        </Field>
      </div>

      <div className="card card-pad" style={{ background: 'var(--surface-2)', marginBottom: 12 }}>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <div><div className="muted small">Basic ({cfg.basicPercent}%)</div><strong className="mono">{bdt(basic)}</strong></div>
          <div><div className="muted small">House Rent ({cfg.houseRentPercent}%)</div><strong className="mono">{bdt(houseRent)}</strong></div>
          <div><div className="muted small">Medical ({cfg.medicalPercent}%)</div><strong className="mono">{bdt(medical)}</strong></div>
          <div><div className="muted small">Gross Salary</div><strong className="mono" style={{ color: '#0e7447' }}>{bdt(grossSalary)}</strong></div>
          <div><div className="muted small">PF Employee ({cfg.pfPercent}%)</div><strong className="mono">{bdt(pfEmployee)}</strong></div>
          <div><div className="muted small">PF Match (Company)</div><strong className="mono">{bdt(pfEmployee)}</strong></div>
          <div><div className="muted small">Total Deduction</div><strong className="mono" style={{ color: 'var(--danger)' }}>{bdt(totalDeduction)}</strong></div>
          <div><div className="muted small">Bank Amount (BEFTN)</div><strong className="mono" style={{ color: '#15549a' }}>{bdt(bankAmount)}</strong></div>
        </div>
        <div className="payslip-net-bar" style={{ marginTop: 12 }}>
          <div>
            <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>SALARY PAYABLE (Cash + Bank = {bdt(cash + bankAmount)})</div>
            <div style={{ fontSize: '0.84rem', fontStyle: 'italic' }}>{takaInWords(salaryPayable)}</div>
          </div>
          <div className="mono" style={{ fontSize: '1.35rem', fontWeight: 700 }}>{bdt(salaryPayable)}</div>
        </div>
        {!splitValid && <div style={{ marginTop: 8 }}><Alert>Cash + Bank must equal Salary Payable.</Alert></div>}
      </div>

      <Field htmlFor="fm-notes" label="Remarks" full>
        <input id="fm-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional payroll note" />
      </Field>
      {mut.isError && <div style={{ marginTop: 10 }}><Alert>{errorMessage(mut.error)}</Alert></div>}
    </Modal>
  );
}
