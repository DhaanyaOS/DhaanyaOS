import {
  getScheduledFrequenciesForIstMinute,
  toIstParts,
} from './stock-reports-schedule.js';
import { runReportsForAllBusinesses } from './stock-reports-builder.js';

const SCHEDULER_POLL_INTERVAL_MS = 30_000;
const STARTUP_CATCHUP_DELAY_MS = 5_000;

let pollTimer: NodeJS.Timeout | null = null;
let catchupTimer: NodeJS.Timeout | null = null;
let isTickRunning = false;
const executedMinuteKeys = new Set<string>();

function pruneMinuteKeyCache(): void {
  if (executedMinuteKeys.size > 128) {
    const keys = Array.from(executedMinuteKeys);
    for (let i = 0; i < keys.length - 64; i++) {
      executedMinuteKeys.delete(keys[i]);
    }
  }
}

async function runSchedulerTick(): Promise<void> {
  if (isTickRunning) return;
  const now = new Date();
  const dueFrequencies = getScheduledFrequenciesForIstMinute(now);
  if (dueFrequencies.length === 0) return;

  const ist = toIstParts(now);
  const minuteTag = `${ist.dateKey}T${String(ist.hour).padStart(2, '0')}:${String(ist.minute).padStart(2, '0')}`;

  isTickRunning = true;
  try {
    for (const freq of dueFrequencies) {
      const execKey = `${freq}::${minuteTag}`;
      if (executedMinuteKeys.has(execKey)) continue;
      executedMinuteKeys.add(execKey);
      pruneMinuteKeyCache();

      console.log(`[Stock Reports Scheduler] Running scheduled ${freq} generation at ${minuteTag} IST`);
      const result = await runReportsForAllBusinesses({
        reportType: freq,
        triggerSource: 'SCHEDULED',
        now,
      });
      console.log(
        `[Stock Reports Scheduler] Completed ${freq} run for ${result.businessCount} businesses.`
      );
    }
  } catch (error) {
    console.error('[Stock Reports Scheduler] Scheduled run error:', error);
  } finally {
    isTickRunning = false;
  }
}

/**
 * Starts the IST Stock Report Scheduler inside the API server:
 *   - Daily   : 12:00 AM IST (00:00)
 *   - Weekly  : Sunday 12:30 AM IST (00:30)
 *   - Monthly : 1st of month 1:00 AM IST (01:00)
 *   - Yearly  : 1st January 2:00 AM IST (02:00)
 * Also performs an idempotent startup catch-up sweep shortly after boot.
 */
export function startStockReportScheduler(): void {
  if (pollTimer || catchupTimer) return;

  catchupTimer = setTimeout(() => {
    catchupTimer = null;
    void runReportsForAllBusinesses({ triggerSource: 'CATCHUP' })
      .then((res) => {
        console.log(
          `[Stock Reports Scheduler] Startup catch-up verified ${res.businessCount} businesses.`
        );
      })
      .catch((err) => {
        console.warn('[Stock Reports Scheduler] Startup catch-up warning:', err);
      });
  }, STARTUP_CATCHUP_DELAY_MS);
  catchupTimer.unref();

  pollTimer = setInterval(() => {
    void runSchedulerTick();
  }, SCHEDULER_POLL_INTERVAL_MS);
  pollTimer.unref();

  console.log(
    '[Stock Reports Scheduler] Active (IST): Daily 12:00 AM | Weekly Sun 12:30 AM | Monthly 1st 1:00 AM | Yearly Jan 1 2:00 AM'
  );
}

export function stopStockReportScheduler(): void {
  if (catchupTimer) {
    clearTimeout(catchupTimer);
    catchupTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
