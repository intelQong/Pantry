import { useState, useEffect, useCallback, useMemo } from "react";
import { ProductIcon } from "../components/ProductIcon";
import type { ItemWithStatus, Category } from "@shared/types";
import * as api from "../api";
import { Icon, type IconName } from "../components/Icon";
import { LoadingSpinner } from "../components/LoadingSpinner";
import { LoadFailed } from "../components/LoadFailed";
import { useReloadOnSync } from "../hooks/useReloadOnSync";
import { useToast } from "../components/Toast";
import { useOutbox } from "../components/Outbox";
import { isOffline } from "../lib/cache";
import { hasForgottenShop, isSnoozed, snooze } from "../lib/forgottenShop";
import { ForgottenShopSheet } from "../components/ForgottenShopSheet";
import { pickSplash, greeting } from "../lib/splashes";

type UrgencyGroup = "overdue" | "due" | "due_soon";

/**
 * Urgency is carried by a coloured rule down the left edge of each row and by
 * the ordering, not by a badge on every line. With four states and a list this
 * dense, badges turn the screen into confetti and stop meaning anything.
 */
const GROUPS: Record<UrgencyGroup, { label: string; icon: IconName; tone: string; bar: string }> = {
  overdue:  { label: "Overdue",   icon: "alert", tone: "text-status-overdue",  bar: "bg-status-overdue" },
  due:      { label: "Due now",   icon: "clock", tone: "text-status-due",      bar: "bg-status-due" },
  due_soon: { label: "Coming up", icon: "spark", tone: "text-status-due-soon", bar: "bg-status-due-soon" },
};

export function TodayScreen({
  categories,
  memberName,
  onNavigate,
  shopped,
}: {
  categories: Category[];
  memberName: string;
  onNavigate: (path: string) => void;
  shopped: boolean;
}) {
  const [items, setItems] = useState<ItemWithStatus[]>([]);
  const [dueUtilities, setDueUtilities] = useState<ItemWithStatus[]>([]);
  const [listCount, setListCount] = useState(0);
  const [askAboutShop, setAskAboutShop] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<"offline" | "error" | null>(null);
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const { toast } = useToast();
  const { queueAdd } = useOutbox();

  // Rerolled once per mount, the way Minecraft rerolls per launch.
  const splash = useMemo(() => pickSplash(), []);
  const hello = useMemo(() => greeting(), []);

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const load = useCallback(async () => {
    setFailure(null);
    try {
      const [list, allItems] = await Promise.all([api.getList(), api.getItems()]);
      setItems(api.todayFrom(allItems));
      setDueUtilities(allItems.filter((i) => i.isUtility && i.status !== "ok"));
      setListCount(list.length);
      const now = Date.now() / 1000;
      setAskAboutShop(hasForgottenShop(list, now) && !isSnoozed(now));
    } catch (err) {
      // Offline with nothing saved yet, or the server erroring. Either way an
      // empty screen would claim the pantry is empty.
      setFailure(isOffline(err) ? "offline" : "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useReloadOnSync(load);

  const handleAdd = useCallback(
    async (item: ItemWithStatus) => {
      setAdding((prev) => new Set(prev).add(item.id));
      try {
        // Queued rather than sent, same as the shop list's own add box, so
        // remembering something with no signal still works.
        queueAdd({ itemId: item.id });
        setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, onList: true } : i)));
        setListCount((n) => n + 1);
        toast(`${item.name} added to list`);
      } finally {
        setAdding((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
    },
    [toast, queueAdd],
  );

  if (loading) return <LoadingSpinner />;
  if (failure) return <LoadFailed offline={failure === "offline"} onRetry={load} />;

  const total = items.length;
  const urgent = items.filter((i) => i.status !== "ok");

  const grouped = (["overdue", "due", "due_soon"] as UrgencyGroup[])
    .map((key) => ({ key, cfg: GROUPS[key], rows: urgent.filter((i) => i.status === key) }))
    .filter((g) => g.rows.length > 0);

  return (
    <div className="pb-6">
      {/* Greeting ------------------------------------------------------- */}
      <header className="px-5 pt-7 pb-6">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm text-text-secondary mb-1">
              {new Date().toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </p>
            <h1 className="screen-title">
              {hello},{" "}
              <span className="text-accent-text">{memberName}</span>
            </h1>
          </div>
          <button
            onClick={() => onNavigate("settings")}
            aria-label="Settings"
            className="w-10 h-10 rounded-full bg-surface-raised border border-border-subtle flex items-center justify-center text-text-secondary hover:text-text hover:border-border active:scale-95 transition-all shadow-sm shrink-0 mt-1"
          >
            <Icon name="sliders" className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        <p className="splash mt-2.5">{splash}</p>
      </header>

      <div className="px-4 space-y-3">
        {/* Where everything stands, and one tap to it. */}
        <div className="grid grid-cols-2 gap-3">
          <SummaryTile icon="basket" tint="bg-vivid-blue" count={listCount} label="To buy" onClick={() => onNavigate("list")} />
          <SummaryTile icon="alert" tint="bg-vivid-orange" count={urgent.length} label="Running low" onClick={() => onNavigate("inventory")} />
          <SummaryTile icon="box" tint="bg-vivid-green" count={total - urgent.length} label="Stocked" onClick={() => onNavigate("inventory")} />
          <SummaryTile icon="zap" tint="bg-vivid-purple" count={dueUtilities.length} label="Bills due" onClick={() => onNavigate("utilities")} />
        </div>

        {askAboutShop && (
          <section className="card p-4">
            <h2 className="text-base font-semibold text-text">Did you go shopping?</h2>
            <p className="text-sm text-text-secondary mt-0.5">
              Some things have been on your list for a while. Tick off what you bought.
            </p>
            <div className="flex gap-2 mt-3">
              <button
                onClick={() => onNavigate("shopped")}
                className="flex-1 min-h-11 rounded-xl bg-accent-500 text-text-on-accent text-sm font-semibold"
              >
                Yes, tick them off
              </button>
              <button
                onClick={() => {
                  snooze(Date.now() / 1000);
                  setAskAboutShop(false);
                }}
                className="min-h-11 px-4 rounded-xl bg-surface-sunken text-text-secondary text-sm font-medium"
              >
                Not yet
              </button>
            </div>
          </section>
        )}

        {total === 0 && (
          <section className="card p-4 text-sm text-text-secondary">
            Nothing tracked yet.{" "}
            <button
              onClick={() => onNavigate("inventory")}
              className="text-accent-text font-medium underline underline-offset-2"
            >
              Add your staples
            </button>{" "}
            and Pantry starts watching them.
          </section>
        )}

        {dueUtilities.length > 0 && (
          <section className="pt-2">
            <h2 className="eyebrow px-1 mb-2">Bills due</h2>
            <ul className="grouped">
              {dueUtilities.map((util) => (
                <li key={util.id} className="flex items-center gap-3 py-2.5 px-4">
                  <span className="w-9 h-9 rounded-[28%] bg-vivid-purple text-white flex items-center justify-center shrink-0">
                    <Icon name="zap" className="w-5 h-5" strokeWidth={2} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-medium text-text truncate">{util.name}</p>
                    <p className="text-xs text-text-tertiary">
                      {util.daysUntilDue === null
                        ? "Payment due"
                        : util.daysUntilDue < 0
                          ? `Overdue by ${Math.abs(util.daysUntilDue)}d`
                          : util.daysUntilDue === 0
                            ? "Due today"
                            : `Due in ${util.daysUntilDue}d`}
                    </p>
                  </div>
                  <button
                    onClick={() => onNavigate("utilities")}
                    aria-label={`Log ${util.name}`}
                    className="shrink-0 px-4 rounded-full bg-accent-50 text-accent-text text-sm font-semibold active:opacity-60 transition-opacity"
                  >
                    Log
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Needs attention ---------------------------------------------- */}
        {grouped.length === 0 ? (
          total > 0 && (
            <section className="card px-4 py-8 text-center">
              <span className="inline-flex w-10 h-10 rounded-xl bg-status-ok-bg text-status-ok items-center justify-center mb-3">
                <Icon name="leaf" />
              </span>
              <p className="text-sm font-medium text-text">Everything's stocked</p>
              <p className="text-xs text-text-tertiary mt-1">
                Nothing's due. Pantry will nudge you when that changes.
              </p>
            </section>
          )
        ) : (
          <section className="pt-2">
            <h2 className="eyebrow px-1 mb-2">
              Running low
            </h2>

            <div className="space-y-4">
              {grouped.map(({ key, cfg, rows }) => (
                <div key={key}>
                  <h2 className={`flex items-center gap-1.5 text-xs font-semibold ${cfg.tone} px-1 mb-1.5`}>
                    <Icon name={cfg.icon} className="w-3.5 h-3.5" strokeWidth={2} />
                    {cfg.label}
                  </h2>

                  <ul className="grouped">
                    {rows.map((item) => {
                      const cat = item.categoryId ? catMap.get(item.categoryId) : null;
                      return (
                        <li
                          key={item.id}
                          className="flex items-center gap-3 py-2.5 pl-4 pr-3"
                        >
                          {/* The section heading above already says the
                              status, so the row leads with what it is. */}
                          <ProductIcon name={item.name} color={cat?.color} />

                          <div className="flex-1 min-w-0">
                            <p className="text-base font-medium text-text truncate">{item.name}</p>
                            <p className="text-xs text-text-tertiary mt-0.5 flex items-center gap-1.5">
                              {cat && (
                                <>
                                  <span>{cat.name}</span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span className="tabular-nums">
                                {item.daysSince === null
                                  ? "never bought"
                                  : `${item.daysSince}d since last buy`}
                              </span>
                            </p>
                          </div>

                          {item.onList ? (
                            <span
                              className="shrink-0 w-8 h-8 rounded-full bg-status-ok-bg text-status-ok flex items-center justify-center"
                              title="On the shop list"
                            >
                              <Icon name="check" className="w-4 h-4" strokeWidth={2.25} />
                            </span>
                          ) : (
                            <button
                              onClick={() => handleAdd(item)}
                              disabled={adding.has(item.id)}
                              aria-label={`Add ${item.name} to shop list`}
                              className="shrink-0 w-11 h-11 -mr-1.5 flex items-center justify-center text-accent-text active:opacity-50 transition-opacity disabled:opacity-30"
                            >
                              <span className="w-7 h-7 rounded-full bg-accent-500 text-text-on-accent flex items-center justify-center">
                                <Icon name="plus" className="w-4 h-4" strokeWidth={2.5} />
                              </span>
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {shopped && <ForgottenShopSheet onClose={() => onNavigate("today")} onSaved={load} />}
    </div>
  );
}

/** A count with a coloured badge, like the tiles at the top of Reminders. */
function SummaryTile({
  icon,
  tint,
  count,
  label,
  onClick,
}: {
  icon: IconName;
  tint: string;
  count: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button onClick={onClick} className="card p-3.5 text-left active:scale-[0.97] transition-transform">
      <span className="flex items-start justify-between">
        <span className={`w-9 h-9 rounded-full ${tint} text-white flex items-center justify-center`}>
          <Icon name={icon} className="w-5 h-5" strokeWidth={2.2} />
        </span>
        <span className="numeral text-[1.75rem] leading-9 font-bold text-text">{count}</span>
      </span>
      <span className="block mt-2 text-base font-semibold text-text-secondary">{label}</span>
    </button>
  );
}
