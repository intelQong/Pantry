/**
 * Owns the offline queue and decides when to drain it.
 *
 * Lives at the app root, above the screens, because several of them write to the
 * same queue and the nav needs the pending count. Same shape as ToastProvider, and it sits inside it
 * so a finished sync can report itself.
 *
 * The rules for what to send and what to do with each reply are in
 * src/client/lib/outbox.ts and tested there. This file is only the plumbing:
 * React state, the sender, and the triggers.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ApiError, ListEntry } from "@shared/types";
import * as api from "../api";
import { useToast } from "./Toast";
import {
  describeRequest,
  drain,
  enqueue,
  isResolvedLocally,
  loadQueue,
  reconcile,
  removeOp,
  saveQueue,
  sendableBy,
  type OutboxOp,
  type DrainSummary,
  type SendResult,
} from "../lib/outbox";

interface QueueAddInput {
  itemId?: string | null;
  customName?: string | null;
  qty?: number | null;
}

interface OutboxValue {
  online: boolean;
  queue: OutboxOp[];
  pending: number;
  syncing: boolean;
  queueBuy: (
    entryId: string,
    qty: number | null,
    priceTotal: number | null,
    late?: { purchasedAt: number; autoAdded: boolean },
    /** Returns the id the purchase will have, usable straight away. */
  ) => string;
  /** Returns the operation, whose id is also the entry's id until it syncs. */
  queueAdd: (input: QueueAddInput) => OutboxOp;
  hasQueuedResolution: (entryId: string) => boolean;
  /** Drops a queued operation that has not been sent — undo for an offline add. */
  cancelQueued: (id: string) => void;
  sync: () => Promise<void>;
}

const OutboxContext = createContext<OutboxValue>({
  online: true,
  queue: [],
  pending: 0,
  syncing: false,
  queueBuy: () => "",
  queueAdd: () => ({ kind: "add", id: "", createdAt: 0, attempts: 0, itemId: null, customName: null, qty: null }),
  hasQueuedResolution: () => false,
  cancelQueued: () => {},
  sync: async () => {},
});

export const useOutbox = () => useContext(OutboxContext);

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Sends one queued operation.
 *
 * What each operation asks for lives in describeRequest, where it can be
 * asserted without a network; this only performs it.
 */
async function send(op: OutboxOp): Promise<SendResult> {
  const { method, path, body } = describeRequest(op);
  const res = await api.rawRequest(method, path, body, op.memberId);

  return {
    status: res.status,
    body: res.body as SendResult["body"],
    // Only an add creates a row whose id the rest of the queue may be waiting on.
    entryId: op.kind === "add" ? (res.body as ListEntry | null)?.id : undefined,
  };
}

export function OutboxProvider({ memberId, children }: { memberId: string; children: ReactNode }) {
  const [queue, setQueue] = useState<OutboxOp[]>(() => loadQueue());
  const [online, setOnline] = useState(() => navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const { toast } = useToast();

  // The queue is read inside async work that outlives the render it started in,
  // so state alone would hand a drain the array as it was when the trigger was
  // registered. The ref is what `sync` actually reads.
  const queueRef = useRef(queue);
  const syncingRef = useRef(false);
  // Local id -> server id for adds sent this session. A screen that loaded
  // before the add synced still holds the local one, and a buy sent with it
  // would 404 and be mistaken for "already bought".
  const realIds = useRef(new Map<string, string>());

  const commit = useCallback((next: OutboxOp[]) => {
    queueRef.current = next;
    setQueue(next);
    saveQueue(next);
  }, []);

  const push = useCallback(
    (op: OutboxOp) => {
      const mine = { ...op, memberId };
      commit(enqueue(queueRef.current, mine));
      return mine;
    },
    [commit, memberId],
  );

  const sync = useCallback(async () => {
    // Two triggers can fire together — coming back online usually also makes
    // the tab visible — and a queue drained twice at once would send the head
    // operation twice. Harmless thanks to the server's guards, but pointless.
    if (syncingRef.current || sendableBy(queueRef.current, memberId).length === 0) return;
    // Only work that had to wait is worth announcing. A tick sent the moment it
    // was made already showed itself, and a message per tick covers the list.
    const waited = sendableBy(queueRef.current, memberId).some((op) => op.attempts > 0 || nowSeconds() - op.createdAt > 5);
    syncingRef.current = true;
    setSyncing(true);

    try {
      const summary: DrainSummary = { synced: 0, already: 0, dropped: [], stalled: false };
      // Loops because more can be queued while a drain is on the network, and
      // their own sync() calls returned early at the guard above.
      while (!summary.stalled) {
        const sent = sendableBy(queueRef.current, memberId);
        if (sent.length === 0) break;
        const { queue: left, summary: pass, remapped } = await drain(sent, send);
        for (const [from, to] of remapped) realIds.current.set(from, to);
        commit(reconcile(sent, left, queueRef.current, remapped));
        summary.synced += pass.synced;
        summary.already += pass.already;
        summary.dropped.push(...pass.dropped);
        summary.stalled = pass.stalled;
        summary.needsLogin = pass.needsLogin;
      }

      if (summary.synced + summary.already + summary.dropped.length > 0) {
        window.dispatchEvent(new Event("pantry:synced"));
      }

      if (summary.needsLogin) {
        toast("Sign in again to sync. Your changes are saved on this phone.", "error");
      } else if (summary.dropped.length > 0) {
        toast(summary.dropped[0]!.reason, "error");
      } else if (summary.synced > 0 && summary.already > 0) {
        toast(
          `Synced ${summary.synced}. ${summary.already} already done.`,
          "info",
        );
      } else if (summary.synced > 0 && waited) {
        toast(`Synced ${summary.synced} change${summary.synced === 1 ? "" : "s"}`);
      } else if (summary.already > 0) {
        toast(`${summary.already} already done`, "info");
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [commit, toast, memberId]);

  // Every other write. Sent straight away when nothing is ahead of it, so a form
  // can still show "that name is taken"; queued when there is no answer.
  useEffect(() => {
    api.setWriter(async (method, path, body) => {
      if (queueRef.current.length === 0 && navigator.onLine) {
        const { status, body: reply } = await api.rawRequest(method, path, body, memberId);
        if (status !== null) {
          // Deleting what is already gone is what was asked for.
          if (status < 300 || (status === 404 && method === "DELETE")) return;
          throw new api.ApiRequestError(
            status,
            (reply as ApiError | null) ?? { error: "internal", message: "Something went wrong." },
          );
        }
      }
      const id = path.startsWith("/list/") ? path.slice(6) : null;
      const real = id && realIds.current.get(id);
      push({
        kind: "call", id: crypto.randomUUID(), createdAt: nowSeconds(), attempts: 0,
        method, path: real ? `/list/${real}` : path, body,
      });
      if (navigator.onLine) sync();
    });
  }, [push, sync, memberId]);

  // Background Sync would be the textbook answer here and is deliberately not
  // used: it is Chrome-only and absent on iOS Safari, so half this household
  // would silently never sync. These triggers work on both phones.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      sync();
    };
    const goOffline = () => setOnline(false);
    const onVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) sync();
    };

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    // The radio can be on with nothing behind it; api.ts reports what actually
    // happened to the last request.
    const onNetwork = (e: Event) => {
      if (!(e as CustomEvent<boolean>).detail) return goOffline();
      goOnline();
      window.dispatchEvent(new Event("pantry:synced"));
    };
    window.addEventListener("pantry:network", onNetwork);
    document.addEventListener("visibilitychange", onVisible);
    if (navigator.onLine) sync();

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("pantry:network", onNetwork);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sync]);

  // Nothing announces that a dead connection started working again, so while
  // cut off or holding work, look every so often.
  const waiting = !online || queue.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (queueRef.current.length > 0) sync();
      else api.rawRequest("GET", "/health");
    }, 8_000);
    return () => clearInterval(timer);
  }, [waiting, sync]);

  // Memoised: every screen that queues anything reads this, and a fresh object
  // on each render would re-render all of them.
  const value = useMemo<OutboxValue>(() => {
    const realId = (id: string) => realIds.current.get(id) ?? id;
    return {
      online,
      queue,
      pending: queue.length,
      syncing,
      queueBuy: (entryId, qty, priceTotal, late) => {
        const { id } = push({ kind: "buy", id: crypto.randomUUID(), createdAt: nowSeconds(), attempts: 0, entryId: realId(entryId), qty, priceTotal, ...late });
        if (navigator.onLine) sync();
        return id;
      },
      queueAdd: (input) => {
        const op = push({
          kind: "add",
          id: crypto.randomUUID(),
          createdAt: nowSeconds(),
          attempts: 0,
          itemId: input.itemId ?? null,
          customName: input.customName ?? null,
          qty: input.qty ?? null,
        });
        if (navigator.onLine) sync();
        return op;
      },
      hasQueuedResolution: (entryId) => isResolvedLocally(queue, realId(entryId)),
      cancelQueued: (id) => commit(removeOp(queueRef.current, id)),
      sync,
    };
  }, [online, queue, syncing, push, commit, sync]);

  return <OutboxContext value={value}>{children}</OutboxContext>;
}
