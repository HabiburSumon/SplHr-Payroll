import * as ExcelJS from 'exceljs';
import { deflateRawSync } from 'zlib';
import { SPL_LOGO_BUFFER, SPL_LOGO_HEIGHT, SPL_LOGO_WIDTH } from './splLogoAsset';

/**
 * Single source of truth for the official Smart Properties Limited letterhead ("Pad")
 * mirrored from `Pad-Smart Properties-1.doc`. All Payroll and HR exports (PDF, DOCX,
 * Styled XLSX, Print HTML) consume this module so branding stays in sync.
 */
export const SMART_PROPERTIES_PAD = {
  companyName: 'Smart Properties Limited',
  tagline: '* Quality * Comfort * Luxury',
  dividerHex: '#2d4a7c',
  dividerRgb: [45 / 255, 74 / 255, 124 / 255] as [number, number, number],
  accentBlueHex: '#15549a',
  accentRedHex: '#e1251b',
  footerLine1:
    'Jahir Smart Tower, 205/1-205/1/A, West Kafrul, Begum Rokeya Sharani, Mirpur, Dhaka-1207, Bangladesh.',
  footerLine2:
    'Tel: +880-9678-100500, Fax : +880-2-9141986, E-mail: info@smartpropertiesbd.com, www.smartpropertiesbd.com',
  marginsIn: {
    top: 1.45,
    right: 0.65,
    bottom: 1.05,
    left: 0.65,
  },
  marginsPt: {
    top: 104.4, // 1.45 in
    right: 46.8, // 0.65 in
    bottom: 75.6, // 1.05 in
    left: 46.8, // 0.65 in
  },
  marginsTwips: {
    top: 2088, // 1.45 in
    right: 936, // 0.65 in
    bottom: 1512, // 1.05 in
    left: 936, // 0.65 in
    header: 420,
    footer: 360,
  },
  logo: {
    buffer: SPL_LOGO_BUFFER,
    width: SPL_LOGO_WIDTH,
    height: SPL_LOGO_HEIGHT,
  },
} as const;

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const PDF_MIME = 'application/pdf';
export const CSV_MIME = 'text/csv; charset=utf-8';

// ------------------------------------------------------------------ Shared text helpers

function pdfEscape(input: string): string {
  return String(input ?? '')
    .replace(/[^\x20-\x7e]/g, (ch) => (ch === '৳' ? 'BDT ' : '?'))
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function xmlEscape(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(text: string, maxChars: number): string {
  const s = String(text ?? '');
  if (s.length <= maxChars) return s;
  if (maxChars <= 2) return s.slice(0, maxChars);
  return `${s.slice(0, maxChars - 1)}~`;
}

function formatMoney(n: number): string {
  return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function numVal(v: string | number | null | undefined): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) return Number(cleaned);
  }
  return 0;
}

// ------------------------------------------------------------------ PDF low-level helpers

interface PdfPageSpec {
  width: number;
  height: number;
  stream: string;
}

function drawFadingDividerRule(x: number, y: number, width: number, height = 1.6): string {
  const steps = 28;
  const segW = width / steps;
  const [r, g, b] = SMART_PROPERTIES_PAD.dividerRgb;
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    // Solid navy on the left, fading cleanly to white/transparent on the right
    const alpha = Math.max(0, 1 - Math.pow(i / (steps - 1), 1.45));
    const rr = r * alpha + 1 * (1 - alpha);
    const gg = g * alpha + 1 * (1 - alpha);
    const bb = b * alpha + 1 * (1 - alpha);
    out.push(`${rr.toFixed(3)} ${gg.toFixed(3)} ${bb.toFixed(3)} rg`);
    out.push(`${(x + i * segW).toFixed(2)} ${y.toFixed(2)} ${(segW + 0.35).toFixed(2)} ${height.toFixed(2)} re f`);
  }
  return out.join('\n');
}

function drawPdfLetterheadChrome(
  pageWidth: number,
  pageHeight: number,
  pageNum: number,
  totalPages: number,
  letterhead: boolean,
): string[] {
  const cmds: string[] = [];
  const left = SMART_PROPERTIES_PAD.marginsPt.left;
  const right = pageWidth - SMART_PROPERTIES_PAD.marginsPt.right;
  const usable = right - left;

  if (letterhead) {
    // Header logo top-left (square 200x200 JPEG rendered cleanly inside top safe zone)
    const logoSize = 64;
    const logoY = pageHeight - 24 - logoSize;
    cmds.push(`q ${logoSize} 0 0 ${logoSize} ${left.toFixed(2)} ${logoY.toFixed(2)} cm /Im1 Do Q`);

    // Subtle company name + tagline echo beside logo for crisp vector legibility when zoomed
    cmds.push('BT /F2 13.5 Tf 0.08 0.22 0.45 rg');
    cmds.push(`${(left + logoSize + 10).toFixed(2)} ${(logoY + 37).toFixed(2)} Td`);
    cmds.push(`(${pdfEscape(SMART_PROPERTIES_PAD.companyName)}) Tj ET`);

    cmds.push('BT /F3 9.2 Tf 0.08 0.33 0.60 rg');
    cmds.push(`${(left + logoSize + 10).toFixed(2)} ${(logoY + 22).toFixed(2)} Td`);
    cmds.push(`(${pdfEscape(SMART_PROPERTIES_PAD.tagline)}) Tj ET`);

    // Horizontal fading navy divider beneath header
    cmds.push(drawFadingDividerRule(left, pageHeight - 94, usable, 1.8));

    // Footer divider line
    cmds.push('0.78 0.82 0.88 RG 0.6 w');
    cmds.push(`${left.toFixed(2)} 56 m ${right.toFixed(2)} 56 l S`);

    // Centered 2-line official address footer
    const l1 = SMART_PROPERTIES_PAD.footerLine1;
    const l2 = SMART_PROPERTIES_PAD.footerLine2;
    const l1EstW = l1.length * 3.7;
    const l2EstW = l2.length * 3.55;
    cmds.push('BT /F1 7.4 Tf 0.20 0.26 0.35 rg');
    cmds.push(`${Math.max(left, (pageWidth - l1EstW) / 2).toFixed(2)} 43 Td`);
    cmds.push(`(${pdfEscape(l1)}) Tj ET`);

    cmds.push('BT /F1 7.2 Tf 0.28 0.35 0.45 rg');
    cmds.push(`${Math.max(left, (pageWidth - l2EstW) / 2).toFixed(2)} 32 Td`);
    cmds.push(`(${pdfEscape(l2)}) Tj ET`);
  }

  // Page X of Y + timestamp in bottom margin
  const pageLabel = `Page ${pageNum} of ${totalPages}`;
  const ts = `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  cmds.push('BT /F1 7.2 Tf 0.45 0.50 0.58 rg');
  cmds.push(`${left.toFixed(2)} 16 Td (${pdfEscape(ts)}) Tj ET`);
  cmds.push('BT /F2 7.5 Tf 0.30 0.36 0.46 rg');
  cmds.push(`${(right - pageLabel.length * 4.1).toFixed(2)} 16 Td (${pdfEscape(pageLabel)}) Tj ET`);

  return cmds;
}

interface EmbeddedJpeg {
  buffer: Buffer;
  width: number;
  height: number;
  colorSpace: 'DeviceRGB' | 'DeviceGray';
}

function parseJpegInfo(buf: Buffer): EmbeddedJpeg | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    // Skip padding FF bytes or standalone markers
    if (marker === 0xff || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd9)) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    const segLen = buf.readUInt16BE(i + 2);
    if (segLen < 2 || i + 2 + segLen > buf.length) return null;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      const comps = buf[i + 9];
      if (width > 0 && height > 0 && (comps === 3 || comps === 1)) {
        return { buffer: buf, width, height, colorSpace: comps === 1 ? 'DeviceGray' : 'DeviceRGB' };
      }
      return null;
    }
    i += 2 + segLen;
  }
  return null;
}

function assemblePdf(pages: PdfPageSpec[], embedLogo: boolean, extraImage?: EmbeddedJpeg | null): Buffer {
  // Objects: 1=Catalog, 2=Pages, 3=F1(Helvetica), 4=F2(Bold), 5=F3(Oblique), [6=Logo], [next=Photo], then Page/Content pairs
  const objects: (string | Buffer)[] = [];
  let nextObjId = 6;
  const logoObjId = embedLogo ? nextObjId++ : null;
  const photoObjId = extraImage ? nextObjId++ : null;
  const firstPageObj = nextObjId;
  const pageObjNums = pages.map((_, i) => firstPageObj + i * 2);

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`,
  );
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
  objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>\nendobj\n');

  if (embedLogo && logoObjId !== null) {
    const imgBuf = SMART_PROPERTIES_PAD.logo.buffer;
    const head = Buffer.from(
      `${logoObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${SMART_PROPERTIES_PAD.logo.width} /Height ${SMART_PROPERTIES_PAD.logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBuf.length} >>\nstream\n`,
      'ascii',
    );
    const tail = Buffer.from('\nendstream\nendobj\n', 'ascii');
    objects.push(Buffer.concat([head, imgBuf, tail]));
  }

  if (extraImage && photoObjId !== null) {
    const imgBuf = extraImage.buffer;
    const head = Buffer.from(
      `${photoObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${extraImage.width} /Height ${extraImage.height} /ColorSpace /${extraImage.colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBuf.length} >>\nstream\n`,
      'ascii',
    );
    const tail = Buffer.from('\nendstream\nendobj\n', 'ascii');
    objects.push(Buffer.concat([head, imgBuf, tail]));
  }

  const xObjEntries: string[] = [];
  if (logoObjId !== null) xObjEntries.push(`/Im1 ${logoObjId} 0 R`);
  if (photoObjId !== null) xObjEntries.push(`/Im2 ${photoObjId} 0 R`);
  const xObjRes = xObjEntries.length > 0 ? `/XObject << ${xObjEntries.join(' ')} >>` : '';
  pages.forEach((p, i) => {
    const pageId = firstPageObj + i * 2;
    const contentId = pageId + 1;
    const streamBuf = Buffer.from(p.stream, 'utf8');
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.width} ${p.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> ${xObjRes} >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      Buffer.concat([
        Buffer.from(`${contentId} 0 obj\n<< /Length ${streamBuf.length} >>\nstream\n`, 'ascii'),
        streamBuf,
        Buffer.from('\nendstream\nendobj\n', 'ascii'),
      ]),
    );
  });

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n', 'binary')];
  let byteOffset = chunks[0].length;
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(byteOffset);
    const b = typeof obj === 'string' ? Buffer.from(obj, 'utf8') : obj;
    chunks.push(b);
    byteOffset += b.length;
  }

  const xrefStart = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(xref + trailer, 'ascii'));
  return Buffer.concat(chunks);
}

// ------------------------------------------------------------------ Public PDF table report builder

export interface LetterheadTableReportSpec {
  title: string;
  subtitle?: string;
  metaPairs?: [string, string][];
  headers: string[];
  /** Relative column width weights. */
  widths?: number[];
  /** Column indices aligned right (typically numeric/amount columns). */
  rightAlignCols?: number[];
  /** Column indices summed as carry-over subtotals across pages and grand total on final page. */
  subtotalCols?: number[];
  rows: (string | number | null | undefined)[][];
  orientation?: 'portrait' | 'landscape';
  letterhead?: boolean;
  signatures?: { label: string; sub?: string }[];
}

export function buildLetterheadPdf(spec: LetterheadTableReportSpec): Buffer {
  const letterhead = spec.letterhead !== false;
  const landscape = (spec.orientation ?? 'landscape') === 'landscape';
  const pageWidth = landscape ? 842 : 595;
  const pageHeight = landscape ? 595 : 842;
  const left = SMART_PROPERTIES_PAD.marginsPt.left;
  const right = pageWidth - SMART_PROPERTIES_PAD.marginsPt.right;
  const usable = right - left;
  const topSafe = letterhead ? pageHeight - SMART_PROPERTIES_PAD.marginsPt.top : pageHeight - 40;
  const bottomSafe = letterhead ? SMART_PROPERTIES_PAD.marginsPt.bottom : 38;

  const colCount = Math.max(1, spec.headers.length);
  const weights = spec.widths && spec.widths.length === colCount ? spec.widths : Array(colCount).fill(1);
  const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
  const colWidths = weights.map((w) => (w / weightSum) * usable);
  const rightSet = new Set(spec.rightAlignCols ?? []);
  const subCols = spec.subtotalCols ?? [];
  const hasSubtotals = subCols.length > 0;

  const rowHeight = 18;
  const headerBarH = 20;
  const firstMetaH = spec.metaPairs?.length ? Math.ceil(spec.metaPairs.length / 2) * 14 + 14 : 0;
  const firstTitleBlock = 40 + firstMetaH;
  const nextTitleBlock = 26;
  const carryBannerH = hasSubtotals ? 18 : 0;
  const sigBlockH = spec.signatures?.length ? 56 : 0;

  const firstCap = Math.max(1, Math.floor((topSafe - firstTitleBlock - headerBarH - bottomSafe - carryBannerH) / rowHeight));
  const nextCap = Math.max(1, Math.floor((topSafe - nextTitleBlock - headerBarH - bottomSafe - carryBannerH * 2) / rowHeight));

  const chunks: (string | number | null | undefined)[][][] = [];
  if (spec.rows.length <= firstCap) {
    chunks.push(spec.rows);
  } else {
    chunks.push(spec.rows.slice(0, firstCap));
    for (let i = firstCap; i < spec.rows.length; i += nextCap) {
      chunks.push(spec.rows.slice(i, i + nextCap));
    }
  }

  const runningTotals = new Map<number, number>(subCols.map((c) => [c, 0]));
  const pages: PdfPageSpec[] = [];

  chunks.forEach((chunk, p) => {
    const isLast = p === chunks.length - 1;
    const cmds = drawPdfLetterheadChrome(pageWidth, pageHeight, p + 1, chunks.length, letterhead);

    let y = topSafe;
    // Title
    cmds.push('BT /F2 13 Tf 0.11 0.16 0.23 rg');
    cmds.push(`${left.toFixed(2)} ${(y - 12).toFixed(2)} Td (${pdfEscape(spec.title)}) Tj ET`);
    y -= 18;

    if (spec.subtitle) {
      cmds.push('BT /F1 8.5 Tf 0.35 0.42 0.50 rg');
      cmds.push(`${left.toFixed(2)} ${(y - 8).toFixed(2)} Td (${pdfEscape(spec.subtitle)}) Tj ET`);
      y -= 16;
    }

    if (p === 0 && spec.metaPairs?.length) {
      const boxH = Math.ceil(spec.metaPairs.length / 2) * 14 + 8;
      cmds.push(`0.96 0.97 0.99 rg ${left.toFixed(2)} ${(y - boxH).toFixed(2)} ${usable.toFixed(2)} ${boxH} re f`);
      cmds.push(`0.82 0.86 0.92 RG 0.5 w ${left.toFixed(2)} ${(y - boxH).toFixed(2)} ${usable.toFixed(2)} ${boxH} re S`);
      spec.metaPairs.forEach(([k, v], idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const mx = left + 8 + col * (usable / 2);
        const my = y - 13 - row * 14;
        cmds.push(`BT /F2 7.8 Tf 0.30 0.37 0.47 rg ${mx.toFixed(2)} ${my.toFixed(2)} Td (${pdfEscape(k)}:) Tj ET`);
        cmds.push(`BT /F1 8 Tf 0.10 0.15 0.22 rg ${(mx + 92).toFixed(2)} ${my.toFixed(2)} Td (${pdfEscape(truncate(v, 42))}) Tj ET`);
      });
      y -= boxH + 8;
    }

    // Carry-over from previous page
    if (p > 0 && hasSubtotals) {
      cmds.push(`0.94 0.96 0.99 rg ${left.toFixed(2)} ${(y - 16).toFixed(2)} ${usable.toFixed(2)} 16 re f`);
      let cx = left;
      colWidths.forEach((cw, ci) => {
        if (ci === 0) {
          cmds.push(`BT /F2 7.5 Tf 0.18 0.29 0.49 rg ${(cx + 4).toFixed(2)} ${(y - 11).toFixed(2)} Td (Brought Forward) Tj ET`);
        } else if (runningTotals.has(ci)) {
          const val = formatMoney(runningTotals.get(ci) ?? 0);
          cmds.push(`BT /F2 7.5 Tf 0.18 0.29 0.49 rg ${(cx + cw - val.length * 4.1 - 4).toFixed(2)} ${(y - 11).toFixed(2)} Td (${pdfEscape(val)}) Tj ET`);
        }
        cx += cw;
      });
      y -= 18;
    }

    // Repeated table header bar
    cmds.push(`0.176 0.290 0.486 rg ${left.toFixed(2)} ${(y - headerBarH).toFixed(2)} ${usable.toFixed(2)} ${headerBarH} re f`);
    let hx = left;
    spec.headers.forEach((h, ci) => {
      const cw = colWidths[ci];
      const maxChars = Math.max(3, Math.floor((cw - 8) / 4.6));
      const text = truncate(h, maxChars);
      const tx = rightSet.has(ci) ? hx + cw - text.length * 4.2 - 5 : hx + 5;
      cmds.push(`BT /F2 7.5 Tf 1 1 1 rg ${Math.max(hx + 2, tx).toFixed(2)} ${(y - 13).toFixed(2)} Td (${pdfEscape(text)}) Tj ET`);
      hx += cw;
    });
    y -= headerBarH;

    if (chunk.length === 0) {
      cmds.push(`BT /F1 8.5 Tf 0.42 0.48 0.56 rg ${(left + 8).toFixed(2)} ${(y - 18).toFixed(2)} Td (No records matched the selected filters.) Tj ET`);
      y -= 26;
    } else {
      chunk.forEach((row, ri) => {
        y -= rowHeight;
        if (ri % 2 === 1) {
          cmds.push(`0.97 0.98 0.99 rg ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} ${rowHeight} re f`);
        }
        cmds.push(`0.86 0.89 0.93 RG 0.35 w ${left.toFixed(2)} ${y.toFixed(2)} m ${right.toFixed(2)} ${y.toFixed(2)} l S`);

        let cx = left;
        for (let ci = 0; ci < colCount; ci++) {
          const cw = colWidths[ci];
          const raw = row[ci];
          if (runningTotals.has(ci)) {
            runningTotals.set(ci, (runningTotals.get(ci) ?? 0) + numVal(raw));
          }
          const str =
            raw === null || raw === undefined || raw === ''
              ? '-'
              : typeof raw === 'number' && rightSet.has(ci)
                ? formatMoney(raw)
                : String(raw);
          const maxChars = Math.max(3, Math.floor((cw - 8) / 4.2));
          const text = truncate(str, maxChars);
          const tx = rightSet.has(ci) ? cx + cw - text.length * 3.9 - 5 : cx + 5;
          cmds.push(`BT /F1 7.3 Tf 0.11 0.15 0.21 rg ${Math.max(cx + 2, tx).toFixed(2)} ${(y + 6).toFixed(2)} Td (${pdfEscape(text)}) Tj ET`);
          cx += cw;
        }
      });
    }

    // Carry-over / Grand Total row
    if (hasSubtotals && spec.rows.length > 0) {
      y -= 18;
      cmds.push(`0.92 0.95 0.99 rg ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} 18 re f`);
      cmds.push(`0.176 0.290 0.486 RG 0.7 w ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} 18 re S`);
      let cx = left;
      colWidths.forEach((cw, ci) => {
        if (ci === 0) {
          const lbl = isLast ? 'GRAND TOTAL' : 'Carried Forward';
          cmds.push(`BT /F2 7.6 Tf 0.11 0.18 0.30 rg ${(cx + 5).toFixed(2)} ${(y + 6).toFixed(2)} Td (${lbl}) Tj ET`);
        } else if (runningTotals.has(ci)) {
          const val = formatMoney(runningTotals.get(ci) ?? 0);
          cmds.push(`BT /F2 7.6 Tf 0.11 0.18 0.30 rg ${Math.max(cx + 2, cx + cw - val.length * 4.2 - 5).toFixed(2)} ${(y + 6).toFixed(2)} Td (${pdfEscape(val)}) Tj ET`);
        }
        cx += cw;
      });
    }

    if (isLast && spec.signatures?.length) {
      const sigY = Math.max(bottomSafe + 12, y - sigBlockH);
      const count = spec.signatures.length;
      const slotW = usable / count;
      spec.signatures.forEach((sig, si) => {
        const sx = left + si * slotW + 8;
        const lineW = Math.min(160, slotW - 24);
        cmds.push(`0.42 0.48 0.56 RG 0.6 w ${sx.toFixed(2)} ${(sigY + 18).toFixed(2)} m ${(sx + lineW).toFixed(2)} ${(sigY + 18).toFixed(2)} l S`);
        cmds.push(`BT /F2 8 Tf 0.12 0.18 0.26 rg ${sx.toFixed(2)} ${(sigY + 7).toFixed(2)} Td (${pdfEscape(sig.label)}) Tj ET`);
        if (sig.sub) {
          cmds.push(`BT /F1 7.1 Tf 0.42 0.48 0.56 rg ${sx.toFixed(2)} ${(sigY - 3).toFixed(2)} Td (${pdfEscape(truncate(sig.sub, 30))}) Tj ET`);
        }
      });
    }

    pages.push({ width: pageWidth, height: pageHeight, stream: cmds.join('\n') });
  });

  return assemblePdf(pages, letterhead);
}

// ------------------------------------------------------------------ Multi-section PDF builder (e.g., Project Wise Salary sheets + final Grand Total Summary)

export interface PdfTableSection {
  title: string;
  subtitle?: string;
  headers: string[];
  widths?: number[];
  rightAlignCols?: number[];
  subtotalCols?: number[];
  totalLabel?: string;
  wordsBanner?: string;
  rows: (string | number | null | undefined)[][];
  signatures?: { label: string; sub?: string }[];
  fontSize?: number;
  integerMoney?: boolean;
}

function formatPdfNum(n: number, integerMoney: boolean): string {
  const v = Number(n || 0);
  if (integerMoney) {
    const r = Math.round(v);
    if (r === 0) return '-';
    return r < 0 ? `(${Math.abs(r).toLocaleString('en-US')})` : r.toLocaleString('en-US');
  }
  return formatMoney(v);
}

export function buildMultiSectionLetterheadPdf(
  sections: PdfTableSection[],
  options?: { orientation?: 'portrait' | 'landscape'; letterhead?: boolean },
): Buffer {
  const letterhead = options?.letterhead !== false;
  const landscape = (options?.orientation ?? 'landscape') === 'landscape';
  const pageWidth = landscape ? 842 : 595;
  const pageHeight = landscape ? 595 : 842;
  const left = letterhead ? SMART_PROPERTIES_PAD.marginsPt.left : 28;
  const right = pageWidth - (letterhead ? SMART_PROPERTIES_PAD.marginsPt.right : 28);
  const usable = right - left;
  const topSafe = letterhead ? pageHeight - SMART_PROPERTIES_PAD.marginsPt.top : pageHeight - 30;
  const bottomSafe = letterhead ? SMART_PROPERTIES_PAD.marginsPt.bottom : 30;

  interface ChunkPlan {
    sec: PdfTableSection;
    chunk: (string | number | null | undefined)[][];
    secPageIdx: number;
    secPageCount: number;
    colWidths: number[];
    rightSet: Set<number>;
    subCols: number[];
    runningStart: Map<number, number>;
    runningEnd: Map<number, number>;
  }

  const rowHeight = 16;
  const headerBarH = 22;
  const plans: ChunkPlan[] = [];

  for (const sec of sections) {
    const colCount = Math.max(1, sec.headers.length);
    const weights = sec.widths && sec.widths.length === colCount ? sec.widths : Array(colCount).fill(1);
    const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
    const colWidths = weights.map((w) => (w / weightSum) * usable);
    const rightSet = new Set(sec.rightAlignCols ?? []);
    const subCols = sec.subtotalCols ?? [];
    const hasSub = subCols.length > 0;
    const wordsH = sec.wordsBanner ? 20 : 0;
    const sigH = sec.signatures?.length ? 52 : 0;
    const firstOverhead = 36 + headerBarH + (hasSub ? 18 : 0) + wordsH + sigH;
    const nextOverhead = 28 + headerBarH + (hasSub ? 36 : 0) + wordsH + sigH;

    const firstCap = Math.max(1, Math.floor((topSafe - bottomSafe - firstOverhead) / rowHeight));
    const nextCap = Math.max(1, Math.floor((topSafe - bottomSafe - nextOverhead) / rowHeight));

    const chunks: (string | number | null | undefined)[][][] = [];
    if (sec.rows.length <= firstCap) {
      chunks.push(sec.rows);
    } else {
      chunks.push(sec.rows.slice(0, firstCap));
      for (let i = firstCap; i < sec.rows.length; i += nextCap) {
        chunks.push(sec.rows.slice(i, i + nextCap));
      }
    }

    const running = new Map<number, number>(subCols.map((c) => [c, 0]));
    chunks.forEach((chunk, ci) => {
      const runningStart = new Map(running);
      for (const row of chunk) {
        for (const col of subCols) {
          running.set(col, (running.get(col) ?? 0) + numVal(row[col]));
        }
      }
      plans.push({
        sec,
        chunk,
        secPageIdx: ci,
        secPageCount: chunks.length,
        colWidths,
        rightSet,
        subCols,
        runningStart,
        runningEnd: new Map(running),
      });
    });
  }

  const totalPages = Math.max(1, plans.length);
  const pages: PdfPageSpec[] = [];

  plans.forEach((pl, globalIdx) => {
    const { sec, chunk, secPageIdx, secPageCount, colWidths, rightSet, subCols, runningStart, runningEnd } = pl;
    const isLastSecPage = secPageIdx === secPageCount - 1;
    const fs = sec.fontSize ?? 6.2;
    const charW = fs * 0.56;
    const intMoney = sec.integerMoney !== false;
    const hasSub = subCols.length > 0;

    const cmds = drawPdfLetterheadChrome(pageWidth, pageHeight, globalIdx + 1, totalPages, letterhead);
    let y = topSafe;

    // Section title & location subtitle
    cmds.push('BT /F2 11.5 Tf 0.09 0.14 0.22 rg');
    cmds.push(`${left.toFixed(2)} ${(y - 11).toFixed(2)} Td (${pdfEscape(sec.title)}) Tj ET`);
    y -= 16;

    if (sec.subtitle) {
      cmds.push('BT /F2 8.2 Tf 0.18 0.29 0.49 rg');
      cmds.push(`${left.toFixed(2)} ${(y - 7).toFixed(2)} Td (${pdfEscape(sec.subtitle)}) Tj ET`);
      y -= 14;
    }

    // Carry-over from previous page of same section
    if (secPageIdx > 0 && hasSub) {
      cmds.push(`0.94 0.96 0.99 rg ${left.toFixed(2)} ${(y - 15).toFixed(2)} ${usable.toFixed(2)} 15 re f`);
      let cx = left;
      colWidths.forEach((cw, ci) => {
        if (ci === 0) {
          cmds.push(`BT /F2 ${fs.toFixed(1)} Tf 0.18 0.29 0.49 rg ${(cx + 2).toFixed(2)} ${(y - 10).toFixed(2)} Td (B/F) Tj ET`);
        } else if (runningStart.has(ci)) {
          const val = truncate(formatPdfNum(runningStart.get(ci) ?? 0, intMoney), Math.max(2, Math.floor((cw - 4) / charW)));
          cmds.push(`BT /F2 ${fs.toFixed(1)} Tf 0.18 0.29 0.49 rg ${Math.max(cx + 1, cx + cw - val.length * charW - 2).toFixed(2)} ${(y - 10).toFixed(2)} Td (${pdfEscape(val)}) Tj ET`);
        }
        cx += cw;
      });
      y -= 17;
    }

    // Table header bar
    cmds.push(`0.176 0.290 0.486 rg ${left.toFixed(2)} ${(y - headerBarH).toFixed(2)} ${usable.toFixed(2)} ${headerBarH} re f`);
    let hx = left;
    sec.headers.forEach((h, ci) => {
      const cw = colWidths[ci];
      const maxChars = Math.max(2, Math.floor((cw - 4) / charW));
      const text = truncate(h, maxChars);
      const tx = rightSet.has(ci) ? hx + cw - text.length * charW - 2 : hx + 2;
      cmds.push(`BT /F2 ${fs.toFixed(1)} Tf 1 1 1 rg ${Math.max(hx + 1, tx).toFixed(2)} ${(y - 13).toFixed(2)} Td (${pdfEscape(text)}) Tj ET`);
      hx += cw;
    });
    y -= headerBarH;

    // Employee / Summary data rows
    if (chunk.length === 0) {
      cmds.push(`BT /F1 8 Tf 0.42 0.48 0.56 rg ${(left + 6).toFixed(2)} ${(y - 16).toFixed(2)} Td (No records.) Tj ET`);
      y -= 22;
    } else {
      chunk.forEach((row, ri) => {
        y -= rowHeight;
        if (ri % 2 === 1) {
          cmds.push(`0.97 0.98 0.99 rg ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} ${rowHeight} re f`);
        }
        cmds.push(`0.82 0.86 0.91 RG 0.35 w ${left.toFixed(2)} ${y.toFixed(2)} m ${right.toFixed(2)} ${y.toFixed(2)} l S`);

        let cx = left;
        for (let ci = 0; ci < sec.headers.length; ci++) {
          const cw = colWidths[ci];
          const raw = row[ci];
          const str =
            raw === null || raw === undefined || raw === ''
              ? '-'
              : typeof raw === 'number' && rightSet.has(ci)
                ? formatPdfNum(raw, intMoney)
                : String(raw);
          const maxChars = Math.max(2, Math.floor((cw - 4) / charW));
          const text = truncate(str, maxChars);
          const tx = rightSet.has(ci) ? cx + cw - text.length * charW - 2 : cx + 2;
          cmds.push(`BT /F1 ${fs.toFixed(1)} Tf 0.11 0.15 0.21 rg ${Math.max(cx + 1, tx).toFixed(2)} ${(y + 5.5).toFixed(2)} Td (${pdfEscape(text)}) Tj ET`);
          cx += cw;
        }
      });
    }

    // Section Total / Carried Forward row
    if (hasSub && sec.rows.length > 0) {
      y -= 17;
      cmds.push(`0.92 0.95 0.99 rg ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} 17 re f`);
      cmds.push(`0.176 0.290 0.486 RG 0.65 w ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} 17 re S`);
      const lbl = isLastSecPage ? (sec.totalLabel ?? 'TOTAL') : 'C/F';
      cmds.push(`BT /F2 ${fs.toFixed(1)} Tf 0.09 0.14 0.24 rg ${(left + 3).toFixed(2)} ${(y + 5.5).toFixed(2)} Td (${pdfEscape(lbl)}) Tj ET`);
      let cx = left;
      colWidths.forEach((cw, ci) => {
        if (runningEnd.has(ci)) {
          const val = truncate(formatPdfNum(runningEnd.get(ci) ?? 0, intMoney), Math.max(2, Math.floor((cw - 4) / charW)));
          cmds.push(`BT /F2 ${fs.toFixed(1)} Tf 0.09 0.14 0.24 rg ${Math.max(cx + 1, cx + cw - val.length * charW - 2).toFixed(2)} ${(y + 5.5).toFixed(2)} Td (${pdfEscape(val)}) Tj ET`);
        }
        cx += cw;
      });
    }

    // Yellow highlight bar for Total Payable in words (matching Excel workbook)
    if (isLastSecPage && sec.wordsBanner) {
      y -= 18;
      cmds.push(`1.0 0.98 0.65 rg ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} 16 re f`);
      cmds.push(`0.75 0.72 0.30 RG 0.5 w ${left.toFixed(2)} ${y.toFixed(2)} ${usable.toFixed(2)} 16 re S`);
      cmds.push(`BT /F2 7.5 Tf 0.09 0.14 0.22 rg ${(left + 5).toFixed(2)} ${(y + 5).toFixed(2)} Td (${pdfEscape(truncate(sec.wordsBanner, 130))}) Tj ET`);
    }

    // Signatures at bottom of last page of each section
    if (isLastSecPage && sec.signatures?.length) {
      const sigY = Math.max(bottomSafe + 8, y - 48);
      const count = sec.signatures.length;
      const slotW = usable / count;
      sec.signatures.forEach((sig, si) => {
        const sx = left + si * slotW + 8;
        const lineW = Math.min(150, slotW - 24);
        cmds.push(`0.42 0.48 0.56 RG 0.6 w ${sx.toFixed(2)} ${(sigY + 18).toFixed(2)} m ${(sx + lineW).toFixed(2)} ${(sigY + 18).toFixed(2)} l S`);
        cmds.push(`BT /F2 7.8 Tf 0.12 0.18 0.26 rg ${sx.toFixed(2)} ${(sigY + 7).toFixed(2)} Td (${pdfEscape(sig.label)}) Tj ET`);
        if (sig.sub) {
          cmds.push(`BT /F1 6.8 Tf 0.42 0.48 0.56 rg ${sx.toFixed(2)} ${(sigY - 2).toFixed(2)} Td (${pdfEscape(truncate(sig.sub, 30))}) Tj ET`);
        }
      });
    }

    pages.push({ width: pageWidth, height: pageHeight, stream: cmds.join('\n') });
  });

  return assemblePdf(pages, letterhead);
}

// ------------------------------------------------------------------ Payslip PDF builder (A4 Portrait)

export interface PayslipPdfItem {
  name: string;
  code?: string;
  amount: number;
  note?: string | null;
}

export interface PayslipPdfSpec {
  payslipNo: string;
  payRunNo: string;
  monthLabel: string;
  payStatus: string;
  paymentDate: string | null;
  paymentMethod: string;
  employeeNo: string;
  employeeName: string;
  email: string;
  business: string;
  department: string;
  designation: string;
  grade: string;
  employmentType: string;
  employeeStatus: string;
  joiningDate: string;
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountMasked?: string | null;
  workingDays: number;
  presentDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  lateDays: number;
  overtimeHours: number;
  conveyanceAmount: number;
  isFinalSettlement: boolean;
  earnings: PayslipPdfItem[];
  deductions: PayslipPdfItem[];
  grossEarnings: number;
  totalDeductions: number;
  netPay: number;
  amountInWords: string;
  notes?: string | null;
  letterhead?: boolean;
}

export function buildPayslipPdf(spec: PayslipPdfSpec): Buffer {
  const letterhead = spec.letterhead !== false;
  const pageWidth = 595; // A4 Portrait
  const pageHeight = 842;
  const left = SMART_PROPERTIES_PAD.marginsPt.left;
  const right = pageWidth - SMART_PROPERTIES_PAD.marginsPt.right;
  const usable = right - left;
  const topSafe = letterhead ? pageHeight - SMART_PROPERTIES_PAD.marginsPt.top : pageHeight - 40;
  const bottomSafe = letterhead ? SMART_PROPERTIES_PAD.marginsPt.bottom : 42;

  const cmds = drawPdfLetterheadChrome(pageWidth, pageHeight, 1, 1, letterhead);
  let y = topSafe;

  // Payslip title banner
  cmds.push(`0.94 0.96 0.99 rg ${left.toFixed(2)} ${(y - 34).toFixed(2)} ${usable.toFixed(2)} 34 re f`);
  cmds.push(`0.176 0.290 0.486 RG 0.8 w ${left.toFixed(2)} ${(y - 34).toFixed(2)} ${usable.toFixed(2)} 34 re S`);
  cmds.push(`BT /F2 12.5 Tf 0.11 0.18 0.31 rg ${(left + 12).toFixed(2)} ${(y - 16).toFixed(2)} Td (SALARY PAYSLIP${spec.isFinalSettlement ? ' - FINAL SETTLEMENT' : ''}) Tj ET`);
  cmds.push(`BT /F1 8.2 Tf 0.34 0.41 0.52 rg ${(left + 12).toFixed(2)} ${(y - 28).toFixed(2)} Td (Pay Period: ${pdfEscape(spec.monthLabel)}   |   Ref: ${pdfEscape(spec.payslipNo)}   |   Run: ${pdfEscape(spec.payRunNo)}) Tj ET`);
  const statusStr = spec.payStatus.toUpperCase();
  cmds.push(`BT /F2 8.5 Tf 0.18 0.30 0.55 rg ${(right - statusStr.length * 5.2 - 12).toFixed(2)} ${(y - 21).toFixed(2)} Td (${pdfEscape(statusStr)}) Tj ET`);
  y -= 44;

  // Employee Metadata Box
  const metaRows: [string, string, string, string][] = [
    ['Employee ID', spec.employeeNo, 'Employee Name', spec.employeeName],
    ['Business / Dept', `${spec.business} / ${spec.department}`, 'Designation / Grade', `${spec.designation}${spec.grade ? ` (${spec.grade})` : ''}`],
    ['Employment Type', spec.employmentType, 'Status / Joined', `${spec.employeeStatus} / ${spec.joiningDate}`],
    ['Payment Method', spec.paymentMethod, 'Payment Date', spec.paymentDate ?? 'Pending'],
    ['Bank / Branch', `${spec.bankName ?? '—'}${spec.bankBranch ? `, ${spec.bankBranch}` : ''}`, 'Account No.', spec.bankAccountMasked ?? '—'],
  ];
  const metaBoxH = metaRows.length * 17 + 10;
  cmds.push(`0.98 0.99 1.00 rg ${left.toFixed(2)} ${(y - metaBoxH).toFixed(2)} ${usable.toFixed(2)} ${metaBoxH} re f`);
  cmds.push(`0.82 0.86 0.92 RG 0.5 w ${left.toFixed(2)} ${(y - metaBoxH).toFixed(2)} ${usable.toFixed(2)} ${metaBoxH} re S`);
  metaRows.forEach(([k1, v1, k2, v2], idx) => {
    const ry = y - 14 - idx * 17;
    cmds.push(`BT /F2 7.5 Tf 0.34 0.41 0.51 rg ${(left + 8).toFixed(2)} ${ry.toFixed(2)} Td (${pdfEscape(k1)}:) Tj ET`);
    cmds.push(`BT /F1 7.8 Tf 0.10 0.14 0.22 rg ${(left + 84).toFixed(2)} ${ry.toFixed(2)} Td (${pdfEscape(truncate(v1, 29))}) Tj ET`);
    cmds.push(`BT /F2 7.5 Tf 0.34 0.41 0.51 rg ${(left + usable / 2 + 6).toFixed(2)} ${ry.toFixed(2)} Td (${pdfEscape(k2)}:) Tj ET`);
    cmds.push(`BT /F1 7.8 Tf 0.10 0.14 0.22 rg ${(left + usable / 2 + 88).toFixed(2)} ${ry.toFixed(2)} Td (${pdfEscape(truncate(v2, 27))}) Tj ET`);
  });
  y -= metaBoxH + 10;

  // Attendance summary strip
  const attStripH = 26;
  cmds.push(`0.96 0.97 0.98 rg ${left.toFixed(2)} ${(y - attStripH).toFixed(2)} ${usable.toFixed(2)} ${attStripH} re f`);
  cmds.push(`0.82 0.86 0.92 RG 0.5 w ${left.toFixed(2)} ${(y - attStripH).toFixed(2)} ${usable.toFixed(2)} ${attStripH} re S`);
  const attCols = [
    `Working Days: ${spec.workingDays}`,
    `Present: ${spec.presentDays}`,
    `Unpaid Leave: ${spec.unpaidLeaveDays}`,
    `Absent: ${spec.absentDays}`,
    `Late: ${spec.lateDays}`,
    `OT Hours: ${spec.overtimeHours}`,
  ];
  const attW = usable / attCols.length;
  attCols.forEach((txt, i) => {
    cmds.push(`BT /F2 7.2 Tf 0.24 0.31 0.42 rg ${(left + i * attW + 6).toFixed(2)} ${(y - 16).toFixed(2)} Td (${pdfEscape(txt)}) Tj ET`);
  });
  y -= attStripH + 12;

  // Side-by-side Earnings & Deductions tables
  const gap = 12;
  const halfW = (usable - gap) / 2;
  const maxRows = Math.max(spec.earnings.length, spec.deductions.length, 1);
  const itemRowH = 19;
  const tableTop = y;

  const drawSideTable = (sx: number, heading: string, items: PayslipPdfItem[], totalLabel: string, totalVal: number, isEarn: boolean) => {
    // Header
    cmds.push(`${isEarn ? '0.07 0.45 0.27' : '0.68 0.19 0.19'} rg ${sx.toFixed(2)} ${(tableTop - 20).toFixed(2)} ${halfW.toFixed(2)} 20 re f`);
    cmds.push(`BT /F2 8.2 Tf 1 1 1 rg ${(sx + 8).toFixed(2)} ${(tableTop - 13).toFixed(2)} Td (${pdfEscape(heading)}) Tj ET`);
    cmds.push(`BT /F2 8.2 Tf 1 1 1 rg ${(sx + halfW - 58).toFixed(2)} ${(tableTop - 13).toFixed(2)} Td (Amount (BDT)) Tj ET`);

    let ry = tableTop - 20;
    for (let i = 0; i < maxRows; i++) {
      ry -= itemRowH;
      if (i % 2 === 1) {
        cmds.push(`0.97 0.98 0.99 rg ${sx.toFixed(2)} ${ry.toFixed(2)} ${halfW.toFixed(2)} ${itemRowH} re f`);
      }
      cmds.push(`0.86 0.89 0.93 RG 0.35 w ${sx.toFixed(2)} ${ry.toFixed(2)} ${halfW.toFixed(2)} ${itemRowH} re S`);
      const item = items[i];
      if (item) {
        cmds.push(`BT /F1 7.8 Tf 0.11 0.15 0.22 rg ${(sx + 8).toFixed(2)} ${(ry + 6).toFixed(2)} Td (${pdfEscape(truncate(item.name, 29))}) Tj ET`);
        const amt = formatMoney(item.amount);
        cmds.push(`BT /F1 7.8 Tf 0.11 0.15 0.22 rg ${(sx + halfW - amt.length * 4.2 - 7).toFixed(2)} ${(ry + 6).toFixed(2)} Td (${pdfEscape(amt)}) Tj ET`);
      }
    }
    // Subtotal bar
    ry -= 22;
    cmds.push(`0.93 0.95 0.98 rg ${sx.toFixed(2)} ${ry.toFixed(2)} ${halfW.toFixed(2)} 22 re f`);
    cmds.push(`0.60 0.67 0.78 RG 0.6 w ${sx.toFixed(2)} ${ry.toFixed(2)} ${halfW.toFixed(2)} 22 re S`);
    cmds.push(`BT /F2 8 Tf 0.12 0.18 0.28 rg ${(sx + 8).toFixed(2)} ${(ry + 7).toFixed(2)} Td (${pdfEscape(totalLabel)}) Tj ET`);
    const tStr = formatMoney(totalVal);
    cmds.push(`BT /F2 8.2 Tf 0.12 0.18 0.28 rg ${(sx + halfW - tStr.length * 4.5 - 7).toFixed(2)} ${(ry + 7).toFixed(2)} Td (${pdfEscape(tStr)}) Tj ET`);
    return ry;
  };

  drawSideTable(left, 'EARNINGS', spec.earnings, 'Gross Earnings', spec.grossEarnings, true);
  const afterTableY = drawSideTable(left + halfW + gap, 'DEDUCTIONS', spec.deductions, 'Total Deductions', spec.totalDeductions, false);
  y = afterTableY - 14;

  // Net Pay Highlight Box
  cmds.push(`0.176 0.290 0.486 rg ${left.toFixed(2)} ${(y - 42).toFixed(2)} ${usable.toFixed(2)} 42 re f`);
  cmds.push(`BT /F2 10 Tf 1 1 1 rg ${(left + 14).toFixed(2)} ${(y - 18).toFixed(2)} Td (NET PAYABLE) Tj ET`);
  const netStr = `BDT ${formatMoney(spec.netPay)}`;
  cmds.push(`BT /F2 13 Tf 1 1 1 rg ${(right - netStr.length * 7.2 - 14).toFixed(2)} ${(y - 20).toFixed(2)} Td (${pdfEscape(netStr)}) Tj ET`);
  cmds.push(`BT /F3 8 Tf 0.88 0.92 0.99 rg ${(left + 14).toFixed(2)} ${(y - 33).toFixed(2)} Td (In Words: ${pdfEscape(truncate(spec.amountInWords, 88))}) Tj ET`);
  y -= 54;

  if (spec.notes) {
    cmds.push(`BT /F2 7.5 Tf 0.34 0.41 0.51 rg ${left.toFixed(2)} ${y.toFixed(2)} Td (Remarks:) Tj ET`);
    cmds.push(`BT /F1 7.6 Tf 0.20 0.25 0.33 rg ${(left + 44).toFixed(2)} ${y.toFixed(2)} Td (${pdfEscape(truncate(spec.notes, 92))}) Tj ET`);
    y -= 18;
  }

  // Disclaimer & signatures
  const sigY = Math.max(bottomSafe + 20, Math.min(y - 44, bottomSafe + 70));
  const sigs = [
    { label: 'Prepared By', sub: 'HR & Payroll Department' },
    { label: 'Checked By', sub: 'Accounts & Finance' },
    { label: 'Received By', sub: spec.employeeName },
  ];
  const slotW = usable / 3;
  sigs.forEach((s, i) => {
    const sx = left + i * slotW + 6;
    cmds.push(`0.42 0.48 0.56 RG 0.6 w ${sx.toFixed(2)} ${(sigY + 18).toFixed(2)} m ${(sx + 135).toFixed(2)} ${(sigY + 18).toFixed(2)} l S`);
    cmds.push(`BT /F2 8 Tf 0.14 0.20 0.28 rg ${sx.toFixed(2)} ${(sigY + 6).toFixed(2)} Td (${pdfEscape(s.label)}) Tj ET`);
    cmds.push(`BT /F1 7.2 Tf 0.42 0.48 0.56 rg ${sx.toFixed(2)} ${(sigY - 5).toFixed(2)} Td (${pdfEscape(truncate(s.sub, 26))}) Tj ET`);
  });

  cmds.push(`BT /F3 7 Tf 0.46 0.52 0.60 rg ${left.toFixed(2)} ${(bottomSafe + 2).toFixed(2)} Td (This is a computer-generated payslip issued by Smart Properties Limited.) Tj ET`);

  return assemblePdf([{ width: pageWidth, height: pageHeight, stream: cmds.join('\n') }], letterhead);
}

// ------------------------------------------------------------------ Employee CV / Profile PDF builder

export interface EmployeeCvEducation {
  degree: string;
  institution: string;
  fieldOfStudy?: string | null;
  passingYear?: number | null;
  result?: string | null;
}

export interface EmployeeCvExperience {
  company: string;
  title: string;
  fromDate?: string | null;
  toDate?: string | null;
  notes?: string | null;
}

export interface EmployeeCvSpec {
  employeeNo: string;
  fullName: string;
  initials: string;
  status: string;
  employmentType: string;
  designation?: string | null;
  department?: string | null;
  business?: string | null;
  workEmail?: string | null;
  personalEmail?: string | null;
  phone?: string | null;
  secondaryPhone?: string | null;
  workLocation?: string | null;
  projectLocation?: string | null;
  managerName?: string | null;
  joiningDate?: string | null;
  probationEndDate?: string | null;
  confirmationDate?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  bloodGroup?: string | null;
  religion?: string | null;
  maritalStatus?: string | null;
  spouseName?: string | null;
  presentAddress?: string | null;
  permanentAddress?: string | null;
  emergencyContact?: string | null;
  nid?: string | null;
  tin?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
  pfEnabled?: boolean;
  photoJpeg?: Buffer | null;
  education: EmployeeCvEducation[];
  experience: EmployeeCvExperience[];
  letterhead?: boolean;
}

function wrapTextLines(text: string, maxChars: number): string[] {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return ['—'];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.length > maxChars ? w.slice(0, maxChars) : w;
      if (w.length > maxChars) {
        let rest = w.slice(maxChars);
        while (rest.length > maxChars) {
          lines.push(cur);
          cur = rest.slice(0, maxChars);
          rest = rest.slice(maxChars);
        }
        if (rest) {
          lines.push(cur);
          cur = rest;
        }
      }
      continue;
    }
    if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : ['—'];
}

export function buildEmployeeCvPdf(spec: EmployeeCvSpec): Buffer {
  const letterhead = spec.letterhead !== false;
  const pageWidth = 595; // A4 Portrait
  const pageHeight = 842;
  const left = SMART_PROPERTIES_PAD.marginsPt.left;
  const right = pageWidth - SMART_PROPERTIES_PAD.marginsPt.right;
  const usable = right - left;
  const topSafe = letterhead ? pageHeight - SMART_PROPERTIES_PAD.marginsPt.top : pageHeight - 40;
  const bottomSafe = letterhead ? SMART_PROPERTIES_PAD.marginsPt.bottom + 14 : 46;

  const embeddedPhoto = spec.photoJpeg ? parseJpegInfo(spec.photoJpeg) : null;
  const pageBodies: string[][] = [[]];
  let cmds = pageBodies[0];
  let y = topSafe;

  const newPage = () => {
    cmds = [];
    pageBodies.push(cmds);
    y = topSafe;
  };

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomSafe) newPage();
  };

  const drawSectionHeader = (title: string) => {
    ensureSpace(34);
    const barH = 19;
    cmds.push(`0.93 0.95 0.98 rg ${left.toFixed(2)} ${(y - barH).toFixed(2)} ${usable.toFixed(2)} ${barH} re f`);
    cmds.push(`0.176 0.290 0.486 rg ${left.toFixed(2)} ${(y - barH).toFixed(2)} 3.5 ${barH} re f`);
    cmds.push(`BT /F2 9 Tf 0.11 0.22 0.41 rg ${(left + 10).toFixed(2)} ${(y - 13).toFixed(2)} Td (${pdfEscape(title.toUpperCase())}) Tj ET`);
    y -= barH + 8;
  };

  const drawKvGrid = (pairs: { label: string; value: string; full?: boolean }[]) => {
    const colGap = 16;
    const colW = (usable - colGap) / 2;
    const labelW = 90;
    const valCharsHalf = 34;
    const valCharsFull = 84;

    let i = 0;
    while (i < pairs.length) {
      const p1 = pairs[i];
      if (p1.full) {
        const lines = wrapTextLines(p1.value, valCharsFull);
        const rowH = Math.max(15, lines.length * 10.5 + 4);
        ensureSpace(rowH + 3);
        cmds.push(`BT /F2 7.8 Tf 0.34 0.41 0.51 rg ${(left + 6).toFixed(2)} ${(y - 9).toFixed(2)} Td (${pdfEscape(p1.label)}:) Tj ET`);
        lines.forEach((ln, li) => {
          cmds.push(`BT /F1 8.2 Tf 0.09 0.13 0.20 rg ${(left + labelW + 4).toFixed(2)} ${(y - 9 - li * 10.5).toFixed(2)} Td (${pdfEscape(ln)}) Tj ET`);
        });
        cmds.push(`0.90 0.92 0.95 RG 0.35 w ${left.toFixed(2)} ${(y - rowH).toFixed(2)} ${usable.toFixed(2)} ${(0).toFixed(2)} m ${right.toFixed(2)} ${(y - rowH).toFixed(2)} l S`);
        y -= rowH + 3;
        i += 1;
        continue;
      }

      const p2 = i + 1 < pairs.length && !pairs[i + 1].full ? pairs[i + 1] : null;
      const l1 = wrapTextLines(p1.value, valCharsHalf);
      const l2 = p2 ? wrapTextLines(p2.value, valCharsHalf) : [];
      const rowH = Math.max(15, Math.max(l1.length, l2.length) * 10.5 + 4);
      ensureSpace(rowH + 3);

      cmds.push(`BT /F2 7.8 Tf 0.34 0.41 0.51 rg ${(left + 6).toFixed(2)} ${(y - 9).toFixed(2)} Td (${pdfEscape(p1.label)}:) Tj ET`);
      l1.forEach((ln, li) => {
        cmds.push(`BT /F1 8.2 Tf 0.09 0.13 0.20 rg ${(left + labelW).toFixed(2)} ${(y - 9 - li * 10.5).toFixed(2)} Td (${pdfEscape(ln)}) Tj ET`);
      });

      if (p2) {
        const x2 = left + colW + colGap;
        cmds.push(`BT /F2 7.8 Tf 0.34 0.41 0.51 rg ${(x2 + 2).toFixed(2)} ${(y - 9).toFixed(2)} Td (${pdfEscape(p2.label)}:) Tj ET`);
        l2.forEach((ln, li) => {
          cmds.push(`BT /F1 8.2 Tf 0.09 0.13 0.20 rg ${(x2 + labelW).toFixed(2)} ${(y - 9 - li * 10.5).toFixed(2)} Td (${pdfEscape(ln)}) Tj ET`);
        });
      }

      cmds.push(`0.90 0.92 0.95 RG 0.35 w ${left.toFixed(2)} ${(y - rowH).toFixed(2)} m ${right.toFixed(2)} ${(y - rowH).toFixed(2)} l S`);
      y -= rowH + 3;
      i += p2 ? 2 : 1;
    }
    y -= 8;
  };

  // --- CV Title Ribbon & Candidate Header Card
  const cardH = 88;
  cmds.push(`0.97 0.98 1.00 rg ${left.toFixed(2)} ${(y - cardH).toFixed(2)} ${usable.toFixed(2)} ${cardH} re f`);
  cmds.push(`0.176 0.290 0.486 RG 0.8 w ${left.toFixed(2)} ${(y - cardH).toFixed(2)} ${usable.toFixed(2)} ${cardH} re S`);
  cmds.push(`0.176 0.290 0.486 rg ${left.toFixed(2)} ${(y - cardH).toFixed(2)} 5 ${cardH} re f`);

  // Photo or Initials box on the right
  const boxW = 62;
  const boxH = 72;
  const boxX = right - boxW - 10;
  const boxY = y - cardH + (cardH - boxH) / 2;
  if (embeddedPhoto) {
    const scale = Math.min(boxW / embeddedPhoto.width, boxH / embeddedPhoto.height);
    const dw = embeddedPhoto.width * scale;
    const dh = embeddedPhoto.height * scale;
    const dx = boxX + (boxW - dw) / 2;
    const dy = boxY + (boxH - dh) / 2;
    cmds.push(`1 1 1 rg ${boxX.toFixed(2)} ${boxY.toFixed(2)} ${boxW} ${boxH} re f`);
    cmds.push(`q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${dx.toFixed(2)} ${dy.toFixed(2)} cm /Im2 Do Q`);
    cmds.push(`0.75 0.80 0.88 RG 0.6 w ${boxX.toFixed(2)} ${boxY.toFixed(2)} ${boxW} ${boxH} re S`);
  } else {
    cmds.push(`0.176 0.290 0.486 rg ${boxX.toFixed(2)} ${boxY.toFixed(2)} ${boxW} ${boxH} re f`);
    const initStr = (spec.initials || 'SP').toUpperCase().slice(0, 2);
    const initW = initStr.length * 14;
    cmds.push(`BT /F2 22 Tf 1 1 1 rg ${(boxX + (boxW - initW) / 2).toFixed(2)} ${(boxY + boxH / 2 - 7).toFixed(2)} Td (${pdfEscape(initStr)}) Tj ET`);
  }

  // Hero text (left)
  cmds.push(`BT /F2 7.2 Tf 0.38 0.46 0.58 rg ${(left + 14).toFixed(2)} ${(y - 14).toFixed(2)} Td (CURRICULUM VITAE  |  EMPLOYEE PROFILE) Tj ET`);
  cmds.push(`BT /F2 17 Tf 0.08 0.19 0.36 rg ${(left + 14).toFixed(2)} ${(y - 34).toFixed(2)} Td (${pdfEscape(truncate(spec.fullName, 36))}) Tj ET`);
  const roleLine = [spec.designation, spec.department, spec.business].filter(Boolean).join('  |  ') || 'Smart Properties Limited';
  cmds.push(`BT /F2 9.2 Tf 0.18 0.30 0.49 rg ${(left + 14).toFixed(2)} ${(y - 49).toFixed(2)} Td (${pdfEscape(truncate(roleLine, 62))}) Tj ET`);

  const idLine = `ID: ${spec.employeeNo}   |   Status: ${spec.status}   |   Type: ${spec.employmentType}`;
  cmds.push(`BT /F1 8 Tf 0.30 0.37 0.47 rg ${(left + 14).toFixed(2)} ${(y - 63).toFixed(2)} Td (${pdfEscape(truncate(idLine, 70))}) Tj ET`);

  const phones = [spec.phone, spec.secondaryPhone].filter(Boolean).join(' / ');
  const emails = [spec.workEmail, spec.personalEmail].filter(Boolean).join(' | ');
  const contactLine = [phones ? `Tel: ${phones}` : '', emails].filter(Boolean).join('   |   ') || 'Contact details not recorded';
  cmds.push(`BT /F1 7.8 Tf 0.25 0.32 0.42 rg ${(left + 14).toFixed(2)} ${(y - 76).toFixed(2)} Td (${pdfEscape(truncate(contactLine, 74))}) Tj ET`);

  y -= cardH + 14;

  // --- Section 1: Personal Information
  drawSectionHeader('Personal Information');
  const personalPairs: { label: string; value: string; full?: boolean }[] = [
    { label: 'Date of Birth', value: spec.dateOfBirth || '—' },
    { label: 'Gender', value: spec.gender || '—' },
    { label: 'Religion', value: spec.religion || '—' },
    { label: 'Blood Group', value: spec.bloodGroup || '—' },
    { label: 'Marital Status', value: spec.maritalStatus || '—' },
  ];
  if (spec.maritalStatus?.toLowerCase() === 'married' || spec.spouseName) {
    personalPairs.push({ label: 'Spouse Name', value: spec.spouseName || '—' });
  } else {
    personalPairs.push({ label: 'Nationality', value: 'Bangladeshi' });
  }
  personalPairs.push({ label: 'NID No.', value: spec.nid || '—' });
  personalPairs.push({ label: 'TIN No.', value: spec.tin || '—' });
  personalPairs.push({ label: 'Present Address', value: spec.presentAddress || '—', full: true });
  personalPairs.push({ label: 'Permanent Address', value: spec.permanentAddress || '—', full: true });
  personalPairs.push({ label: 'Emergency Contact', value: spec.emergencyContact || '—', full: true });
  drawKvGrid(personalPairs);

  // --- Section 2: Employment Information
  drawSectionHeader('Employment Details');
  drawKvGrid([
    { label: 'Employee ID', value: spec.employeeNo },
    { label: 'Status', value: spec.status },
    { label: 'Employment Type', value: spec.employmentType },
    { label: 'Business', value: spec.business || '—' },
    { label: 'Department', value: spec.department || '—' },
    { label: 'Designation', value: spec.designation || '—' },
    { label: 'Joining Date', value: spec.joiningDate || '—' },
    { label: 'Confirmation Date', value: spec.confirmationDate || '—' },
    { label: 'Probation Ends', value: spec.probationEndDate || '—' },
    { label: 'Reports To', value: spec.managerName || '—' },
    { label: 'Work Location', value: spec.workLocation || '—' },
    { label: 'Project Location', value: spec.projectLocation || '—' },
  ]);

  // --- Section 3: Educational Qualifications
  drawSectionHeader('Educational Qualifications');
  if (spec.education.length === 0) {
    ensureSpace(22);
    cmds.push(`BT /F3 8.2 Tf 0.42 0.48 0.56 rg ${(left + 6).toFixed(2)} ${(y - 8).toFixed(2)} Td (No education records on file.) Tj ET`);
    y -= 24;
  } else {
    const cols = [
      { title: 'Degree', w: usable * 0.24 },
      { title: 'Institution', w: usable * 0.30 },
      { title: 'Field of Study', w: usable * 0.22 },
      { title: 'Year', w: usable * 0.10 },
      { title: 'Result', w: usable * 0.14 },
    ];
    const drawEduHeader = () => {
      cmds.push(`0.176 0.290 0.486 rg ${left.toFixed(2)} ${(y - 18).toFixed(2)} ${usable.toFixed(2)} 18 re f`);
      let cx = left;
      cols.forEach((c) => {
        cmds.push(`BT /F2 7.8 Tf 1 1 1 rg ${(cx + 5).toFixed(2)} ${(y - 12).toFixed(2)} Td (${pdfEscape(c.title)}) Tj ET`);
        cx += c.w;
      });
      y -= 18;
    };
    ensureSpace(40);
    drawEduHeader();

    spec.education.forEach((ed, idx) => {
      const cells = [
        wrapTextLines(ed.degree || '—', 21),
        wrapTextLines(ed.institution || '—', 27),
        wrapTextLines(ed.fieldOfStudy || '—', 19),
        [ed.passingYear ? String(ed.passingYear) : '—'],
        wrapTextLines(ed.result || '—', 12),
      ];
      const maxLines = Math.max(...cells.map((c) => c.length));
      const rowH = Math.max(18, maxLines * 10 + 7);
      if (y - rowH < bottomSafe) {
        newPage();
        drawEduHeader();
      }
      if (idx % 2 === 1) {
        cmds.push(`0.97 0.98 0.99 rg ${left.toFixed(2)} ${(y - rowH).toFixed(2)} ${usable.toFixed(2)} ${rowH} re f`);
      }
      cmds.push(`0.83 0.87 0.91 RG 0.4 w ${left.toFixed(2)} ${(y - rowH).toFixed(2)} ${usable.toFixed(2)} ${rowH} re S`);
      let cx = left;
      cols.forEach((c, ci) => {
        if (ci > 0) {
          cmds.push(`0.86 0.89 0.93 RG 0.35 w ${cx.toFixed(2)} ${(y - rowH).toFixed(2)} m ${cx.toFixed(2)} ${y.toFixed(2)} l S`);
        }
        cells[ci].forEach((ln, li) => {
          cmds.push(`BT /F1 7.8 Tf 0.11 0.15 0.22 rg ${(cx + 5).toFixed(2)} ${(y - 11 - li * 10).toFixed(2)} Td (${pdfEscape(ln)}) Tj ET`);
        });
        cx += c.w;
      });
      y -= rowH;
    });
    y -= 14;
  }

  // --- Section 4: Work Experience
  drawSectionHeader('Work Experience');
  if (spec.experience.length === 0) {
    ensureSpace(22);
    cmds.push(`BT /F3 8.2 Tf 0.42 0.48 0.56 rg ${(left + 6).toFixed(2)} ${(y - 8).toFixed(2)} Td (No prior work experience recorded.) Tj ET`);
    y -= 24;
  } else {
    spec.experience.forEach((ex) => {
      const noteLines = ex.notes ? wrapTextLines(ex.notes, 92) : [];
      const blockH = 28 + noteLines.length * 10 + (noteLines.length ? 4 : 0);
      ensureSpace(blockH + 8);
      cmds.push(`0.98 0.99 1.00 rg ${left.toFixed(2)} ${(y - blockH).toFixed(2)} ${usable.toFixed(2)} ${blockH} re f`);
      cmds.push(`0.84 0.87 0.92 RG 0.45 w ${left.toFixed(2)} ${(y - blockH).toFixed(2)} ${usable.toFixed(2)} ${blockH} re S`);
      cmds.push(`BT /F2 8.8 Tf 0.10 0.20 0.37 rg ${(left + 8).toFixed(2)} ${(y - 12).toFixed(2)} Td (${pdfEscape(truncate(ex.title || '—', 52))}) Tj ET`);
      const period = [ex.fromDate || '', ex.toDate || 'Present'].filter(Boolean).join(' - ');
      cmds.push(`BT /F2 7.8 Tf 0.34 0.41 0.52 rg ${(right - period.length * 4.2 - 8).toFixed(2)} ${(y - 12).toFixed(2)} Td (${pdfEscape(period)}) Tj ET`);
      cmds.push(`BT /F1 8.2 Tf 0.24 0.30 0.40 rg ${(left + 8).toFixed(2)} ${(y - 23).toFixed(2)} Td (${pdfEscape(truncate(ex.company || '—', 70))}) Tj ET`);
      noteLines.forEach((ln, li) => {
        cmds.push(`BT /F1 7.6 Tf 0.32 0.38 0.48 rg ${(left + 8).toFixed(2)} ${(y - 34 - li * 10).toFixed(2)} Td (${pdfEscape(ln)}) Tj ET`);
      });
      y -= blockH + 7;
    });
    y -= 6;
  }

  // --- Section 5: Bank Information (Compact)
  drawSectionHeader('Bank & Provident Fund Information');
  drawKvGrid([
    { label: 'Bank Name', value: spec.bankName || '—' },
    { label: 'Branch', value: spec.bankBranch || '—' },
    { label: 'Account Name', value: spec.bankAccountName || '—' },
    { label: 'Account Number', value: spec.bankAccountNumber || '—' },
    { label: 'Provident Fund', value: spec.pfEnabled ? 'Enrolled (7%)' : 'Not enrolled' },
  ]);

  // --- Declaration & Signatures
  ensureSpace(78);
  cmds.push(`BT /F2 7.8 Tf 0.20 0.27 0.38 rg ${left.toFixed(2)} ${(y - 4).toFixed(2)} Td (Declaration:) Tj ET`);
  cmds.push(
    `BT /F3 7.6 Tf 0.34 0.40 0.49 rg ${(left + 52).toFixed(2)} ${(y - 4).toFixed(2)} Td (I hereby certify that the information stated above is true and complete to the best of my knowledge.) Tj ET`,
  );
  const sigY = y - 54;
  cmds.push(`0.42 0.48 0.56 RG 0.6 w ${left.toFixed(2)} ${(sigY + 14).toFixed(2)} m ${(left + 160).toFixed(2)} ${(sigY + 14).toFixed(2)} l S`);
  cmds.push(`BT /F2 8 Tf 0.14 0.20 0.28 rg ${left.toFixed(2)} ${(sigY + 3).toFixed(2)} Td (Employee Signature) Tj ET`);
  cmds.push(`BT /F1 7.2 Tf 0.42 0.48 0.56 rg ${left.toFixed(2)} ${(sigY - 7).toFixed(2)} Td (${pdfEscape(truncate(spec.fullName, 32))}) Tj ET`);

  const sig2X = right - 160;
  cmds.push(`0.42 0.48 0.56 RG 0.6 w ${sig2X.toFixed(2)} ${(sigY + 14).toFixed(2)} m ${right.toFixed(2)} ${(sigY + 14).toFixed(2)} l S`);
  cmds.push(`BT /F2 8 Tf 0.14 0.20 0.28 rg ${sig2X.toFixed(2)} ${(sigY + 3).toFixed(2)} Td (Authorised HR Signature) Tj ET`);
  cmds.push(`BT /F1 7.2 Tf 0.42 0.48 0.56 rg ${sig2X.toFixed(2)} ${(sigY - 7).toFixed(2)} Td (Smart Properties Limited) Tj ET`);

  const totalPages = pageBodies.length;
  const pdfPages: PdfPageSpec[] = pageBodies.map((body, idx) => {
    const chrome = drawPdfLetterheadChrome(pageWidth, pageHeight, idx + 1, totalPages, letterhead);
    return {
      width: pageWidth,
      height: pageHeight,
      stream: [...chrome, ...body].join('\n'),
    };
  });

  return assemblePdf(pdfPages, letterhead, embeddedPhoto);
}

// ------------------------------------------------------------------ Zero-dependency ZIP + DOCX builder

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: { name: string; data: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.data);
    const compressed = deflateRawSync(e.data);
    const localHead = Buffer.alloc(30);
    localHead.writeUInt32LE(0x04034b50, 0);
    localHead.writeUInt16LE(20, 4); // version needed
    localHead.writeUInt16LE(0, 6); // flags
    localHead.writeUInt16LE(8, 8); // deflate
    localHead.writeUInt16LE(0, 10);
    localHead.writeUInt16LE(0, 12);
    localHead.writeUInt32LE(crc, 14);
    localHead.writeUInt32LE(compressed.length, 18);
    localHead.writeUInt32LE(e.data.length, 22);
    localHead.writeUInt16LE(nameBuf.length, 26);
    localHead.writeUInt16LE(0, 28);
    localParts.push(localHead, nameBuf, compressed);

    const centralHead = Buffer.alloc(46);
    centralHead.writeUInt32LE(0x02014b50, 0);
    centralHead.writeUInt16LE(20, 4);
    centralHead.writeUInt16LE(20, 6);
    centralHead.writeUInt16LE(0, 8);
    centralHead.writeUInt16LE(8, 10);
    centralHead.writeUInt16LE(0, 12);
    centralHead.writeUInt16LE(0, 14);
    centralHead.writeUInt32LE(crc, 16);
    centralHead.writeUInt32LE(compressed.length, 20);
    centralHead.writeUInt32LE(e.data.length, 24);
    centralHead.writeUInt16LE(nameBuf.length, 28);
    centralHead.writeUInt16LE(0, 30);
    centralHead.writeUInt16LE(0, 32);
    centralHead.writeUInt16LE(0, 34);
    centralHead.writeUInt16LE(0, 36);
    centralHead.writeUInt32LE(0, 38);
    centralHead.writeUInt32LE(offset, 42);
    centralParts.push(centralHead, nameBuf);

    offset += localHead.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildDocxHeaderXml(): string {
  // 64 pt = 812800 EMUs (1 pt = 12700 EMUs)
  const emuSize = 760000;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
       xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
       xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:tbl>
    <w:tblPr>
      <w:tblW w:w="5000" w:type="pct"/>
      <w:tblBorders>
        <w:top w:val="none"/><w:left w:val="none"/><w:right w:val="none"/>
        <w:insideH w:val="none"/><w:insideV w:val="none"/>
        <w:bottom w:val="single" w:sz="16" w:space="4" w:color="2D4A7C"/>
      </w:tblBorders>
    </w:tblPr>
    <w:tr>
      <w:tc>
        <w:tcPr><w:tcW w:w="1300" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>
        <w:p>
          <w:pPr><w:spacing w:after="60"/></w:pPr>
          <w:r>
            <w:drawing>
              <wp:inline distT="0" distB="0" distL="0" distR="0">
                <wp:extent cx="${emuSize}" cy="${emuSize}"/>
                <wp:docPr id="1" name="SPL Logo"/>
                <a:graphic>
                  <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                    <pic:pic>
                      <pic:nvPicPr>
                        <pic:cNvPr id="0" name="spl_logo.jpg"/>
                        <pic:cNvPicPr/>
                      </pic:nvPicPr>
                      <pic:blipFill>
                        <a:blip r:embed="rId1"/>
                        <a:stretch><a:fillRect/></a:stretch>
                      </pic:blipFill>
                      <pic:spPr>
                        <a:xfrm><a:off x="0" y="0"/><a:ext cx="${emuSize}" cy="${emuSize}"/></a:xfrm>
                        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                      </pic:spPr>
                    </pic:pic>
                  </a:graphicData>
                </a:graphic>
              </wp:inline>
            </w:drawing>
          </w:r>
        </w:p>
      </w:tc>
      <w:tc>
        <w:tcPr><w:tcW w:w="8000" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>
        <w:p>
          <w:pPr><w:spacing w:after="20"/></w:pPr>
          <w:r><w:rPr><w:b/><w:color w:val="16386F"/><w:sz w:val="28"/></w:rPr><w:t>${xmlEscape(SMART_PROPERTIES_PAD.companyName)}</w:t></w:r>
        </w:p>
        <w:p>
          <w:pPr><w:spacing w:after="40"/></w:pPr>
          <w:r><w:rPr><w:i/><w:color w:val="15549A"/><w:sz w:val="18"/></w:rPr><w:t>${xmlEscape(SMART_PROPERTIES_PAD.tagline)}</w:t></w:r>
        </w:p>
      </w:tc>
    </w:tr>
  </w:tbl>
</w:hdr>`;
}

function buildDocxFooterXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr>
      <w:pBdr><w:top w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr>
      <w:jc w:val="center"/><w:spacing w:before="60" w:after="20"/>
    </w:pPr>
    <w:r><w:rPr><w:color w:val="334155"/><w:sz w:val="15"/></w:rPr><w:t>${xmlEscape(SMART_PROPERTIES_PAD.footerLine1)}</w:t></w:r>
  </w:p>
  <w:p>
    <w:pPr><w:jc w:val="center"/><w:spacing w:after="20"/></w:pPr>
    <w:r><w:rPr><w:color w:val="475569"/><w:sz w:val="14"/></w:rPr><w:t>${xmlEscape(SMART_PROPERTIES_PAD.footerLine2)}</w:t></w:r>
  </w:p>
  <w:p>
    <w:pPr><w:jc w:val="right"/></w:pPr>
    <w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="14"/></w:rPr><w:t xml:space="preserve">Page </w:t></w:r>
    <w:fldSimple w:instr="PAGE"/>
    <w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="14"/></w:rPr><w:t xml:space="preserve"> of </w:t></w:r>
    <w:fldSimple w:instr="NUMPAGES"/>
  </w:p>
</w:ftr>`;
}

export interface LetterheadDocxSpec {
  title: string;
  subtitle?: string;
  metaPairs?: [string, string][];
  headers: string[];
  rows: (string | number | null | undefined)[][];
  rightAlignCols?: number[];
  totalsRow?: (string | number | null | undefined)[];
  footerNote?: string;
  orientation?: 'portrait' | 'landscape';
  letterhead?: boolean;
}

export function buildLetterheadDocx(spec: LetterheadDocxSpec): Buffer {
  const letterhead = spec.letterhead !== false;
  const landscape = (spec.orientation ?? 'landscape') === 'landscape';
  const pgW = landscape ? 16838 : 11906;
  const pgH = landscape ? 11906 : 16838;
  const m = SMART_PROPERTIES_PAD.marginsTwips;
  const rightSet = new Set(spec.rightAlignCols ?? []);

  const metaXml = spec.metaPairs?.length
    ? `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>
        <w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/>
        <w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/>
        <w:insideH w:val="none"/><w:insideV w:val="none"/>
      </w:tblBorders><w:shd w:fill="F8FAFC"/></w:tblPr>` +
      Array.from({ length: Math.ceil(spec.metaPairs.length / 2) }, (_, ri) => {
        const pairA = spec.metaPairs![ri * 2];
        const pairB = spec.metaPairs![ri * 2 + 1];
        const cell = (p?: [string, string]) =>
          `<w:tc><w:p><w:pPr><w:spacing w:before="30" w:after="30"/></w:pPr>${
            p
              ? `<w:r><w:rPr><w:b/><w:sz w:val="16"/><w:color w:val="475569"/></w:rPr><w:t xml:space="preserve">${xmlEscape(p[0])}: </w:t></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="0F172A"/></w:rPr><w:t>${xmlEscape(p[1])}</w:t></w:r>`
              : '<w:r><w:t/></w:r>'
          }</w:p></w:tc>`;
        return `<w:tr>${cell(pairA)}${cell(pairB)}</w:tr>`;
      }).join('') +
      '</w:tbl><w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>'
    : '';

  const headCells = spec.headers
    .map(
      (h, ci) =>
        `<w:tc><w:tcPr><w:shd w:fill="2D4A7C"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:jc w:val="${rightSet.has(ci) ? 'right' : 'left'}"/><w:spacing w:before="40" w:after="40"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="16"/></w:rPr><w:t>${xmlEscape(h)}</w:t></w:r></w:p></w:tc>`,
    )
    .join('');

  const dataRowsXml = spec.rows
    .map((row, ri) => {
      const bg = ri % 2 === 1 ? 'F8FAFC' : 'FFFFFF';
      const cells = spec.headers
        .map((_, ci) => {
          const v = row[ci];
          const text =
            v === null || v === undefined || v === ''
              ? '—'
              : typeof v === 'number' && rightSet.has(ci)
                ? formatMoney(v)
                : String(v);
          return `<w:tc><w:tcPr><w:shd w:fill="${bg}"/></w:tcPr><w:p><w:pPr><w:jc w:val="${rightSet.has(ci) ? 'right' : 'left'}"/><w:spacing w:before="25" w:after="25"/></w:pPr><w:r><w:rPr><w:sz w:val="15"/><w:color w:val="1E293B"/></w:rPr><w:t>${xmlEscape(text)}</w:t></w:r></w:p></w:tc>`;
        })
        .join('');
      return `<w:tr>${cells}</w:tr>`;
    })
    .join('');

  const totalsXml = spec.totalsRow
    ? `<w:tr>${spec.headers
        .map((_, ci) => {
          const v = spec.totalsRow![ci];
          const text = v === null || v === undefined ? '' : typeof v === 'number' ? formatMoney(v) : String(v);
          return `<w:tc><w:tcPr><w:shd w:fill="EEF2FF"/></w:tcPr><w:p><w:pPr><w:jc w:val="${rightSet.has(ci) ? 'right' : 'left'}"/><w:spacing w:before="35" w:after="35"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="16"/><w:color w:val="1E293B"/></w:rPr><w:t>${xmlEscape(text)}</w:t></w:r></w:p></w:tc>`;
        })
        .join('')}</w:tr>`
    : '';

  const sectPr = `<w:sectPr>
    ${letterhead ? '<w:headerReference w:type="default" r:id="rId1"/><w:footerReference w:type="default" r:id="rId2"/>' : ''}
    <w:pgSz w:w="${pgW}" w:h="${pgH}" ${landscape ? 'w:orient="landscape"' : ''}/>
    <w:pgMar w:top="${letterhead ? m.top : 720}" w:right="${m.right}" w:bottom="${letterhead ? m.bottom : 720}" w:left="${m.left}" w:header="${m.header}" w:footer="${m.footer}" w:gutter="0"/>
  </w:sectPr>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    <w:p><w:pPr><w:spacing w:after="40"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="1E293B"/></w:rPr><w:t>${xmlEscape(spec.title)}</w:t></w:r></w:p>
    ${spec.subtitle ? `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:rPr><w:sz w:val="17"/><w:color w:val="64748B"/></w:rPr><w:t>${xmlEscape(spec.subtitle)}</w:t></w:r></w:p>` : ''}
    ${metaXml}
    <w:tbl>
      <w:tblPr>
        <w:tblW w:w="5000" w:type="pct"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="6" w:color="2D4A7C"/><w:bottom w:val="single" w:sz="6" w:color="2D4A7C"/>
          <w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/>
          <w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/>
        </w:tblBorders>
      </w:tblPr>
      <w:tr><w:trPr><w:tblHeader/></w:trPr>${headCells}</w:tr>
      ${dataRowsXml}
      ${totalsXml}
    </w:tbl>
    ${spec.footerNote ? `<w:p><w:pPr><w:spacing w:before="140"/></w:pPr><w:r><w:rPr><w:i/><w:sz w:val="16"/><w:color w:val="475569"/></w:rPr><w:t>${xmlEscape(spec.footerNote)}</w:t></w:r></w:p>` : ''}
    ${sectPr}
  </w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  ${letterhead ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}
  ${letterhead ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${letterhead ? '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}
  ${letterhead ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const headerRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/spl_logo.jpg"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="18"/></w:rPr></w:rPrDefault></w:docDefaults>
</w:styles>`;

  const files: { name: string; data: Buffer }[] = [
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRels, 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
  ];
  if (letterhead) {
    files.push(
      { name: 'word/header1.xml', data: Buffer.from(buildDocxHeaderXml(), 'utf8') },
      { name: 'word/_rels/header1.xml.rels', data: Buffer.from(headerRels, 'utf8') },
      { name: 'word/footer1.xml', data: Buffer.from(buildDocxFooterXml(), 'utf8') },
      { name: 'word/media/spl_logo.jpg', data: SMART_PROPERTIES_PAD.logo.buffer },
    );
  }
  return buildZip(files);
}

// ------------------------------------------------------------------ Excel & CSV builders

export interface PayrollExcelSpec {
  sheetName: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number | boolean | null | undefined)[][];
  widths?: number[];
  moneyCols?: number[];
  totalsRow?: (string | number | null | undefined)[];
  /** If true, places Smart Properties Limited letterhead on Sheet 1 and puts clean raw data on Sheet 2. */
  styled?: boolean;
}

export async function buildPayrollWorkbook(spec: PayrollExcelSpec): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = SMART_PROPERTIES_PAD.companyName;
  const moneySet = new Set(spec.moneyCols ?? []);
  const styled = spec.styled !== false;

  if (styled) {
    const ws = wb.addWorksheet(spec.sheetName);
    const imgId = wb.addImage({
      buffer: SMART_PROPERTIES_PAD.logo.buffer as unknown as ExcelJS.Buffer,
      extension: 'jpeg',
    });
    ws.addImage(imgId, { tl: { col: 0, row: 0 }, ext: { width: 72, height: 72 } });
    ws.getRow(1).height = 24;
    ws.getRow(2).height = 20;
    ws.getRow(3).height = 18;

    const lastCol = Math.max(4, spec.headers.length);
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
    ws.getCell(4, 1).value = spec.title;
    ws.getCell(4, 1).font = { bold: true, size: 13, color: { argb: 'FF1E293B' } };
    ws.getRow(4).height = 22;

    if (spec.subtitle) {
      ws.mergeCells(5, 1, 5, lastCol);
      ws.getCell(5, 1).value = spec.subtitle;
      ws.getCell(5, 1).font = { size: 10, color: { argb: 'FF64748B' } };
    }

    const headRowIdx = spec.subtitle ? 7 : 6;
    const head = ws.getRow(headRowIdx);
    spec.headers.forEach((h, i) => {
      const c = head.getCell(i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D4A7C' } };
      c.alignment = { vertical: 'middle', horizontal: moneySet.has(i) ? 'right' : 'left', wrapText: true };
      c.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });
    head.height = 26;

    spec.rows.forEach((r, ri) => {
      const row = ws.getRow(headRowIdx + 1 + ri);
      r.forEach((v, ci) => {
        const cell = row.getCell(ci + 1);
        cell.value = v === null || v === undefined || v === '' ? '—' : v;
        if (moneySet.has(ci) && typeof v === 'number') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right', vertical: 'middle' };
        }
        cell.border = {
          top: { style: 'hair', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } },
          left: { style: 'hair', color: { argb: 'FFE2E8F0' } },
          right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    if (spec.totalsRow) {
      const tRow = ws.getRow(headRowIdx + 1 + spec.rows.length);
      spec.totalsRow.forEach((v, ci) => {
        const cell = tRow.getCell(ci + 1);
        cell.value = v ?? '';
        cell.font = { bold: true, color: { argb: 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
        if (moneySet.has(ci) && typeof v === 'number') {
          cell.numFmt = '#,##0.00';
          cell.alignment = { horizontal: 'right' };
        }
        cell.border = { top: { style: 'thin', color: { argb: 'FF2D4A7C' } }, bottom: { style: 'double', color: { argb: 'FF2D4A7C' } } };
      });
    }

    const footStart = headRowIdx + 3 + spec.rows.length + (spec.totalsRow ? 1 : 0);
    ws.mergeCells(footStart, 1, footStart, lastCol);
    ws.getCell(footStart, 1).value = SMART_PROPERTIES_PAD.footerLine1;
    ws.getCell(footStart, 1).font = { size: 9, color: { argb: 'FF475569' } };
    ws.getCell(footStart, 1).alignment = { horizontal: 'center' };
    ws.mergeCells(footStart + 1, 1, footStart + 1, lastCol);
    ws.getCell(footStart + 1, 1).value = SMART_PROPERTIES_PAD.footerLine2;
    ws.getCell(footStart + 1, 1).font = { size: 8.5, color: { argb: 'FF64748B' } };
    ws.getCell(footStart + 1, 1).alignment = { horizontal: 'center' };

    spec.headers.forEach((_, i) => (ws.getColumn(i + 1).width = spec.widths?.[i] ?? 18));
    ws.views = [{ state: 'frozen', ySplit: headRowIdx }];
    ws.pageSetup = {
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    };
  }

  // Always include a clean Raw Data sheet (as Sheet 1 when unstyled, Sheet 2 when styled)
  const raw = wb.addWorksheet(styled ? 'Raw Data' : spec.sheetName);
  const rh = raw.getRow(1);
  spec.headers.forEach((h, i) => {
    const c = rh.getCell(i + 1);
    c.value = h;
    c.font = { bold: true };
  });
  spec.rows.forEach((r, ri) => {
    const row = raw.getRow(2 + ri);
    r.forEach((v, ci) => {
      const cell = row.getCell(ci + 1);
      cell.value = v ?? '';
      if (moneySet.has(ci) && typeof v === 'number') cell.numFmt = '0.00';
    });
  });
  spec.headers.forEach((_, i) => (raw.getColumn(i + 1).width = spec.widths?.[i] ?? 18));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function buildCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): Buffer {
  const esc = (v: string | number | boolean | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
  return Buffer.from(csv, 'utf8');
}
