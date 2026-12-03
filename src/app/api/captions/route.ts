import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { clientIp, createRateLimiter, isSameOrigin } from "./guard";

const MODEL = "claude-opus-5-5";

/** A track needs one call, plus one more if water arrives from OpenStreetMap; this leaves room for several tracks. */
const allow = createRateLimiter({ limit: 12, windowMs: 10 * 60_000 });

const RequestSchema = z.object({
  routeName: z.string().max(120).optional(),
  cues: z
    .array(
      z.object({
        id: z.string().max(40),
        kind: z.string().max(20),
        at_km: z.number(),
        draft: z.string().max(120),
        draft_detail: z.string().max(160).optional(),
        facts: z.record(z.string(), z.union([z.string().max(120), z.number()])),
      }),
    )
    .min(1)
    .max(24),
});

const CaptionsSchema = z.object({
  captions: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      detail: z.string(),
    }),
  ),
});

const SYSTEM = `You write the on-screen captions for a cinematic 3D flyover of a hiking or trail-running route. Each caption appears for about three seconds as the camera reaches that point, over aerial footage, so it has to land at a glance.

Voice: an experienced trail guide giving a pre-trip briefing. Punchy, concrete, a little dramatic, never cheesy. Think "Brutal 300 m climb starts here", "False summit ahead — 120 m still to go", "Last water for 8 km".

Rules:
- "text" is the headline, at most 42 characters. "detail" is one supporting line, at most 64 characters.
- Use only the numbers and names given in each cue's facts. You may round them, but never invent landmarks, water sources, hazards, or place names that are not in the facts.
- Don't add directions (left, right, north, uphill side), times, weather or trail conditions: the facts don't include them.
- Landmark facts mean exactly this: peak_name is the summit itself; top_place_name is a landmark near the top of that climb; nearby_place is a landmark near that moment, not the moment itself ("near Trail Crest", not "Trail Crest is the false summit"). Don't attach a landmark name to a different moment.
- moving_time_min is an estimate of walking time without breaks; say "about" when you use it.
- Metric units. No emoji. No hashtags.
- Keep each cue's meaning: a false-summit cue still warns about the false summit, a water cue still tells people about water.
- Vary the wording across cues so the flyover doesn't sound repetitive; the draft captions are a factual baseline, not a template to copy.
- The "start" cue sets the scene for the whole route.
- Return one caption for every cue id you were given.`;

export async function POST(request: Request) {
  // The app falls back to its template captions on any non-2xx, so refusing is always safe.
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!allow(clientIp(request))) return Response.json({ error: "Too many requests" }, { status: 429 });
  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }
  const { routeName, cues } = parsed.data;

  try {
    const client = new Anthropic();
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      // Short, factual rewriting — low effort keeps the captions arriving before the camera needs them.
      output_config: { effort: "low", format: betaZodOutputFormat(CaptionsSchema) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `Route: ${routeName ?? "unnamed route"}\n\nCues, in order along the route:\n${JSON.stringify(cues, null, 1)}`,
        },
      ],
    });

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return Response.json({ captions: [], source: "template" });
    }
    const known = new Set(cues.map((c) => c.id));
    const captions = response.parsed_output.captions.filter(
      (c) => known.has(c.id) && c.text.trim().length > 0 && c.text.length <= 60,
    );
    return Response.json({ captions, source: "claude" });
  } catch (error) {
    // No key, rate limit, network: the template captions are already on screen, so degrade quietly.
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    console.warn("[captions] falling back to templates:", status ?? (error as Error).message);
    return Response.json({ captions: [], source: "template" });
  }
}
