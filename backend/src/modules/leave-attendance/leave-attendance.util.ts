import { AttendanceStatus } from '../../common/hr';

export interface ShiftTiming {
  startTime: string;
  endTime: string;
  graceMinutes: number;
  breakMinutes: number;
  isNightShift: boolean;
  weeklyOffDays: number[];
}

export interface OtPolicy {
  weekdayRate: number;
  weekendRate: number;
  holidayRate: number;
  dailyLimitHours: number;
  autoCalculate: boolean;
}

export function parseTimeMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm) return null;
  const parts = hhmm.split(':').map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return null;
  return parts[0] * 60 + parts[1];
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function dayTypeForDate(
  date: string,
  weeklyOffDays: number[],
  holidayDates: Set<string>,
): 'holiday' | 'weekend' | 'weekday' {
  if (holidayDates.has(date)) return 'holiday';
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weeklyOffDays.includes(dow)) return 'weekend';
  return 'weekday';
}

export function countLeaveWorkingDays(opts: {
  fromDate: string;
  toDate: string;
  isHalfDay?: boolean;
  weeklyOffDays: number[];
  holidayDates: Set<string>;
}): number {
  const { fromDate, toDate, isHalfDay, weeklyOffDays, holidayDates } = opts;
  if (toDate < fromDate) return 0;
  if (isHalfDay) {
    if (fromDate !== toDate) return 0;
    return dayTypeForDate(fromDate, weeklyOffDays, holidayDates) === 'weekday' ? 0.5 : 0;
  }
  let count = 0;
  const start = new Date(`${fromDate}T00:00:00Z`);
  const end = new Date(`${toDate}T00:00:00Z`);
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (dayTypeForDate(iso, weeklyOffDays, holidayDates) === 'weekday') {
      count++;
    }
  }
  return count;
}

export function evaluateShiftAttendance(opts: {
  checkIn?: string | null;
  checkOut?: string | null;
  shift: ShiftTiming;
  dayType: 'holiday' | 'weekend' | 'weekday';
  otPolicy?: OtPolicy | null;
}): {
  status: AttendanceStatus;
  workHours: number;
  overtimeHours: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
} {
  const { checkIn, checkOut, shift, dayType, otPolicy } = opts;
  const inMin = parseTimeMinutes(checkIn);
  const outMinRaw = parseTimeMinutes(checkOut);
  const shiftStart = parseTimeMinutes(shift.startTime) ?? 9 * 60;
  let shiftEnd = parseTimeMinutes(shift.endTime) ?? 18 * 60;
  if (shift.isNightShift || shiftEnd <= shiftStart) {
    shiftEnd += 24 * 60;
  }

  let lateMinutes = 0;
  if (inMin !== null && dayType === 'weekday') {
    const adjustedIn = shift.isNightShift && inMin < shiftStart - 240 ? inMin + 24 * 60 : inMin;
    const graceEnd = shiftStart + (shift.graceMinutes ?? 0);
    if (adjustedIn > graceEnd) {
      lateMinutes = adjustedIn - shiftStart;
    }
  }

  let workMinutes = 0;
  let earlyLeaveMinutes = 0;
  if (inMin !== null && outMinRaw !== null) {
    let outMin = outMinRaw;
    if (outMin < inMin || (shift.isNightShift && outMin < shiftStart - 240)) {
      outMin += 24 * 60;
    }
    const baseIn = shift.isNightShift && inMin < shiftStart - 240 ? inMin + 24 * 60 : inMin;
    const rawSpan = Math.max(0, outMin - baseIn);
    const breakDeduct = rawSpan > shift.breakMinutes + 120 ? shift.breakMinutes : 0;
    workMinutes = Math.max(0, rawSpan - breakDeduct);

    if (dayType === 'weekday' && outMin < shiftEnd) {
      earlyLeaveMinutes = shiftEnd - outMin;
    }
  }

  const expectedShiftWork = Math.max(60, shiftEnd - shiftStart - shift.breakMinutes);
  let overtimeHours = 0;
  if (workMinutes > 0 && (otPolicy?.autoCalculate ?? true)) {
    const extraMin = dayType === 'weekday' ? Math.max(0, workMinutes - expectedShiftWork) : workMinutes;
    const rawOt = round2(extraMin / 60);
    const cap = otPolicy?.dailyLimitHours ?? 4;
    overtimeHours = Math.min(cap, rawOt);
  }

  const workHours = round2(workMinutes / 60);
  let status = AttendanceStatus.PRESENT;
  if (inMin === null && outMinRaw === null) {
    status = dayType === 'holiday' ? AttendanceStatus.HOLIDAY : dayType === 'weekend' ? AttendanceStatus.WEEKEND : AttendanceStatus.ABSENT;
  } else if (dayType === 'holiday') {
    status = AttendanceStatus.HOLIDAY;
  } else if (dayType === 'weekend') {
    status = AttendanceStatus.WEEKEND;
  } else if (workHours > 0 && workHours <= 4.5 && lateMinutes > 60) {
    status = AttendanceStatus.HALF_DAY;
  } else if (lateMinutes > 0) {
    status = AttendanceStatus.LATE;
  }

  return { status, workHours, overtimeHours, lateMinutes, earlyLeaveMinutes };
}
