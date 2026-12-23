import { useCallback } from "react";
import * as api from "../api";
import { useConfirm } from "../components/ConfirmSheet";
import { formatMoney } from "../lib/money";
import { findDuplicatePurchases, formatTime, isDayTotal } from "../lib/utilities";

/**
 * Asks before the same amount is logged twice on one day. Resolves true when
 * the save should go ahead.
 *
 * Reads the purchases at the moment of saving, not whatever the screen loaded
 * earlier, so it also sees what the other phone added and what is still queued
 * on this one. `billId` narrows it to one bill: gas and wifi can cost the same.
 */
export function useDuplicateCheck() {
  const confirm = useConfirm();
  return useCallback(
    async (day: string, price: number | null, billId?: string): Promise<boolean> => {
      if (!price) return true;
      // Failing to look is no reason to refuse the entry.
      const logged = await api.getPurchases({ all: billId !== undefined }).catch(() => []);
      const same = findDuplicatePurchases(logged, day, price).filter((p) => !billId || p.itemId === billId);
      if (same.length === 0) return true;

      const names = same.map((p) => {
        const time = formatTime(p.purchasedAt);
        return `${isDayTotal(p) ? "Shopping total" : p.itemName}${time ? ` at ${time}` : ""}`;
      });
      const [y, m, d] = day.split("-").map(Number);
      const date = new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { day: "numeric", month: "long" });
      return confirm({
        title: `${formatMoney(price)} is already logged on ${date}`,
        message: `${names.join(", ")}. Are you sure you want to add it again?`,
        action: "Add It Again",
      });
    },
    [confirm],
  );
}
