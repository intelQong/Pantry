// The rules behind "Did you go shopping?". The hourly sweep and the Today card
// both use them, so the push and the card always agree. Safe to import in the Worker.
import { epochSecondsToDateInput } from "./utilities";

const DAY = 86400;

/** Real trips are nearly always ticked off within four days of the first item going on. */
export const FORGOTTEN_AFTER = 4 * DAY;
/** How long before asking again. */
export const ASK_AGAIN_AFTER = 3 * DAY;

/** Something has waited on the list long enough that a shop was probably missed. */
export const hasForgottenShop = (entries: { addedAt: number }[], now: number): boolean =>
  entries.some((e) => now - e.addedAt >= FORGOTTEN_AFTER);

/** Whether the entry was already on the list on that day ('YYYY-MM-DD'), so was probably bought. */
export const onListBy = (entry: { addedAt: number }, day: string): boolean =>
  epochSecondsToDateInput(entry.addedAt) <= day;

const SNOOZE_KEY = "pantry-shop-question-until";

export function isSnoozed(now: number): boolean {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY)) > now;
  } catch {
    return false;
  }
}

export function snooze(now: number): void {
  try {
    localStorage.setItem(SNOOZE_KEY, String(now + ASK_AGAIN_AFTER));
  } catch {
    // Storage blocked: the card simply comes back next time.
  }
}
