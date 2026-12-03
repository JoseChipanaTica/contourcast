"use client";

import { useEffect, useState } from "react";
import type { StravaActivitySummary } from "@/lib/strava";

const STRAVA_ORANGE = "#fc5200";

type Status = { configured: boolean; connected: boolean };

const km = (m: number) => `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/**
 * Connect Strava once, then pick one of your recent activities. Hidden when the site has no Strava API
 * app configured. Strava tracks fly with the built-in captions and can't be shared (Strava's API agreement).
 */
export function StravaPicker({ returned, disabled, onPick }: { returned?: string; disabled: boolean; onPick: (id: number, name: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState(returned === "connected");
  const [activities, setActivities] = useState<StravaActivitySummary[] | null>(null);
  const [note, setNote] = useState<string | null>(
    returned === "denied" ? "Strava wasn't connected. You can try again any time." : returned === "failed" ? "Couldn't finish connecting to Strava. Try again." : null,
  );

  useEffect(() => {
    let live = true;
    fetch("/api/strava/status")
      .then((r) => (r.ok ? (r.json() as Promise<Status>) : null))
      .then((s) => live && setStatus(s))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!open || !status?.connected || activities) return;
    let live = true;
    fetch("/api/strava/activities")
      .then(async (r) => {
        if (r.status === 401) setStatus({ configured: true, connected: false });
        const body = (await r.json().catch(() => ({}))) as { activities?: StravaActivitySummary[] };
        if (!live) return;
        if (body.activities) setActivities(body.activities);
        else setNote("Couldn't load your Strava activities. Try again in a moment.");
      })
      .catch(() => live && setNote("Couldn't reach Strava."));
    return () => {
      live = false;
    };
  }, [open, status, activities]);

  if (!status?.configured) return null;

  return (
    <section className="grid gap-3 rounded-3xl border border-line bg-panel p-4" aria-label="Strava">
      {!status.connected ? (
        <a
          href="/api/strava/connect"
          className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-semibold text-white hover:brightness-110"
          style={{ background: STRAVA_ORANGE }}
        >
          Connect with Strava
        </a>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-semibold text-white hover:brightness-110"
          style={{ background: STRAVA_ORANGE }}
        >
          {open ? "Hide your Strava activities" : "Choose a Strava activity"}
        </button>
      )}
      {note && <p className="text-xs text-muted">{note}</p>}

      {open && status.connected && (
        <ul className="grid max-h-[46dvh] gap-1.5 overflow-y-auto" aria-label="Your Strava activities">
          {!activities && !note && <li className="py-3 text-center text-sm text-muted">Loading your activities…</li>}
          {activities?.length === 0 && <li className="py-3 text-center text-sm text-muted">No activities with a GPS route yet.</li>}
          {activities?.map((a) => (
            <li key={a.id} className="flex items-center gap-2 rounded-2xl bg-fg/[0.04]">
              <button type="button" disabled={disabled} onClick={() => onPick(a.id, a.name)} className="min-w-0 flex-1 rounded-2xl px-3 py-2.5 text-left hover:bg-fg/[0.06] disabled:opacity-60">
                <span className="block truncate text-sm font-semibold">{a.name}</span>
                <span className="block font-mono text-[11px] text-muted">
                  {day(a.date)} · {km(a.distance)} · +{Math.round(a.gain).toLocaleString()} m
                  {a.photos > 0 && <span className="text-ember"> · {a.photos} photo{a.photos > 1 ? "s" : ""}</span>}
                </span>
              </button>
              <a href={`https://www.strava.com/activities/${a.id}`} target="_blank" rel="noreferrer" className="shrink-0 px-3 text-[11px] font-semibold underline-offset-2 hover:underline" style={{ color: STRAVA_ORANGE }}>
                View on Strava
              </a>
            </li>
          ))}
        </ul>
      )}

      {status.connected && (
        <div className="flex items-center justify-between text-[11px] text-faint">
          <span>Powered by Strava · captions are the built-in ones, and Strava flyovers can&apos;t be shared as links</span>
          <button
            type="button"
            className="shrink-0 pl-2 underline-offset-2 hover:text-fg hover:underline"
            onClick={() =>
              fetch("/api/strava/disconnect", { method: "POST" })
                .then(() => {
                  setStatus({ configured: true, connected: false });
                  setActivities(null);
                  setOpen(false);
                })
                .catch(() => {})
            }
          >
            Disconnect
          </button>
        </div>
      )}
    </section>
  );
}
