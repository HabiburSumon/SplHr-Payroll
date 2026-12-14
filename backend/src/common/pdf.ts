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
