import { cookies } from "next/headers";

// The Strava connection lives in the athlete's own browser: an HttpOnly cookie holding their tokens,
// sealed with AES-GCM under a key derived from the app's client secret. No database, nothing shared.

/** Strava itself; the browser tests point it at a stand-in (e2e/strava-mock.ts). */
export const STRAVA_BASE = process.env.STRAVA_BASE_URL ?? "https://www.strava.com";
export const STRAVA_API = `${STRAVA_BASE}/api/v3`;
const COOKIE = "cc-strava";
const STATE_COOKIE = "cc-strava-state";
/** Refresh the access token when it has less than this left (Strava's last 6 hours). */
const REFRESH_EARLY_S = 60 * 60;

export interface StravaConfig {
  clientId: string;
  clientSecret: string;
}

interface Session {
  access_token: string;
  refresh_token: string;
  /** Epoch seconds. */
  expires_at: number;
}

/** Null when the app has no Strava API app configured: the Connect button doesn't show. */
export function stravaConfig(): StravaConfig | null {
  const clientId = process.env.STRAVA_CLIENT_ID;
  const clientSecret = process.env.STRAVA_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const unb64 = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));

async function key(secret: string) {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`contourcast-strava:${secret}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function seal(session: Session, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret), new TextEncoder().encode(JSON.stringify(session)));
  return `${b64(iv)}.${b64(new Uint8Array(data))}`;
}

async function unseal(value: string, secret: string): Promise<Session | null> {
  try {
    const [iv, data] = value.split(".");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(secret), unb64(data));
    return JSON.parse(new TextDecoder().decode(plain)) as Session;
  } catch {
    return null;
  }
}

const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 180 };

export async function saveSession(session: Session, config: StravaConfig) {
  (await cookies()).set(COOKIE, await seal(session, config.clientSecret), cookieOptions);
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export async function hasSession() {
  return (await cookies()).has(COOKIE);
}

/** A one-time value tying the authorization redirect to this browser. */
export async function newState(): Promise<string> {
  const state = b64(crypto.getRandomValues(new Uint8Array(16)));
  (await cookies()).set(STATE_COOKIE, state, { ...cookieOptions, maxAge: 600 });
  return state;
}

export async function checkState(state: string | null): Promise<boolean> {
  const jar = await cookies();
  const ok = Boolean(state) && jar.get(STATE_COOKIE)?.value === state;
  jar.delete(STATE_COOKIE);
  return ok;
}

/** Trades an authorization code (or a refresh token) for tokens at Strava. */
export async function tokenRequest(config: StravaConfig, body: Record<string, string>): Promise<Session | null> {
  const res = await fetch(`${STRAVA_BASE}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, ...body }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const t = (await res.json()) as Session;
  return { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at };
}

/** The athlete's current access token, refreshed (and the cookie updated) when it's about to expire. */
export async function accessToken(config: StravaConfig): Promise<string | null> {
  const sealed = (await cookies()).get(COOKIE)?.value;
  let session = sealed ? await unseal(sealed, config.clientSecret) : null;
  if (!session) return null;
  if (session.expires_at - REFRESH_EARLY_S < Date.now() / 1000) {
    session = await tokenRequest(config, { grant_type: "refresh_token", refresh_token: session.refresh_token });
    if (!session) {
      await clearSession();
      return null;
    }
    await saveSession(session, config);
  }
  return session.access_token;
}

/** GET from the Strava API as the athlete. Throws with Strava's status on failure. */
export async function stravaGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${STRAVA_API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw Object.assign(new Error(`Strava ${res.status}`), { status: res.status });
  return (await res.json()) as T;
}
