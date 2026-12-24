/** Minimal zero-dependency PDF 1.4 table report builder (A4 landscape). */

export interface PdfReportSpec {
  title: string;
  subtitle?: string;
  headers: string[];
  widths?: number[]; // relative weights
  rows: (string | number | null | undefined)[][];
}

function pdfEscape(input: string): string {
  return input
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1)}~`;
}

export function buildPdfReport(spec: PdfReportSpec): Buffer {
  const pageWidth = 842; // A4 landscape
  const pageHeight = 595;
  const margin = 32;
  const usableWidth = pageWidth - margin * 2;
  const colCount = Math.max(1, spec.headers.length);
  const weights = spec.widths && spec.widths.length === colCount ? spec.widths : Array(colCount).fill(1);
  const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
  const colWidths = weights.map((w) => (w / weightSum) * usableWidth);

  const rowHeight = 18;
  const headerTop = pageHeight - 92;
  const bottomLimit = 38;
  const rowsPerPage = Math.max(1, Math.floor((headerTop - 22 - bottomLimit) / rowHeight));
  const totalPages = Math.max(1, Math.ceil(Math.max(1, spec.rows.length) / rowsPerPage));

  const pageStreams: string[] = [];

  for (let p = 0; p < totalPages; p++) {
    const chunk = spec.rows.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    const cmds: string[] = [];

    // Title
    cmds.push('BT');
    cmds.push('/F2 14 Tf');
    cmds.push(`0.05 0.23 0.23 rg`);
    cmds.push(`${margin} ${pageHeight - 40} Td`);
    cmds.push(`(${pdfEscape(spec.title)}) Tj`);
    cmds.push('ET');

    if (spec.subtitle) {
      cmds.push('BT');
      cmds.push('/F1 9 Tf');
      cmds.push('0.35 0.42 0.40 rg');
      cmds.push(`${margin} ${pageHeight - 56} Td`);
      cmds.push(`(${pdfEscape(spec.subtitle)}) Tj`);
      cmds.push('ET');
    }

    // Table header bar
    cmds.push('0.05 0.42 0.39 rg');
    cmds.push(`${margin} ${headerTop - 16} ${usableWidth.toFixed(2)} 18 re f`);

    let x = margin + 4;
    for (let c = 0; c < colCount; c++) {
      const maxChars = Math.max(4, Math.floor((colWidths[c] - 8) / 5.2));
      cmds.push('BT');
      cmds.push('/F2 8 Tf');
      cmds.push('1 1 1 rg');
      cmds.push(`${x.toFixed(2)} ${headerTop - 10} Td`);
      cmds.push(`(${pdfEscape(truncate(String(spec.headers[c] ?? ''), maxChars))}) Tj`);
      cmds.push('ET');
      x += colWidths[c];
    }

    // Data rows
    if (chunk.length === 0) {
      cmds.push('BT');
      cmds.push('/F1 9 Tf');
      cmds.push('0.4 0.45 0.44 rg');
      cmds.push(`${margin + 4} ${headerTop - 34} Td`);
      cmds.push('(No records matched the selected filters.) Tj');
      cmds.push('ET');
    } else {
      chunk.forEach((row, idx) => {
        const y = headerTop - 16 - (idx + 1) * rowHeight;
        if (idx % 2 === 1) {
          cmds.push('0.96 0.97 0.96 rg');
          cmds.push(`${margin} ${y} ${usableWidth.toFixed(2)} ${rowHeight} re f`);
        }
        cmds.push('0.86 0.89 0.87 RG 0.4 w');
        cmds.push(`${margin} ${y} m ${(margin + usableWidth).toFixed(2)} ${y} l S`);

        let cx = margin + 4;
        for (let c = 0; c < colCount; c++) {
          const val = row[c] === null || row[c] === undefined || row[c] === '' ? '-' : String(row[c]);
          const maxChars = Math.max(4, Math.floor((colWidths[c] - 8) / 4.7));
          cmds.push('BT');
          cmds.push('/F1 8 Tf');
          cmds.push('0.11 0.16 0.15 rg');
          cmds.push(`${cx.toFixed(2)} ${y + 5} Td`);
          cmds.push(`(${pdfEscape(truncate(val, maxChars))}) Tj`);
          cmds.push('ET');
          cx += colWidths[c];
        }
      });
    }

    // Footer
    cmds.push('BT');
    cmds.push('/F1 8 Tf');
    cmds.push('0.45 0.5 0.48 rg');
    cmds.push(`${margin} 20 Td`);
    cmds.push(`(Page ${p + 1} of ${totalPages}  |  Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC) Tj`);
    cmds.push('ET');

    pageStreams.push(cmds.join('\n'));
  }

  // Assemble PDF objects: 1=Catalog, 2=Pages, 3=Font F1, 4=Font F2, then pairs of (Page, Content)
  const objects: string[] = [];
  const pageObjNums: number[] = [];
  for (let i = 0; i < pageStreams.length; i++) {
    pageObjNums.push(5 + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');

  pageStreams.forEach((stream, i) => {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    const streamLen = Buffer.byteLength(stream, 'utf8');
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj`,
    );
    objects.push(`${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}\nendstream\nendobj`);
  });

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let body = header;
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += `${obj}\n`;
  }
  const xrefStart = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}

export interface ConveyanceBillEntry {
  date: string;
  from: string;
  to: string;
  purpose: string;
  transportMode: string;
  note?: string | null;
  isFixedConveyance?: boolean;
  amount: number;
}

export interface ConveyanceBillSpec {
  companyName?: string;
  voucherTitle?: string;
  date: string;
  employeeNo: string;
  employeeName: string;
  designation: string;
  department: string;
  projectName: string;
  entries: ConveyanceBillEntry[];
  totalAmount: number;
  preparedBy?: string;
}

/** Builds an official A4 portrait Conveyance Bill PDF voucher with header, metadata, table, total & signature blocks. */
export function buildConveyanceBillPdf(spec: ConveyanceBillSpec): Buffer {
  const pageWidth = 595; // A4 portrait
  const pageHeight = 842;
  const margin = 34;
  const usableWidth = pageWidth - margin * 2;
  const colWidths = [24, 62, 68, 76, 114, 96, 36, 51]; // sum = 527 = 595 - 68
  const headers = ['SL', 'Date', 'From', 'To', 'Purpose', 'Transport Mode', 'Note', 'Amount'];
  const rowHeight = 20;
  const firstTableTop = pageHeight - 196;
  const nextTableTop = pageHeight - 92;
  const bottomReserved = 108;

  const firstPageCap = Math.max(1, Math.floor((firstTableTop - 22 - bottomReserved) / rowHeight));
  const nextPageCap = Math.max(1, Math.floor((nextTableTop - 22 - bottomReserved) / rowHeight));

  const pages: ConveyanceBillEntry[][] = [];
  if (spec.entries.length <= firstPageCap) {
    pages.push(spec.entries);
  } else {
    pages.push(spec.entries.slice(0, firstPageCap));
    for (let idx = firstPageCap; idx < spec.entries.length; idx += nextPageCap) {
      pages.push(spec.entries.slice(idx, idx + nextPageCap));
    }
  }

  const pageStreams: string[] = [];
  let runningSl = 1;

  for (let p = 0; p < pages.length; p++) {
    const chunk = pages[p];
    const cmds: string[] = [];
    const topY = p === 0 ? firstTableTop : nextTableTop;

    // Company Header
    cmds.push('0.18 0.30 0.87 rg');
    cmds.push(`${margin} ${pageHeight - 54} ${usableWidth} 26 re f`);
    cmds.push('BT /F2 12 Tf 1 1 1 rg');
    cmds.push(`${margin + 10} ${pageHeight - 45} Td`);
    cmds.push(`(${pdfEscape(spec.companyName ?? 'SMART PROPERTIES LIMITED')}) Tj ET`);

    cmds.push('BT /F2 11 Tf 0.12 0.16 0.23 rg');
    cmds.push(`${margin} ${pageHeight - 74} Td`);
    cmds.push(`(${pdfEscape(spec.voucherTitle ?? 'CONVEYANCE & MOVEMENT BILL VOUCHER')}) Tj ET`);

    if (p === 0) {
      // Metadata grid box
      cmds.push('0.96 0.97 0.99 rg');
      cmds.push(`${margin} ${pageHeight - 178} ${usableWidth} 92 re f`);
      cmds.push('0.80 0.84 0.90 RG 0.7 w');
      cmds.push(`${margin} ${pageHeight - 178} ${usableWidth} 92 re S`);

      const metaRows: [string, string, string, string][] = [
        ['Employee Name:', `${spec.employeeName} (${spec.employeeNo})`, 'Date / Period:', spec.date],
        ['Designation:', spec.designation, 'Department:', spec.department],
        ['Unit Name:', spec.projectName, 'Generated:', new Date().toISOString().slice(0, 10)],
      ];
      metaRows.forEach(([k1, v1, k2, v2], mi) => {
        const ly = pageHeight - 106 - mi * 26;
        cmds.push(`BT /F2 8.5 Tf 0.35 0.42 0.52 rg ${margin + 10} ${ly} Td (${pdfEscape(k1)}) Tj ET`);
        cmds.push(`BT /F1 9 Tf 0.10 0.14 0.20 rg ${margin + 92} ${ly} Td (${pdfEscape(truncate(v1, 28))}) Tj ET`);
        cmds.push(`BT /F2 8.5 Tf 0.35 0.42 0.52 rg ${margin + 285} ${ly} Td (${pdfEscape(k2)}) Tj ET`);
        cmds.push(`BT /F1 9 Tf 0.10 0.14 0.20 rg ${margin + 356} ${ly} Td (${pdfEscape(truncate(v2, 26))}) Tj ET`);
      });
    }

    // Table header bar
    cmds.push('0.12 0.16 0.23 rg');
    cmds.push(`${margin} ${topY - 18} ${usableWidth} 18 re f`);
    let hx = margin + 4;
    headers.forEach((h, hi) => {
      const maxChars = Math.max(2, Math.floor((colWidths[hi] - 6) / 4.8));
      cmds.push(`BT /F2 8 Tf 1 1 1 rg ${hx.toFixed(1)} ${topY - 12} Td (${pdfEscape(truncate(h, maxChars))}) Tj ET`);
      hx += colWidths[hi];
    });

    if (chunk.length === 0) {
      cmds.push(`BT /F1 9 Tf 0.4 0.45 0.5 rg ${margin + 8} ${topY - 36} Td (No movement entries recorded.) Tj ET`);
    } else {
      chunk.forEach((entry, ei) => {
        const y = topY - 18 - (ei + 1) * rowHeight;
        if (ei % 2 === 1) {
          cmds.push(`0.97 0.98 0.99 rg ${margin} ${y} ${usableWidth} ${rowHeight} re f`);
        }
        cmds.push(`0.85 0.88 0.92 RG 0.4 w ${margin} ${y} m ${margin + usableWidth} ${y} l S`);
        const vals = [
          String(runningSl++),
          entry.date,
          entry.from,
          entry.to,
          entry.purpose,
          entry.transportMode,
          entry.note ? 'Yes' : '-',
          entry.isFixedConveyance ? 'Fixed' : entry.amount.toFixed(2),
        ];
        let cx = margin + 4;
        vals.forEach((val, ci) => {
          const maxChars = Math.max(2, Math.floor((colWidths[ci] - 6) / 4.5));
          cmds.push(`BT /F1 8 Tf 0.10 0.14 0.20 rg ${cx.toFixed(1)} ${y + 6} Td (${pdfEscape(truncate(val, maxChars))}) Tj ET`);
          cx += colWidths[ci];
        });
      });
    }

    // Total bar & signature blocks on final page
    if (p === pages.length - 1) {
      const totalY = topY - 18 - Math.max(1, chunk.length) * rowHeight - 24;
      cmds.push(`0.93 0.95 1.00 rg ${margin} ${totalY} ${usableWidth} 22 re f`);
      cmds.push(`0.18 0.30 0.87 RG 0.8 w ${margin} ${totalY} ${usableWidth} 22 re S`);
      cmds.push(`BT /F2 9.5 Tf 0.10 0.14 0.20 rg ${margin + 10} ${totalY + 7} Td (TOTAL CONVEYANCE AMOUNT) Tj ET`);
      cmds.push(`BT /F2 10 Tf 0.18 0.30 0.87 rg ${margin + usableWidth - 110} ${totalY + 7} Td (BDT ${spec.totalAmount.toFixed(2)}) Tj ET`);

      const sigY = 58;
      const sigBlocks = [
        { label: 'Prepared by', sub: spec.preparedBy ?? spec.employeeName, x: margin },
        { label: 'Checked by', sub: 'Accounts / HR', x: margin + 185 },
        { label: 'Approved by', sub: 'Authorized Signatory', x: margin + 370 },
      ];
      sigBlocks.forEach((sb) => {
        cmds.push(`0.45 0.50 0.58 RG 0.6 w ${sb.x} ${sigY + 18} m ${sb.x + 150} ${sigY + 18} l S`);
        cmds.push(`BT /F2 8.5 Tf 0.15 0.20 0.28 rg ${sb.x} ${sigY + 6} Td (${pdfEscape(sb.label)}) Tj ET`);
        cmds.push(`BT /F1 7.5 Tf 0.45 0.50 0.58 rg ${sb.x} ${sigY - 5} Td (${pdfEscape(truncate(sb.sub, 28))}) Tj ET`);
      });
    }

    cmds.push(`BT /F1 7.5 Tf 0.5 0.55 0.6 rg ${margin} 22 Td (Page ${p + 1} of ${pages.length}  |  Direct submission - no approval workflow required) Tj ET`);
    pageStreams.push(cmds.join('\n'));
  }

  const objects: string[] = [];
  const pageObjNums = pageStreams.map((_, i) => 5 + i * 2);
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj');

  pageStreams.forEach((stream, i) => {
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj`,
    );
    objects.push(`${contentId} 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj`);
  });

  const offsets: number[] = [0];
  let body = '%PDF-1.4\n';
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += `${obj}\n`;
  }
  const xrefStart = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  return Buffer.from(`${body}${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`, 'utf8');
}
