/**
 * Tunables for the push-reminder service. Everything that depends on the cron cadence lives here,
 * so moving to a faster schedule (Pro plan: every 15 min) only means editing vercel.json and these.
 *
 * Cadence on the Hobby plan (confirmed in vercel.com/docs/schedules/cron-jobs/usage-and-pricing):
 * each cron entry may run at most once a day and fires anywhere inside its hour ("0 5 * * *" runs
 * between 05:00 and 05:59 UTC). vercel.json registers 24 such entries (one per UTC hour, all hitting
 * /api/cron/remind), so consecutive runs are always less than 120 minutes apart (worst case H:00 then
 * H+1:59). A reminder window that is open for ≥ 120 minutes therefore always contains a run.
 */

/** Largest possible gap between two cron runs, in minutes (see above). */
export const MAX_CRON_GAP_MIN = 120;

/** A morning reminder may arrive at most this late. Must be > MAX_CRON_GAP_MIN. */
export const LATE_WINDOW_MIN = 180;

/**
 * Latest local start for the morning window. The window ends at local midnight (a reminder sent
 * after midnight would belong to the wrong day), so a later start could fall between two runs.
 * Reminders set after 22:00 are therefore sent between 22:00 and midnight.
 */
export const LATEST_START_MIN = 24 * 60 - MAX_CRON_GAP_MIN;

/** Evening nudge opens at 20:30 local and stays open until midnight (210 min > MAX_CRON_GAP_MIN). */
export const NUDGE_START_MIN = 20 * 60 + 30;

/** No evening nudge within this many minutes of a morning reminder. */
export const NUDGE_GAP_MIN = 180;

/** Push message lifetime at the push service: undelivered reminders expire after this. */
export const PUSH_TTL_SECONDS = 4 * 60 * 60;
export const PUSH_TOPIC = 'selah-daily';
export const PUSH_TAG = 'selah-daily';
export const PUSH_TIMEOUT_MS = 10_000;

/** Consecutive failed deliveries before a subscription is dropped. */
export const MAX_FAILURES = 5;

/** Subscriptions not synced by the app for this long are considered abandoned and removed. */
export const STALE_AFTER_DAYS = 120;

/** Hard cap on stored subscriptions (this is a personal app; anything beyond is abuse). */
export const MAX_SUBSCRIPTIONS = 200;

/** Request bodies above this many bytes are refused with 413. */
export const MAX_BODY_BYTES = 4096;

/** Minimum seconds between two test pushes to the same subscription. */
export const TEST_COOLDOWN_SECONDS = 30;

/** Cron batch: parallel sends and the time budget (function maxDuration is 60 s in vercel.json). */
export const CRON_CONCURRENCY = 8;
export const CRON_BUDGET_MS = 45_000;

/** Blob pathname prefix; one JSON document per subscription. */
export const SUBS_PREFIX = 'push/subs/';
