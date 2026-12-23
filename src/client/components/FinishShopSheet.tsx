import { useState } from "react";
import * as api from "../api";
import { useDuplicateCheck } from "../hooks/useDuplicateCheck";
import { BottomSheet } from "./BottomSheet";
import { PriceInput } from "./PriceInput";
import { useToast } from "./Toast";
import { formatMoney, unpricedShare } from "../lib/money";
import { epochSecondsToDateInput } from "../lib/utilities";

/**
 * The end of a trip: what did it all come to?
 *
 * Prices typed on the way round are already recorded, so only the rest of the
 * total is logged. Mount only while open.
 */
export function FinishShopSheet({
  count,
  priced,
  onClose,
  onDone,
}: {
  count: number;
  /** What the items ticked on this trip already add up to. */
  priced: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [total, setTotal] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const okToAdd = useDuplicateCheck();
  const rest = total === null || total === 0 ? 0 : unpricedShare(total, priced);

  const save = async () => {
    setSaving(true);
    if (!(await okToAdd(epochSecondsToDateInput(Date.now() / 1000), rest, { total: true }))) {
      setSaving(false);
      return;
    }
    try {
      if (rest) {
        await api.addPurchase({ purchasedAt: Math.floor(Date.now() / 1000), priceTotal: rest, qty: 1, unit: "pcs" });
      }
      toast(total ? `Shop logged: ${formatMoney(total)}` : "Shop finished");
      onDone();
    } catch (err) {
      toast(err instanceof api.ApiRequestError ? err.body.message : "Couldn't save the total", "error");
      setSaving(false);
    }
  };

  return (
    <BottomSheet open onClose={onClose} title="Done shopping?">
      <div className="space-y-4 pt-1">
        <p className="text-sm text-text-secondary">
          {count} {count === 1 ? "item" : "items"} ticked off. Anything left stays on the list.
        </p>
        <div>
          <span className="block text-xs font-medium text-text-secondary mb-1.5">Total spent (optional)</span>
          <PriceInput value={total} onChange={setTotal} placeholder="What the whole shop came to" label="Total spent" />
          {rest === null ? (
            <p role="alert" className="text-sm text-danger mt-1.5">
              The prices you entered already come to {formatMoney(priced)}, more than this total.
            </p>
          ) : (
            priced > 0 && (
              <p className="text-sm text-text-secondary mt-1.5">
                {formatMoney(priced)} is already logged from the prices you entered. Type the full total; only the rest
                is added.
              </p>
            )
          )}
        </div>
        <button type="button" onClick={save} disabled={saving || rest === null} className="w-full btn btn-primary">
          {saving ? "Saving…" : "Done shopping"}
        </button>
      </div>
    </BottomSheet>
  );
}
