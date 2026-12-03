import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { language, LANGUAGE_CODES } from "@/lib/languages";
import { clientIp, createRateLimiter, isSameOrigin } from "../guard";

const MODEL = "claude-opus-5-5";

/** A track needs one call, plus one more if water arrives from OpenStreetMap; this leaves room for several tracks. */
const allow = createRateLimiter({ limit: 12, windowMs: 10 * 60_000 });

const RequestSchema = z.object({
  routeName: z.string().max(120).optional(),
  language: z.enum(LANGUAGE_CODES).optional(),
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
      narration: z.string(),
    }),
  ),
});

const SYSTEM = `You write the captions and the voice-over for a cinematic 3D flyover of a hiking or trail-running route. As the camera reaches each moment, a caption card appears over the aerial footage and a narrator speaks one line.

Voice: an experienced trail guide giving a pre-trip briefing. Calm, confident, concrete, a little dramatic, never cheesy or salesy.

For every cue return:
- "text": the headline on the card. At most 42 characters. It must land at a glance: lead with the thing that matters ("Last water for 6.9 km", "False summit: 300 m still to go"). No trailing full stop.
- "detail": one supporting line under it, at most 64 characters: the most useful numbers.
- "narration": what the narrator says, 1 or 2 short sentences, 12 to 28 words. It plays while the card is on screen, so add to it rather than read it out: give the context or the advice a guide would ("Fill every bottle here. From the tarn it's six point nine kilometres of dry switchbacks to the top."). Write it to be spoken: units in words (metres, kilometres, percent), no symbols, no abbreviations, numbers rounded the way people say them.

Rules:
- Use only the numbers and names given in each cue's facts. You may round them, but never invent landmarks, water sources, hazards, or place names that are not in the facts.
- Don't add directions (left, right, north, uphill side), times of day, weather or trail conditions: the facts don't include them.
- Landmark facts mean exactly this: peak_name is the summit itself; top_place_name is a landmark near the top of that climb; nearby_place is a landmark near that moment, not the moment itself ("near Trail Crest", not "Trail Crest is the false summit"). Don't attach a landmark name to a different moment.
- moving_time_min is an estimate of walking time without breaks; say "about" when you use it.
- Metric units. No emoji. No hashtags. No exclamation marks.
- Keep each cue's meaning: a false-summit cue still warns about the false summit, a water cue still tells people about water.
- The narration is one continuous voice-over: the "start" cue opens it by setting the scene for the whole route, the last cue closes it, and lines in between can refer back ("the long climb you started at the portal"). Don't open two lines the same way.
- The draft captions are a factual baseline, not a template to copy.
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
  const lang = language(parsed.data.language ?? "en");
  // The system prompt stays the same for every request (and cacheable); the language goes with the cues.
  const languageNote =
    lang.code === "en"
      ? ""
      : `\n\nWrite every "text", "detail" and "narration" in ${lang.name}. Keep place names as they are given, unless the place has a well-known ${lang.name} name. The narration rules still apply in ${lang.name}: units and numbers written the way a native speaker says them aloud.`;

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
          content: `Route: ${routeName ?? "unnamed route"}${languageNote}\n\nCues, in order along the route:\n${JSON.stringify(cues, null, 1)}`,
        },
      ],
    });

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return Response.json({ captions: [], source: "template" });
    }
    const known = new Set(cues.map((c) => c.id));
    const captions = response.parsed_output.captions.filter(
      (c) => known.has(c.id) && c.text.trim().length > 0 && c.text.length <= 60 && c.narration.length <= 320,
    );
    return Response.json({ captions, source: "claude" });
  } catch (error) {
    // No key, rate limit, network: the template captions are already on screen, so degrade quietly.
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    console.warn("[captions] falling back to templates:", status ?? (error as Error).message);
    return Response.json({ captions: [], source: "template" });
  }
}
