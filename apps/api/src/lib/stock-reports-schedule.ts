export type ReportFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type ReportTriggerSource = 'SCHEDULED' | 'CATCHUP' | 'MANUAL';

export const REPORT_FREQUENCIES: ReportFrequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

/** IST (Asia/Kolkata) fixed UTC offset: +05:30 = 19,800,000 ms (no DST). */
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_FULL_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export interface IstDateTimeParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  dayOfWeek: number; // 0 (Sunday) .. 6 (Saturday)
  hour: number;
  minute: number;
  second: number;
  dateKey: string; // YYYY-MM-DD
}

export interface ReportPeriodWindow {
  reportType: ReportFrequency;
  periodKey: string;
  periodLabel: string;
  periodStartDate: string;
  periodEndDate: string;
  periodStartUtc: Date;
  periodEndUtc: Date;
  scheduledForUtc: Date;
  isLiveSnapshot: boolean;
}

export interface ReportScheduleInfo {
  reportType: ReportFrequency;
  cronLabel: string;
  nextRunUtc: string;
  nextRunIstLabel: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDateKey(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function toIstParts(date: Date): IstDateTimeParts {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  return {
    year,
    month,
    day,
    dayOfWeek: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    dateKey: formatDateKey(year, month, day),
  };
}

export function istDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0
): Date {
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, millisecond) - IST_OFFSET_MS;
  return new Date(utcMs);
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateKey.split('-').map((v) => Number(v));
  return { year: y, month: m, day: d };
}

export function addDaysToIstDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const base = new Date(Date.UTC(year, month - 1, day) + deltaDays * DAY_MS);
  return formatDateKey(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate());
}

export function formatShortIstDate(dateKey: string): string {
  const { year, month, day } = parseDateKey(dateKey);
  return `${pad2(day)} ${MONTH_SHORT_NAMES[month - 1]} ${year}`;
}

export function formatIstTimestamp(dateOrIso: Date | string): string {
  const date = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  const p = toIstParts(date);
  const period = p.hour >= 12 ? 'PM' : 'AM';
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${pad2(p.day)} ${MONTH_SHORT_NAMES[p.month - 1]} ${p.year}, ${hour12}:${pad2(p.minute)} ${period} IST`;
}

export function buildReportSlug(reportType: ReportFrequency, periodKey: string): string {
  return `${reportType}--${periodKey}`;
}

export function parseReportSlug(
  slug: string
): { reportType: ReportFrequency; periodKey: string } | null {
  const idx = slug.indexOf('--');
  if (idx <= 0) return null;
  const rawType = slug.slice(0, idx).toUpperCase();
  const periodKey = slug.slice(idx + 2);
  if (
    !periodKey ||
    (rawType !== 'DAILY' && rawType !== 'WEEKLY' && rawType !== 'MONTHLY' && rawType !== 'YEARLY')
  ) {
    return null;
  }
  return { reportType: rawType, periodKey };
}

/**
 * Returns which scheduled report frequencies should execute at the exact IST minute of `now`:
 *   - DAILY   : 00:00 IST (every day)
 *   - WEEKLY  : 00:30 IST (Sunday)
 *   - MONTHLY : 01:00 IST (1st of month)
 *   - YEARLY  : 02:00 IST (Jan 1st)
 */
export function getScheduledFrequenciesForIstMinute(now: Date): ReportFrequency[] {
  const ist = toIstParts(now);
  const due: ReportFrequency[] = [];

  if (ist.hour === 0 && ist.minute === 0) {
    due.push('DAILY');
  }
  if (ist.dayOfWeek === 0 && ist.hour === 0 && ist.minute === 30) {
    due.push('WEEKLY');
  }
  if (ist.day === 1 && ist.hour === 1 && ist.minute === 0) {
    due.push('MONTHLY');
  }
  if (ist.month === 1 && ist.day === 1 && ist.hour === 2 && ist.minute === 0) {
    due.push('YEARLY');
  }

  return due;
}

/**
 * Builds the report period window corresponding to a trigger occurring on IST day `triggerDateKey`:
 *   - DAILY   at triggerDateKey 00:00 IST -> covers triggerDateKey - 1 day
 *   - WEEKLY  at Sunday triggerDateKey 00:30 IST -> covers [triggerDateKey - 7 .. triggerDateKey - 1]
 *   - MONTHLY at 1st triggerDateKey 01:00 IST -> covers previous calendar month
 *   - YEARLY  at Jan 1 triggerDateKey 02:00 IST -> covers previous calendar year
 */
export function buildCompletedPeriodWindowForTriggerDate(
  reportType: ReportFrequency,
  triggerDateKey: string
): ReportPeriodWindow {
  const { year, month, day } = parseDateKey(triggerDateKey);

  if (reportType === 'DAILY') {
    const targetDayKey = addDaysToIstDateKey(triggerDateKey, -1);
    const t = parseDateKey(targetDayKey);
    return {
      reportType: 'DAILY',
      periodKey: targetDayKey,
      periodLabel: formatShortIstDate(targetDayKey),
      periodStartDate: targetDayKey,
      periodEndDate: targetDayKey,
      periodStartUtc: istDateTimeToUtc(t.year, t.month, t.day, 0, 0, 0, 0),
      periodEndUtc: istDateTimeToUtc(year, month, day, 0, 0, 0, 0),
      scheduledForUtc: istDateTimeToUtc(year, month, day, 0, 0, 0, 0),
      isLiveSnapshot: false,
    };
  }

  if (reportType === 'WEEKLY') {
    const startKey = addDaysToIstDateKey(triggerDateKey, -7);
    const endKey = addDaysToIstDateKey(triggerDateKey, -1);
    const s = parseDateKey(startKey);
    return {
      reportType: 'WEEKLY',
      periodKey: `${startKey}_${endKey}`,
      periodLabel: `${formatShortIstDate(startKey)} – ${formatShortIstDate(endKey)}`,
      periodStartDate: startKey,
      periodEndDate: endKey,
      periodStartUtc: istDateTimeToUtc(s.year, s.month, s.day, 0, 0, 0, 0),
      periodEndUtc: istDateTimeToUtc(year, month, day, 0, 0, 0, 0),
      scheduledForUtc: istDateTimeToUtc(year, month, day, 0, 30, 0, 0),
      isLiveSnapshot: false,
    };
  }

  if (reportType === 'MONTHLY') {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonthStartKey = formatDateKey(prevYear, prevMonth, 1);
    const prevMonthEndKey = addDaysToIstDateKey(formatDateKey(year, month, 1), -1);
    return {
      reportType: 'MONTHLY',
      periodKey: `${prevYear}-${pad2(prevMonth)}`,
      periodLabel: `${MONTH_FULL_NAMES[prevMonth - 1]} ${prevYear}`,
      periodStartDate: prevMonthStartKey,
      periodEndDate: prevMonthEndKey,
      periodStartUtc: istDateTimeToUtc(prevYear, prevMonth, 1, 0, 0, 0, 0),
      periodEndUtc: istDateTimeToUtc(year, month, 1, 0, 0, 0, 0),
      scheduledForUtc: istDateTimeToUtc(year, month, 1, 1, 0, 0, 0),
      isLiveSnapshot: false,
    };
  }

  const prevYear = year - 1;
  return {
    reportType: 'YEARLY',
    periodKey: `${prevYear}`,
    periodLabel: `Year ${prevYear}`,
    periodStartDate: `${prevYear}-01-01`,
    periodEndDate: `${prevYear}-12-31`,
    periodStartUtc: istDateTimeToUtc(prevYear, 1, 1, 0, 0, 0, 0),
    periodEndUtc: istDateTimeToUtc(year, 1, 1, 0, 0, 0, 0),
    scheduledForUtc: istDateTimeToUtc(year, 1, 1, 2, 0, 0, 0),
    isLiveSnapshot: false,
  };
}

/**
 * Enumerates all completed scheduled period windows for a business whose scheduled time <= `now`,
 * from the business start date (capped cleanly to prevent huge scans), sorted newest-first.
 */
export function enumerateDueScheduledPeriods(
  reportType: ReportFrequency,
  businessStartDate: Date,
  now: Date
): ReportPeriodWindow[] {
  const nowMs = now.getTime();
  const startIstKey = toIstParts(businessStartDate).dateKey;
  const todayIst = toIstParts(now);
  const windows: ReportPeriodWindow[] = [];

  if (reportType === 'DAILY') {
    const maxDays = 90;
    for (let offset = 0; offset < maxDays; offset++) {
      const triggerKey = addDaysToIstDateKey(todayIst.dateKey, -offset);
      const win = buildCompletedPeriodWindowForTriggerDate('DAILY', triggerKey);
      if (win.scheduledForUtc.getTime() > nowMs) continue;
      if (win.periodEndDate < startIstKey) break;
      windows.push(win);
    }
    return windows;
  }

  if (reportType === 'WEEKLY') {
    // Most recent Sunday on or before todayIst
    const mostRecentSundayKey = addDaysToIstDateKey(todayIst.dateKey, -todayIst.dayOfWeek);
    const maxWeeks = 52;
    for (let w = 0; w < maxWeeks; w++) {
      const triggerSundayKey = addDaysToIstDateKey(mostRecentSundayKey, -w * 7);
      const win = buildCompletedPeriodWindowForTriggerDate('WEEKLY', triggerSundayKey);
      if (win.scheduledForUtc.getTime() > nowMs) continue;
      if (win.periodEndDate < startIstKey) break;
      windows.push(win);
    }
    return windows;
  }

  if (reportType === 'MONTHLY') {
    const maxMonths = 24;
    let y = todayIst.year;
    let m = todayIst.month;
    for (let idx = 0; idx < maxMonths; idx++) {
      const triggerFirstKey = formatDateKey(y, m, 1);
      const win = buildCompletedPeriodWindowForTriggerDate('MONTHLY', triggerFirstKey);
      if (win.scheduledForUtc.getTime() <= nowMs) {
        if (win.periodEndDate < startIstKey) break;
        windows.push(win);
      }
      if (m === 1) {
        y -= 1;
        m = 12;
      } else {
        m -= 1;
      }
    }
    return windows;
  }

  // YEARLY
  const maxYears = 10;
  for (let idx = 0; idx < maxYears; idx++) {
    const triggerJan1Key = formatDateKey(todayIst.year - idx, 1, 1);
    const win = buildCompletedPeriodWindowForTriggerDate('YEARLY', triggerJan1Key);
    if (win.scheduledForUtc.getTime() > nowMs) continue;
    if (win.periodEndDate < startIstKey) break;
    windows.push(win);
  }
  return windows;
}

/**
 * Builds an on-demand live snapshot window covering the in-progress current IST day/week/month/year up to `now`.
 */
export function buildLiveCurrentPeriodWindow(
  reportType: ReportFrequency,
  now: Date
): ReportPeriodWindow {
  const ist = toIstParts(now);

  if (reportType === 'DAILY') {
    return {
      reportType: 'DAILY',
      periodKey: `${ist.dateKey}-LIVE`,
      periodLabel: `${formatShortIstDate(ist.dateKey)} (Live)`,
      periodStartDate: ist.dateKey,
      periodEndDate: ist.dateKey,
      periodStartUtc: istDateTimeToUtc(ist.year, ist.month, ist.day, 0, 0, 0, 0),
      periodEndUtc: now,
      scheduledForUtc: now,
      isLiveSnapshot: true,
    };
  }

  if (reportType === 'WEEKLY') {
    const weekStartKey = addDaysToIstDateKey(ist.dateKey, -ist.dayOfWeek);
    const ws = parseDateKey(weekStartKey);
    return {
      reportType: 'WEEKLY',
      periodKey: `${weekStartKey}_${ist.dateKey}-LIVE`,
      periodLabel: `${formatShortIstDate(weekStartKey)} – ${formatShortIstDate(ist.dateKey)} (Live)`,
      periodStartDate: weekStartKey,
      periodEndDate: ist.dateKey,
      periodStartUtc: istDateTimeToUtc(ws.year, ws.month, ws.day, 0, 0, 0, 0),
      periodEndUtc: now,
      scheduledForUtc: now,
      isLiveSnapshot: true,
    };
  }

  if (reportType === 'MONTHLY') {
    const monthStartKey = formatDateKey(ist.year, ist.month, 1);
    return {
      reportType: 'MONTHLY',
      periodKey: `${ist.year}-${pad2(ist.month)}-LIVE`,
      periodLabel: `${MONTH_FULL_NAMES[ist.month - 1]} ${ist.year} (Live)`,
      periodStartDate: monthStartKey,
      periodEndDate: ist.dateKey,
      periodStartUtc: istDateTimeToUtc(ist.year, ist.month, 1, 0, 0, 0, 0),
      periodEndUtc: now,
      scheduledForUtc: now,
      isLiveSnapshot: true,
    };
  }

  const yearStartKey = `${ist.year}-01-01`;
  return {
    reportType: 'YEARLY',
    periodKey: `${ist.year}-LIVE`,
    periodLabel: `Year ${ist.year} (Live)`,
    periodStartDate: yearStartKey,
    periodEndDate: ist.dateKey,
    periodStartUtc: istDateTimeToUtc(ist.year, 1, 1, 0, 0, 0, 0),
    periodEndUtc: now,
    scheduledForUtc: now,
    isLiveSnapshot: true,
  };
}

/**
 * Returns the next upcoming scheduled IST execution timestamp & label for UI schedule badges.
 */
export function getScheduleInfo(reportType: ReportFrequency, now: Date): ReportScheduleInfo {
  const ist = toIstParts(now);

  if (reportType === 'DAILY') {
    const nextDayKey = addDaysToIstDateKey(ist.dateKey, 1);
    const nd = parseDateKey(nextDayKey);
    const nextRun = istDateTimeToUtc(nd.year, nd.month, nd.day, 0, 0, 0, 0);
    return {
      reportType,
      cronLabel: 'Daily at 12:00 AM IST',
      nextRunUtc: nextRun.toISOString(),
      nextRunIstLabel: formatIstTimestamp(nextRun),
    };
  }

  if (reportType === 'WEEKLY') {
    let daysUntilSunday = (7 - ist.dayOfWeek) % 7;
    const candidateKey = addDaysToIstDateKey(ist.dateKey, daysUntilSunday);
    const c = parseDateKey(candidateKey);
    let nextRun = istDateTimeToUtc(c.year, c.month, c.day, 0, 30, 0, 0);
    if (nextRun.getTime() <= now.getTime()) {
      const nextSundayKey = addDaysToIstDateKey(candidateKey, 7);
      const ns = parseDateKey(nextSundayKey);
      nextRun = istDateTimeToUtc(ns.year, ns.month, ns.day, 0, 30, 0, 0);
    }
    return {
      reportType,
      cronLabel: 'Every Sunday at 12:30 AM IST',
      nextRunUtc: nextRun.toISOString(),
      nextRunIstLabel: formatIstTimestamp(nextRun),
    };
  }

  if (reportType === 'MONTHLY') {
    let targetYear = ist.year;
    let targetMonth = ist.month;
    let nextRun = istDateTimeToUtc(targetYear, targetMonth, 1, 1, 0, 0, 0);
    if (nextRun.getTime() <= now.getTime()) {
      if (targetMonth === 12) {
        targetYear += 1;
        targetMonth = 1;
      } else {
        targetMonth += 1;
      }
      nextRun = istDateTimeToUtc(targetYear, targetMonth, 1, 1, 0, 0, 0);
    }
    return {
      reportType,
      cronLabel: '1st of every month at 1:00 AM IST',
      nextRunUtc: nextRun.toISOString(),
      nextRunIstLabel: formatIstTimestamp(nextRun),
    };
  }

  let targetYear = ist.year;
  let nextRun = istDateTimeToUtc(targetYear, 1, 1, 2, 0, 0, 0);
  if (nextRun.getTime() <= now.getTime()) {
    targetYear += 1;
    nextRun = istDateTimeToUtc(targetYear, 1, 1, 2, 0, 0, 0);
  }
  return {
    reportType,
    cronLabel: '1st January every year at 2:00 AM IST',
    nextRunUtc: nextRun.toISOString(),
    nextRunIstLabel: formatIstTimestamp(nextRun),
  };
}
