import { useState, useEffect, useCallback } from "react";
import type { Member, Category } from "@shared/types";
import * as api from "./api";
import type { SessionResponse } from "./api";
import { useRouter } from "./hooks/useRouter";
import { readSnapshot, writeSnapshot, clearSnapshots, isOffline } from "./lib/cache";
import { ToastProvider } from "./components/Toast";
import { ConfirmProvider } from "./components/ConfirmSheet";
import { OutboxProvider } from "./components/Outbox";
import { SyncBanner } from "./components/SyncBanner";
import { Shell } from "./components/Shell";
import { LoadingSpinner } from "./components/LoadingSpinner";
import { SetupScreen } from "./screens/SetupScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { ProfilePickScreen } from "./screens/ProfilePickScreen";
import { TodayScreen } from "./screens/TodayScreen";
import { ListScreen } from "./screens/ListScreen";
import { ShopModeScreen } from "./screens/ShopModeScreen";
import { PantryScreen } from "./screens/PantryScreen";
import { UtilitiesScreen } from "./screens/UtilitiesScreen";
import { HistoryScreen } from "./screens/HistoryScreen";
import { InsightsScreen } from "./screens/InsightsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";

type AppState =
  | { phase: "loading" }
  | { phase: "setup" }
  | { phase: "login"; householdName: string; members: Member[] }
  | { phase: "pick_profile"; members: Member[] }
  | { phase: "ready"; memberId: string; members: Member[]; householdName: string };

/** Everything needed to open the app again without asking the server. */
interface SessionSnapshot {
  memberId: string;
  members: Member[];
  householdName: string;
  categories: Category[];
}

export function App() {
  const [state, setState] = useState<AppState>(() => {
    // Opens straight from the last session, so a launch never waits on the
    // network. boot() then confirms it, or sends this device to the login.
    const last = readSnapshot<SessionSnapshot>("session")?.value;
    return last ? { phase: "ready", ...last } : { phase: "loading" };
  });
  const [categories, setCategories] = useState<Category[]>(
    () => readSnapshot<SessionSnapshot>("session")?.value.categories ?? [],
  );
  const { route, navigate } = useRouter();

  const boot = useCallback(async () => {
    try {
      const session: SessionResponse = await api.getSession();

      // The server says nobody is signed in here, so the saved copy goes too:
      // otherwise the next launch would open on this household's data.
      if (session.needsSetup || !session.authenticated || !session.memberId) clearSnapshots();

      if (session.needsSetup) {
        setState({ phase: "setup" });
        return;
      }

      if (!session.authenticated) {
        setState({
          phase: "login",
          householdName: session.householdName ?? "Home",
          members: session.members ?? [],
        });
        return;
      }

      if (!session.memberId) {
        setState({ phase: "pick_profile", members: session.members ?? [] });
        return;
      }

      // Fully authed — fetch categories
      const cats = await api.getCategories();
      setCategories(cats);

      const ready = {
        memberId: session.memberId,
        members: session.members ?? [],
        householdName: session.householdName ?? "Home",
      };
      writeSnapshot<SessionSnapshot>("session", { ...ready, categories: cats });
      setState({ phase: "ready", ...ready });
      // After the first screen has had the connection to itself.
      setTimeout(api.warmCache, 1500);
    } catch (err) {
      // A 4xx is a real answer -- a dead session, a household that no longer
      // exists -- and still means log in. A 5xx says nothing about the session.
      //
      // A failure with no status means the request never left the phone, which
      // is the normal state in a shop. Sending someone to a login screen they
      // cannot complete would put the app out of reach at exactly the moment
      // they walked in to use it, so the last known session opens instead.
      const snapshot = isOffline(err) || (err instanceof api.ApiRequestError && err.status >= 500)
        ? readSnapshot<SessionSnapshot>("session")
        : null;
      if (snapshot) {
        setCategories(snapshot.value.categories);
        setState({
          phase: "ready",
          memberId: snapshot.value.memberId,
          members: snapshot.value.members,
          householdName: snapshot.value.householdName,
        });
        return;
      }

      if (!isOffline(err)) clearSnapshots();
      setState({ phase: "login", householdName: "Home", members: [] });
    }
  }, []);

  useEffect(() => {
    boot();
  }, [boot]);

  // A sign-in can run out while the app is open. Unsent work stays in the outbox.
  useEffect(() => {
    const out = () => {
      clearSnapshots();
      setState((s) => ({
        phase: "login",
        householdName: "householdName" in s ? s.householdName : "Home",
        members: [],
      }));
    };
    window.addEventListener("pantry:signed-out", out);
    return () => window.removeEventListener("pantry:signed-out", out);
  }, []);

  return (
    <ToastProvider>
      <ConfirmProvider>
      {state.phase === "loading" && (
        <div className="min-h-dvh flex items-center justify-center bg-surface">
          <LoadingSpinner size="lg" />
        </div>
      )}

      {state.phase === "setup" && <SetupScreen onDone={boot} />}

      {state.phase === "login" && (
        <LoginScreen householdName={state.householdName} />
      )}

      {state.phase === "pick_profile" && (
        <ProfilePickScreen members={state.members} onDone={boot} />
      )}

      {state.phase === "ready" && (
        <OutboxProvider memberId={state.memberId}>
        <SyncBanner />
        <Shell route={route} navigate={navigate}>
          {route.page === "today" && (
            <TodayScreen
              categories={categories}
              memberName={
                state.members.find((m) => m.id === state.memberId)?.name ?? "there"
              }
              onNavigate={navigate}
              shopped={route.shopped === true}
            />
          )}
          {route.page === "list" && <ListScreen categories={categories} navigate={navigate} />}
          {route.page === "shop" && <ShopModeScreen categories={categories} navigate={navigate} />}
          {route.page === "inventory" && <PantryScreen categories={categories} />}
          {route.page === "utilities" && <UtilitiesScreen categories={categories} />}
          {route.page === "stats" && <InsightsScreen categories={categories} navigate={navigate} />}
          {route.page === "history" && <HistoryScreen categories={categories} navigate={navigate} />}
          {route.page === "settings" && (
            <SettingsScreen
              currentMemberId={state.memberId}
              members={state.members}
              householdName={state.householdName}
              onRefresh={boot}
              navigate={navigate}
            />
          )}
        </Shell>
        </OutboxProvider>
      )}
      </ConfirmProvider>
    </ToastProvider>
  );
}
