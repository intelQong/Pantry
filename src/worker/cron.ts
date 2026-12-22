// The hourly restock digest sweep. Runs once an hour for every household
// member, but a member is only ever actually notified once, in their own
// local hour, on their own configured weekdays -- everything else is a
// cheap skip.

import type { Env } from "./env";
import { computeStatus, isQuietHour, localParts, byUrgency, type RestockItemInput } from "./restock";
import { sendToMember } from "./push";
import { summariseNames } from "./activity";
import { ASK_AGAIN_AFTER, FORGOTTEN_AFTER } from "../client/lib/forgottenShop";

interface MemberSweepRow {
  member_id: string;
  household_id: string;
  notify_days: string;
  notify_hour: number;
  timezone: string;
  lead_days: number;
  quiet_start: number;
  quiet_end: number;
}

interface CandidateItemRow extends RestockItemInput {
  id: string;
  name: string;
}

/** Days until the next reminder day after today; 7 when today is the only one. */
const daysToNextReminder = (notifyDays: number[], today: number): number =>
  Math.min(...notifyDays.map((d) => ((d - today + 6) % 7) + 1));

export async function runDigestSweep(env: Env, nowSecondsValue: number): Promise<void> {
  const members = await env.DB.prepare(
    `SELECT m.id AS member_id, m.household_id, s.notify_days, s.notify_hour,
            s.timezone, s.lead_days, s.quiet_start, s.quiet_end
       FROM member m
       JOIN member_settings s ON s.member_id = m.id`,
  ).all<MemberSweepRow>();

  for (const member of members.results) {
    const { date, hour, isoWeekday } = localParts(nowSecondsValue, member.timezone);

    if (hour !== member.notify_hour) continue;

    const notifyDays = member.notify_days.split(",").map((d) => Number(d.trim()));
    if (!notifyDays.includes(isoWeekday)) continue;

    if (isQuietHour(hour, member.quiet_start, member.quiet_end)) continue;

    // Staples that need attention, excluding anything already
    // sitting on the pending shop list -- nagging about something already
    // handled would just teach everyone to ignore the notification.
    const candidates = await env.DB.prepare(
      `SELECT i.id, i.name, i.last_purchased_at, i.created_at, i.restock_interval_days
         FROM item i
        WHERE i.household_id = ? AND i.is_staple = 1
          AND NOT EXISTS (
            SELECT 1 FROM list_entry le
             WHERE le.item_id = i.id AND le.household_id = i.household_id AND le.status = 'pending'
          )`,
    )
      .bind(member.household_id)
      .all<CandidateItemRow>();

    // Look ahead at least as far as the next reminder. With reminders only on
    // Saturday and a two-day lead, something due on Tuesday would otherwise go
    // unmentioned until four days after it was due.
    const leadDays = Math.max(member.lead_days, daysToNextReminder(notifyDays, isoWeekday));

    const due = candidates.results
      .map((row) => ({ name: row.name, status: computeStatus(row, leadDays, nowSecondsValue).status }))
      .filter((row) => row.status !== "ok")
      .sort(byUrgency);

    if (due.length === 0) continue;

    const title = due.length === 1 ? "1 item to restock" : `${due.length} items to restock`;
    const body = due
      .slice(0, 3)
      .map((row) => row.name)
      .join(", ");

    // One row per member per local day, claimed *before* sending.
    //
    // Writing the row afterwards would be check-then-act across an await: two
    // overlapping cron runs would both find no row, both push, and then the
    // loser's insert would throw a UNIQUE error from outside the try below --
    // ending the sweep, so every member after this one silently gets no digest
    // at all. Claiming first lets idx_notification_dedupe decide the race, and
    // only the winner sends. It is claimed here rather than at the top of the
    // loop so that a member with nothing due today can still be told later, if
    // something falls due before their notify hour passes.
    const claim = await env.DB.prepare(
      `INSERT OR IGNORE INTO notification_log (id, member_id, kind, local_date, sent_at, item_count)
       VALUES (?,?,?,?,?,?)`,
    )
      .bind(crypto.randomUUID(), member.member_id, "restock_digest", date, nowSecondsValue, due.length)
      .run();
    if ((claim.meta.changes ?? 0) === 0) continue;

    // One member's delivery blowing up must not abort the sweep for everyone
    // else -- this loop is the only thing standing between the household and
    // silently receiving no reminders at all.
    try {
      await sendToMember(env, member.member_id, { title, body });
    } catch (err) {
      console.error("Digest send failed for member", member.member_id, err);
      // Release the claim so the next sweep retries, rather than recording a
      // digest that never arrived.
      await env.DB.prepare(
        "DELETE FROM notification_log WHERE member_id = ? AND kind = 'restock_digest' AND local_date = ?",
      )
        .bind(member.member_id, date)
        .run();
    }
  }
}

/** 8 pm: late enough that the day's shop is over, and before the default quiet hours. */
const ASK_HOUR = 20;

/**
 * "Did you go shopping?" -- for a household whose list has gone untouched long
 * enough that someone probably shopped and forgot to tick it off.
 */
export async function runForgottenShopSweep(env: Env, now: number): Promise<void> {
  const members = await env.DB.prepare(
    `SELECT m.id, m.household_id, s.timezone, s.quiet_start, s.quiet_end
       FROM member m JOIN member_settings s ON s.member_id = m.id
      WHERE EXISTS (SELECT 1 FROM list_entry le
                     WHERE le.household_id = m.household_id AND le.status = 'pending' AND le.added_at <= ?)
        -- An hour's slack, so a cron that runs a little early still counts as three days.
        AND NOT EXISTS (SELECT 1 FROM notification_log n
                         WHERE n.member_id = m.id AND n.kind = 'forgotten_shop' AND n.sent_at > ?)`,
  )
    .bind(now - FORGOTTEN_AFTER, now - ASK_AGAIN_AFTER + 3600)
    .all<{ id: string; household_id: string; timezone: string; quiet_start: number; quiet_end: number }>();

  for (const member of members.results) {
    // The whole turn is guarded, so one member's bad row cannot stop the next's.
    try {
      const { date, hour } = localParts(now, member.timezone);
      if (hour !== ASK_HOUR || isQuietHour(hour, member.quiet_start, member.quiet_end)) continue;

      const pending = await env.DB.prepare(
        `SELECT COALESCE(i.name, le.custom_name) AS name
           FROM list_entry le LEFT JOIN item i ON i.id = le.item_id
          WHERE le.household_id = ? AND le.status = 'pending'
          ORDER BY le.added_at, le.rowid`,
      )
        .bind(member.household_id)
        .all<{ name: string }>();
      const names = pending.results.map((r) => r.name);
      if (names.length === 0) continue;

      // Claimed before sending, for the reason given in runDigestSweep.
      const claim = await env.DB.prepare(
        `INSERT OR IGNORE INTO notification_log (id, member_id, kind, local_date, sent_at, item_count)
         VALUES (?,?,'forgotten_shop',?,?,?)`,
      )
        .bind(crypto.randomUUID(), member.id, date, now, names.length)
        .run();
      if ((claim.meta.changes ?? 0) === 0) continue;

      try {
        await sendToMember(env, member.id, {
          title: "Did you go shopping?",
          body: `${summariseNames(names)} ${names.length === 1 ? "is" : "are"} still on your list. Tap to tick off what you bought.`,
          tag: "pantry-forgotten-shop",
          url: "/#/shopped",
        });
      } catch (err) {
        await env.DB.prepare(
          "DELETE FROM notification_log WHERE member_id = ? AND kind = 'forgotten_shop' AND local_date = ?",
        )
          .bind(member.id, date)
          .run();
        throw err;
      }
    } catch (err) {
      console.error("Shopping question failed for member", member.id, err);
    }
  }
}
