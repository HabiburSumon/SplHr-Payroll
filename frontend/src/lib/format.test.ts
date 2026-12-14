import { daysUntil, formatDate, fullName, initials, label, tenureLabel, timeAgo } from './format';

describe('format helpers', () => {
  it('joins names without trailing spaces', () => {
    expect(fullName({ firstName: 'Hana', lastName: 'Akter' })).toBe('Hana Akter');
    expect(fullName({ firstName: 'Manik', lastName: null })).toBe('Manik');
  });
  it('formats plain dates without timezone drift', () => {
    expect(formatDate('2026-01-15')).toBe('15 Jan 2026');
    expect(formatDate(null)).toBe('—');
    expect(formatDate('garbage')).toBe('—');
  });
  it('labels enums and falls back to the raw value', () => {
    expect(label('part_time')).toBe('Part-time');
    expect(label('custom')).toBe('custom');
    expect(label(undefined)).toBe('—');
  });
  it('builds avatar initials and calculates tenure and countdowns', () => {
    expect(initials('Hana', 'Akter')).toBe('HA');
    expect(initials('Manik', null)).toBe('M');
    expect(tenureLabel('2024-01-15', '2026-06-20')).toBe('2 Years 5 Months');
    expect(tenureLabel('2026-06-01', '2026-06-15')).toBe('14 Days');
    expect(daysUntil('2026-06-20', '2026-06-15')).toBe(5);
    expect(daysUntil(null)).toBeNull();
  });
  it('formats relative timestamps', () => {
    const now = new Date('2026-12-06T12:00:00Z').getTime();
    expect(timeAgo('2026-12-06T11:59:30Z', now)).toBe('Just now');
    expect(timeAgo('2026-12-06T11:45:00Z', now)).toBe('15m ago');
    expect(timeAgo('2026-12-06T09:00:00Z', now)).toBe('3h ago');
    expect(timeAgo('2026-12-04T12:00:00Z', now)).toBe('2d ago');
  });
});
