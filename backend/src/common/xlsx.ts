import * as ExcelJS from 'exceljs';

export interface SheetSpec {
  sheetName: string;
  title?: string;
  /** Row where headers go (the HR formats keep a title above them). */
  headerRow?: number;
  headers: string[];
  rows: (string | number | boolean | null | undefined)[][];
  widths?: number[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Builds a workbook laid out like the HR team's Excel formats. ISO date strings become real Excel dates. */
export async function buildWorkbook(spec: SheetSpec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HR & Payroll';
  const ws = wb.addWorksheet(spec.sheetName);
  const headerRow = spec.headerRow ?? 1;
  if (spec.title) {
    ws.getCell('A2').value = spec.title;
    ws.getCell('A2').font = { bold: true, size: 14 };
  }
  const head = ws.getRow(headerRow);
  spec.headers.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E3B3A' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  });
  head.height = 32;
  spec.rows.forEach((r, ri) => {
    const row = ws.getRow(headerRow + 1 + ri);
    r.forEach((v, ci) => {
      const cell = row.getCell(ci + 1);
      if (typeof v === 'string' && DATE_RE.test(v)) {
        cell.value = new Date(`${v}T00:00:00Z`);
        cell.numFmt = 'dd-mmm-yyyy';
      } else {
        cell.value = v === undefined || v === null || v === '' ? '—' : v;
      }
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });
  });
  spec.headers.forEach((_, i) => (ws.getColumn(i + 1).width = spec.widths?.[i] ?? 18));
  ws.views = [{ state: 'frozen', ySplit: headerRow }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
