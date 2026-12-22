import { useState, useEffect, useCallback } from "react";
import type { Category, Purchase } from "@shared/types";
import * as api from "../api";
import { formatQty, UNITS } from "../lib/units";
import { parseQty, parseIntervalDays } from "../lib/numbers";
import { parseMoney, toInputValue, formatMoney, CURRENCY_SYMBOL } from "../lib/money";
import { Icon } from "./Icon";
import { BottomSheet } from "../components/BottomSheet";
import { formatWhen } from "../lib/utilities";
import { useToast } from "../components/Toast";
import { useConfirm } from "./ConfirmSheet";
import { LoadFailed } from "./LoadFailed";
import { isOffline } from "../lib/cache";

export function ItemDetailSheet({
  itemId,
  categories,
  open,
  onClose,
  onUpdated,
}: {
  itemId: string;
  categories: Category[];
  open: boolean;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [item, setItem] = useState<Awaited<ReturnType<typeof api.getItems>>[number] | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<"offline" | "error" | null>(null);
  const { toast } = useToast();
  const confirm = useConfirm();

  // Edit form state
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [unit, setUnit] = useState("pcs");
  const [defaultQty, setDefaultQty] = useState("1");
  const [brand, setBrand] = useState("");
  const [notes, setNotes] = useState("");
  const [interval, setInterval] = useState("7");
  const [locked, setLocked] = useState(false);
  const [isStaple, setIsStaple] = useState(true);
  const [price, setPrice] = useState("");

  const fillForm = useCallback((from: NonNullable<typeof item>) => {
    setName(from.name);
    setCategoryId(from.categoryId);
    setUnit(from.unit);
    setDefaultQty(String(from.defaultQty));
    setBrand(from.brand ?? "");
    setNotes(from.notes ?? "");
    setInterval(String(from.restockIntervalDays));
    setLocked(from.intervalLocked);
    setIsStaple(from.isStaple);
    setPrice(toInputValue(from.defaultPrice));
  }, []);

  const load = useCallback(async () => {
    setFailure(null);
    try {
      const [allItems, history] = await Promise.all([api.getItems(), api.getItemPurchases(itemId)]);
      const found = allItems.find((i) => i.id === itemId);
      if (!found) {
        setFailure("error");
        return;
      }
      setItem(found);
      fillForm(found);
      setPurchases(history);
    } catch (err) {
      setFailure(isOffline(err) ? "offline" : "error");
    }
  }, [itemId, fillForm]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await api.updateItem(itemId, {
        name: name.trim(),
        categoryId,
        unit,
        defaultQty: parseQty(defaultQty, 1),
        brand: brand.trim() || null,
        notes: notes.trim() || null,
        restockIntervalDays: parseIntervalDays(interval, 7),
        intervalLocked: locked,
        isStaple,
        defaultPrice: parseMoney(price),
      });
      toast("Item updated");
      setEditing(false);
      load(); // the sheet stays open, so it has to show what was just saved
      onUpdated();
    } catch (err) {
      toast(err instanceof api.ApiRequestError ? err.body.message : "Failed to save", "error");
    } finally {
      setSaving(false);
    }
  }, [itemId, name, categoryId, unit, defaultQty, brand, notes, interval, locked, isStaple, price, toast, onUpdated, load]);

  // Confirmed because it is outright: purchase.item_id cascades, so the item's
  // spend and consumption history goes with it.
  const handleDelete = useCallback(async () => {
    const n = purchases.length;
    const ok = await confirm({
      title: `Delete ${item?.name ?? "this item"}?`,
      message:
        n > 0
          ? `Its ${n} recorded ${n === 1 ? "purchase" : "purchases"} will go too, and stop counting towards Stats.`
          : "It has no purchase history, so nothing else is lost.",
      action: "Delete Item",
    });
    if (!ok) return;
    try {
      await api.deleteItem(itemId);
      toast(`${item?.name ?? "Item"} deleted`);
      onClose();
      onUpdated();
    } catch (err) {
      toast(err instanceof api.ApiRequestError ? err.body.message : "Failed to delete", "error");
    }
  }, [itemId, item, purchases.length, confirm, toast, onClose, onUpdated]);

  const handleDeletePurchase = useCallback(
    async (purchaseId: string) => {
      const ok = await confirm({
        title: "Delete this purchase?",
        message: "It will no longer count toward spending or restock timing.",
        action: "Delete Purchase",
      });
      if (!ok) return;
      try {
        await api.deletePurchase(purchaseId);
        toast("Purchase record deleted");
        setPurchases((prev) => prev.filter((p) => p.id !== purchaseId));
        onUpdated();
      } catch (err) {
        toast(err instanceof api.ApiRequestError ? err.body.message : "Failed to delete purchase", "error");
      }
    },
    [toast, onUpdated, confirm],
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={editing ? "Edit Item" : item?.name}>
      {!item && failure ? (
        <LoadFailed offline={failure === "offline"} onRetry={load} />
      ) : !item ? (
        <div className="py-8 text-center text-text-tertiary text-sm">Loading…</div>
      ) : editing ? (
        <div className="space-y-3">
          <label className="block">
            <span className="text-xs font-medium text-text-secondary">Name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none focus:border-accent-400"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-text-secondary">Category</span>
            <select
              value={categoryId ?? ""}
              onChange={(e) => setCategoryId(e.target.value || null)}
              className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none"
            >
              <option value="">None</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-text-secondary">Unit</span>
              <input
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                list="units"
                className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none"
              />
              <datalist id="units">
                {UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-text-secondary">Default Qty</span>
              <input
                type="text"
                inputMode="decimal"
                value={defaultQty}
                onChange={(e) => setDefaultQty(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-text-secondary">
              Usual price <span className="text-text-tertiary font-normal">· optional</span>
            </span>
            <div className="relative mt-1">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-tertiary pointer-events-none">
                {CURRENCY_SYMBOL}
              </span>
              <input
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                inputMode="decimal"
                className="w-full pl-7 pr-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none focus:border-accent-400"
                placeholder="0"
              />
            </div>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-text-secondary">Brand</span>
            <input
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none"
              placeholder="Optional"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-text-secondary">Notes</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none resize-none"
              placeholder="Optional"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-text-secondary">Restock every (days)</span>
              <input
                type="number"
                min={1}
                max={365}
                value={interval}
                onChange={(e) => setInterval(e.target.value)}
                className="w-full mt-1 px-3 py-2 rounded-lg bg-surface-sunken border border-border text-sm text-text outline-none"
              />
            </label>
            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={locked}
                  onChange={(e) => setLocked(e.target.checked)}
                  className="w-4 h-4 accent-accent-500"
                />
                <span className="text-xs text-text-secondary">Lock interval</span>
              </label>
            </div>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isStaple}
              onChange={(e) => setIsStaple(e.target.checked)}
              className="w-4 h-4 accent-accent-500"
            />
            <span className="text-sm text-text">Track as staple (notify when due)</span>
          </label>

          <div className="flex gap-2 pt-2">
            <button
              onClick={() => {
                fillForm(item); // drop what was typed
                setEditing(false);
              }}
              className="flex-1 py-2.5 rounded-xl border border-border text-sm font-medium text-text-secondary hover:bg-surface-sunken transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving || !name.trim()}
              className="flex-1 py-2.5 rounded-xl bg-accent-500 text-text-on-accent text-sm font-semibold disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Item details */}
          <div className="space-y-2">
            {item.brand && (
              <p className="text-sm text-text-secondary">{item.brand}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-tertiary">
              <span>{formatQty(item.defaultQty, item.unit)}</span>
              <span aria-hidden="true">•</span>
              <span>Every {item.restockIntervalDays} days</span>
              {item.intervalLocked && (
                <Icon name="lock" className="w-3.5 h-3.5" />
              )}
              {!item.isStaple && (
                <>
                  <span aria-hidden="true">•</span>
                  <span>Not a staple</span>
                </>
              )}
            </div>

            {item.defaultPrice !== null && (
              <p className="inline-flex items-center gap-1.5 text-sm font-medium text-text">
                <Icon name="tag" className="w-4 h-4 text-text-tertiary" />
                {formatMoney(item.defaultPrice)}
                <span className="text-xs font-normal text-text-tertiary">usually</span>
              </p>
            )}
            {item.notes && (
              <p className="text-sm text-text-secondary bg-surface-sunken rounded-lg px-3 py-2 mt-2">{item.notes}</p>
            )}
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => setEditing(true)}
              className="flex-1 py-2 rounded-xl bg-surface-sunken text-sm font-medium text-text hover:bg-border transition-colors"
            >
              Edit
            </button>
            <button
              onClick={handleDelete}
              className="py-2 px-4 rounded-xl text-sm font-medium text-danger hover:bg-danger-bg transition-colors"
            >
              Delete
            </button>
          </div>

          {/* Purchase history */}
          {purchases.length > 0 && (
            <div>
              <h3 className="eyebrow mb-2">
                Purchase History
              </h3>
              <div className="space-y-1">
                {purchases.slice(0, 10).map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-1.5 text-sm">
                    <span className="text-text-secondary">
                      {formatWhen(p.purchasedAt)}
                      {p.autoAdded && <span className="block text-xs text-text-tertiary">Automatically added</span>}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-xs text-text-tertiary">
                        {formatQty(p.qty, p.unit)}
                      </span>
                      {p.priceTotal !== null && (
                        <span className="text-text font-medium">
                          {formatMoney(p.priceTotal)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeletePurchase(p.id)}
                        aria-label={`Delete purchase of ${new Date(p.purchasedAt * 1000).toLocaleDateString()}`}
                        className="icon-button -mr-3 text-text-tertiary hover:text-danger rounded transition-colors"
                      >
                        <Icon name="close" className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
