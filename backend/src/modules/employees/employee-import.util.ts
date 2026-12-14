/** Pure helpers for the Excel/CSV import (unit-tested). */

export const IMPORT_COLUMNS = [
  'firstName',
  'lastName',
  'workEmail',
  'personalEmail',
  'phone',
  'gender',
  'dateOfBirth',
  'nid',
  'tin',
  'employmentType',
  'joiningDate',
  'businessCode',
  'unitName',
  'departmentCode',
  'designationName',
  'gradeCode',
  'workLocation',
  'managerEmployeeNo',
] as const;

export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export type ImportRow = Partial<Record<ImportColumn, string>>;

const norm = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
const HEADER_LOOKUP = new Map<string, ImportColumn>(IMPORT_COLUMNS.map((c) => [norm(c), c]));

/** "First Name", "first_name" and "firstName" all map to firstName. */
export function headerToColumn(header: unknown): ImportColumn | null {
  if (header === null || header === undefined) return null;
  return HEADER_LOOKUP.get(norm(String(header))) ?? null;
}

/** Excel cells can be strings, numbers, dates, formulas, or rich text. Normalise to a trimmed string. */
export function cellToString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    const v = value as { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
    if (v.richText) return cellToString(v.richText.map((r) => r.text).join(''));
    if (v.result !== undefined) return cellToString(v.result);
    if (v.text !== undefined) return cellToString(v.text);
    return undefined;
  }
  const s = String(value).trim();
  return s === '' ? undefined : s;
}

export function mapRow(headers: (ImportColumn | null)[], cells: unknown[]): ImportRow {
  const row: ImportRow = {};
  headers.forEach((col, i) => {
    if (!col) return;
    const v = cellToString(cells[i]);
    if (v !== undefined) row[col] = v;
  });
  return row;
}

const ENUM_ALIASES: Record<string, string> = {
  'part-time': 'part_time',
  'part time': 'part_time',
  parttime: 'part_time',
  permanent: 'permanent',
  probation: 'probation',
  contractual: 'contractual',
  contract: 'contractual',
  intern: 'intern',
  male: 'male',
  female: 'female',
  other: 'other',
};

export function normalizeEnum(v: string | undefined): string | undefined {
  if (!v) return v;
  return ENUM_ALIASES[v.trim().toLowerCase()] ?? v.trim().toLowerCase();
}
