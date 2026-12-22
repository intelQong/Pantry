import { useCallback, useEffect, useState } from "react";
import * as api from "../api";
import { useReloadOnSync } from "../hooks/useReloadOnSync";
import { countToBuy } from "../lib/overlay";
import { Icon, type IconName } from "./Icon";
import { useOutbox } from "./Outbox";

interface TabDef {
  id: string;
  label: string;
  icon: IconName;
}

// Every tab is a place, named after the screen it opens. The raised "+" this
// once had looked like an add action but opened the shopping list, so the one
// tab that most needed a clear name had the least clear one.
const TABS: TabDef[] = [
  { id: "today", label: "Today", icon: "sun" },
  { id: "inventory", label: "Inventory", icon: "box" },
  { id: "list", label: "List", icon: "basket" },
  { id: "stats", label: "Stats", icon: "chart" },
  { id: "utilities", label: "Bills", icon: "zap" },
];

/** Screens without a tab light the one they are opened from, so something always is. */
const OPENED_FROM: Record<string, string> = { history: "stats", settings: "today" };

/** How many things are on the shop list, kept current from whichever screen is open. */
function useToBuy(page: string): number {
  const { queue } = useOutbox();
  const [count, setCount] = useState(0);

  const load = useCallback(() => {
    // Nothing to show yet offline on a new phone; the list itself says so.
    api.getList().then((list) => setCount(countToBuy(list, queue)), () => {});
  }, [queue]);

  useEffect(load, [load, page]);
  useReloadOnSync(load);
  useEffect(() => {
    window.addEventListener("pantry:list-changed", load);
    return () => window.removeEventListener("pantry:list-changed", load);
  }, [load]);

  return count;
}

export function BottomNav({
  current,
  onNavigate,
}: {
  current: string;
  onNavigate: (page: string) => void;
}) {
  const toBuy = useToBuy(current);
  const active = TABS.findIndex((t) => t.id === (OPENED_FROM[current] ?? current));

  return (
    // Only the bar itself takes taps; the fade around it lets them through.
    <nav aria-label="Main" className="tab-bar fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
      <div className="h-full max-w-md mx-auto p-1 rounded-full bg-surface-raised shadow-lg pointer-events-auto">
        <div className="relative h-full grid grid-cols-5">
          {/* One highlight that slides, so the eye follows where you went. */}
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1/5 rounded-full bg-accent-50 transition-transform duration-250 ease-(--ease-spring)"
            style={{ transform: `translateX(${active * 100}%)` }}
          />
          {TABS.map((tab, i) => {
            const on = i === active;
            const badge = tab.id === "list" && toBuy > 0 ? toBuy : null;
            return (
              <button
                key={tab.id}
                onClick={() => onNavigate(tab.id)}
                aria-current={on ? "page" : undefined}
                aria-label={badge ? `${tab.label}, ${badge} to buy` : undefined}
                className={`relative min-w-0 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors active:opacity-60 ${
                  on ? "text-accent-text" : "text-text-secondary"
                }`}
              >
                <span className="relative">
                  <Icon name={tab.icon} className="w-[1.375rem] h-[1.375rem]" strokeWidth={on ? 2.2 : 1.8} />
                  {badge && (
                    <span className="numeral absolute -top-1.5 left-3.5 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-accent-500 text-text-on-accent text-[0.6875rem] leading-[1.125rem] font-semibold text-center">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                <span className={`text-[0.6875rem] leading-tight ${on ? "font-semibold" : "font-medium"}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
