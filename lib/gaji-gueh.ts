export const attendanceStatusLabels = {
  kerja: "Kerja",
  libur: "Libur / Tgl Merah",
  "tidak-masuk": "Tidak masuk – tidak dibayar",
  "cuti-dibayar": "Cuti / Izin dibayar",
} as const;

export type AttendanceStatus = keyof typeof attendanceStatusLabels;
export type AttendancePunches = { clockIn: string; clockOut: string };
export type AttendanceDay = AttendancePunches & {
  day: number;
  weekday: number;
  status: AttendanceStatus;
  nextDay: boolean;
  overtimeNote?: string;
};

const shiftStart = 8 * 60;
const weekdayEnd = 16 * 60;
const saturdayEnd = 15 * 60;
const overtimeThreshold = 120;
const overtimeRoundingMinutes = 30;

export function isAttendancePeriod(period: string) {
  return /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(period);
}

export function createAttendanceDays(period: string, punches: Partial<Record<number, AttendancePunches>> = {}): AttendanceDay[] {
  if (!isAttendancePeriod(period)) return [];
  const [year, month] = period.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return {
      day,
      weekday,
      status: weekday === 0 ? "libur" : "kerja",
      clockIn: punches[day]?.clockIn ?? "",
      clockOut: punches[day]?.clockOut ?? "",
      nextDay: false,
    };
  });
}

function clockMinutes(time: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function isPayrollAmount(value: number) {
  return Number.isFinite(value) && value >= 0;
}

export function calculatePayroll(
  days: AttendanceDay[],
  baseSalary: number,
  adjustments: { bonus?: number; kasbon?: number } = {},
) {
  const salary = isPayrollAmount(baseSalary) ? baseSalary : 0;
  const { bonus: enteredBonus = 0, kasbon: enteredKasbon = 0 } = adjustments;
  const bonus = isPayrollAmount(enteredBonus) ? enteredBonus : 0;
  const kasbon = isPayrollAmount(enteredKasbon) ? enteredKasbon : 0;
  let activeDays = 0;
  let activeMinutes = 0;
  let lateMinutes = 0;
  let overtimeMinutes = 0;
  let absentMinutes = 0;

  const daily = days.map((day) => {
    const shiftEnd = day.weekday === 6 ? saturdayEnd : weekdayEnd;
    const scheduled = day.weekday === 0 ? 0 : shiftEnd - shiftStart;
    if (day.status !== "libur") {
      activeDays++;
      activeMinutes += scheduled;
    }

    const clockIn = clockMinutes(day.clockIn);
    const clockOut = clockMinutes(day.clockOut);
    const isWorking = day.status === "kerja";
    const late = isWorking && clockIn !== null ? Math.max(0, clockIn - shiftStart) : 0;
    const afterShift = isWorking && clockOut !== null ? clockOut + (day.nextDay ? 24 * 60 : 0) - shiftEnd : 0;
    const overtime = afterShift > overtimeThreshold
      ? Math.round(afterShift / overtimeRoundingMinutes) * overtimeRoundingMinutes
      : 0;
    const absent = day.status === "tidak-masuk" ? scheduled : 0;

    lateMinutes += late;
    overtimeMinutes += overtime;
    absentMinutes += absent;
    return { ...day, late, overtime, absent };
  });

  const rate = activeMinutes ? salary / activeMinutes : 0;
  const lateDeduction = lateMinutes * rate * 2;
  const absenceDeduction = absentMinutes * rate;
  const overtimePay = overtimeMinutes * rate;
  const finalSalary = salary - lateDeduction - absenceDeduction + overtimePay + bonus - kasbon;
  return {
    daily,
    salary,
    bonus,
    kasbon,
    activeDays,
    activeMinutes,
    lateMinutes,
    overtimeMinutes,
    absentMinutes,
    rate,
    lateDeduction,
    absenceDeduction,
    overtimePay,
    finalSalary,
  };
}
