import { generateSpeech } from "ai";
import { isLanguage } from "@/lib/languages";
import { clientIp, createRateLimiter, isSameOrigin } from "../guard";

// Narration audio through Vercel AI Gateway. Authenticates with AI_GATEWAY_API_KEY, or with the
// project's OIDC token on Vercel. Each line is cached at the CDN by its URL, so a caption is voiced
// once no matter how many people watch it.

/** Low-latency, natural narration as MP3. Override with NARRATION_MODEL / NARRATION_VOICE. */
const MODEL = process.env.NARRATION_MODEL ?? "elevenlabs/eleven-flash-v2.5";
const VOICE = process.env.NARRATION_VOICE ?? "hpp4J3VqNfWAUOO0d1Us";
const MAX_CHARS = 320;
/** A flyover has about 15 lines, fetched a few at a time ahead of the camera. */
const allow = createRateLimiter({ limit: 60, windowMs: 10 * 60_000 });

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const text = params.get("text")?.trim() ?? "";
  const lang = params.get("lang");
  if (lang !== null && !isLanguage(lang)) return Response.json({ error: "Invalid language" }, { status: 400 });
  if (!text || text.length > MAX_CHARS) return Response.json({ error: "Invalid text" }, { status: 400 });
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!allow(clientIp(request))) return Response.json({ error: "Too many requests" }, { status: 429 });

  try {
    const { audio } = await generateSpeech({
      model: MODEL,
      text,
      voice: VOICE,
      // The same voice speaks every language; telling it which one avoids misreading short lines.
      language: lang ?? "en",
      outputFormat: "mp3",
      abortSignal: request.signal,
    });
    return new Response(audio.uint8Array as BodyInit, {
      headers: {
        "content-type": audio.mediaType || "audio/mpeg",
        // Same text, same audio: let browsers and the CDN keep it.
        "cache-control": "public, max-age=86400",
        "cdn-cache-control": "public, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    // No gateway credentials, no credit, provider down: the client falls back to the browser voice.
    console.warn("[narration] unavailable:", (error as Error).message);
    return Response.json({ error: "Narration unavailable" }, { status: 503 });
  }
}
