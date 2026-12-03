import { describe, expect, test } from "bun:test";
import { clientIp, createRateLimiter, isSameOrigin } from "./guard";

const req = (headers: Record<string, string>) =>
  new Request("https://contourcast.vercel.app/api/captions", { method: "POST", headers });

describe("same origin", () => {
  test("accepts the site's own pages", () => {
    expect(isSameOrigin(req({ origin: "https://contourcast.vercel.app" }))).toBe(true);
    expect(isSameOrigin(req({ referer: "https://contourcast.vercel.app/fly?sample" }))).toBe(true);
  });

  test("rejects other sites and scripts that send no origin", () => {
    expect(isSameOrigin(req({ origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(req({}))).toBe(false);
    expect(isSameOrigin(req({ origin: "not a url" }))).toBe(false);
  });
});

test("client IP comes from the first forwarded address", () => {
  expect(clientIp(req({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
  expect(clientIp(req({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
});

test("rate limiter allows a burst up to the limit, then resets after the window", () => {
  const allow = createRateLimiter({ limit: 3, windowMs: 1000 });
  expect([allow("a", 0), allow("a", 10), allow("a", 20), allow("a", 30)]).toEqual([true, true, true, false]);
  expect(allow("b", 30)).toBe(true);
  expect(allow("a", 1001)).toBe(true);
});
