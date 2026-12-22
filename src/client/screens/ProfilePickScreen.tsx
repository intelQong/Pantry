import { useState, useCallback } from "react";
import type { Member } from "@shared/types";
import * as api from "../api";
import { Icon } from "../components/Icon";
import { Avatar } from "../components/Avatar";

export function ProfilePickScreen({
  members,
  onDone,
}: {
  members: Member[];
  onDone: () => void;
}) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState("");

  const pick = useCallback(
    async (member: Member) => {
      setLoading(member.id);
      setError("");
      try {
        await api.pickProfile(member.id);
        onDone();
      } catch (err) {
        if (err instanceof api.ApiRequestError && err.status === 401) onDone(); // sends them to sign in
        else setError("Couldn't open that profile. Check your connection and try again.");
      } finally {
        setLoading(null);
      }
    },
    [onDone],
  );

  return (
    <div className="min-h-dvh flex items-center justify-center px-6 bg-surface">
      <div className="w-full max-w-[19rem] animate-fade-in">
        <div className="text-center mb-8">
          <h1 className="screen-title">Who's shopping?</h1>
          <p className="text-sm text-text-secondary mt-1.5">
            So the list knows who added what
          </p>
        </div>

        <div className="space-y-2.5">
          {members.map((m) => (
            <button
              key={m.id}
              onClick={() => pick(m)}
              disabled={loading !== null}
              className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-surface-raised
                border border-border hover:border-accent-400 active:scale-[0.99]
                transition-all disabled:opacity-50"
            >
              <Avatar seed={m.id} color={m.accentColor} />
              <span className="flex-1 text-left">
                <span className="block text-[0.95rem] font-medium text-text">{m.name}</span>
              </span>
              {loading === m.id ? (
                <span
                  className="w-4 h-4 rounded-full border-2 border-accent-200 border-t-accent-600 animate-spin"
                />
              ) : (
                <Icon name="chevron" className="w-4 h-4 text-text-tertiary" />
              )}
            </button>
          ))}
        </div>
        {error && <p role="alert" className="mt-4 text-center text-sm text-danger">{error}</p>}
      </div>
    </div>
  );
}
