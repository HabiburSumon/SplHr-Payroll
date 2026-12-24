import { AttendanceStatus } from '../../common/hr';
import { countLeaveWorkingDays, evaluateShiftAttendance, ShiftTiming } from './leave-attendance.util';

const DAY_SHIFT: ShiftTiming = {
  startTime: '09:00',
  endTime: '18:00',
  graceMinutes: 15,
  breakMinutes: 60,
  isNightShift: false,
  weeklyOffDays: [5, 6], // Fri, Sat
};

const NIGHT_SHIFT: ShiftTiming = {
  startTime: '22:00',
  endTime: '06:00',
  graceMinutes: 15,
  breakMinutes: 60,
  isNightShift: true,
  weeklyOffDays: [5, 6],
};

describe('leave-attendance utilities', () => {
  it('counts leave working days excluding weekly off days and holidays (LVA-04 / HOL-03)', () => {
    const holidays = new Set(['2026-12-16']);
    // 2026-12-13 (Sun) .. 2026-12-19 (Sat): Sun, Mon, Tue, [Wed Holiday], Thu, [Fri Off], [Sat Off] => 4 working days
    const days = countLeaveWorkingDays({
      fromDate: '2026-12-13',
      toDate: '2026-12-19',
      weeklyOffDays: [5, 6],
      holidayDates: holidays,
    });
    expect(days).toBe(4);
  });

  it('supports half-day leave only on a working weekday', () => {
    expect(
      countLeaveWorkingDays({
        fromDate: '2026-12-14', // Mon
        toDate: '2026-12-14',
        isHalfDay: true,
        weeklyOffDays: [5, 6],
        holidayDates: new Set(),
      }),
    ).toBe(0.5);

    expect(
      countLeaveWorkingDays({
        fromDate: '2026-12-16', // Holiday
        toDate: '2026-12-16',
        isHalfDay: true,
        weeklyOffDays: [5, 6],
        holidayDates: new Set(['2026-12-16']),
      }),
    ).toBe(0);
  });

  it('respects grace period and calculates late minutes, early leave & capped OT', () => {
    const onTime = evaluateShiftAttendance({
      checkIn: '09:15',
      checkOut: '18:00',
      shift: DAY_SHIFT,
      dayType: 'weekday',
    });
    expect(onTime.status).toBe(AttendanceStatus.PRESENT);
    expect(onTime.lateMinutes).toBe(0);
    expect(onTime.earlyLeaveMinutes).toBe(0);

    const lateWithOt = evaluateShiftAttendance({
      checkIn: '09:30',
      checkOut: '21:00',
      shift: DAY_SHIFT,
      dayType: 'weekday',
      otPolicy: { weekdayRate: 1.5, weekendRate: 2, holidayRate: 2.5, dailyLimitHours: 2, autoCalculate: true },
    });
    expect(lateWithOt.status).toBe(AttendanceStatus.LATE);
    expect(lateWithOt.lateMinutes).toBe(30);
    expect(lateWithOt.overtimeHours).toBe(2); // capped at dailyLimitHours=2
  });

  it('handles night shift rollover past midnight cleanly', () => {
    const res = evaluateShiftAttendance({
      checkIn: '22:05',
      checkOut: '06:05',
      shift: NIGHT_SHIFT,
      dayType: 'weekday',
    });
    expect(res.status).toBe(AttendanceStatus.PRESENT);
    expect(res.workHours).toBe(7); // 8h span minus 1h break
    expect(res.lateMinutes).toBe(0);
    expect(res.earlyLeaveMinutes).toBe(0);

    const latePastMidnight = evaluateShiftAttendance({
      checkIn: '00:15',
      checkOut: '05:30',
      shift: NIGHT_SHIFT,
      dayType: 'weekday',
    });
    expect(latePastMidnight.status).toBe(AttendanceStatus.LATE);
    expect(latePastMidnight.lateMinutes).toBe(135);
    expect(latePastMidnight.earlyLeaveMinutes).toBe(30);
  });

  it('flips attendance status between present and late when shift start/end times change', () => {
    // Employee punched 09:10 - 17:45
    const underEarlyShift = evaluateShiftAttendance({
      checkIn: '09:10',
      checkOut: '17:45',
      shift: { ...DAY_SHIFT, startTime: '08:30', endTime: '17:30', graceMinutes: 15 },
      dayType: 'weekday',
    });
    expect(underEarlyShift.status).toBe(AttendanceStatus.LATE);
    expect(underEarlyShift.lateMinutes).toBe(40);
    expect(underEarlyShift.earlyLeaveMinutes).toBe(0);

    const underLaterShift = evaluateShiftAttendance({
      checkIn: '09:10',
      checkOut: '17:45',
      shift: { ...DAY_SHIFT, startTime: '09:30', endTime: '18:30', graceMinutes: 15 },
      dayType: 'weekday',
    });
    expect(underLaterShift.status).toBe(AttendanceStatus.PRESENT);
    expect(underLaterShift.lateMinutes).toBe(0);
    expect(underLaterShift.earlyLeaveMinutes).toBe(45);
  });
});
