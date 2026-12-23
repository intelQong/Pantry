import { useCallback } from "react";
import * as api from "../api";
import { useConfirm } from "../components/ConfirmSheet";
import { formatMoney } from "../lib/money";
import {
  epochSecondsToDateInput,
  findDuplicatePurchases,
  findNearbyTotals,
  formatDay,
  formatTime,
  isDayTotal,
} from "../lib/utilities";

/**
 * Asks before the same amount is logged twice on one day. Resolves true when
 * the save should go ahead.
 *
 * Reads the purchases at the moment of saving, not whatever the screen loaded
 * earlier, so it also sees what the other phone added and what is still queued
 * on this one.
 */
export function useDuplicateCheck() {
  const confirm = useConfirm();
  return useCallback(
    async (
      day: string,
      price: number | null,
      /**
       * `billId` narrows it to one bill: gas and wifi can cost the same.
       * `total` is a whole shop with no item named, checked on nearby days too.
       */
      { billId, total = false }: { billId?: string; total?: boolean } = {},
    ): Promise<boolean> => {
      if (!price) return true;
      // Failing to look is no reason to refuse the entry.
      const logged = await api.getPurchases({ all: billId !== undefined }).catch(() => []);
      let same = findDuplicatePurchases(logged, day, price).filter((p) => !billId || p.itemId === billId);
      const nearby = same.length === 0 && total;
      if (nearby) same = findNearbyTotals(logged, day, price);
      if (same.length === 0) return true;

      const names = same.map((p) => {
        const time = formatTime(p.purchasedAt);
        return `${isDayTotal(p) ? "Shopping total" : p.itemName}${time ? ` at ${time}` : ""}`;
      });
      return confirm({
        title: `${formatMoney(price)} is already logged on ${formatDay(epochSecondsToDateInput(same[0]!.purchasedAt))}`,
        message: nearby
          ? `Are you sure you want to add it on ${formatDay(day)} too?`
          : `${names.join(", ")}. Are you sure you want to add it again?`,
        action: nearby ? "Add It Too" : "Add It Again",
      });
    },
    [confirm],
  );
}
