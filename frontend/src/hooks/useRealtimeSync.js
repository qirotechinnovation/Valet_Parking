import { useEffect, useRef } from "react";
import { supabase } from "../api/supabaseClient";

/**
 * useRealtimeSync:
 * Combines direct Supabase Realtime WebSocket listeners with
 * smart background polling so dashboards are guaranteed to update
 * in real-time when the database changes.
 *
 * @param {Object} options
 * @param {string[]} [options.tables] - Database tables to watch (e.g. ['parking_sessions', 'parking_slots'])
 * @param {Function} options.onUpdate - Callback function to refresh dashboard state
 * @param {number} [options.interval=4000] - Base interval for the polling fallback
 * @param {boolean} [options.enabled=true] - Whether synchronization is active
 */
export function useRealtimeSync({
  tables = [],
  onUpdate,
  interval = 4000,
  enabled = true,
}) {
  const callbackRef = useRef(onUpdate);
  const tablesKey = tables.filter(Boolean).join(",");

  useEffect(() => {
    callbackRef.current = onUpdate;
  }, [onUpdate]);

  // 1. Direct Supabase Realtime WebSocket Channel
  useEffect(() => {
    if (!enabled) return;

    const watchedTables = tablesKey.split(",");
    const channelName = `rt-${watchedTables.join("-")}-${Math.random()
      .toString(36)
      .substring(2, 7)}`;
    const channel = supabase && tablesKey ? supabase.channel(channelName) : null;
    let disposed = false;
    let realtimeReady = false;
    let updateInFlight = false;
    let updateQueued = false;
    let debounceTimer = null;
    let pollTimer = null;

    const scheduleUpdate = () => {
      if (disposed) return;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(async () => {
        debounceTimer = null;
        if (updateInFlight) {
          updateQueued = true;
          return;
        }

        updateInFlight = true;
        try {
          await callbackRef.current?.();
        } finally {
          updateInFlight = false;
          if (updateQueued && !disposed) {
            updateQueued = false;
            scheduleUpdate();
          }
        }
      }, 180);
    };

    if (channel) {
      watchedTables.forEach((table) => {
        channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table },
          scheduleUpdate
        );
      });

      channel.subscribe((status) => {
        realtimeReady = status === "SUBSCRIBED";
      });
    }

    const schedulePoll = () => {
      if (!interval) return;
      const delay = document.hidden
        ? 30000
        : realtimeReady
          ? Math.max(interval * 4, 15000)
          : Math.max(interval, 10000);

      pollTimer = window.setTimeout(() => {
        if (!document.hidden) scheduleUpdate();
        schedulePoll();
      }, delay);
    };
    schedulePoll();

    const handleVisibilityChange = () => {
      if (!document.hidden) scheduleUpdate();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      disposed = true;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      if (pollTimer) window.clearTimeout(pollTimer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (channel) supabase.removeChannel(channel);
    };
  }, [enabled, interval, tablesKey]);
}
