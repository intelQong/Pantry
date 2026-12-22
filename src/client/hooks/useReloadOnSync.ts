import { useEffect } from "react";

/**
 * Refetches a screen after queued work reaches the server or the connection
 * comes back, so what it shows stops being the phone's own guess.
 */
export function useReloadOnSync(load: () => void) {
  useEffect(() => {
    window.addEventListener("pantry:synced", load);
    return () => window.removeEventListener("pantry:synced", load);
  }, [load]);
}
