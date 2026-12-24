import {
  buildEmployeeListSampleDocx,
  normalizeBdPhone,
  parseEmployeeDocxBuffer,
  suggestDesignationCorrection,
  suggestProjectCorrection,
} from './employee-docx-import.util';

describe('employee-docx-import.util', () => {
  test('normalizes and validates Bangladesh mobile numbers', () => {
    expect(normalizeBdPhone('01730 701902')).toEqual({
      raw: '01730 701902',
      normalized: '01730701902',
      valid: true,
    });
    expect(normalizeBdPhone('+880 1625-841815')).toEqual({
      raw: '+880 1625-841815',
      normalized: '01625841815',
      valid: true,
    });
    expect(normalizeBdPhone('02-9141986').valid).toBe(false);
  });

  test('flags common source typos without silently mutating raw text', () => {
    expect(suggestProjectCorrection('Mymensing')).toBe('Mymensingh');
    expect(suggestProjectCorrection('IUB, Uttora')).toBe('IUB, Uttara');
    expect(suggestDesignationCorrection('Curring Man')).toBe('Curing Man');
    expect(suggestDesignationCorrection('Sr. Executive (Pro.Eng)')).toBe('Sr. Executive (Project Engineer)');
    expect(suggestProjectCorrection('Head Office')).toBeNull();
  });

  test('round-trips generated sample .docx with forward-filled projects and merged secondary phone row', () => {
    const docx = buildEmployeeListSampleDocx();
    const parsed = parseEmployeeDocxBuffer(docx);

    expect(parsed.rows).toHaveLength(5);
    expect(parsed.secondaryMergedCount).toBe(1);

    // Carried-down project name + merged continuation phone row
    const maruf = parsed.rows.find((r) => r.employeeNo === '0001-002')!;
    expect(maruf.projectName).toBe('Head Office');
    expect(maruf.name).toBe('Maruf Hossain');
    expect(maruf.firstName).toBe('Maruf');
    expect(maruf.lastName).toBe('Hossain');
    expect(maruf.designation).toBe('Sr. Executive (Pro.Eng)');
    expect(maruf.phone).toBe('01711223344');
    expect(maruf.secondaryPhone).toBe('01625841815');
    expect(maruf.designationSuggestion).toBe('Sr. Executive (Project Engineer)');

    // Carried-down Mirpur-10 site + typo suggestion flagged
    const sujon = parsed.rows.find((r) => r.employeeNo === '0001-004')!;
    expect(sujon.projectName).toBe('Mirpur-10');
    expect(sujon.name).toBe('Sujon Ali');
    expect(sujon.designation).toBe('Curring Man');
    expect(sujon.designationSuggestion).toBe('Curing Man');

    // Mymensing typo flagged
    const nadia = parsed.rows.find((r) => r.employeeNo === '0001-005')!;
    expect(nadia.projectName).toBe('Mymensing');
    expect(nadia.name).toBe('Nadia Islam');
    expect(nadia.projectSuggestion).toBe('Mymensingh');
  });
});
