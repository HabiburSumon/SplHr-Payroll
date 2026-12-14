import { cellToString, headerToColumn, mapRow, normalizeEnum } from './employee-import.util';

describe('employee import helpers', () => {
  it('maps friendly headers to columns', () => {
    expect(headerToColumn('First Name')).toBe('firstName');
    expect(headerToColumn('first_name')).toBe('firstName');
    expect(headerToColumn('Department Code')).toBe('departmentCode');
    expect(headerToColumn('Managers')).toBeNull();
    expect(headerToColumn(undefined)).toBeNull();
  });

  it('normalises Excel cell shapes', () => {
    expect(cellToString('  Rahim ')).toBe('Rahim');
    expect(cellToString(1712345678)).toBe('1712345678');
    expect(cellToString(new Date('2026-01-15T00:00:00Z'))).toBe('2026-01-15');
    expect(cellToString({ richText: [{ text: 'Ra' }, { text: 'him' }] })).toBe('Rahim');
    expect(cellToString({ formula: 'A1', result: 'x' })).toBe('x');
    expect(cellToString({ text: 'a@b.com', hyperlink: 'mailto:a@b.com' })).toBe('a@b.com');
    expect(cellToString('   ')).toBeUndefined();
    expect(cellToString(null)).toBeUndefined();
  });

  it('builds a row from headers and cells, skipping unknown columns', () => {
    const headers = [headerToColumn('firstName'), null, headerToColumn('Joining Date')];
    expect(mapRow(headers, ['Rahim', 'ignored', new Date('2026-02-01T00:00:00Z')])).toEqual({
      firstName: 'Rahim',
      joiningDate: '2026-02-01',
    });
  });

  it('normalises enum aliases', () => {
    expect(normalizeEnum('Part-Time')).toBe('part_time');
    expect(normalizeEnum('Contract')).toBe('contractual');
    expect(normalizeEnum('MALE')).toBe('male');
    expect(normalizeEnum(undefined)).toBeUndefined();
  });
});
