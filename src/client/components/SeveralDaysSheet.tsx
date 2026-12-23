import { useEffect, useMemo, useState } from "react";
import { BACKDATE_DAYS, type PurchaseWithItem } from "@shared/types";
import * as api from "../api";
import { BottomSheet } from "./BottomSheet";
import { useConfirm } from "./ConfirmSheet";
import { Icon } from "./Icon";
import { PriceInput } from "./PriceInput";
import { useToast } from "./Toast";
import { readSnapshot, writeSnapshot } from "../lib/cache";
import { formatMoney } from "../lib/money";
import {
  dateInputToEpochSeconds,
  epochSecondsToDateInput,
  findDuplicatePurchases,
  findNearbyTotals,
  formatDay,
} from "../lib/utilities";

/** One amount typed beside a day. The id makes saving it twice harmless. */
interface Row {
  id: string;
  amount: number | null;
}
type Draft = Record<string, Row[]>;

const DRAFT = "several-days";

/** Every day of `month` ('YYYY-MM') that can still be logged, oldest first. */
function daysOf(month: string, earliest: string, today: string): string[] {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: new Date(y!, m!, 0).getDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`).filter(
    (day) => day >= earliest && day <= today,
  );
}

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return epochSecondsToDateInput(new Date(y!, m! - 1 + by, 1).getTime() / 1000).slice(0, 7);
};

/**
 * Catching up from a notebook: a month laid out as days with an amount beside
 * each, and the month's total to hold against the page.
 *
 * What is typed is kept on the phone until it is saved, so closing the sheet
 * half way down a page loses nothing. Mount only while open.
 */
export function SeveralDaysSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const today = epochSecondsToDateInput(Date.now() / 1000);
  const earliest = epochSecondsToDateInput(Date.now() / 1000 - (BACKDATE_DAYS - 1) * 86400);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [draft, setDraft] = useState<Draft>(() => readSnapshot<Draft>(DRAFT)?.value ?? {});
  const [logged, setLogged] = useState<PurchaseWithItem[] | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    // Without these it still saves; it just cannot show what is already there.
    api.getPurchases().then(setLogged, () => {});
  }, []);
  useEffect(() => writeSnapshot(DRAFT, draft), [draft]);

  /** Typed amounts, shaped like the purchases they will become. */
  const typed = useMemo(
    () =>
      Object.entries(draft)
        .filter(([day]) => day >= earliest && day <= today)
        .flatMap(([day, rows]) =>
          rows
            .filter((r) => r.amount)
            .map((r) => ({
              id: r.id,
              day,
              itemName: "General expense",
              purchasedAt: dateInputToEpochSeconds(day),
              priceTotal: r.amount as number,
            })),
        )
        .sort((a, b) => a.day.localeCompare(b.day)),
    [draft, earliest, today],
  );

  /** Why an amount looks like a repeat, or null. */
  const repeatOf = (t: (typeof typed)[number], known: PurchaseWithItem[]): string | null => {
    if (findDuplicatePurchases(known, t.day, t.priceTotal).length > 0) return "Already logged this day";
    // Only the ones above it on the page, so a pair is flagged once.
    const others = typed.slice(0, typed.findIndex((o) => o.id === t.id));
    if (findDuplicatePurchases(others, t.day, t.priceTotal).length > 0) return "Typed twice for this day";
    const near = [...findNearbyTotals(known, t.day, t.priceTotal), ...findNearbyTotals(others, t.day, t.priceTotal)][0];
    return near ? `Same amount on ${formatDay(epochSecondsToDateInput(near.purchasedAt))}` : null;
  };

  const setAmount = (day: string, index: number, amount: number | null) =>
    setDraft((prev) => {
      const rows = [...(prev[day] ?? [])];
      rows[index] = { id: rows[index]?.id ?? crypto.randomUUID(), amount };
      return { ...prev, [day]: rows };
    });

  const inMonth = typed.filter((t) => t.day.startsWith(month));
  const loggedInMonth = (logged ?? []).filter((p) => epochSecondsToDateInput(p.purchasedAt).startsWith(month));
  const sum = (list: { priceTotal: number | null }[]) => list.reduce((n, p) => n + (p.priceTotal ?? 0), 0);
  const monthName = (key: string) =>
    new Date(dateInputToEpochSeconds(`${key}-01`) * 1000).toLocaleDateString(undefined, { month: "long" });
  const elsewhere = typed.length - inMonth.length;

  const save = async () => {
    setSaving(true);
    // Looked up again: the other phone may have added some since this opened.
    const known = await api.getPurchases().catch(() => logged ?? []);
    setLogged(known);
    const repeats = typed.flatMap((t) => {
      const why = repeatOf(t, known);
      return why ? [`${formatDay(t.day)}, ${formatMoney(t.priceTotal)}: ${why[0]!.toLowerCase()}${why.slice(1)}`] : [];
    });
    if (
      repeats.length > 0 &&
      !(await confirm({
        title: repeats.length === 1 ? "One amount looks like a repeat" : `${repeats.length} amounts look like repeats`,
        message: `${repeats.slice(0, 4).join(". ")}${repeats.length > 4 ? `, and ${repeats.length - 4} more` : ""}. Are you sure you want to add ${repeats.length === 1 ? "it" : "them"}?`,
        action: "Add Anyway",
      }))
    ) {
      setSaving(false);
      return;
    }

    let done = 0;
    try {
      for (const t of typed) {
        await api.addPurchase({ id: t.id, purchasedAt: t.purchasedAt, priceTotal: t.priceTotal, qty: 1, unit: "pcs" });
        done++;
        // Dropped one by one, so stopping half way leaves only what is unsaved.
        setDraft((prev) => ({ ...prev, [t.day]: (prev[t.day] ?? []).filter((r) => r.id !== t.id) }));
      }
      writeSnapshot(DRAFT, {});
      toast(`Saved ${done} ${done === 1 ? "amount" : "amounts"}: ${formatMoney(sum(typed))}`);
      onSaved();
      onClose();
    } catch (err) {
      const why = err instanceof api.ApiRequestError ? err.body.message : "Couldn't save";
      toast(done > 0 ? `Saved ${done} of ${typed.length}. ${why}` : why, "error");
      if (done > 0) onSaved();
      api.getPurchases().then(setLogged, () => {});
      setSaving(false);
    }
  };

  return (
    <BottomSheet open onClose={onClose} title="Add several days">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, -1))}
          disabled={month <= earliest.slice(0, 7)}
          aria-label="Previous month"
          className="icon-button -ml-3 text-accent-text disabled:opacity-30"
        >
          <Icon name="chevron" className="w-5 h-5 rotate-180" strokeWidth={2.2} />
        </button>
        <h3 className="text-base font-semibold text-text" aria-live="polite">
          {monthName(month)} {month.slice(0, 4)}
        </h3>
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, 1))}
          disabled={month >= today.slice(0, 7)}
          aria-label="Next month"
          className="icon-button -mr-3 text-accent-text disabled:opacity-30"
        >
          <Icon name="chevron" className="w-5 h-5" strokeWidth={2.2} />
        </button>
      </div>
      <p className="text-sm text-text-secondary mb-2">
        Type what each day came to. Leave the other days empty.
      </p>

      <ul className="divide-y divide-border-subtle">
        {daysOf(month, earliest, today).map((day) => {
          const rows = draft[day]?.length ? draft[day] : [{ id: "", amount: null }];
          const had = loggedInMonth.filter((p) => p.priceTotal && epochSecondsToDateInput(p.purchasedAt) === day);
          return (
            <li key={day} className="flex items-start gap-3 py-2">
              <div className="flex-1 min-w-0 pt-1">
                <span className="block text-base font-medium text-text">{formatDay(day)}</span>
                {had.length > 0 && (
                  <span className="block text-xs text-text-secondary">
                    Logged {had.length > 3 ? formatMoney(sum(had)) : had.map((p) => formatMoney(p.priceTotal)).join(" + ")}
                  </span>
                )}
              </div>
              <div className="w-[34vw] max-w-36 shrink-0 space-y-1.5">
                {rows.map((row, i) => {
                  const t = typed.find((x) => x.id === row.id);
                  const why = t ? repeatOf(t, logged ?? []) : null;
                  return (
                    // By position: the row gets its id on the first keystroke,
                    // and a key that changed then would drop the keyboard.
                    <div key={i}>
                      <PriceInput
                        value={row.amount}
                        onChange={(amount) => setAmount(day, i, amount)}
                        placeholder="Amount"
                        label={`Amount for ${formatDay(day)}${i > 0 ? `, number ${i + 1}` : ""}`}
                      />
                      {why && <p className="text-xs text-status-due mt-1">{why}</p>}
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setAmount(day, rows.length, null)}
                disabled={!rows[rows.length - 1]!.amount}
                aria-label={`Add another amount for ${formatDay(day)}`}
                className="icon-button -ml-2 -mr-3 text-accent-text disabled:invisible"
              >
                <Icon name="plus" className="w-4 h-4" strokeWidth={2.2} />
              </button>
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 -mx-5 px-5 pt-3 pb-3 bg-surface-raised border-t border-border">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-text-secondary">{monthName(month)} total</span>
          <span className="numeral text-xl font-bold text-text">{formatMoney(sum(loggedInMonth) + sum(inMonth))}</span>
        </div>
        <p className="text-xs text-text-secondary mb-3">
          {logged === null ? "" : `${formatMoney(sum(loggedInMonth))} already logged, `}
          {formatMoney(sum(inMonth))} new
          {elsewhere > 0 && `. ${elsewhere} more in another month`}
        </p>
        <button type="button" onClick={save} disabled={saving || typed.length === 0} className="w-full btn btn-primary">
          {saving ? "Saving…" : typed.length === 0 ? "Save" : `Save ${typed.length} ${typed.length === 1 ? "amount" : "amounts"}`}
        </button>
      </div>
    </BottomSheet>
  );
}
