import { useState, useCallback } from "react";
import type { Member } from "@shared/types";
import * as api from "../api";
import { applyTheme, storedTheme, type Theme } from "../lib/theme";
import { clearSnapshots, isOffline } from "../lib/cache";
import { useToast } from "../components/Toast";
import { usePushSubscription } from "../hooks/usePushSubscription";
import { Icon } from "../components/Icon";
import { Avatar } from "../components/Avatar";
import { AuditLogSheet } from "../components/AuditLogSheet";
import { MadeBy } from "../components/MadeBy";

export function SettingsScreen({
  currentMemberId,
  members,
  householdName,
  onRefresh,
  navigate,
}: {
  currentMemberId: string | null;
  members: Member[];
  householdName: string;
  onRefresh: () => void;
  navigate?: (path: string) => void;
}) {
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const [auditLogOpen, setAuditLogOpen] = useState(false);
  const { toast } = useToast();
  const { state: pushState, error: pushError, subscribe } = usePushSubscription();
  const [busy, setBusy] = useState(false);

  const currentMember = members.find((m) => m.id === currentMemberId);

  const handleEnablePush = useCallback(async () => {
    setBusy(true);
    await subscribe();
    setBusy(false);
  }, [subscribe]);

  const handleTestPush = useCallback(async () => {
    try {
      const { sent } = await api.testPush();
      toast(sent > 0 ? "Test notification sent" : "No devices registered", sent > 0 ? "success" : "error");
    } catch {
      toast("Couldn't send test", "error");
    }
  }, [toast]);

  const handleThemeChange = useCallback((t: Theme) => {
    setTheme(t);
    applyTheme(t);
  }, []);

  const handleSwitchProfile = useCallback(
    async (member: Member) => {
      try {
        await api.pickProfile(member.id);
        toast(`Switched to ${member.name}`);
        onRefresh();
      } catch {
        toast("Couldn't switch profile", "error");
      }
    },
    [toast, onRefresh],
  );

  const handleLogout = useCallback(async () => {
    let online = true;
    try {
      await api.forgetProfile();
    } catch (err) {
      online = !isOffline(err);
    }
    // Even if the request failed. The intent is to leave this device, and the
    // cached session snapshot is what App.boot restores when it cannot reach the
    // server -- leaving it behind would drop the next person straight back into
    // this household, offline, as this member.
    clearSnapshots();
    // With no signal the sign-out page can't load, and an installed app has no
    // back button to leave the error with.
    if (online) api.signOut();
    else onRefresh();
  }, [onRefresh]);

  return (
    <div>
      <header className="px-5 pt-6 pb-4 flex items-center justify-between">
        <div>
          <h1 className="screen-title">Settings</h1>
          <p className="text-sm text-text-secondary mt-0.5">{householdName}</p>
        </div>
        {navigate && (
          <button
            onClick={() => navigate("today")}
            className="-mr-2 px-2 text-accent-text text-[1rem] font-semibold active:opacity-50 transition-opacity"
          >
            Done
          </button>
        )}
      </header>

      <div className="px-4 space-y-4 pb-8">
        {/* Current profile */}
        <section className="card p-4">
          <h2 className="eyebrow mb-3">
            Profile
          </h2>
          <div className="flex items-center gap-3 mb-3">
            <Avatar
              seed={currentMember?.id ?? "unknown"}
              color={currentMember?.accentColor ?? "#d97757"}
              className="w-11 h-11"
            />
            <div>
              <p className="font-medium text-text">{currentMember?.name ?? "Unknown"}</p>
              <p className="text-xs text-text-tertiary">Current profile</p>
            </div>
          </div>

          {members.length > 1 && (
            <div className="space-y-1.5 pt-2 border-t border-border-subtle">
              <p className="text-xs text-text-tertiary mb-1">Switch to:</p>
              {members
                .filter((m) => m.id !== currentMemberId)
                .map((m) => (
                  <div key={m.id}>
                    <button
                      onClick={() => handleSwitchProfile(m)}
                      className="w-full text-left flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-surface-sunken transition-colors"
                    >
                      <Avatar seed={m.id} color={m.accentColor} className="w-8 h-8" />
                      <span className="flex-1 text-sm text-text">{m.name}</span>
                    </button>

                  </div>
                ))}
            </div>
          )}
        </section>

        {/* Theme */}
        <section className="card p-4">
          <h2 className="eyebrow mb-3">
            Appearance
          </h2>
          {/* An iOS segmented control: one track, the choice raised in it. */}
          <div className="flex p-0.5 rounded-[0.6rem] bg-surface-sunken" role="radiogroup" aria-label="Appearance">
            {(["system", "light", "dark"] as const).map((t) => (
              <button
                key={t}
                role="radio"
                aria-checked={theme === t}
                onClick={() => handleThemeChange(t)}
                className={`flex-1 rounded-[0.5rem] text-sm transition-all ${
                  theme === t
                    ? "bg-surface-raised text-text font-semibold shadow-sm"
                    : "text-text font-medium"
                }`}
              >
                {t === "system" ? "Auto" : t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </section>

        {/* Notifications */}
        <section className="card p-4">
          <h2 className="eyebrow mb-3">
            Notifications
          </h2>

          {pushState === "ios-safari" ? (
            // On iOS, Notification.requestPermission() only works once the site
            // has been added to the Home Screen -- from a normal Safari tab it
            // fails silently. Showing a button here would look broken, so we
            // give the install steps instead.
            <div className="space-y-2">
              <p className="text-sm text-text-secondary">
                To get reminders on iPhone, add Pantry to your Home Screen first:
              </p>
              <ol className="text-sm text-text-tertiary space-y-1 list-decimal list-inside">
                <li>Tap the Share button in Safari</li>
                <li>Choose <span className="text-text-secondary font-medium">Add to Home Screen</span></li>
                <li>Open Pantry from the new icon, then come back here</li>
              </ol>
            </div>
          ) : pushState === "unsupported" ? (
            <p className="text-sm text-text-tertiary">
              This browser doesn't support push notifications.
            </p>
          ) : pushState === "denied" ? (
            <p className="text-sm text-text-tertiary">
              Notifications are blocked. Re-enable them for this site in your browser settings.
            </p>
          ) : pushState === "subscribed" ? (
            <div className="space-y-3">
              <p className="flex items-center gap-1.5 text-sm text-text-secondary">
                <Icon name="check" className="w-4 h-4 text-status-ok" strokeWidth={2.5} />
                Notifications are on for this device.
              </p>
              <button
                onClick={handleTestPush}
                className="w-full py-2.5 rounded-xl bg-surface-sunken text-text-secondary text-sm font-medium hover:text-text transition-colors"
              >
                Send a test notification
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-text-secondary">
                Get a reminder when staples are due for restocking.
              </p>
              <button
                onClick={handleEnablePush}
                disabled={busy}
                className="w-full py-2.5 rounded-xl bg-accent-500 text-text-on-accent text-sm font-semibold shadow-sm disabled:opacity-60 transition-opacity"
              >
                {busy ? "Enabling…" : "Turn on reminders"}
              </button>
              {pushError && <p className="text-sm text-danger">{pushError}</p>}
            </div>
          )}
        </section>

        {/* Activity & System Log */}
        <section className="card p-4">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="eyebrow">Activity & System Log</h2>
              <p className="text-xs text-text-tertiary mt-0.5">
                Undeletable audit trail of record deletions and system events.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[0.6875rem] font-bold bg-accent-500/15 text-accent-text border border-accent-400/30">
              Immutable
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAuditLogOpen(true)}
            className="w-full mt-2 py-2.5 px-3 rounded-xl bg-surface-sunken hover:bg-border/60 text-sm font-medium text-text flex items-center justify-between transition-colors"
          >
            <div className="flex items-center gap-2">
              <Icon name="shield" className="w-4 h-4 text-accent-text" />
              <span>View System Log</span>
            </div>
            <Icon name="chevron" className="w-4 h-4 text-text-tertiary" />
          </button>
        </section>

        {/* Logout */}
        <button
          onClick={handleLogout}
          className="card w-full py-3 text-danger text-[1rem] font-normal active:bg-surface-sunken transition-colors"
        >
          Log Out
        </button>

        <div className="pt-2 space-y-1">
          <MadeBy />
          <p className="text-center text-xs text-text-tertiary">Pantry v{__APP_VERSION__}</p>
        </div>
      </div>

      <AuditLogSheet
        open={auditLogOpen}
        onClose={() => setAuditLogOpen(false)}
        members={members}
      />
    </div>
  );
}
