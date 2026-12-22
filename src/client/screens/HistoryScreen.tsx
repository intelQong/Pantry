import { useState, useEffect, useMemo, useCallback, type ReactNode } from "react";
import { ProductIcon } from "../components/ProductIcon";
import type { PurchaseWithItem, Category } from "@shared/types";
import * as api from "../api";
import { formatQty } from "../lib/units";
import { Icon } from "../components/Icon";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { EmptyState } from "../components/EmptyState";
import { LoadFailed } from "../components/LoadFailed";
import { PurchaseDaySheet } from "../components/PurchaseDaySheet";
import { ItemDetailSheet } from "../components/ItemDetailSheet";
import { formatMoney } from "../lib/money";
import { useReloadOnSync } from "../hooks/useReloadOnSync";
import { isOffline } from "../lib/cache";
import { coveredByTotal, groupByDay, formatTime, isDayTotal } from "../lib/utilities";

/**
 * Every shop, in the order it happened.
 *
 * This is the one screen that reads the purchase table as a diary rather than
 * as statistics: Insights answers "how much on groceries this month", this
 * answers "what did I actually buy on Saturday, and what did it cost".
 */
export function HistoryScreen({
  categories,
  navigate,
}: {
  categories: Category[];
  navigate: (path: string) => void;
}) {
  const [purchases, setPurchases] = useState<PurchaseWithItem[] | null>(null);
  const [failure, setFailure] = useState<"offline" | "error" | null>(null);
  const [editingDay, setEditingDay] = useState<string | null>(null);
  const [openItemId, setOpenItemId] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailure(null);
    api
      .getPurchases()
      .then(setPurchases)
      .catch((err) => {
        setFailure(isOffline(err) ? "offline" : "error");
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useReloadOnSync(load);

  const days = useMemo(() => groupByDay(purchases ?? []), [purchases]);
  const covered = useMemo(() => coveredByTotal(purchases ?? []), [purchases]);
  const total = useMemo(
    () => days.reduce((sum, d) => sum + d.total, 0),
    [days],
  );

  if (failure) {
    return (
      <div>
        <Header count={null} total={0} navigate={navigate} />
        <LoadFailed offline={failure === "offline"} onRetry={load} />
      </div>
    );
  }

  if (!purchases) return <LoadingSpinner />;

  if (purchases.length === 0) {
    return (
      <div>
        <Header count={0} total={0} navigate={navigate} />
        <EmptyState
          icon="clock"
          title="No shops recorded yet"
          subtitle="Tick things off your list and every trip shows up here, by date."
        />
      </div>
    );
  }

  return (
    <div className="pb-6">
      <Header count={purchases.length} total={total} navigate={navigate} />

      <div className="px-4 space-y-6">
        {days.map((day, d) => (
          <section key={day.key} aria-labelledby={`day-${day.key}`}>
            <div className="flex items-center justify-between gap-3 px-1">
              <h2 id={`day-${day.key}`} className="eyebrow">{day.label}</h2>
              <button
                onClick={() => setEditingDay(day.key)}
                aria-label={`Edit prices for ${day.label}`}
                className="flex items-center gap-1 text-sm font-medium text-accent-text tabular-nums"
              >
                {/* An unpriced trip would read as a free one, so the prompt
                    replaces the figure rather than sitting next to a ৳0. */}
                {day.total > 0 ? formatMoney(day.total) : "Add prices"}
                <Icon name="chevron" className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>

            {/* The timeline: one line down the page, each purchase a stop on it.
                It runs on into the gap before the next day, and stops at the
                oldest purchase. */}
            <ol className="relative">
              <span
                aria-hidden="true"
                className={`absolute left-[6.125rem] -translate-x-1/2 w-0.5 bg-border top-0 ${
                  d === days.length - 1 ? "bottom-8" : "-bottom-6"
                }`}
              />
              {shopsOf(day.purchases, covered).map(({ p, items }) => (
                <li key={p.id} className={`relative flex gap-3 py-1.5 ${items.length > 0 ? "items-start" : "items-center"}`}>
                  <span className={`w-[4.25rem] shrink-0 text-right text-xs text-text-secondary tabular-nums ${items.length > 0 ? "pt-5" : ""}`}>
                    {formatTime(p.purchasedAt)}
                  </span>
                  <span className={`relative flex shrink-0 ${items.length > 0 ? "pt-2.5" : ""}`}>
                    <ProductIcon name={p.itemName} />
                  </span>
                  <div className="card flex-1 min-w-0 overflow-hidden">
                    <PurchaseRow p={p} name={items.length > 0 ? "Shopping total" : p.itemName} onOpen={setOpenItemId}>
                      {items.length > 0 ? `Covers ${items.length} ${items.length === 1 ? "item" : "items"}` : formatQty(p.qty, p.unit)}
                    </PurchaseRow>
                    {/* Paid for by the total above, so no price and no dash. */}
                    {items.map((item) => (
                      <div key={item.id} className="border-t border-border-subtle">
                        <PurchaseRow p={item} name={item.itemName} onOpen={setOpenItemId} covered>
                          {formatQty(item.qty, item.unit)}
                        </PurchaseRow>
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      {openItemId !== null && (
        <ItemDetailSheet
          itemId={openItemId}
          categories={categories}
          open
          onClose={() => setOpenItemId(null)}
          onUpdated={load}
        />
      )}

      {editingDay !== null && (
        <PurchaseDaySheet
          label={days.find((d) => d.key === editingDay)?.label ?? "This shop"}
          purchases={days.find((d) => d.key === editingDay)?.purchases ?? []}
          allPurchases={purchases}
          dateKey={editingDay}
          open
          onClose={() => setEditingDay(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}

/** A day's rows, with what its total covers folded in under the latest one. */
function shopsOf(day: PurchaseWithItem[], covered: Set<string>) {
  const items = day.filter((p) => covered.has(p.id));
  const last = day.find(isDayTotal);
  return day.filter((p) => !covered.has(p.id)).map((p) => ({ p, items: p === last ? items : [] }));
}

function PurchaseRow({
  p,
  name,
  covered = false,
  onOpen,
  children,
}: {
  p: PurchaseWithItem;
  name: string;
  covered?: boolean;
  onOpen: (itemId: string) => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={() => onOpen(p.itemId)}
      className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left active:opacity-60 transition-opacity"
    >
      {covered && <ProductIcon name={name} size="sm" />}
      <span className="flex-1 min-w-0">
        <span className="block text-base font-medium text-text truncate">{name}</span>
        <span className="block text-xs text-text-secondary">{children}</span>
        {p.autoAdded && <span className="block text-xs text-text-secondary">Automatically added</span>}
      </span>
      {!covered && (
        <span className="shrink-0 text-sm font-medium text-text tabular-nums">
          {p.priceTotal !== null ? formatMoney(p.priceTotal) : <span className="text-text-tertiary">—</span>}
        </span>
      )}
    </button>
  );
}

function Header({
  count,
  total,
  navigate,
}: {
  count: number | null;
  total: number;
  navigate: (path: string) => void;
}) {
  return (
    <header className="px-5 pt-6 pb-4">
      <button
        onClick={() => navigate("stats")}
        className="flex items-center gap-1 -ml-1 mb-1 text-base font-medium text-accent-text transition-colors"
      >
        <Icon name="chevron" className="w-3.5 h-3.5 rotate-180" strokeWidth={2} />
        Stats
      </button>
      <h1 className="screen-title">History</h1>
      {count !== null && count > 0 && (
        <p className="text-sm text-text-secondary mt-0.5">
          {count} {count === 1 ? "purchase" : "purchases"}
          {total > 0 && ` · ${formatMoney(total)} in total`}
        </p>
      )}
    </header>
  );
}
