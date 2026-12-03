# Contributing to Contourcast

Thanks for helping. Contourcast turns a GPX track into a narrated 3D flyover. The best changes make one
moment better: the camera diving into the terrain, flying the route, captions appearing at the right time,
and the elevation profile filling in sync.

## Setup

You need [Bun](https://bun.sh) and a desktop browser with WebGL.

```bash
bun install
bun dev            # http://localhost:3000 (landing), /fly (the app), /fly?sample (Mount Whitney demo)
```

Claude captions are optional. Without `ANTHROPIC_API_KEY` in `.env.local` you get the template captions,
and everything else works the same.

## Before you open a pull request

```bash
bun test                       # analysis core
bun run lint
bun run typecheck              # generates Next.js route types, then tsc
bun run build
bun run test:e2e               # browser tests against that build (Playwright, Chromium)
```

CI runs the same commands. For anything visual, fly the sample and record a short clip to check the
recording still matches the screen.

## Where things live

- `src/lib/` is plain TypeScript with no DOM or MapLibre imports, so `bun test` can run it. GPX parsing,
  resampling, segment detection, captions and camera planning all live here. New analysis code goes here,
  with tests.
- `src/lib/segments.ts` keeps its thresholds as named constants at the top. Tune them there, and add a test
  with a track that shows why.
- `src/components/` holds the client components. `Stage.tsx` owns the map and the animation loop. Update
  the map and the profile through refs, not React state: the loop must not re-render React every frame.
- `src/app/api/captions/route.ts` is the only server code. It sends compact segment facts to Claude, never
  the raw track, and must still work without a key.

## Conventions

- Distances and elevations in metres; coordinates as `[lng, lat]`.
- Tile sources must stay keyless, and their attribution must stay visible.
- Never commit `.env.local` or real API keys.

## Reporting a bug

Attach the GPX if you can, or a trimmed piece that still shows the problem. Say which app exported it and
which browser you used.
