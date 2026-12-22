import { useState, useEffect, useCallback, useRef } from "react";
import { ProductIcon } from "../components/ProductIcon";
import type { ListEntry, Category, Item } from "@shared/types";
import * as api from "../api";
import { Icon } from "../components/Icon";
import { suggest } from "../lib/catalog";
import { formatMoney } from "../lib/money";
import { isOffline } from "../lib/cache";
import type { OutboxOp } from "../lib/outbox";
import { formatQty, unitFor } from "../lib/units";
import { overlayList } from "../lib/overlay";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { EmptyState } from "../components/EmptyState";
import { LoadFailed } from "../components/LoadFailed";
import { useToast } from "../components/Toast";
import { useOutbox } from "../components/Outbox";
import { PriceInput } from "../components/PriceInput";
import { ListEntrySheet } from "../components/ListEntrySheet";
import { FinishShopSheet } from "../components/FinishShopSheet";

/** Something ticked off on this trip. Already recorded; kept to price it, undo it and add it up. */
interface Ticked {
  entry: ListEntry;
  purchaseId: string;
  price: number | null;
  at: number;
}

// Outside the component, so looking at another tab mid-shop does not lose the
// trip. ponytail: memory only, so a restart forgets the struck-through rows (not
// the purchases); save it if that turns out to matter.
let trip: Ticked[] = [];
/** A trip nobody finished is over by now. */
const TRIP_SECONDS = 4 * 3600;

export function ListScreen({ categories }: { categories: Category[] }) {
  const [entries, setEntries] = useState<ListEntry[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<"offline" | "error" | null>(null);
  const [query, setQuery] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const { toast } = useToast();
  const { online, queue, syncing, queueAdd, queueBuy, cancelQueued, hasQueuedResolution } = useOutbox();
  const [ticked, setTickedState] = useState<Ticked[]>(() => {
    trip = trip.filter((t) => Date.now() / 1000 - t.at < TRIP_SECONDS);
    return trip;
  });
  const setTicked = useCallback((next: (prev: Ticked[]) => Ticked[]) => {
    trip = next(trip);
    setTickedState(trip);
  }, []);
  const [editing, setEditing] = useState<ListEntry | null>(null);
  const [finishing, setFinishing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const unitOf = (e: ListEntry) =>
    e.unit ?? items.find((i) => i.id === e.itemId)?.unit ?? unitFor(e.displayName);

  const catMap = new Map(categories.map((c) => [c.id, c]));

  const fetchAll = useCallback(async () => {
    setFailure(null);
    try {
      const [listData, allItems] = await Promise.all([api.getList(), api.getItems()]);
      // Utilities are not bought at the shop, so they stay out of quick-add.
      setEntries(listData);
      setItems(allItems.filter((i) => !i.isUtility));
    } catch (err) {
      setFailure(isOffline(err) ? "offline" : "error");
    } finally {
      setLoading(false);
    }
  }, []);

  // Refetches when the queue empties, which covers both the first load and the
  // moment a sync finishes -- that is when the server first has rows for the
  // adds this screen has been showing from the queue.
  useEffect(() => {
    // `loading` lets the first load through offline too, where fetchAll falls
    // back to the snapshot; without it the screen span forever with no signal.
    if (loading || (online && queue.length === 0)) fetchAll();
  }, [fetchAll, online, queue.length]);

  // Adds that have not reached the server yet, shown alongside the real ones.
  // Matched on clientId so a synced entry replaces its queued twin instead of
  // appearing twice in the gap before the refetch lands.
  const synced = new Set(entries.map((e) => e.clientId).filter(Boolean));
  const queued = queue
    .filter((op): op is Extract<OutboxOp, { kind: "add" }> => op.kind === "add")
    .filter((op) => !synced.has(op.id))
    .map((op) => ({
      id: op.id,
      itemId: op.itemId,
      customName: op.customName,
      displayName:
        op.customName ?? items.find((i) => i.id === op.itemId)?.name ?? "New item",
      categoryId: op.itemId ? (items.find((i) => i.id === op.itemId)?.categoryId ?? null) : null,
      qty: op.qty,
      unit: items.find((i) => i.id === op.itemId)?.unit ?? null,
      note: null,
      addedBy: null,
      addedAt: op.createdAt,
      status: "pending" as const,
      clientId: op.id,
    }));
  // Run through the overlay, so editing or removing one before it syncs shows.
  const pendingAdds = overlayList(queued, queue);

  const tickedById = new Map(ticked.map((t) => [t.entry.id, t]));
  const allEntries = [...entries, ...pendingAdds].filter((e) => !tickedById.has(e.id));

  // A row is still unsent while the add that created it is in the queue. Keyed
  // on the operation id rather than on which list the row came from, because an
  // optimistic row lives in `entries` and a row restored after a reload lives
  // in `pendingAdds` -- both are equally not-yet-on-the-server.
  const queuedAddIds = new Set(
    queue.filter((op) => op.kind === "add").map((op) => op.id),
  );
  const isPending = (id: string) => queuedAddIds.has(id);

  // Filter items for quick-add suggestions
  const suggestions = query.trim().length >= 1
    ? items
        .filter(
          (i) =>
            i.name.toLowerCase().includes(query.toLowerCase()) &&
            !allEntries.some((e) => e.itemId === i.id),
        )
        .slice(0, 5)
    : [];

  // Common grocery names, offered after the pantry's own items. These take the
  // same path as anything else typed here: the item is created and tracked.
  const catalogSuggestions =
    query.trim().length >= 2
      ? suggest(
          query,
          new Set([
            ...items.map((i) => i.name.toLowerCase()),
            ...allEntries.map((e) => e.displayName.toLowerCase()),
          ]),
          4,
        )
      : [];

  // Both add paths go through the queue rather than straight to the API. It
  // sends immediately when there is a connection, so online behaviour is
  // unchanged, and holds the add until there is one when there isn't --
  // which is the point, since half of what goes on this list gets remembered
  // standing in the aisle.
  /**
   * Shows the row straight away, keyed to the operation that will create it.
   *
   * Without this the row would blink: the queued add disappears from the queue
   * the moment it is sent, and the refetch that brings back the real row lands
   * a moment later. Carrying it in `entries` under its clientId means the
   * refetch replaces it in place instead of the row vanishing in between.
   */
  const showOptimistically = useCallback(
    (op: OutboxOp & { kind: "add" }, displayName: string, categoryId: string | null) => {
      setEntries((prev) => [
        ...prev,
        {
          id: op.id,
          itemId: op.itemId,
          customName: op.customName,
          displayName,
          categoryId,
          qty: op.qty,
          unit: null,
          note: null,
          addedBy: null,
          addedAt: op.createdAt,
          status: "pending",
          clientId: op.id,
        },
      ]);
    },
    [],
  );

  /**
   * Absorbs an add for something already on the list, and says so.
   *
   * Names are compared case-insensitively, because "rice" and "Rice" are the
   * same shop trip. Returns true when it handled the add, so the caller queues
   * nothing. The server merges the same way for the other phone's adds; this is
   * what makes it visible to whoever tapped.
   */
  const absorbDuplicate = useCallback(
    (name: string, itemId?: string) => {
      const key = name.trim().toLowerCase();
      const existing = allEntries.find(
        (e) =>
          (itemId != null && e.itemId === itemId) ||
          e.displayName.trim().toLowerCase() === key,
      );
      if (!existing) return false;

      // A blank qty means "one of these", so the first bump reads as ×2.
      const qty = (existing.qty ?? 1) + 1;
      setEntries((prev) => prev.map((e) => (e.id === existing.id ? { ...e, qty } : e)));
      toast(`${existing.displayName} is already on the list — now ${formatQty(qty, unitOf(existing))}`, "info");
      api.updateListEntry(existing.id, { qty }).catch((err: unknown) => {
        toast(err instanceof api.ApiRequestError ? err.body.message : "Couldn't save the quantity", "error");
        fetchAll();
      });
      return true;
    },
    [allEntries, toast, fetchAll],
  );

  const handleAddItem = useCallback(
    (itemId: string) => {
      setShowSuggestions(false);
      setQuery("");
      const item = items.find((i) => i.id === itemId);
      if (absorbDuplicate(item?.name ?? "", itemId)) return;
      const op = queueAdd({ itemId });
      if (op.kind === "add") {
        showOptimistically(op, item?.name ?? "New item", item?.categoryId ?? null);
      }
      toast("Added to list");
    },
    [items, queueAdd, showOptimistically, toast, absorbDuplicate],
  );

  const handleAddCustom = useCallback(
    (override?: string) => {
      const name = (override ?? query).trim();
      if (!name) return;

      setShowSuggestions(false);
      setQuery("");
      if (absorbDuplicate(name)) return;
      const op = queueAdd({ customName: name });
      if (op.kind === "add") showOptimistically(op, name, null);
      toast(`${name} added to list`);
    },
    [query, queueAdd, showOptimistically, toast, absorbDuplicate],
  );

  // The screen dims and locks in a pocket otherwise. Only once something has
  // been ticked: until then this is planning, not shopping.
  const shopping = ticked.length > 0;
  useEffect(() => {
    if (!shopping) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    // Not supported or refused is fine: the phone just dims as usual.
    navigator.wakeLock?.request("screen").then((l) => {
      if (over) l.release();
      else lock = l;
    }, () => {});
    return () => {
      over = true;
      lock?.release().catch(() => {});
    };
  }, [shopping]);

  /**
   * Ticks something off: bought, now. The row lands struck through where it is,
   * so nothing moves under a thumb about to tick the next one. The price can
   * follow, because the purchase's id is known before it has synced.
   */
  const handleTick = (entry: ListEntry) => {
    if (hasQueuedResolution(entry.id)) return;
    const purchaseId = queueBuy(entry.id, entry.qty, null);
    setTicked((prev) => [...prev, { entry, purchaseId, price: null, at: Date.now() / 1000 }]);
  };

  const handleUntick = async ({ entry, purchaseId }: Ticked) => {
    const forget = () => setTicked((prev) => prev.filter((t) => t.purchaseId !== purchaseId));
    // Not sent yet, so there is nothing to undo but the queue.
    if (queue.some((op) => op.id === purchaseId) && !syncing) {
      cancelQueued(purchaseId);
      forget();
      setEntries((prev) => (prev.some((e) => e.id === entry.id) || isPending(entry.id) ? prev : [...prev, entry]));
      return;
    }
    try {
      await api.deletePurchase(purchaseId);
    } catch (err) {
      toast(err instanceof api.ApiRequestError ? err.body.message : "Couldn't undo that", "error");
      return;
    }
    forget();
    // The old row is spent, so it goes back on as a new one.
    setEntries((prev) => prev.filter((e) => e.id !== entry.id));
    const op = queueAdd({
      itemId: entry.itemId,
      customName: entry.itemId ? null : entry.displayName,
      qty: entry.qty,
    });
    if (op.kind === "add") showOptimistically(op, entry.displayName, entry.categoryId);
  };

  const savePrice = async ({ purchaseId, price }: Ticked) => {
    try {
      await api.updatePurchases([{ id: purchaseId, priceTotal: price }]);
    } catch (err) {
      toast(err instanceof api.ApiRequestError ? err.body.message : "Couldn't save the price", "error");
    }
  };

  /** Commits the quantity from the entry's sheet; null means unspecified. */
  const handleSaveQty = useCallback(
    async (id: string, qty: number | null, previous: number | null) => {
      if (qty === previous) return;

      setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, qty } : e)));
      try {
        await api.updateListEntry(id, { qty });
      } catch (err) {
        toast(err instanceof api.ApiRequestError ? err.body.message : "Couldn't save the quantity", "error");
        fetchAll();
      }
    },
    [toast, fetchAll],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      // Removing something added moments ago and not yet sent just drops the
      // queued operation -- there is nothing on the server to delete.
      // While a sync is running it may already be on its way, so then it has to
      // be deleted like any other row.
      if (isPending(id) && !syncing) {
        setEntries((prev) => prev.filter((e) => e.id !== id));
        cancelQueued(id);
        return;
      }

      setEntries((prev) => prev.filter((e) => e.id !== id));
      try {
        await api.deleteListEntry(id);
      } catch (err) {
        toast(err instanceof api.ApiRequestError ? err.body.message : "Failed to remove", "error");
        fetchAll();
      }
    },
    [toast, fetchAll, isPending, cancelQueued, syncing],
  );

  if (loading) return <LoadingSpinner />;
  if (failure) return <LoadFailed offline={failure === "offline"} onRetry={fetchAll} />;

  // Group entries by category
  const grouped: { cat: Category | null; entries: ListEntry[] }[] = [];
  const byCategory = new Map<string | null, ListEntry[]>();
  // Ticked rows keep their place, in the order things were added.
  const rows = [...allEntries, ...ticked.map((t) => t.entry)].sort((a, b) => a.addedAt - b.addedAt);
  const spent = ticked.reduce((sum, t) => sum + (t.price ?? 0), 0);
  for (const e of rows) {
    const key = e.categoryId ?? "__none__";
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key)!.push(e);
  }
  // Categories in aisle order, then uncategorised
  for (const cat of categories) {
    const catEntries = byCategory.get(cat.id);
    if (catEntries?.length) grouped.push({ cat, entries: catEntries });
  }
  const uncategorised = byCategory.get("__none__");
  if (uncategorised?.length) grouped.push({ cat: null, entries: uncategorised });

  return (
    <div>
      <header className="px-5 pt-6 pb-2">
        <h1 className="screen-title">Shopping list</h1>
        <p className="text-sm text-text-secondary mt-0.5">
          {allEntries.length} item{allEntries.length !== 1 ? "s" : ""} to buy
          {ticked.length > 0 && ` · ${ticked.length} ticked off`}
        </p>
      </header>

      {/* Quick add bar */}
      <div className="px-4 mb-3 relative">
        <div className="flex items-center gap-2 field-group bg-surface-sunken rounded-xl px-3">
          <Icon name="plus" className="w-4 h-4 text-text-tertiary shrink-0" strokeWidth={1.5} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShowSuggestions(true);
            }}
            onFocus={() => setShowSuggestions(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAddCustom();
            }}
            placeholder="Add an item…"
            aria-label="Add an item"
            className="flex-1 min-w-0 bg-transparent text-base text-text outline-none placeholder:text-text-tertiary"
          />

        </div>

        {/* Suggestions dropdown */}
        {showSuggestions && query.trim() && (
          <div className="absolute left-4 right-4 top-full mt-1 bg-surface-raised border border-border rounded-xl shadow-lg z-10 overflow-hidden">
            {suggestions.map((item) => (
              <button
                key={item.id}
                onClick={() => handleAddItem(item.id)}
                className="w-full text-left px-4 py-2.5 text-sm text-text hover:bg-surface-sunken transition-colors flex items-center gap-2"
              >
                <span className="flex-1">{item.name}</span>
                {item.categoryId && catMap.get(item.categoryId) && (
                  <span className="text-xs text-text-tertiary">
                    {catMap.get(item.categoryId)!.name}
                  </span>
                )}
              </button>
            ))}
            {catalogSuggestions.map((sg) => (
              <button
                key={sg.name}
                onClick={() => handleAddCustom(sg.name)}
                className="w-full text-left px-4 py-2.5 text-sm text-text hover:bg-surface-sunken transition-colors flex items-center gap-2 border-t border-border-subtle"
              >
                <Icon name="plus" className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                <span className="flex-1">{sg.name}</span>
                <span className="text-xs text-text-tertiary">new</span>
              </button>
            ))}

            {query.trim() && (
              <button
                onClick={() => handleAddCustom()}
                className="w-full text-left px-4 py-2.5 text-sm font-medium text-accent-text hover:bg-surface-sunken transition-colors border-t border-border-subtle"
              >
                Add "{query.trim()}"
              </button>
            )}
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon="basket"
          title="List is empty"
          subtitle="Add items from Today or type something above"
        />
      ) : (
        <>
          <div className="px-4 space-y-4 pb-28">
            {grouped.map(({ cat, entries: groupEntries }) => (
              <section key={cat?.id ?? "none"}>
                <h2 className="flex items-center gap-2 eyebrow px-1 mb-2">
                  {cat && (
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cat.color }} />
                  )}
                  {cat?.name ?? "Other"}
                </h2>
                <div className="grouped">
                  {groupEntries.map((entry) => {
                    const done = tickedById.get(entry.id);
                    return (
                      <div key={entry.id} className="flex items-center gap-3 pl-2 pr-3 py-1.5">
                        <button
                          role="checkbox"
                          aria-checked={!!done}
                          aria-label={entry.displayName}
                          onClick={() => (done ? handleUntick(done) : handleTick(entry))}
                          className="icon-button -mr-2"
                        >
                          <span
                            className={`w-7 h-7 rounded-full border-2 flex items-center justify-center ${
                              done ? "bg-status-ok border-status-ok text-surface-raised animate-check" : "border-text-tertiary"
                            }`}
                          >
                            {done && <Icon name="check" className="w-4 h-4" strokeWidth={3.5} />}
                          </span>
                        </button>

                        <button
                          onClick={() => setEditing(entry)}
                          disabled={!!done}
                          aria-label={`Edit ${entry.displayName}`}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left"
                        >
                          <span className={done ? "opacity-50" : ""}>
                            <ProductIcon name={entry.displayName} color={cat?.color} />
                          </span>
                          <span className="flex-1 min-w-0">
                            <span
                              className={`block text-base font-medium truncate ${
                                done ? "line-through text-text-tertiary" : "text-text"
                              }`}
                            >
                              {entry.displayName}
                            </span>
                            <span className="flex items-center gap-1 text-xs text-text-secondary">
                              <span className="truncate">
                                {formatQty(entry.qty ?? 1, unitOf(entry))}
                                {entry.note && ` · ${entry.note}`}
                              </span>
                              {/* Recorded on this phone, but not yet on the server. */}
                              {(isPending(entry.id) || (done && queue.some((op) => op.id === done.purchaseId))) && (
                                <Icon name="cloud-off" className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                              )}
                            </span>
                          </span>
                        </button>

                        {done && (
                          <span
                            className="w-[26vw] max-w-28 shrink-0"
                            onBlur={() => savePrice(trip.find((t) => t.purchaseId === done.purchaseId) ?? done)}
                          >
                            <PriceInput
                              value={done.price}
                              onChange={(price) =>
                                setTicked((prev) => prev.map((t) => (t.purchaseId === done.purchaseId ? { ...t, price } : t)))
                              }
                              placeholder="Price"
                              label={`Price of ${entry.displayName}, optional`}
                            />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          {/* Ends the trip. Sits just above the tab bar. */}
          {shopping && (
            <div className="fixed left-0 right-0 px-4 pb-2 z-30 animate-slide-up" style={{ bottom: "var(--tab-bar-clear)" }}>
              <button onClick={() => setFinishing(true)} className="w-full btn btn-primary shadow-lg">
                Done shopping
                {spent > 0 && <span className="numeral">· {formatMoney(spent)}</span>}
              </button>
            </div>
          )}
        </>
      )}

      {editing && (
        <ListEntrySheet
          entry={editing}
          unit={unitOf(editing)}
          onClose={() => setEditing(null)}
          onSave={(qty) => handleSaveQty(editing.id, qty, editing.qty)}
          onRemove={() => handleDelete(editing.id)}
        />
      )}

      {finishing && (
        <FinishShopSheet
          count={ticked.length}
          priced={spent}
          onClose={() => setFinishing(false)}
          onDone={() => {
            setFinishing(false);
            setTicked(() => []);
          }}
        />
      )}

      {/* Click away to close suggestions */}
      {showSuggestions && (
        <div className="fixed inset-0 z-0" onClick={() => setShowSuggestions(false)} />
      )}
    </div>
  );
}
