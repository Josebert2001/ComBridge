# ComBridge: agent instructions (Codex, OpenCode, Claude)

Nigerian Sign Language to text/speech, and speech to text, in the browser. Static site, no build step, Vercel.

1. Read `docs/CONTRACT.md` first. It defines who owns which files and the interfaces. Stay inside your track's folders.
2. Your task brief: Track A = `docs/TRACK_A.md`, Track B = `docs/TRACK_B.md`.
3. Product intent: `docs/ComBridge_PRD.md` (what and why), `docs/ComBridge_SRD.md` (how). Do not invent requirements; if the docs are silent or contradict each other, ask the integrator.
4. Work on your own branch (`track-a`, `track-b`). Small commits. Do not push to `main`.
5. Before you finish any change: `node tests/unit.mjs` must pass, and say what you could not verify (camera, mic, printer need a real device).
6. Fix only what the task lists. Extra ideas go in a "follow-ups" list in your PR, not in the same change.
7. Fail closed. Test odd inputs (empty, partial, corrupt, huge) and confirm each new test fails on the old code.
8. Never commit secrets. `ANTHROPIC_API_KEY` is only set in Vercel.
