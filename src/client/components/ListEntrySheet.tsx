import { useState } from "react";
import type { ListEntry } from "@shared/types";
import { BottomSheet } from "./BottomSheet";
import { parseQty } from "../lib/numbers";

/** One thing on the shop list: how much of it, and taking it off. Mount only while open. */
export function ListEntrySheet({
  entry,
  unit,
  onClose,
  onSave,
  onRemove,
}: {
  entry: ListEntry;
  unit: string;
  onClose: () => void;
  onSave: (qty: number | null) => void;
  onRemove: () => void;
}) {
  const [qty, setQty] = useState(entry.qty === null ? "" : String(entry.qty));

  return (
    <BottomSheet open onClose={onClose} title={entry.displayName}>
      <form
        className="space-y-4 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          // Blank clears it back to unspecified.
          onSave(qty.trim() === "" ? null : parseQty(qty, entry.qty ?? 1));
          onClose();
        }}
      >
        {entry.note && <p className="text-sm text-text-secondary">{entry.note}</p>}
        <label className="block">
          <span className="text-xs font-medium text-text-secondary">Quantity ({unit})</span>
          <input
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            inputMode="decimal"
            placeholder="1"
            className="field mt-1"
          />
        </label>
        <button type="submit" className="w-full btn btn-primary">Save</button>
        <button
          type="button"
          onClick={() => {
            onRemove();
            onClose();
          }}
          className="w-full btn text-danger"
        >
          Remove from list
        </button>
      </form>
    </BottomSheet>
  );
}
