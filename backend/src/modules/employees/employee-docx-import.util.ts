import { deflateRawSync, inflateRawSync } from 'zlib';

/**
 * Pure zero-dependency Word (.docx) table parser and sample generator for the
 * Smart Properties Ltd. `Employee List Update.docx` format.
 * Handles merged cells (<w:gridSpan> / <w:vMerge>), blank carried-down Project Name rows,
 * continuation secondary-phone rows, Bangladesh phone normalization, and typo suggestions.
 */

export interface DocxParsedEmployeeRow {
  rowNumber: number;
  projectName: string;
  projectSuggestion: string | null;
  slNo: string;
  employeeNo: string;
  name: string;
  firstName: string;
  lastName: string | null;
  designation: string;
  designationSuggestion: string | null;
  phoneRaw: string;
  phone: string | null;
  phoneValid: boolean;
  secondaryPhoneRaw: string | null;
  secondaryPhone: string | null;
  secondaryPhoneValid: boolean | null;
  secondaryPhoneRow: number | null;
  remarks: string | null;
  warnings: string[];
  errors: string[];
}

export interface DocxParseResult {
  headersDetected: string[];
  bannerLines: string[];
  totalTableRows: number;
  secondaryMergedCount: number;
  rows: DocxParsedEmployeeRow[];
}

const MAX_ENTRY_BYTES = 10 * 1024 * 1024;

// ------------------------------------------------------------------ Pure ZIP Reader

function unzipEntries(buf: Buffer): Map<string, Buffer> {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Invalid .docx file (not a valid ZIP archive)');
  }
  // Find End of Central Directory (EOCD) scanning backwards
  let eocdOffset = -1;
  const minOff = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= minOff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Corrupted .docx archive (missing EOCD)');

  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const out = new Map<string, Buffer>();

  let pos = cdOffset;
  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOff = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    if (name !== 'word/document.xml') continue;
    if (uncompSize > MAX_ENTRY_BYTES || compSize > MAX_ENTRY_BYTES) {
      throw new Error('The uploaded .docx XML exceeds the maximum allowed size');
    }
    if (localHeaderOff + 30 > buf.length || buf.readUInt32LE(localHeaderOff) !== 0x04034b50) {
      throw new Error('Corrupted .docx entry header');
    }
    const localNameLen = buf.readUInt16LE(localHeaderOff + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOff + 28);
    const dataStart = localHeaderOff + 30 + localNameLen + localExtraLen;
    const compSlice = buf.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      out.set(name, Buffer.from(compSlice));
    } else if (method === 8) {
      const inflated = inflateRawSync(compSlice, { maxOutputLength: MAX_ENTRY_BYTES });
      out.set(name, inflated);
    } else {
      throw new Error(`Unsupported .docx compression method: ${method}`);
    }
  }
  return out;
}

// ------------------------------------------------------------------ XML Text & Table Extraction

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function cleanCellText(raw: string): string {
  return decodeXmlEntities(raw)
    .replace(/[\u00a0\u200b-\u200d\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractParagraphText(xml: string): string {
  const parts: string[] = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(xml)) !== null) {
    const pInner = pm[1];
    const tRe = /<w:t\b[^>]*\/>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g;
    let tm: RegExpExecArray | null;
    let line = '';
    while ((tm = tRe.exec(pInner)) !== null) {
      if (tm[0].startsWith('<w:tab') || tm[0].startsWith('<w:br')) line += ' ';
      else if (tm[1] !== undefined) line += tm[1];
    }
    const cleaned = cleanCellText(line);
    if (cleaned) parts.push(cleaned);
  }
  return parts.join(' ').trim();
}

interface RawDocxCell {
  text: string;
  isVMergeContinuation: boolean;
  colSpan: number;
}

export function extractDocxTables(xml: string): string[][][] {
  const tables: string[][][] = [];
  const tblRe = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g;
  let tm: RegExpExecArray | null;
  while ((tm = tblRe.exec(xml)) !== null) {
    const rows: string[][] = [];
    const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
    let rm: RegExpExecArray | null;
    while ((rm = trRe.exec(tm[1])) !== null) {
      const expanded: string[] = [];
      const trPrMatch = /<w:trPr\b[^>]*>([\s\S]*?)<\/w:trPr>/.exec(rm[1]);
      if (trPrMatch) {
        const gbMatch = /<w:gridBefore\b[^>]*w:val="(\d+)"/.exec(trPrMatch[1]);
        if (gbMatch) {
          const skip = Math.max(0, parseInt(gbMatch[1], 10));
          for (let s = 0; s < skip; s++) expanded.push('');
        }
      }
      const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
      let cm: RegExpExecArray | null;
      while ((cm = tcRe.exec(rm[1])) !== null) {
        const tcXml = cm[1];
        const prMatch = /<w:tcPr\b[^>]*>([\s\S]*?)<\/w:tcPr>/.exec(tcXml);
        const pr = prMatch ? prMatch[1] : '';
        const spanMatch = /<w:gridSpan\b[^>]*w:val="(\d+)"/.exec(pr);
        const colSpan = spanMatch ? Math.max(1, parseInt(spanMatch[1], 10)) : 1;
        const vMergeMatch = /<w:vMerge\b([^>]*)\/?>/.exec(pr);
        const isVMergeContinuation = !!vMergeMatch && !/w:val="restart"/i.test(vMergeMatch[1]);
        const cell: RawDocxCell = {
          text: isVMergeContinuation ? '' : extractParagraphText(tcXml),
          isVMergeContinuation,
          colSpan,
        };
        expanded.push(cell.text);
        for (let s = 1; s < cell.colSpan; s++) expanded.push('');
      }
      if (expanded.length > 0) rows.push(expanded);
    }
    if (rows.length > 0) tables.push(rows);
  }
  return tables;
}

// ------------------------------------------------------------------ Normalization & Typo Suggestions

const PROJECT_TYPO_SUGGESTIONS: [RegExp, string][] = [
  [/\bmymensing\b(?!h)/i, 'Mymensingh'],
  [/\buttora\b/i, 'Uttara'],
  [/\bramgonj\b/i, 'Ramganj'],
];

const DESIGNATION_TYPO_SUGGESTIONS: [RegExp, string][] = [
  [/\bcurring\s+man\b/i, 'Curing Man'],
  [/\(?\bpro\.?\s*eng\.?\b\)?/i, (match: string) => (match.startsWith('(') ? '(Project Engineer)' : 'Project Engineer')] as unknown as [RegExp, string],
];

export function suggestProjectCorrection(name: string): string | null {
  let suggested = name;
  for (const [re, rep] of PROJECT_TYPO_SUGGESTIONS) {
    suggested = suggested.replace(re, rep);
  }
  return suggested !== name ? suggested : null;
}

export function suggestDesignationCorrection(name: string): string | null {
  let suggested = name;
  suggested = suggested.replace(/\bcurring\s+man\b/gi, 'Curing Man');
  suggested = suggested.replace(/\bpro\.?\s*eng\.?\b/gi, 'Project Engineer');
  void DESIGNATION_TYPO_SUGGESTIONS;
  return suggested !== name ? suggested : null;
}

/**
 * Normalizes Bangladesh mobile numbers (strips spaces/dashes/parens, converts +880/880 prefix
 * to local 01XXXXXXXXX format) while preserving raw input.
 */
export function normalizeBdPhone(raw: string): { raw: string; normalized: string | null; valid: boolean } {
  const trimmed = cleanCellText(raw);
  if (!trimmed) return { raw: '', normalized: null, valid: false };
  // Handle occasional slash/comma separated secondary phone inside same cell outside this fn; here strip formatting
  let digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+880')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('880') && digits.length === 13) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith('1') && digits.length === 10) digits = `0${digits}`;

  const clean = digits.replace(/\D/g, '');
  const valid = /^01[3-9]\d{8}$/.test(clean);
  return { raw: trimmed, normalized: clean || null, valid };
}

function splitName(fullName: string): { firstName: string; lastName: string | null } {
  const cleaned = cleanCellText(fullName);
  if (!cleaned) return { firstName: '', lastName: null };
  const parts = cleaned.split(' ');
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return {
    firstName: parts.slice(0, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

function looksLikePhone(text: string): boolean {
  const digits = text.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 14;
}

function normHeader(h: string): string {
  return cleanCellText(h).toLowerCase().replace(/[^a-z0-9]/g, '');
}

interface ColumnMap {
  project: number;
  sl: number;
  idNo: number;
  name: number;
  designation: number;
  contact: number;
  remarks: number;
}

function detectHeaderRow(rows: string[][]): { index: number; cols: ColumnMap; headers: string[] } | null {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const r = rows[i];
    const norms = r.map(normHeader);
    const used = new Set<number>();

    const claim = (exact: string[], partial: string[], exclude: string[] = []): number => {
      for (const m of exact) {
        const idx = norms.findIndex((h, ci) => !used.has(ci) && h === m);
        if (idx >= 0) {
          used.add(idx);
          return idx;
        }
      }
      for (const m of partial) {
        const idx = norms.findIndex(
          (h, ci) => !used.has(ci) && h.includes(m) && !exclude.some((ex) => h.includes(ex)),
        );
        if (idx >= 0) {
          used.add(idx);
          return idx;
        }
      }
      return -1;
    };

    // Claim Project Name, SL, ID, Designation, Contact, Remarks FIRST so "Project Name"
    // can never be mistaken for "Name of Employee".
    const projectIdx = claim(
      ['projectname', 'project', 'sitename', 'site', 'department', 'branch', 'location'],
      ['project', 'department', 'site'],
    );
    const slIdx = claim(
      ['slno', 'sino', 'sl', 'si', 'serialno', 'serial', 'srno'],
      ['slno', 'sino', 'serial'],
    );
    const idIdx = claim(
      ['idno', 'employeeid', 'empid', 'employeeno', 'empno', 'id'],
      ['idno', 'employeeid', 'empid', 'employeeno', 'empno'],
    );
    const designationIdx = claim(
      ['designation', 'desig', 'position', 'post', 'role', 'jobtitle'],
      ['designation', 'desig', 'position'],
    );
    const phoneIdx = claim(
      ['contactnumber', 'contactno', 'contact', 'phonenumber', 'phoneno', 'phone', 'mobilenumber', 'mobileno', 'mobile', 'cell'],
      ['contact', 'phone', 'mobile', 'cell'],
    );
    const remarksIdx = claim(
      ['remarks', 'remark', 'notes', 'note', 'comments', 'comment'],
      ['remark', 'note', 'comment'],
    );
    const nameIdx = claim(
      ['nameofemployee', 'employeename', 'empname', 'fullname', 'name'],
      ['nameofemployee', 'employeename', 'empname', 'fullname', 'name'],
      ['project', 'site', 'department', 'bank', 'company', 'unit', 'designation'],
    );

    if (nameIdx >= 0 && (idIdx >= 0 || phoneIdx >= 0)) {
      return {
        index: i,
        headers: r.map(cleanCellText),
        cols: {
          project: projectIdx,
          sl: slIdx,
          idNo: idIdx,
          name: nameIdx,
          designation: designationIdx,
          contact: phoneIdx,
          remarks: remarksIdx,
        },
      };
    }
  }
  return null;
}

// ------------------------------------------------------------------ Main Parser

export function parseEmployeeDocxBuffer(buf: Buffer): DocxParseResult {
  const entries = unzipEntries(buf);
  const docXml = entries.get('word/document.xml')?.toString('utf8');
  if (!docXml) throw new Error('The .docx file does not contain word/document.xml');

  const tables = extractDocxTables(docXml);
  if (!tables.length) {
    throw new Error('No Word tables were found in the uploaded .docx document');
  }

  // Pick the table containing the expected employee header row
  let targetTable: string[][] = [];
  let headerInfo: ReturnType<typeof detectHeaderRow> = null;
  for (const t of tables) {
    const detected = detectHeaderRow(t);
    if (detected) {
      targetTable = t;
      headerInfo = detected;
      break;
    }
  }

  if (!headerInfo) {
    throw new Error(
      'Could not find the employee table header row (expected columns: Project Name | Sl. No. | ID No. | Name of Employee | Designation | Contact Number | Remarks)',
    );
  }

  const bannerLines = targetTable
    .slice(0, headerInfo.index)
    .map((r) => r.map(cleanCellText).filter(Boolean).join(' '))
    .filter(Boolean);

  const { cols } = headerInfo;
  const rows: DocxParsedEmployeeRow[] = [];
  let lastProject = '';
  let secondaryMergedCount = 0;

  for (let i = headerInfo.index + 1; i < targetTable.length; i++) {
    const rawRow = targetTable[i];
    const rowNumber = i + 1;
    const cell = (idx: number) => (idx >= 0 && idx < rawRow.length ? cleanCellText(rawRow[idx]) : '');

    const rawProject = cell(cols.project);
    const slNo = cell(cols.sl);
    const idNo = cell(cols.idNo);
    const empName = cell(cols.name);
    const designation = cell(cols.designation);
    const contactRaw = cell(cols.contact);
    const remarks = cell(cols.remarks);

    // Skip completely empty rows
    if (!rawProject && !slNo && !idNo && !empName && !designation && !contactRaw && !remarks) {
      continue;
    }

    // Carry-down / forward-fill Project Name
    if (rawProject) {
      lastProject = rawProject;
    }
    const effectiveProject = rawProject || lastProject || 'Unassigned';

    // Secondary / Alternate Phone continuation row:
    // ID No. and Name of Employee are empty, Contact Number contains a phone number.
    if (!idNo && !empName && contactRaw && looksLikePhone(contactRaw) && rows.length > 0) {
      const prev = rows[rows.length - 1];
      const sec = normalizeBdPhone(contactRaw);
      if (!prev.secondaryPhone) {
        prev.secondaryPhoneRaw = sec.raw;
        prev.secondaryPhone = sec.normalized;
        prev.secondaryPhoneValid = sec.valid;
        prev.secondaryPhoneRow = rowNumber;
      } else {
        prev.remarks = [prev.remarks, `Alt phone: ${sec.normalized ?? sec.raw}`].filter(Boolean).join('; ');
      }
      if (!sec.valid) {
        prev.warnings.push(`Secondary phone "${sec.raw}" (row ${rowNumber}) is not a valid BD mobile number`);
      }
      if (remarks) {
        prev.remarks = [prev.remarks, remarks].filter(Boolean).join('; ');
      }
      secondaryMergedCount++;
      continue;
    }

    // Skip pure site-section banner rows that have only a project name
    if (!idNo && !empName && !contactRaw && !designation) {
      continue;
    }

    const warnings: string[] = [];
    const errors: string[] = [];

    if (!empName) {
      errors.push('Employee name is missing');
    }

    // Handle multiple phones inside one cell separated by "/" or ","
    const phoneParts = contactRaw
      ? contactRaw
          .split(/[/,;]+/)
          .map((p) => p.trim())
          .filter(Boolean)
      : [];
    const primaryPhone = phoneParts.length ? normalizeBdPhone(phoneParts[0]) : { raw: '', normalized: null, valid: false };
    let secondaryPhoneRaw: string | null = null;
    let secondaryPhone: string | null = null;
    let secondaryPhoneValid: boolean | null = null;
    if (phoneParts.length > 1) {
      const sec = normalizeBdPhone(phoneParts[1]);
      secondaryPhoneRaw = sec.raw;
      secondaryPhone = sec.normalized;
      secondaryPhoneValid = sec.valid;
      secondaryMergedCount++;
      if (!sec.valid) warnings.push(`Alternate phone "${sec.raw}" is not a valid BD mobile number`);
    }

    if (contactRaw && !primaryPhone.valid) {
      warnings.push(`Phone "${primaryPhone.raw}" is not a standard Bangladesh mobile number (01XXXXXXXXX)`);
    }
    if (!idNo) {
      warnings.push('ID No. is empty — a new employee ID will be auto-generated if imported as New');
    }

    const projectSuggestion = suggestProjectCorrection(effectiveProject);
    if (projectSuggestion) {
      warnings.push(`Possible typo in Project Name: "${effectiveProject}" → "${projectSuggestion}"`);
    }
    const designationSuggestion = designation ? suggestDesignationCorrection(designation) : null;
    if (designationSuggestion) {
      warnings.push(`Possible typo in Designation: "${designation}" → "${designationSuggestion}"`);
    }

    const { firstName, lastName } = splitName(empName);
    rows.push({
      rowNumber,
      projectName: effectiveProject,
      projectSuggestion,
      slNo,
      employeeNo: idNo,
      name: empName,
      firstName,
      lastName,
      designation,
      designationSuggestion,
      phoneRaw: primaryPhone.raw,
      phone: primaryPhone.normalized,
      phoneValid: primaryPhone.valid,
      secondaryPhoneRaw,
      secondaryPhone,
      secondaryPhoneValid,
      secondaryPhoneRow: phoneParts.length > 1 ? rowNumber : null,
      remarks: remarks || null,
      warnings,
      errors,
    });
  }

  return {
    headersDetected: headerInfo.headers,
    bannerLines,
    totalTableRows: targetTable.length,
    secondaryMergedCount,
    rows,
  };
}

// ------------------------------------------------------------------ Sample .docx Generator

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
    const comp = deflateRawSync(e.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cd, eocd]);
}

const xmlEsc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Generates a valid sample `.docx` mirroring `Employee List Update.docx` layout. */
export function buildEmployeeListSampleDocx(): Buffer {
  const sampleRows: string[][] = [
    ['Project Name', 'SI. No.', 'ID No.', 'Name of Employee', 'Designation', 'Contact Number', 'Remarks'],
    ['Head Office', '1', '0001-001', 'Md. Rahim Uddin', 'General Manager', '01730 701902', ''],
    ['', '2', '0001-002', 'Maruf Hossain', 'Sr. Executive (Pro.Eng)', '01711 223344', ''],
    ['', '', '', '', '', '01625 841815', 'Alternate number'],
    ['Mirpur-10', '3', '0001-003', 'Karim Mia', 'Site Supervisor', '01819 556677', ''],
    ['', '4', '0001-004', 'Sujon Ali', 'Curring Man', '01912 334455', ''],
    ['Mymensing', '5', '0001-005', 'Nadia Islam', 'Project Engineer', '01755 998877', 'Site lead'],
  ];

  const rowsXml = sampleRows
    .map((cells, ri) => {
      const isHead = ri === 0;
      const tcs = cells
        .map(
          (val) =>
            `<w:tc><w:tcPr>${isHead ? '<w:shd w:fill="2D4A7C"/>' : ''}</w:tcPr><w:p><w:r><w:rPr>${
              isHead ? '<w:b/><w:color w:val="FFFFFF"/>' : ''
            }<w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${xmlEsc(val)}</w:t></w:r></w:p></w:tc>`,
        )
        .join('');
      return `<w:tr>${isHead ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tcs}</w:tr>`;
    })
    .join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="16386F"/></w:rPr><w:t>Smart Properties Ltd.</w:t></w:r></w:p>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/></w:rPr><w:t>Employee List with Contact List</w:t></w:r></w:p>
    <w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="140"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:color w:val="475569"/></w:rPr><w:t>205/1-205/1A, West Kafrul, Begum Rokeya Soroni, Dhaka.</w:t></w:r></w:p>
    <w:tbl>
      <w:tblPr>
        <w:tblW w:w="5000" w:type="pct"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="6" w:color="2D4A7C"/><w:bottom w:val="single" w:sz="6" w:color="2D4A7C"/>
          <w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/>
          <w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/>
        </w:tblBorders>
      </w:tblPr>
      ${rowsXml}
    </w:tbl>
    <w:sectPr>
      <w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>
      <w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  return buildZip([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
  ]);
}
