import { useState, useCallback } from "react";
import * as api from "../api";

export function SetupScreen({ onDone }: { onDone: () => void }) {
  const [householdName, setHouseholdName] = useState("Home");
  const [member1, setMember1] = useState("");
  const [member2, setMember2] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setError("");

      const names = [member1.trim(), member2.trim()].filter(Boolean);
      if (names.length < 1) {
        setError("Add at least one person.");
        return;
      }
      setLoading(true);
      try {
        await api.setup(householdName, names);
        onDone();
      } catch (err) {
        setError(err instanceof api.ApiRequestError ? err.body.message : "Something went wrong.");
      } finally {
        setLoading(false);
      }
    },
    [householdName, member1, member2, onDone],
  );

  return (
    <div className="min-h-dvh flex items-center justify-center p-6 bg-surface">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="flex flex-col items-center text-center mb-8">
          <img src="/icon-192.png" alt="" className="w-20 h-20 rounded-[1.2rem] shadow-md mb-5" />
          <h1 className="font-display text-[2rem] leading-none font-semibold text-text">Pantry</h1>
          <p className="text-sm text-text-secondary mt-2.5">
            Set up your household
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="setup-household" className="block text-xs font-medium text-text-secondary mb-1.5">
              Household Name
            </label>
            <input
              id="setup-household"
              type="text"
              value={householdName}
              onChange={(e) => setHouseholdName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-surface-sunken border border-border text-text text-sm outline-none focus:border-accent-400 focus:ring-2 focus:ring-accent-400/20 transition-all"
              placeholder="e.g. Home"
            />
          </div>

          <div className="pt-2">
            <p className="block text-xs font-medium text-text-secondary mb-1.5">
              Who lives here?
            </p>
            <div className="space-y-2">
              <input
                type="text"
                value={member1}
                onChange={(e) => setMember1(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-surface-sunken border border-border text-text text-sm outline-none focus:border-accent-400 focus:ring-2 focus:ring-accent-400/20 transition-all"
                placeholder="Person 1"
                aria-label="Person 1"
              />
              <input
                type="text"
                value={member2}
                onChange={(e) => setMember2(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-surface-sunken border border-border text-text text-sm outline-none focus:border-accent-400 focus:ring-2 focus:ring-accent-400/20 transition-all"
                placeholder="Person 2 (optional)"
                aria-label="Person 2, optional"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-danger bg-danger-bg rounded-lg px-3 py-2">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-accent-500 text-text-on-accent font-semibold text-sm shadow-md hover:shadow-lg active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {loading ? "Setting up…" : "Get Started"}
          </button>
        </form>
      </div>
    </div>
  );
}
