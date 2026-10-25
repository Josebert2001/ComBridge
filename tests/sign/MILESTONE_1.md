# Track A milestone 1: robust capture

Changes are confined to `app/js/sign/` and `tests/sign/`. Continuous-mode start,
end, pre-roll and cooldown timing remain unchanged; its final clip now also
requires at least `MIN_CLIP_FRAMES` frames containing a hand.

Camera startup preserves browser error names and releases acquired tracks when
playback fails. Partial tracker initialization is released before CPU fallback.
Tracker exceptions produce empty tracking data and the next frame retries.
Malformed points and incomplete hands never become model samples. Missing or
non-finite pose wrists prevent capture rather than guessing sides. Finite raw
pose coordinates are retained even outside 0–1 or at low visibility, matching
training input; visibility only affects the advisory body-quality signal.
Button recordings resolve to an empty clip on insufficient hand evidence,
invalid durations or replacement by a new recording. A wall-clock timer settles
recordings even when camera delivery or animation callbacks stop.

The inference boundary validates every frame and requires eight frames with at
least one hand before constructing a tensor. The minimum comes from shared
constants. Clips over 10,000 frames are rejected before scanning; live button
recording durations are bounded to 10 seconds (the configured 1.5–2.5 s choices
fit this bound).

## Integrator handoff

`runLoop` keeps `{ f, pr, hr, t }` and adds `quality`:

| Field | Meaning |
| --- | --- |
| `handsVisible` | 0, 1 or 2 valid hands in the model frame |
| `bodyVisible` | Both pose shoulders valid and visibility at least 0.5 (or visibility absent) |
| `tooClose` | Shoulder span over 0.65 image units, or a shoulder within 0.03 of an image edge |
| `light` | `low`, `ok`, or `unknown`; mean luminance below 40/255 counts as low |
| `trackingError` | Error message or null |
| `cameraError` | Camera unavailable/stalled message or null |

Distance and lighting are advisory heuristics requiring device calibration;
unknown lighting is never reported as good. Sampling uses a local 16×16 canvas
at most twice a second, with no retained pixels. UI can aggregate shoulder/hand
absence across a clip for the SRD's greater-than-50% warning. Existing UI does
not consume these additional fields yet; the integrator must wire the warning
display in `main.js`/Track B without changing recognition results.

`runLoop` returns a stop function that cancels its animation callback. On screen
teardown the integrator should call it, stop the camera stream's tracks, and
close both trackers. Startup now returns the camera stream as a convenience.
No existing caller has to consume these return values to keep working.

Tracking is scheduled at 30 Hz, processes each decoded `video.currentTime` once,
and sends null-frame heartbeats after camera loss/stall. It never catches up by
reprocessing duplicate frames. Real hardware may run slower than the budget.

## Validation

Run from the repository root:

```
node tests/unit.mjs
node --test tests/sign/capture.test.mjs
```

The sign tests use the real source with only the browser CDN import replaced by
tracker doubles. Every one of the eight regression tests was run against the
pre-change commit `210ae3f` and failed, then passed with the fix. To repeat in
PowerShell:

```powershell
$env:COMBRIDGE_TEST_BASELINE = '210ae3f'
node --test tests/sign/capture.test.mjs
Remove-Item Env:COMBRIDGE_TEST_BASELINE
```

Tests cover absent, partial, sparse, corrupt and oversized inputs, insufficient
hand evidence, valid inference/recording, overlap/timer completion, camera cleanup,
GPU fallback cleanup, tracker recovery, stalled/paused camera, low/unknown light,
body/framing quality, cancellation and a simulated 60 Hz display yielding 30
tracking calls per second. The shared unit runner was left unchanged to stay
within Track A's folders; please include the separate sign-test command in CI.

Not verified: live camera permissions/disconnection, actual MediaPipe GPU/CPU
runtime, Chrome desktop/Android behavior, real 30 fps on mid-range laptops,
real-light/framing calibration, or recognition accuracy with a signer. Microphone
and printer tests were not run; this milestone does not change those paths.

Follow-ups for the integrator: quality-warning UI, screen teardown wiring and
running these device checks. Later Track A milestones are outside this change.
