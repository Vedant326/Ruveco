"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";

/**
 * GET one of our API routes, again every [intervalMs] while the page is visible and when it comes
 * back into view. Bookings are read through the API (never straight from the database), so this
 * keeps them fresh. A failed refresh keeps the last data instead of showing an error.
 */
export function usePolled<T>(path: string, intervalMs = 30_000) {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      clearTimeout(timer);
      try {
        const data = await api<T>(path);
        if (!cancelled) setState({ data, error: null });
      } catch (err) {
        if (!cancelled) setState((s) => (s.data ? s : { data: null, error: errorMessage(err) }));
      }
      if (!cancelled) timer = setTimeout(tick, intervalMs);
    };
    const tick = () => {
      if (document.visibilityState === "visible") void load();
      else timer = setTimeout(tick, intervalMs);
    };
    const onVisible = () => document.visibilityState === "visible" && void load();
    void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [path, intervalMs, attempt]);

  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  return { ...state, loading: !state.data && !state.error, reload };
}
