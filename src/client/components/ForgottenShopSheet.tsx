import { useEffect, useState } from "react";
import type { ListEntry, PurchaseWithItem } from "@shared/types";
import * as api from "../api";
import { BottomSheet } from "./BottomSheet";
import { PriceInput } from "./PriceInput";
import { LoadingSpinner } from "./LoadingSpinner";
import { LoadFailed } from "./LoadFailed";
import { useOutbox } from "./Outbox";
import { useToast } from "./Toast";
import { formatMoney } from "../lib/money";
import { isOffline } from "../lib/cache";
import { onListBy } from "../lib/forgottenShop";
import {
  dateTimeInputToEpochSeconds,
  epochSecondsToDateInput,
  epochSecondsToDateTimeInput,
  findDuplicatePurchases,
} from "../lib/utilities";

const dayAgo = (n: number) => epochSecondsToDateInput(Date.now() / 1000 - n * 86400);

/**
 * Ticks off a shop after the fact: "Did you go shopping?"
 *
 * What was on the list by the chosen day starts ticked, and nothing is recorded
 * until Save. An item wrongly ticked drops off the list and resets its restock
 * clock, so the guess is always shown before it counts.
 *
 * Mount it only while open: each opening starts from a fresh list.
 */
export function ForgottenShopSheet({
  onClose,
  onSaved,
  initialDay,
  initialTotal = null,
}: {
  onClose: () => void;
  onSaved: () => void;
  initialDay?: string;
  initialTotal?: number | null;
}) {
  const [today, yesterday, earliest] = [dayAgo(0), dayAgo(1), dayAgo(30)];
  const [day, setDay] = useState(initialDay ?? today);
  const [entries, setEntries] = useState<ListEntry[] | null>(null);
  const [purchases, setPurchases] = useState<PurchaseWithItem[]>([]);
  const [failure, setFailure] = useState<"offline" | "error" | null>(null);
  /** Only what was tapped; everything else follows the day. */
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [total, setTotal] = useState<number | null>(initialTotal);
  const [duplicateOk, setDuplicateOk] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const { queueBuy } = useOutbox();
  const { toast } = useToast();

  const load = () => {
    setFailure(null);
    api.getList().then(setEntries, (err) => setFailure(isOffline(err) ? "offline" : "error"));
    // Only for the "already logged" check, so failing to load it is no reason to stop.
    api.getPurchases().then(setPurchases, () => {});
  };
  useEffect(load, []);

  useEffect(() => {
    setDuplicate(false);
    setDuplicateOk(false);
  }, [day, total]);

  const isTicked = (e: ListEntry) => chosen[e.id] ?? onListBy(e, day);
  const ticked = (entries ?? []).filter(isTicked);
  const amount = total !== null && total > 0 ? total : null;
  const validDay = day >= earliest && day <= today;
  const nothing = ticked.length === 0 && amount === null;

  const save = async () => {
    if (amount !== null && !duplicateOk && findDuplicatePurchases(purchases, day, amount).length > 0) {
      setDuplicate(true);
      setDuplicateOk(true);
      return;
    }
    setSaving(true);
    const purchasedAt = dateTimeInputToEpochSeconds(
      `${day}T${epochSecondsToDateTimeInput(Date.now() / 1000).slice(11)}`,
    );
    try {
      // The total first: it is the only part that can be refused, and then
      // nothing has been ticked off yet. The items carry no price, so the bill
      // counts the shop once.
      if (amount !== null) await api.addPurchase({ purchasedAt, priceTotal: amount, qty: 1, unit: "pcs" });
      for (const e of ticked) queueBuy(e.id, null, null, { purchasedAt, autoAdded: true });
      toast(
        ticked.length > 0
          ? `Ticked off ${ticked.length} ${ticked.length === 1 ? "item" : "items"}`
          : `Logged ${formatMoney(amount!)} spending`,
      );
      onSaved();
      onClose();
    } catch (err) {
      toast(err instanceof api.ApiRequestError ? err.body.message : "Couldn't save", "error");
      setSaving(false);
    }
  };

  return (
    <BottomSheet open onClose={onClose} title="Did you go shopping?">
      {failure ? (
        <LoadFailed offline={failure === "offline"} onRetry={load} />
      ) : !entries ? (
        <LoadingSpinner />
      ) : (
        <div className="space-y-4 pt-1">
          <div>
            <label htmlFor="shop-day" className="block text-xs font-medium text-text-secondary mb-1.5">
              When?
            </label>
            <div className="flex items-center gap-2">
              {([["Today", today], ["Yesterday", yesterday]] as const).map(([label, value]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={day === value}
                  onClick={() => setDay(value)}
                  className={`min-h-11 px-3 rounded-xl text-sm font-medium transition-colors ${
                    day === value ? "bg-accent-50 text-accent-text" : "bg-surface-sunken text-text-secondary"
                  }`}
                >
                  {label}
                </button>
              ))}
              <input
                id="shop-day"
                type="date"
                value={day}
                min={earliest}
                max={today}
                onChange={(e) => e.target.value && setDay(e.target.value)}
                className="field flex-1 min-w-0 min-h-11"
              />
            </div>
          </div>

          {entries.length === 0 ? (
            <p className="text-sm text-text-secondary">Your list is empty, so there's nothing to tick off.</p>
          ) : (
            <fieldset>
              <legend className="text-xs font-medium text-text-secondary mb-1.5">
                Untick anything you didn't buy. It stays on the list.
              </legend>
              <ul className="grouped">
                {entries.map((e) => (
                  <li key={e.id}>
                    <label className="flex items-center gap-3 min-h-11 py-2 px-4">
                      <input
                        type="checkbox"
                        checked={isTicked(e)}
                        onChange={(ev) => setChosen({ ...chosen, [e.id]: ev.target.checked })}
                        className="w-5 h-5 shrink-0 accent-accent-500"
                      />
                      <span className="flex-1 min-w-0 text-base text-text truncate">{e.displayName}</span>
                      <span className="shrink-0 text-xs text-text-tertiary">
                        added{" "}
                        {new Date(e.addedAt * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          <div>
            <span className="block text-xs font-medium text-text-secondary mb-1.5">Total spent (optional)</span>
            <PriceInput value={total} onChange={setTotal} placeholder="Amount (e.g. 250)" label="Total spent" />
          </div>

          {duplicate && (
            <p role="alert" className="p-3 rounded-xl bg-status-due-bg text-sm text-text">
              {formatMoney(amount ?? 0)} is already logged on this day. Clear the total if it's the same shop, or save
              again to count it twice.
            </p>
          )}

          <button
            type="button"
            onClick={save}
            disabled={saving || nothing || !validDay}
            className="w-full min-h-12 py-3 rounded-xl bg-accent-500 text-text-on-accent text-sm font-semibold hover:bg-accent-600 active:scale-[0.99] transition-all disabled:opacity-50 disabled:pointer-events-none shadow-sm"
          >
            {saving
              ? "Saving…"
              : duplicate
                ? "Save anyway"
                : ticked.length > 0
                  ? `Save ${ticked.length} ${ticked.length === 1 ? "item" : "items"}`
                  : "Save"}
          </button>
        </div>
      )}
    </BottomSheet>
  );
}
