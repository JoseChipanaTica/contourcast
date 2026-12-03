// Cheap protections for the routes that spend API credit (captions, narration). They work without any setup;
// a Vercel Firewall rate-limit rule is the stronger, cross-instance layer on top.

/** True when the request comes from a page on this same site (browsers always send Origin on a POST fetch). */
export function isSameOrigin(request: Request): boolean {
  const from = request.headers.get("origin") ?? request.headers.get("referer");
  if (!from) return false;
  try {
    return new URL(from).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
}

/**
 * Fixed-window counter per key. In memory, so it's per server instance: it stops one client from
 * looping on an instance, not a distributed attack.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return function allow(key: string, now = Date.now()): boolean {
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    const h = hits.get(key);
    if (!h || h.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    h.count++;
    return h.count <= limit;
  };
}
