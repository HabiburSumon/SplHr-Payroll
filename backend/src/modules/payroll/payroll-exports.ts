import * as ExcelJS from 'exceljs';
import {
  PdfTableSection,
  SMART_PROPERTIES_PAD,
  buildCsv,
  buildLetterheadPdf,
  buildMultiSectionLetterheadPdf,
} from '../../export/letterhead/smartPropertiesPad';
import { formatMonthTitle, round2, takaInWords } from './payroll.util';

export interface ExportSlipRecord {
  payslipNo: string;
  employeeNo: string;
  name: string;
  email: string;
  designation: string;
  projectName: string;
  joiningDate: string;
  confirmationDate: string | null;
  bankAccountNo: string;
  routingBranchCode: string;
  presentDays: number;
  weekendHolidayDays: number;
  leaveDays: number;
  lateDays: number;
  absentDays: number;
  leaveEnjoyDays: number;
  payableDays: number;
  salary: number;
  splAllowance: number;
  basic: number;
  houseRent: number;
  medical: number;
  conveyance: number;
  arrear: number;
  others: number;
  grossSalary: number;
  pfEmployee: number;
  loanAdvance: number;
  incomeTax: number;
  administrative: number;
  totalDeduction: number;
  salaryPayable: number;
  pfEmployerContribution: number;
  cashAmount: number;
  bankAmount: number;
  mobileBill: number;
  remarks: string;
}

export interface ExportRunMeta {
  runNo: string;
  month: string;
  paymentDate: string | null;
  monthDivisor: number;
  basicPercent?: number;
  houseRentPercent?: number;
  medicalPercent?: number;
  beftnTxCode: string;
}

const ACCT_FMT = '_(* #,##0_);_(* \\(#,##0\\);_(* "-"??_);_(@_)';
const DATE_FMT = 'd-mmm-yy';
const HEADER_ADDRESS_1 = '205/1-A, West Kafrul,';
const HEADER_ADDRESS_2 = 'Begum Rokeya Soroni, Dhaka.';
const COMPANY_SHORT = 'Smart Properties Ltd.';

const KNOWN_PROJECTS: { order: number; tab: string; match: RegExp }[] = [
  { order: 1, tab: 'Head Office', match: /head\s*office|overhead/i },
  { order: 2, tab: 'Magura', match: /magura/i },
  { order: 3, tab: 'Khulna', match: /khulna/i },
  { order: 4, tab: 'Mymensing', match: /mymensing/i },
  { order: 5, tab: 'IUB-Uttara', match: /iub|uttara|uttora/i },
  { order: 6, tab: 'Mirpur-10', match: /mirpur[\s-]*10/i },
  { order: 7, tab: 'Katasur-M-Pur', match: /katasur/i },
  { order: 8, tab: 'Bashundhara-1208', match: /bashundhara|1208/i },
  { order: 9, tab: 'Dhamrai', match: /dhamrai/i },
  { order: 10, tab: 'Cloud Coffee', match: /cloud\s*coffee/i },
  { order: 11, tab: 'Global Office', match: /global\s*office|mirpur[\s-]*11/i },
  { order: 12, tab: 'Hi-Tech Park', match: /hi[\s-]*tech/i },
  { order: 13, tab: 'Dorian', match: /dorian/i },
  { order: 14, tab: 'Land Gulshan', match: /gulshan/i },
  { order: 15, tab: 'Smart Dairy', match: /smart\s*dairy|dairy/i },
  { order: 16, tab: 'Ramgonj', match: /ramgonj/i },
];

const resolveProjectTab = (projectName: string): { order: number; tab: string } => {
  const found = KNOWN_PROJECTS.find((p) => p.match.test(projectName));
  return found ? { order: found.order, tab: found.tab } : { order: 999, tab: projectName || 'Other' };
};

const safeSheetName = (raw: string, used: Set<string>): string => {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '-').trim().slice(0, 31) || 'Project';
  let name = cleaned;
  let i = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = `-${i++}`;
    name = cleaned.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
};

const sumField = (rows: ExportSlipRecord[], fn: (r: ExportSlipRecord) => number) =>
  round2(rows.reduce((s, r) => s + Number(fn(r) || 0), 0));

const parseIsoDate = (iso: string | null | undefined): Date | string => {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
};

const quoteSheetRef = (name: string) =>
  /^[A-Za-z0-9_]+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`;

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF334155' } },
  bottom: { style: 'thin', color: { argb: 'FF334155' } },
  left: { style: 'thin', color: { argb: 'FF334155' } },
  right: { style: 'thin', color: { argb: 'FF334155' } },
};

function styleLetterheadBanner(ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook, title: string, subtitle: string, lastCol: number) {
  const imgId = wb.addImage({
    buffer: SMART_PROPERTIES_PAD.logo.buffer as unknown as ExcelJS.Buffer,
    extension: 'jpeg',
  });
  ws.addImage(imgId, { tl: { col: 0, row: 0 }, ext: { width: 66, height: 66 } });
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 16;

  ws.mergeCells(1, 2, 1, lastCol);
  ws.getCell(1, 2).value = SMART_PROPERTIES_PAD.companyName;
  ws.getCell(1, 2).font = { bold: true, size: 16, color: { argb: 'FF16386F' } };
  ws.getCell(1, 2).alignment = { vertical: 'bottom' };

  ws.mergeCells(2, 2, 2, lastCol);
  ws.getCell(2, 2).value = SMART_PROPERTIES_PAD.tagline;
  ws.getCell(2, 2).font = { italic: true, size: 10, color: { argb: 'FF15549A' } };

  ws.mergeCells(3, 1, 3, lastCol);
  ws.getCell(3, 1).border = { bottom: { style: 'medium', color: { argb: 'FF2D4A7C' } } };

  ws.mergeCells(4, 1, 4, lastCol);
  ws.getCell(4, 1).value = title;
  ws.getCell(4, 1).font = { bold: true, size: 12, color: { argb: 'FF1E293B' } };
  ws.mergeCells(5, 1, 5, lastCol);
  ws.getCell(5, 1).value = subtitle;
  ws.getCell(5, 1).font = { size: 9.5, color: { argb: 'FF64748B' } };
}

function writeCompanyReportTitle(ws: ExcelJS.Worksheet, titleRow4: string, lastCol: number, locationLine?: string) {
  const lines: [number, string, number, boolean][] = [
    [1, COMPANY_SHORT, 18, true],
    [2, HEADER_ADDRESS_1, 18, false],
    [3, HEADER_ADDRESS_2, 18, false],
    [4, titleRow4, 14, true],
  ];
  for (const [r, text, size, bold] of lines) {
    ws.mergeCells(r, 1, r, lastCol);
    const cell = ws.getCell(r, 1);
    cell.value = text;
    cell.font = { bold, size, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(r).height = r === 4 ? 25 : 24;
  }
  if (locationLine) {
    ws.getCell(5, 1).value = `Location: ${locationLine}`;
    ws.getCell(5, 1).font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
    ws.getRow(5).height = 24;
  } else {
    ws.getRow(5).height = 10;
  }
}

const moneyWidth = (rows: ExportSlipRecord[], fn: (r: ExportSlipRecord) => number, emptyWidth = 4): number => {
  let maxAbs = 0;
  let hasAny = false;
  for (const r of rows) {
    const v = Number(fn(r) || 0);
    if (v !== 0) {
      hasAny = true;
      const a = Math.abs(Math.round(v));
      if (a > maxAbs) maxAbs = a;
    }
  }
  if (!hasAny) return emptyWidth;
  const formattedLen = Math.ceil(maxAbs.toLocaleString('en-US').length * 1.28) + 2;
  return Math.min(18, Math.max(10.5, formattedLen));
};

const countWidth = (rows: ExportSlipRecord[], fn: (r: ExportSlipRecord) => number, normalWidth: number, emptyWidth = 4): number =>
  rows.some((r) => Number(fn(r) || 0) !== 0) ? normalWidth : emptyWidth;

function applyAdaptiveWidths(ws: ExcelJS.Worksheet, widths: number[], headerRow = 7, rotateThreshold = 4.5) {
  let rotatedAny = false;
  widths.forEach((w, i) => {
    const col = ws.getColumn(i + 1);
    col.width = w;
    if (w <= rotateThreshold) {
      rotatedAny = true;
      const hCell = ws.getCell(headerRow, i + 1);
      if (hCell.value) {
        hCell.alignment = { horizontal: 'center', vertical: 'bottom', wrapText: false, textRotation: 90 };
      }
    }
  });
  ws.getRow(headerRow).height = rotatedAny ? 70 : 40;
}

function computeProjectColWidths(rows: ExportSlipRecord[]): number[] {
  const hasConfirm = rows.some((r) => !!r.confirmationDate);
  const hasBankAcc = rows.some((r) => !!(r.bankAccountNo || '').trim());
  const hasRemarksText = rows.some((r) => !!(r.remarks || '').trim());
  const hasAnyPayout = rows.some((r) => Number(r.cashAmount || 0) !== 0 || Number(r.bankAmount || 0) !== 0);
  const maxNameLen = rows.reduce((m, r) => Math.max(m, (r.name || '').length), 14);
  const maxDesigLen = rows.reduce((m, r) => Math.max(m, (r.designation || '').length), 14);

  return [
    6.5, // A: Sl. No.
    11, // B: Id No.
    Math.min(32, Math.max(20, Math.ceil(maxNameLen * 1.18) + 2)), // C: Name
    Math.min(30, Math.max(19, Math.ceil(maxDesigLen * 1.18) + 2)), // D: Designation
    13, // E: Joining Date
    hasConfirm ? 13 : 4, // F: Confirmation Date
    hasBankAcc ? 21 : 4, // G: Bank Account No.
    countWidth(rows, (r) => r.presentDays, 8), // H: Present
    countWidth(rows, (r) => r.weekendHolidayDays, 9), // I: Weekend & Holiday
    countWidth(rows, (r) => r.leaveDays, 7.5), // J: Leave
    countWidth(rows, (r) => r.lateDays, 7), // K: Late
    countWidth(rows, (r) => r.absentDays, 7.5), // L: Absent
    countWidth(rows, (r) => r.leaveEnjoyDays, 8.5), // M: Leave Enjoy
    9, // N: Payable days
    moneyWidth(rows, (r) => r.salary), // O: Salary
    moneyWidth(rows, (r) => r.splAllowance), // P: Spl. Allowance
    moneyWidth(rows, (r) => r.basic), // Q: Basic
    moneyWidth(rows, (r) => r.houseRent), // R: House Rent
    moneyWidth(rows, (r) => r.medical), // S: Medical
    moneyWidth(rows, (r) => r.conveyance), // T: Conveyance
    moneyWidth(rows, (r) => r.arrear), // U: Arrear
    moneyWidth(rows, (r) => r.others), // V: Others
    moneyWidth(rows, (r) => r.grossSalary), // W: Gross Salary
    moneyWidth(rows, (r) => r.pfEmployee), // X: PF
    moneyWidth(rows, (r) => r.loanAdvance), // Y: Loan & Advance
    moneyWidth(rows, (r) => r.incomeTax), // Z: Income Tax
    moneyWidth(rows, (r) => r.administrative), // AA: Administrative
    moneyWidth(rows, (r) => r.totalDeduction), // AB: Total Deduction
    moneyWidth(rows, (r) => r.salaryPayable), // AC: Salary Payable
    moneyWidth(rows, (r) => r.pfEmployerContribution), // AD: PF Contribution
    moneyWidth(rows, (r) => r.cashAmount), // AE: Cash
    moneyWidth(rows, (r) => r.bankAmount), // AF: Bank
    hasRemarksText ? 18 : hasAnyPayout ? 13 : 4, // AG: Remarks
  ];
}

function computeSummaryColWidths(rows: ExportSlipRecord[]): number[] {
  const byProj = new Map<string, ExportSlipRecord[]>();
  for (const r of rows) {
    const k = r.projectName || 'Head Office/Overhead';
    byProj.set(k, [...(byProj.get(k) ?? []), r]);
  }
  const maxProjLen = [...byProj.keys()].reduce((m, k) => Math.max(m, k.length), 18);
  const sumAcross = (fn: (r: ExportSlipRecord) => number, emptyWidth = 4) => {
    const totals = [...byProj.values()].map((list) => sumField(list, fn));
    const maxAbs = totals.reduce((m, v) => Math.max(m, Math.abs(Math.round(v))), 0);
    if (maxAbs === 0) return emptyWidth;
    return Math.min(18, Math.max(10.5, Math.ceil(maxAbs.toLocaleString('en-US').length * 1.28) + 2));
  };
  const hasAnyPayout = rows.some((r) => Number(r.cashAmount || 0) !== 0 || Number(r.bankAmount || 0) !== 0);

  return [
    7, // A: SL. No.
    Math.min(36, Math.max(24, Math.ceil(maxProjLen * 1.18) + 2)), // B: Departments & Projects
    6.5, // C: Nos
    sumAcross((r) => r.salary), // D: Salary
    sumAcross((r) => r.splAllowance), // E: Spl. Allowance
    sumAcross((r) => r.basic), // F: Basic
    sumAcross((r) => r.houseRent), // G: House Rent
    sumAcross((r) => r.medical), // H: Medical
    sumAcross((r) => r.conveyance), // I: Conveyance
    sumAcross((r) => r.arrear), // J: Arrear
    sumAcross((r) => r.others), // K: Others
    sumAcross((r) => r.grossSalary), // L: Gross Salary
    sumAcross((r) => r.pfEmployee), // M: PF
    sumAcross((r) => r.loanAdvance), // N: Loan & Advance
    sumAcross((r) => r.incomeTax), // O: Income Tax
    sumAcross((r) => r.administrative), // P: Administrative
    sumAcross((r) => r.totalDeduction), // Q: Total Deduction
    sumAcross((r) => r.salaryPayable), // R: Salary Payable
    sumAcross((r) => r.pfEmployerContribution), // S: PF Contribution
    sumAcross((r) => r.cashAmount), // T: Cash
    sumAcross((r) => r.bankAmount), // U: Bank
    hasAnyPayout ? 13 : 4, // V: Remarks
  ];
}

const COMPACT_PRINT_MARGINS = { left: 0.18, right: 0.18, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 };

function writeSignatureRow(ws: ExcelJS.Worksheet, sigRowIdx: number, mergeEndCol: number) {
  const c1 = 1;
  const c2 = Math.max(2, Math.floor(mergeEndCol * 0.45));
  const c3 = Math.max(c2 + 2, Math.floor(mergeEndCol * 0.85));
  ws.getRow(sigRowIdx).height = 25;
  for (const [col, text] of [
    [c1, 'Prepared by'],
    [c2, 'Checked by'],
    [c3, 'Approved by'],
  ] as const) {
    const endCol = col === c1 ? Math.max(c1, Math.min(c2 - 2, c1 + 3)) : col === c2 ? Math.min(c3 - 2, c2 + 3) : Math.min(mergeEndCol, col + 3);
    if (endCol > col) ws.mergeCells(sigRowIdx, col, sigRowIdx, endCol);
    const cell = ws.getCell(sigRowIdx, col);
    cell.value = text;
    cell.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let k = col; k <= endCol; k++) {
      ws.getCell(sigRowIdx, k).border = { top: { style: 'thin', color: { argb: 'FF334155' } } };
    }
  }
}

function addSignatureFooter(ws: ExcelJS.Worksheet, startRow: number, totalPayable: number, lastCol: number) {
  ws.mergeCells(startRow, 1, startRow, lastCol);
  ws.getCell(startRow, 1).value = `In Words: ${takaInWords(totalPayable)}`;
  ws.getCell(startRow, 1).font = { bold: true, italic: true, size: 10, color: { argb: 'FF1E293B' } };

  const sigRow = startRow + 4;
  const c1 = Math.max(2, Math.floor(lastCol * 0.15));
  const c2 = Math.max(c1 + 2, Math.floor(lastCol * 0.5));
  const c3 = Math.max(c2 + 2, Math.floor(lastCol * 0.85));
  for (const [col, label] of [[c1, 'Prepared by'], [c2, 'Checked by'], [c3, 'Approved by']] as const) {
    const cell = ws.getCell(sigRow, Math.min(col, lastCol));
    cell.value = label;
    cell.font = { bold: true, size: 10 };
    cell.alignment = { horizontal: 'center' };
    cell.border = { top: { style: 'thin', color: { argb: 'FF334155' } } };
  }

  const addrRow = sigRow + 2;
  ws.mergeCells(addrRow, 1, addrRow, lastCol);
  ws.getCell(addrRow, 1).value = `${SMART_PROPERTIES_PAD.footerLine1}  |  ${SMART_PROPERTIES_PAD.footerLine2}`;
  ws.getCell(addrRow, 1).font = { size: 8, color: { argb: 'FF64748B' } };
  ws.getCell(addrRow, 1).alignment = { horizontal: 'center' };
}

// ------------------------------------------------------------------ 1. Project Wise Salary (.xlsx + PDF)

function writeProjectSheet(
  ws: ExcelJS.Worksheet,
  run: ExportRunMeta,
  projectName: string,
  monthTitle: string,
  rows: ExportSlipRecord[],
): number {
  const TOTAL_COLS = 33; // A..AG matching exact Project Wise Salary workbook
  const div = run.monthDivisor || 30;
  const basicRatio = (run.basicPercent ?? 60) / 100;
  const hrRatio = (run.houseRentPercent ?? 30) / 100;
  const medRatio = (run.medicalPercent ?? 10) / 100;

  writeCompanyReportTitle(ws, `Salary for the Month of ${monthTitle}`, TOTAL_COLS, projectName);

  // Two-row merged header (Rows 6-7) matching exact template
  const merges: [number, number, number, number, string][] = [
    [6, 1, 7, 1, 'Sl. No.'],
    [6, 2, 7, 2, 'Id No.'],
    [6, 3, 7, 3, 'Name'],
    [6, 4, 7, 4, 'Designation'],
    [6, 5, 7, 5, 'Joining Date'],
    [6, 6, 7, 6, 'Confirmation Date'],
    [6, 7, 7, 7, 'Bank Account No.'],
    [6, 8, 6, 14, 'Attendance'],
    [6, 15, 6, 16, 'Basic Info'],
    [6, 17, 6, 23, 'Salary and Allowance'],
    [6, 24, 6, 28, 'Deduction'],
    [6, 29, 7, 29, 'Salary Payable'],
    [6, 30, 6, 32, 'Payment'],
    [6, 33, 7, 33, 'Remarks'],
  ];
  for (const [r1, c1, r2, c2, text] of merges) {
    if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
    const cell = ws.getCell(r1, c1);
    cell.value = text;
  }

  const subHeaders: [number, string][] = [
    [8, 'Present'], [9, 'Weekend & Holiday'], [10, 'Leave'], [11, 'Late'], [12, 'Absent'], [13, 'Leave Enjoy'], [14, 'Payable days'],
    [15, 'Salary'], [16, 'Spl. Allowance'],
    [17, 'Basic'], [18, 'House Rent'], [19, 'Medical'], [20, 'Conveyance'], [21, 'Arrear'], [22, 'Others'], [23, 'Gross Salary'],
    [24, 'PF'], [25, 'Loan & Advance'], [26, 'Income Tax'], [27, 'Administrative'], [28, 'Total Deduction'],
    [30, 'PF Contribution'], [31, 'Cash'], [32, 'Bank'],
  ];
  for (const [col, text] of subHeaders) {
    ws.getCell(7, col).value = text;
  }

  for (let r = 6; r <= 7; r++) {
    for (let c = 1; c <= TOTAL_COLS; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { bold: true, size: r === 6 ? 12 : 11, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: r === 6 ? 'FFD9E1F2' : 'FFEDF2F7' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER;
    }
  }
  ws.getRow(6).height = 25;
  ws.getRow(7).height = 40;

  // Data rows starting at Row 8 with exact Excel formulas + cached results
  rows.forEach((rec, idx) => {
    const r = 8 + idx;
    const row = ws.getRow(r);
    row.getCell(1).value = idx + 1;
    row.getCell(2).value = rec.employeeNo;
    row.getCell(3).value = rec.name;
    row.getCell(4).value = rec.designation;
    row.getCell(5).value = parseIsoDate(rec.joiningDate);
    row.getCell(6).value = parseIsoDate(rec.confirmationDate);
    row.getCell(7).value = rec.bankAccountNo || '';
    row.getCell(8).value = rec.presentDays || null;
    row.getCell(9).value = rec.weekendHolidayDays || null;
    row.getCell(10).value = rec.leaveDays || null;
    row.getCell(11).value = rec.lateDays || null;
    row.getCell(12).value = rec.absentDays || null;
    row.getCell(13).value = rec.leaveEnjoyDays || null;
    row.getCell(14).value = rec.payableDays;
    row.getCell(15).value = rec.salary;
    row.getCell(16).value = rec.splAllowance || null;
    row.getCell(17).value = { formula: `O${r}/${div}*N${r}*${basicRatio}`, result: rec.basic };
    row.getCell(18).value = { formula: `O${r}/${div}*N${r}*${hrRatio}`, result: rec.houseRent };
    row.getCell(19).value = { formula: `O${r}/${div}*N${r}*${medRatio}`, result: rec.medical };
    row.getCell(20).value = rec.conveyance || null;
    row.getCell(21).value = rec.arrear || null;
    row.getCell(22).value = rec.others || null;
    row.getCell(23).value = { formula: `SUM(Q${r}:V${r})`, result: rec.grossSalary };
    row.getCell(24).value = rec.pfEmployee || null;
    row.getCell(25).value = rec.loanAdvance || null;
    row.getCell(26).value = rec.incomeTax || null;
    row.getCell(27).value = rec.administrative || null;
    row.getCell(28).value = { formula: `SUM(X${r}:AA${r})`, result: rec.totalDeduction };
    row.getCell(29).value = { formula: `W${r}-AB${r}`, result: rec.salaryPayable };
    row.getCell(30).value = rec.pfEmployerContribution || null;
    row.getCell(31).value = rec.cashAmount || null;
    row.getCell(32).value = { formula: `AC${r}-AE${r}`, result: rec.bankAmount };
    row.getCell(33).value = rec.remarks ? rec.remarks : { formula: `AE${r}+AF${r}`, result: round2(rec.cashAmount + rec.bankAmount) };

    for (let c = 1; c <= TOTAL_COLS; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      cell.font = { size: 12, color: { argb: 'FF0F172A' } };
      if (c === 5 || c === 6) {
        cell.numFmt = DATE_FMT;
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (c >= 15) {
        if (c !== 33 || !rec.remarks) cell.numFmt = ACCT_FMT;
        cell.alignment = { horizontal: c === 33 && rec.remarks ? 'left' : 'right', vertical: 'middle' };
      } else if (c === 1 || c === 2 || c === 7 || (c >= 8 && c <= 14)) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }
    row.height = 25;
  });

  // Total row immediately after last employee row (merged A:N with yellow highlight #FFFFFF00)
  const firstData = 8;
  const lastData = Math.max(8, 7 + rows.length);
  const tIdx = 8 + rows.length;
  const tRow = ws.getRow(tIdx);
  const totalNet = sumField(rows, (x) => x.salaryPayable);

  ws.mergeCells(tIdx, 1, tIdx, 14);
  const wordsCell = tRow.getCell(1);
  wordsCell.value = `Total Salary Payable: ${takaInWords(totalNet)}`;
  wordsCell.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  wordsCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
  wordsCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };

  const colSums: [number, string, (x: ExportSlipRecord) => number][] = [
    [15, 'O', (x) => x.salary],
    [16, 'P', (x) => x.splAllowance],
    [17, 'Q', (x) => x.basic],
    [18, 'R', (x) => x.houseRent],
    [19, 'S', (x) => x.medical],
    [20, 'T', (x) => x.conveyance],
    [21, 'U', (x) => x.arrear],
    [22, 'V', (x) => x.others],
    [23, 'W', (x) => x.grossSalary],
    [24, 'X', (x) => x.pfEmployee],
    [25, 'Y', (x) => x.loanAdvance],
    [26, 'Z', (x) => x.incomeTax],
    [27, 'AA', (x) => x.administrative],
    [28, 'AB', (x) => x.totalDeduction],
    [29, 'AC', (x) => x.salaryPayable],
    [30, 'AD', (x) => x.pfEmployerContribution],
    [31, 'AE', (x) => x.cashAmount],
    [32, 'AF', (x) => x.bankAmount],
  ];
  for (const [col, letter, fn] of colSums) {
    const c = tRow.getCell(col);
    c.value = rows.length
      ? { formula: `SUM(${letter}${firstData}:${letter}${lastData})`, result: sumField(rows, fn) }
      : 0;
    c.numFmt = ACCT_FMT;
    c.alignment = { horizontal: 'right', vertical: 'middle' };
    c.font = { bold: true, size: 12 };
  }
  const remSum = tRow.getCell(33);
  remSum.value = { formula: `AE${tIdx}+AF${tIdx}`, result: sumField(rows, (x) => x.cashAmount + x.bankAmount) };
  remSum.numFmt = ACCT_FMT;
  remSum.alignment = { horizontal: 'right', vertical: 'middle' };
  remSum.font = { bold: true, size: 12 };

  for (let c = 1; c <= TOTAL_COLS; c++) {
    const cell = tRow.getCell(c);
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
    if (c > 14) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  }
  tRow.height = 25;

  applyAdaptiveWidths(ws, computeProjectColWidths(rows), 7);
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 7 }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: COMPACT_PRINT_MARGINS };

  writeSignatureRow(ws, tIdx + 5, 22);
  return tIdx;
}

function writeProjectHeaderRows(ws: ExcelJS.Worksheet) {
  const TOTAL_COLS = 33;
  const merges: [number, number, number, number, string][] = [
    [6, 1, 7, 1, 'Sl. No.'],
    [6, 2, 7, 2, 'Id No.'],
    [6, 3, 7, 3, 'Name'],
    [6, 4, 7, 4, 'Designation'],
    [6, 5, 7, 5, 'Joining Date'],
    [6, 6, 7, 6, 'Confirmation Date'],
    [6, 7, 7, 7, 'Bank Account No.'],
    [6, 8, 6, 14, 'Attendance'],
    [6, 15, 6, 16, 'Basic Info'],
    [6, 17, 6, 23, 'Salary and Allowance'],
    [6, 24, 6, 28, 'Deduction'],
    [6, 29, 7, 29, 'Salary Payable'],
    [6, 30, 6, 32, 'Payment'],
    [6, 33, 7, 33, 'Remarks'],
  ];
  for (const [r1, c1, r2, c2, text] of merges) {
    if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
    ws.getCell(r1, c1).value = text;
  }
  const subHeaders: [number, string][] = [
    [8, 'Present'], [9, 'Weekend & Holiday'], [10, 'Leave'], [11, 'Late'], [12, 'Absent'], [13, 'Leave Enjoy'], [14, 'Payable days'],
    [15, 'Salary'], [16, 'Spl. Allowance'],
    [17, 'Basic'], [18, 'House Rent'], [19, 'Medical'], [20, 'Conveyance'], [21, 'Arrear'], [22, 'Others'], [23, 'Gross Salary'],
    [24, 'PF'], [25, 'Loan & Advance'], [26, 'Income Tax'], [27, 'Administrative'], [28, 'Total Deduction'],
    [30, 'PF Contribution'], [31, 'Cash'], [32, 'Bank'],
  ];
  for (const [col, text] of subHeaders) ws.getCell(7, col).value = text;
  for (let r = 6; r <= 7; r++) {
    for (let c = 1; c <= TOTAL_COLS; c++) {
      const cell = ws.getCell(r, c);
      cell.font = { bold: true, size: r === 6 ? 12 : 11, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: r === 6 ? 'FFD9E1F2' : 'FFEDF2F7' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER;
    }
  }
  ws.getRow(6).height = 25;
  ws.getRow(7).height = 40;
}

function writeEmployeeRow(
  ws: ExcelJS.Worksheet,
  r: number,
  slNo: number,
  rec: ExportSlipRecord,
  div: number,
  basicRatio: number,
  hrRatio: number,
  medRatio: number,
) {
  const TOTAL_COLS = 33;
  const row = ws.getRow(r);
  row.getCell(1).value = slNo;
  row.getCell(2).value = rec.employeeNo;
  row.getCell(3).value = rec.name;
  row.getCell(4).value = rec.designation;
  row.getCell(5).value = parseIsoDate(rec.joiningDate);
  row.getCell(6).value = parseIsoDate(rec.confirmationDate);
  row.getCell(7).value = rec.bankAccountNo || '';
  row.getCell(8).value = rec.presentDays || null;
  row.getCell(9).value = rec.weekendHolidayDays || null;
  row.getCell(10).value = rec.leaveDays || null;
  row.getCell(11).value = rec.lateDays || null;
  row.getCell(12).value = rec.absentDays || null;
  row.getCell(13).value = rec.leaveEnjoyDays || null;
  row.getCell(14).value = rec.payableDays;
  row.getCell(15).value = rec.salary;
  row.getCell(16).value = rec.splAllowance || null;
  row.getCell(17).value = { formula: `O${r}/${div}*N${r}*${basicRatio}`, result: rec.basic };
  row.getCell(18).value = { formula: `O${r}/${div}*N${r}*${hrRatio}`, result: rec.houseRent };
  row.getCell(19).value = { formula: `O${r}/${div}*N${r}*${medRatio}`, result: rec.medical };
  row.getCell(20).value = rec.conveyance || null;
  row.getCell(21).value = rec.arrear || null;
  row.getCell(22).value = rec.others || null;
  row.getCell(23).value = { formula: `SUM(Q${r}:V${r})`, result: rec.grossSalary };
  row.getCell(24).value = rec.pfEmployee || null;
  row.getCell(25).value = rec.loanAdvance || null;
  row.getCell(26).value = rec.incomeTax || null;
  row.getCell(27).value = rec.administrative || null;
  row.getCell(28).value = { formula: `SUM(X${r}:AA${r})`, result: rec.totalDeduction };
  row.getCell(29).value = { formula: `W${r}-AB${r}`, result: rec.salaryPayable };
  row.getCell(30).value = rec.pfEmployerContribution || null;
  row.getCell(31).value = rec.cashAmount || null;
  row.getCell(32).value = { formula: `AC${r}-AE${r}`, result: rec.bankAmount };
  row.getCell(33).value = rec.remarks ? rec.remarks : { formula: `AE${r}+AF${r}`, result: round2(rec.cashAmount + rec.bankAmount) };

  for (let c = 1; c <= TOTAL_COLS; c++) {
    const cell = row.getCell(c);
    cell.border = THIN_BORDER;
    cell.font = { size: 12, color: { argb: 'FF0F172A' } };
    if (c === 5 || c === 6) {
      cell.numFmt = DATE_FMT;
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    } else if (c >= 15) {
      if (c !== 33 || !rec.remarks) cell.numFmt = ACCT_FMT;
      cell.alignment = { horizontal: c === 33 && rec.remarks ? 'left' : 'right', vertical: 'middle' };
    } else if (c === 1 || c === 2 || c === 7 || (c >= 8 && c <= 14)) {
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    } else {
      cell.alignment = { horizontal: 'left', vertical: 'middle' };
    }
  }
  row.height = 25;
}

const PROJECT_COL_SUMS: [number, string, (x: ExportSlipRecord) => number][] = [
  [15, 'O', (x) => x.salary],
  [16, 'P', (x) => x.splAllowance],
  [17, 'Q', (x) => x.basic],
  [18, 'R', (x) => x.houseRent],
  [19, 'S', (x) => x.medical],
  [20, 'T', (x) => x.conveyance],
  [21, 'U', (x) => x.arrear],
  [22, 'V', (x) => x.others],
  [23, 'W', (x) => x.grossSalary],
  [24, 'X', (x) => x.pfEmployee],
  [25, 'Y', (x) => x.loanAdvance],
  [26, 'Z', (x) => x.incomeTax],
  [27, 'AA', (x) => x.administrative],
  [28, 'AB', (x) => x.totalDeduction],
  [29, 'AC', (x) => x.salaryPayable],
  [30, 'AD', (x) => x.pfEmployerContribution],
  [31, 'AE', (x) => x.cashAmount],
  [32, 'AF', (x) => x.bankAmount],
];

function writeAllProjectsEmployeeSheet(
  ws: ExcelJS.Worksheet,
  run: ExportRunMeta,
  monthTitle: string,
  projectEntries: { projectName: string; pRows: ExportSlipRecord[] }[],
  allSlips: ExportSlipRecord[],
) {
  const TOTAL_COLS = 33;
  const div = run.monthDivisor || 30;
  const basicRatio = (run.basicPercent ?? 60) / 100;
  const hrRatio = (run.houseRentPercent ?? 30) / 100;
  const medRatio = (run.medicalPercent ?? 10) / 100;

  writeCompanyReportTitle(ws, `Project Wise Salary for the Month of ${monthTitle}`, TOTAL_COLS);
  writeProjectHeaderRows(ws);

  let curRow = 8;
  const subtotalRows: number[] = [];

  for (const entry of projectEntries) {
    // Project section banner row
    ws.mergeCells(curRow, 1, curRow, TOTAL_COLS);
    const bCell = ws.getCell(curRow, 1);
    bCell.value = `Location: ${entry.projectName}  (${entry.pRows.length} employee${entry.pRows.length === 1 ? '' : 's'})`;
    bCell.font = { bold: true, size: 12, color: { argb: 'FF16386F' } };
    bCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF8' } };
    bCell.alignment = { horizontal: 'left', vertical: 'middle' };
    bCell.border = THIN_BORDER;
    ws.getRow(curRow).height = 25;
    curRow += 1;

    const firstEmpRow = curRow;
    entry.pRows.forEach((rec, idx) => {
      writeEmployeeRow(ws, curRow, idx + 1, rec, div, basicRatio, hrRatio, medRatio);
      curRow += 1;
    });
    const lastEmpRow = curRow - 1;

    // Project subtotal row
    const subRow = curRow;
    subtotalRows.push(subRow);
    const sRow = ws.getRow(subRow);
    ws.mergeCells(subRow, 1, subRow, 14);
    const sLbl = sRow.getCell(1);
    sLbl.value = `Project Total — ${entry.projectName}`;
    sLbl.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
    sLbl.alignment = { horizontal: 'right', vertical: 'middle' };

    for (const [col, letter, fn] of PROJECT_COL_SUMS) {
      const c = sRow.getCell(col);
      c.value = entry.pRows.length
        ? { formula: `SUM(${letter}${firstEmpRow}:${letter}${lastEmpRow})`, result: sumField(entry.pRows, fn) }
        : 0;
      c.numFmt = ACCT_FMT;
      c.alignment = { horizontal: 'right', vertical: 'middle' };
      c.font = { bold: true, size: 12 };
    }
    const sRem = sRow.getCell(33);
    sRem.value = { formula: `AE${subRow}+AF${subRow}`, result: sumField(entry.pRows, (x) => x.cashAmount + x.bankAmount) };
    sRem.numFmt = ACCT_FMT;
    sRem.alignment = { horizontal: 'right', vertical: 'middle' };
    sRem.font = { bold: true, size: 12 };

    for (let c = 1; c <= TOTAL_COLS; c++) {
      const cell = sRow.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FF2D4A7C' } },
        bottom: { style: 'thin', color: { argb: 'FF2D4A7C' } },
        left: { style: 'thin', color: { argb: 'FF334155' } },
        right: { style: 'thin', color: { argb: 'FF334155' } },
      };
    }
    sRow.height = 25;
    curRow += 2; // blank spacer between projects
  }

  // Grand Total row at the very end summing every project subtotal row
  const gtRowIdx = curRow;
  const gtRow = ws.getRow(gtRowIdx);
  ws.mergeCells(gtRowIdx, 1, gtRowIdx, 14);
  const gtLbl = gtRow.getCell(1);
  gtLbl.value = `GRAND TOTAL (${allSlips.length} Employees, ${projectEntries.length} Projects)`;
  gtLbl.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
  gtLbl.alignment = { horizontal: 'left', vertical: 'middle' };

  for (const [col, letter, fn] of PROJECT_COL_SUMS) {
    const c = gtRow.getCell(col);
    c.value = subtotalRows.length
      ? { formula: subtotalRows.map((sr) => `${letter}${sr}`).join('+'), result: sumField(allSlips, fn) }
      : 0;
    c.numFmt = ACCT_FMT;
    c.alignment = { horizontal: 'right', vertical: 'middle' };
    c.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
  }
  const gtRem = gtRow.getCell(33);
  gtRem.value = { formula: `AE${gtRowIdx}+AF${gtRowIdx}`, result: sumField(allSlips, (x) => x.cashAmount + x.bankAmount) };
  gtRem.numFmt = ACCT_FMT;
  gtRem.alignment = { horizontal: 'right', vertical: 'middle' };
  gtRem.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };

  for (let c = 1; c <= TOTAL_COLS; c++) {
    const cell = gtRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16386F' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  }
  gtRow.height = 28;

  // Yellow highlight row: Total Payable in words
  const wRowIdx = gtRowIdx + 1;
  ws.mergeCells(wRowIdx, 1, wRowIdx, TOTAL_COLS);
  const wCell = ws.getCell(wRowIdx, 1);
  wCell.value = `Total Salary Payable: ${takaInWords(sumField(allSlips, (x) => x.salaryPayable))}`;
  wCell.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  wCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
  wCell.alignment = { horizontal: 'left', vertical: 'middle' };
  wCell.border = THIN_BORDER;
  ws.getRow(wRowIdx).height = 26;

  writeSignatureRow(ws, wRowIdx + 4, 22);

  applyAdaptiveWidths(ws, computeProjectColWidths(allSlips), 7);
  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 7 }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: COMPACT_PRINT_MARGINS };
}

export async function buildProjectWiseSalaryWorkbook(run: ExportRunMeta, slips: ExportSlipRecord[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = SMART_PROPERTIES_PAD.companyName;
  wb.calcProperties.fullCalcOnLoad = true;
  const monthTitle = formatMonthTitle(run.month);
  const usedNames = new Set<string>(['all projects', 'summary']);

  // Group slips by project and order them matching the official workbook
  const byProject = new Map<string, ExportSlipRecord[]>();
  for (const s of slips) {
    const key = s.projectName || 'Head Office/Overhead';
    byProject.set(key, [...(byProject.get(key) ?? []), s]);
  }
  const projectEntries = [...byProject.entries()]
    .map(([projectName, pRows]) => {
      const resolved = resolveProjectTab(projectName);
      return { projectName, pRows, order: resolved.order, tabName: safeSheetName(resolved.tab, usedNames) };
    })
    .sort((a, b) => a.order - b.order || a.projectName.localeCompare(b.projectName));

  // Tab 1 (opened first by default): ALL employees grouped by project + per-project subtotals + final Grand Total
  const allWs = wb.addWorksheet('All Projects');
  writeAllProjectsEmployeeSheet(allWs, run, monthTitle, projectEntries, slips);

  // Tab 2: Summary sheet (A:V, 22 columns) linking directly to each project sheet's total row
  const sumWs = wb.addWorksheet('Summary');

  // Create individual project sheets and track each sheet's Total row number
  const sheetRefs: { projectName: string; tabName: string; count: number; totalRow: number; pRows: ExportSlipRecord[] }[] = [];
  for (const entry of projectEntries) {
    const ws = wb.addWorksheet(entry.tabName);
    const totalRow = writeProjectSheet(ws, run, entry.projectName, monthTitle, entry.pRows);
    sheetRefs.push({
      projectName: entry.projectName,
      tabName: entry.tabName,
      count: entry.pRows.length,
      totalRow,
      pRows: entry.pRows,
    });
  }

  // Populate Summary sheet (A:V, 22 columns) linking directly to each project sheet's total row
  const SUM_COLS = 22;
  writeCompanyReportTitle(sumWs, `Total Salary for the Month of ${monthTitle}`, SUM_COLS);

  const sumMerges: [number, number, number, number, string][] = [
    [6, 1, 7, 1, 'SL. No.'],
    [6, 2, 7, 2, 'Departments & Projects'],
    [6, 3, 7, 3, 'Nos'],
    [6, 4, 6, 5, 'Basic Info'],
    [6, 6, 6, 12, 'Salary and Allowance'],
    [6, 13, 6, 17, 'Deduction'],
    [6, 18, 7, 18, 'Salary Payable'],
    [6, 19, 6, 21, 'Payment'],
    [6, 22, 7, 22, 'Remarks'],
  ];
  for (const [r1, c1, r2, c2, text] of sumMerges) {
    if (r1 !== r2 || c1 !== c2) sumWs.mergeCells(r1, c1, r2, c2);
    sumWs.getCell(r1, c1).value = text;
  }

  const sumSubHeaders: [number, string][] = [
    [4, 'Salary'], [5, 'Spl. Allowance'],
    [6, 'Basic'], [7, 'House Rent'], [8, 'Medical'], [9, 'Conveyance'], [10, 'Arrear'], [11, 'Others'], [12, 'Gross Salary'],
    [13, 'PF'], [14, 'Loan & Advance'], [15, 'Income Tax'], [16, 'Administrative'], [17, 'Total Deduction'],
    [19, 'PF Contribution'], [20, 'Cash'], [21, 'Bank'],
  ];
  for (const [col, text] of sumSubHeaders) {
    sumWs.getCell(7, col).value = text;
  }

  for (let r = 6; r <= 7; r++) {
    for (let c = 1; c <= SUM_COLS; c++) {
      const cell = sumWs.getCell(r, c);
      cell.font = { bold: true, size: r === 6 ? 12 : 11, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: r === 6 ? 'FFD9E1F2' : 'FFEDF2F7' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      cell.border = THIN_BORDER;
    }
  }
  sumWs.getRow(6).height = 25;
  sumWs.getRow(7).height = 40;

  // Map Summary col (D..U) -> Project sheet col (O..AF)
  const colLinkMap: [number, string, (x: ExportSlipRecord) => number][] = [
    [4, 'O', (x) => x.salary],
    [5, 'P', (x) => x.splAllowance],
    [6, 'Q', (x) => x.basic],
    [7, 'R', (x) => x.houseRent],
    [8, 'S', (x) => x.medical],
    [9, 'T', (x) => x.conveyance],
    [10, 'U', (x) => x.arrear],
    [11, 'V', (x) => x.others],
    [12, 'W', (x) => x.grossSalary],
    [13, 'X', (x) => x.pfEmployee],
    [14, 'Y', (x) => x.loanAdvance],
    [15, 'Z', (x) => x.incomeTax],
    [16, 'AA', (x) => x.administrative],
    [17, 'AB', (x) => x.totalDeduction],
    [18, 'AC', (x) => x.salaryPayable],
    [19, 'AD', (x) => x.pfEmployerContribution],
    [20, 'AE', (x) => x.cashAmount],
    [21, 'AF', (x) => x.bankAmount],
  ];

  sheetRefs.forEach((ref, idx) => {
    const r = 8 + idx;
    const row = sumWs.getRow(r);
    const sRef = quoteSheetRef(ref.tabName);
    row.getCell(1).value = String(idx + 1).padStart(2, '0');
    row.getCell(2).value = ref.projectName;
    row.getCell(3).value = ref.count;

    for (const [sumCol, projCol, fn] of colLinkMap) {
      const c = row.getCell(sumCol);
      c.value = { formula: `${sRef}!${projCol}${ref.totalRow}`, result: sumField(ref.pRows, fn) };
      c.numFmt = ACCT_FMT;
      c.alignment = { horizontal: 'right', vertical: 'middle' };
    }
    const vCell = row.getCell(22);
    vCell.value = { formula: `T${r}+U${r}`, result: sumField(ref.pRows, (x) => x.cashAmount + x.bankAmount) };
    vCell.numFmt = ACCT_FMT;
    vCell.alignment = { horizontal: 'right', vertical: 'middle' };

    for (let c = 1; c <= SUM_COLS; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      cell.font = { size: 12, color: { argb: 'FF0F172A' } };
      if (c === 1 || c === 3) cell.alignment = { horizontal: 'center', vertical: 'middle' };
      else if (c === 2) cell.alignment = { horizontal: 'left', vertical: 'middle' };
    }
    row.height = 25;
  });

  // Grand Total row
  const firstData = 8;
  const lastData = Math.max(8, 7 + sheetRefs.length);
  const gtIdx = 9 + sheetRefs.length; // leave 1 subtle blank line like template? No, keep clean adjacent
  const gtRow = sumWs.getRow(gtIdx);
  gtRow.getCell(1).value = 'Grand Total';
  sumWs.mergeCells(gtIdx, 1, gtIdx, 2);
  gtRow.getCell(3).value = sheetRefs.length
    ? { formula: `SUM(C${firstData}:C${lastData})`, result: slips.length }
    : 0;

  const sumLetters = ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U'];
  colLinkMap.forEach(([sumCol, , fn], i) => {
    const letter = sumLetters[i];
    const c = gtRow.getCell(sumCol);
    c.value = sheetRefs.length
      ? { formula: `SUM(${letter}${firstData}:${letter}${lastData})`, result: sumField(slips, fn) }
      : 0;
    c.numFmt = ACCT_FMT;
    c.alignment = { horizontal: 'right', vertical: 'middle' };
  });
  const gtV = gtRow.getCell(22);
  gtV.value = { formula: `T${gtIdx}+U${gtIdx}`, result: sumField(slips, (x) => x.cashAmount + x.bankAmount) };
  gtV.numFmt = ACCT_FMT;
  gtV.alignment = { horizontal: 'right', vertical: 'middle' };

  for (let c = 1; c <= SUM_COLS; c++) {
    const cell = gtRow.getCell(c);
    cell.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'double', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
    if (c === 1 || c === 3) cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  gtRow.height = 26;

  // Yellow highlighted Total Payable in words row (merged A:V)
  const wordsRowIdx = gtIdx + 1;
  sumWs.mergeCells(wordsRowIdx, 1, wordsRowIdx, SUM_COLS);
  const wCell = sumWs.getCell(wordsRowIdx, 1);
  wCell.value = `Total Payable: ${takaInWords(sumField(slips, (x) => x.salaryPayable))}`;
  wCell.font = { bold: true, size: 12, color: { argb: 'FF0F172A' } };
  wCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
  wCell.alignment = { horizontal: 'left', vertical: 'middle' };
  wCell.border = THIN_BORDER;
  sumWs.getRow(wordsRowIdx).height = 26;

  writeSignatureRow(sumWs, wordsRowIdx + 3, SUM_COLS);

  applyAdaptiveWidths(sumWs, computeSummaryColWidths(slips), 7);
  sumWs.views = [{ state: 'frozen', xSplit: 2, ySplit: 7 }];
  sumWs.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: COMPACT_PRINT_MARGINS };

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function buildProjectWiseSalaryPdf(run: ExportRunMeta, slips: ExportSlipRecord[], letterhead = true): Buffer {
  const monthTitle = formatMonthTitle(run.month);
  const byProject = new Map<string, ExportSlipRecord[]>();
  for (const s of slips) {
    const key = s.projectName || 'Head Office/Overhead';
    byProject.set(key, [...(byProject.get(key) ?? []), s]);
  }
  const ordered = [...byProject.entries()]
    .map(([projectName, pRows]) => ({ projectName, pRows, order: resolveProjectTab(projectName).order }))
    .sort((a, b) => a.order - b.order || a.projectName.localeCompare(b.projectName));

  const signatures = [
    { label: 'Prepared by', sub: 'HR & Payroll' },
    { label: 'Checked by', sub: 'Accounts & Finance' },
    { label: 'Approved by', sub: 'Authorized Signatory' },
  ];

  // 1. One section per project showing every single employee's salary + project subtotal
  const sections: PdfTableSection[] = ordered.map((g) => {
    const projNet = sumField(g.pRows, (x) => x.salaryPayable);
    return {
      title: `Salary for the Month of ${monthTitle} — ${g.projectName}`,
      subtitle: `${COMPANY_SHORT} — ${HEADER_ADDRESS_1} ${HEADER_ADDRESS_2}  |  Location: ${g.projectName} (${g.pRows.length} employee${g.pRows.length === 1 ? '' : 's'})`,
      headers: [
        'Sl', 'ID', 'Name', 'Designation', 'Bank A/C', 'Days',
        'Salary', 'Basic', 'H.Rent', 'Med.', 'Conv.', 'Arrear', 'Others', 'Gross',
        'PF', 'Loan', 'Tax', 'Admin', 'T.Ded', 'Payable', 'PF Ctr', 'Cash', 'Bank',
      ],
      widths: [
        3, 6, 12, 11, 9, 4,
        6, 6, 5.5, 4.5, 4.5, 4.5, 4.5, 6,
        4.5, 4.5, 4.5, 4.5, 5.5, 6.5, 4.5, 5.5, 6,
      ],
      rightAlignCols: [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
      subtotalCols: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
      totalLabel: 'TOTAL',
      wordsBanner: `Total Salary Payable: ${takaInWords(projNet)}`,
      fontSize: 5.8,
      integerMoney: true,
      rows: g.pRows.map((r, i) => [
        i + 1,
        r.employeeNo,
        r.name,
        r.designation,
        r.bankAccountNo || '',
        r.payableDays,
        r.salary,
        r.basic,
        r.houseRent,
        r.medical,
        r.conveyance,
        r.arrear,
        r.others,
        r.grossSalary,
        r.pfEmployee,
        r.loanAdvance,
        r.incomeTax,
        r.administrative,
        r.totalDeduction,
        r.salaryPayable,
        r.pfEmployerContribution,
        r.cashAmount,
        r.bankAmount,
      ]),
      signatures,
    };
  });

  // 2. Final Summary & Grand Total section at the end
  const totalNet = sumField(slips, (r) => r.salaryPayable);
  sections.push({
    title: `Total Salary Summary — ${monthTitle}`,
    subtitle: `${COMPANY_SHORT} — ${HEADER_ADDRESS_1} ${HEADER_ADDRESS_2}  |  All Projects & Departments (${ordered.length} projects, ${slips.length} employees)`,
    headers: [
      'SL.', 'Departments & Projects', 'Nos', 'Salary', 'Basic', 'H.Rent', 'Med.', 'Conv.',
      'Arrear', 'Others', 'Gross', 'PF', 'Loan', 'Tax', 'Admin', 'Tot.Ded', 'Payable', 'PF Ctr', 'Cash', 'Bank',
    ],
    widths: [
      4, 19, 4, 7, 7, 6, 5, 5,
      5, 5, 7, 5, 5, 5, 5, 6, 7.5, 5.5, 6, 7,
    ],
    rightAlignCols: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
    subtotalCols: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
    totalLabel: 'GRAND TOTAL',
    wordsBanner: `Total Payable: ${takaInWords(totalNet)}`,
    fontSize: 6.2,
    integerMoney: true,
    rows: ordered.map((g, i) => [
      String(i + 1).padStart(2, '0'),
      g.projectName,
      g.pRows.length,
      sumField(g.pRows, (x) => x.salary),
      sumField(g.pRows, (x) => x.basic),
      sumField(g.pRows, (x) => x.houseRent),
      sumField(g.pRows, (x) => x.medical),
      sumField(g.pRows, (x) => x.conveyance),
      sumField(g.pRows, (x) => x.arrear),
      sumField(g.pRows, (x) => x.others),
      sumField(g.pRows, (x) => x.grossSalary),
      sumField(g.pRows, (x) => x.pfEmployee),
      sumField(g.pRows, (x) => x.loanAdvance),
      sumField(g.pRows, (x) => x.incomeTax),
      sumField(g.pRows, (x) => x.administrative),
      sumField(g.pRows, (x) => x.totalDeduction),
      sumField(g.pRows, (x) => x.salaryPayable),
      sumField(g.pRows, (x) => x.pfEmployerContribution),
      sumField(g.pRows, (x) => x.cashAmount),
      sumField(g.pRows, (x) => x.bankAmount),
    ]),
    signatures,
  });

  return buildMultiSectionLetterheadPdf(sections, { orientation: 'landscape', letterhead });
}

// ------------------------------------------------------------------ 2. BEFTN Bank Disbursement (.xlsx + .csv)

export const BEFTN_HEADERS = [
  'Recv Branch Code (9)',
  'Tx Code',
  'Recv A/C (17)',
  'Debit',
  'Credit',
  'Recv ID (15)',
  'Recv Name (CCD=22 ,CIE=15 ,CTX=16, PPD=22)',
  'Payment Info (80) optional',
  'ReceiverEmail',
  'Transaction Date',
];

function buildBeftnRows(run: ExportRunMeta, slips: ExportSlipRecord[]) {
  const txDate = run.paymentDate ?? new Date().toISOString().slice(0, 10);
  const info = `Salary ${formatMonthTitle(run.month)}`.slice(0, 80);
  return slips
    .filter((s) => s.bankAmount > 0)
    .map((s) => [
      (s.routingBranchCode || '').replace(/\D/g, '').slice(0, 9),
      run.beftnTxCode || '22',
      (s.bankAccountNo || '').slice(0, 17),
      round2(s.bankAmount),
      '',
      (s.employeeNo || '').slice(0, 15),
      (s.name || '').slice(0, 22),
      info,
      s.email || '',
      txDate,
    ]);
}

export async function buildBeftnWorkbook(run: ExportRunMeta, slips: ExportSlipRecord[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = SMART_PROPERTIES_PAD.companyName;
  const ws = wb.addWorksheet('BEFTN Salary');
  const hRow = ws.getRow(1);
  BEFTN_HEADERS.forEach((h, i) => {
    const c = hRow.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D4A7C' } };
    c.alignment = { vertical: 'middle', wrapText: true };
  });
  hRow.height = 28;
  const rows = buildBeftnRows(run, slips);
  rows.forEach((r, ri) => {
    const row = ws.getRow(2 + ri);
    r.forEach((v, ci) => {
      const c = row.getCell(ci + 1);
      c.value = v;
      if (ci === 3) {
        c.numFmt = '0.00';
        c.alignment = { horizontal: 'right' };
      }
    });
  });
  [20, 9, 20, 14, 10, 14, 30, 24, 24, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function buildBeftnCsv(run: ExportRunMeta, slips: ExportSlipRecord[]): Buffer {
  return buildCsv(BEFTN_HEADERS, buildBeftnRows(run, slips));
}

// ------------------------------------------------------------------ 3. Cash Salary Sheet (.xlsx + PDF)

export async function buildCashSalaryWorkbook(run: ExportRunMeta, slips: ExportSlipRecord[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = SMART_PROPERTIES_PAD.companyName;
  const cashSlips = slips.filter((s) => s.cashAmount > 0);
  const monthTitle = formatMonthTitle(run.month);
  const used = new Set<string>();

  const buildSheet = (sheetTitle: string, subset: ExportSlipRecord[]) => {
    const ws = wb.addWorksheet(safeSheetName(sheetTitle, used));
    const COLS = 8;
    styleLetterheadBanner(ws, wb, `Cash Salary Sheet — ${sheetTitle}`, `Salary Month: ${monthTitle}  |  Pay Run: ${run.runNo}`, COLS);
    const headers = ['Sl. No.', 'Id No.', 'Name', 'Designation', 'House Rent', 'Mobile Bill', 'Amount', 'Signature'];
    const hRow = ws.getRow(7);
    headers.forEach((h, i) => {
      const c = hRow.getCell(i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D4A7C' } };
      c.alignment = { horizontal: i >= 4 && i <= 6 ? 'right' : 'center', vertical: 'middle' };
      c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    });
    hRow.height = 24;

    subset.forEach((s, idx) => {
      const r = ws.getRow(8 + idx);
      [idx + 1, s.employeeNo, s.name, s.designation, s.houseRent, s.mobileBill, s.cashAmount, ''].forEach((v, ci) => {
        const c = r.getCell(ci + 1);
        c.value = v;
        if (ci >= 4 && ci <= 6) {
          c.numFmt = '#,##0';
          c.alignment = { horizontal: 'right', vertical: 'middle' };
        }
        c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
      });
      r.height = 24;
    });

    const tIdx = 8 + subset.length;
    const tRow = ws.getRow(tIdx);
    tRow.getCell(3).value = 'TOTAL CASH PAYABLE';
    const totalCash = sumField(subset, (x) => x.cashAmount);
    tRow.getCell(7).value = totalCash;
    tRow.getCell(7).numFmt = '#,##0';
    tRow.getCell(7).alignment = { horizontal: 'right' };
    for (let c = 1; c <= COLS; c++) {
      tRow.getCell(c).font = { bold: true };
      tRow.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
      tRow.getCell(c).border = { top: { style: 'thin' }, bottom: { style: 'double' } };
    }

    [8, 14, 24, 22, 13, 12, 15, 22].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    ws.pageSetup = { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    addSignatureFooter(ws, tIdx + 2, totalCash, COLS);
  };

  buildSheet('Cash Salary Summary', cashSlips);
  const byProject = new Map<string, ExportSlipRecord[]>();
  for (const s of cashSlips) {
    const key = s.projectName || 'Head Office';
    byProject.set(key, [...(byProject.get(key) ?? []), s]);
  }
  for (const [proj, pRows] of byProject.entries()) {
    buildSheet(proj, pRows);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function buildCashSalaryPdf(run: ExportRunMeta, slips: ExportSlipRecord[], letterhead = true): Buffer {
  const cashSlips = slips.filter((s) => s.cashAmount > 0);
  const totalCash = sumField(cashSlips, (x) => x.cashAmount);
  return buildLetterheadPdf({
    title: `Cash Salary Sheet — ${formatMonthTitle(run.month)}`,
    subtitle: `Pay Run: ${run.runNo}  |  In Words: ${takaInWords(totalCash)}`,
    headers: ['Sl. No.', 'Id No.', 'Name', 'Designation', 'Project', 'Amount (BDT)', 'Signature'],
    widths: [6, 12, 22, 19, 16, 12, 15],
    rightAlignCols: [5],
    subtotalCols: [5],
    rows: cashSlips.map((s, i) => [i + 1, s.employeeNo, s.name, s.designation, s.projectName, s.cashAmount, '']),
    orientation: 'portrait',
    letterhead,
    signatures: [
      { label: 'Prepared by', sub: 'HR & Payroll' },
      { label: 'Checked by', sub: 'Accounts & Finance' },
      { label: 'Approved by', sub: 'Authorized Signatory' },
    ],
  });
}
