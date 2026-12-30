# WordWarp Analysis and Roadmap

Living document for future work. It consolidates the complete 2026-08 audits in `k3.md` and
`sol.md`. Finished work is kept out of the active backlog and recorded in the implementation tables;
the audit documents preserve evidence, measurements, file references, and original reasoning.

`PLAN.md` remains the architecture and product-scope authority. When implementation and plan differ,
resolve the decision in `PLAN.md` before deleting serialized fields, widening persisted ranges, or
changing rendering/export guarantees.

## Current Diagnosis

WordWarp already has a strong client-only foundation: a versioned model, validation/migrations,
patch history, autosave, compressed share URLs, deterministic animation evaluation, 41 warp mappings,
data-driven presets, transparent PNG plus APNG/GIF encoding, tiling, and offline PWA behavior.

The central gap is that the product describes a deep outline/GPU effects studio while the shipped
renderer is a CPU Canvas2D implementation with a WebGL presentation blit. Native browser text is
rasterized before bitmap warping; every edit recomputes expensive fields/effects on the main thread;
many serialized controls are approximated or ignored. Work should first make every boundary safe and
truthful, then make the first minute excellent, then build the planned renderer as a coherent program.

## Implementation Status

### Merged During The Review

| PR | Completed scope | Follow-up still open |
|---|---|---|
| `#6` | Rasterize glyph sources at export scale; initial render-quality/alpha tests | Runtime memory policy, preview/export parity, broader alpha matrix |
| `#7` | Effect paints and antialiased strokes | Complete every paint discriminant/parameter and scale semantics |
| `#8` | Bevel profiles, extrusion wiring, document v2 migration | Reconcile removed `facePaint`/`capBack` with `PLAN.md` |
| `#9` | Remove unused HarfBuzz/font metadata modules | Build the real deterministic outline/font pipeline |
| `#24` | Constrain workspace/artboard to the viewport | Tablet overlay placement and short-mobile flow |
| `#28` | Reduce bevel staircasing with smoothed height/Sobel normals | Golden tests for all hero materials |
| `#29` | Scrollable/legible style library and lazy real-render previews | Current-text audition, favorites/recent, performance budget |
| `#31` | Wider warp bend/shape controls | Resolve same-version compatibility and documented range mismatch |
| `#37` | Actionable exporter chunk-load recovery message | Progress/cancel and terminal worker-error behavior |
| `#38` | Resolve relative manifest values before base-path assertions | Offline export/share and portable artifact coverage |

### Open Implementation PRs

Do not duplicate these. Open means implemented and under review, not landed.

| PR | Scope | Base/coordination |
|---|---|---|
| `#25` | Auto-dismiss toasts | `main` |
| `#26` | Static-animation fast path and disabled static Play | `main` |
| `#27` | Search/Escape/nudge/duplicate shortcuts and focus fixes | `main` |
| `#30` | Real Fit zoom | `main` |
| `#32` | Solid effect-color controls | `main` |
| `#33` | Eleven presets and Texture category | `main` |
| `#34` | Layer visibility and duplicate controls | Stacked on `#27` |
| `#35` | Favicon, tablet Undo, explicit local root-base gate | Additional coverage after merged `#38` |
| `#39` | Evaluate animated preview at frame zero | Stacked on `#26` |
| `#40` | Locale-independent case transforms | `main` |
| `#41` | Strict same-millisecond cross-tab revision checks | `main` |
| `#42` | Exclude invisible effects from reach/tiling checks | `main` |
| `#43` | Protect focused controls from destructive shortcuts | Stacked on `#27` |
| `#44` | High-contrast two-pass selection outline | `main` |
| `#45` | Reuse EDT work buffers | Merged current `main` into branch after resolving `#28` overlap |

## P0: Correctness, Safety, and Truthfulness

### Reconcile public claims with shipped behavior

`PLAN.md` says v1 is complete and README advertises outline-backed warps, editable effects, direct
manipulation, and other semantics that are currently bitmap approximations, inaccessible controls,
or absent workflows.

Required outcome: update `PLAN.md` status and narrow README claims until the outline pipeline, full
editable semantics, deterministic fonts, and cached render graph exist. Keep capability documentation
truthful after every model decision; do not use aspirational architecture as a current feature list.

Draft #224: corrects README, bridge, CI and plan statements that drifted from the code, including the outline-backed `keepUpright` claim and the missing `render-failed` event.

### Separate geometry coverage from fill alpha (`sol.md` C-01)

The only text source surface contains painted fill alpha, and SDF/effects derive geometry from it.
Disabled fills produce a white fallback; translucent fills alter or erase stroke/bevel/glow/shadow
geometry. Neon Grid's 30% fill can fall below the SDF threshold.

Required outcome: rasterize independent opaque glyph coverage, derive fields from that mask, and
composite fill effects separately. Add disabled/zero/translucent-fill pixel tests.

Draft #198: repairs fifteen weak preset looks for transparent ground, including Neon Grid and Laser Beam, whose translucent fills lost their outlines.

### Add render budgets before allocations (`sol.md` C-02, C-10, C-18; PERF-06)

Schema-valid share data can request huge blur kernels, canvas areas, loop LCMs, and contiguous export
buffers. Tiling still allocates the entire final RGBA image, up to 256 MiB before effects/encoding.

Required outcome:

- Runtime guards before canvas, typed-array, blur-kernel, frame, and LCM allocation.
- Aggregate memory budget, not dimension-only checks.
- Preview at displayed CSS size times capped DPR, not logical canvas dimensions.
- Capability/context-loss handling and physical iOS/Android validation.
- Streaming/tiled PNG encoding or conservative rejection.
- A document migration for any newly invalid persisted v1/v2 values; do not silently tighten schema.

Draft #183: renders the live preview at displayed CSS size times capped DPR and coalesces drag moves to one update per frame.
Draft #195: keeps a source-coverage margin around clipped elements on the effect face and separates read reach from painted reach without growing export bounds.
Draft #225: bounds native documents by layers, effects, tracks, path nodes and JSON size, and keeps refused recovery copies.

### Prevent invalid editor state from becoming an invalid autosave (`sol.md` C-03)

Clearing Size commits zero although schema requires a positive value. Persistence/share do not parse
outgoing documents, so ordinary UI input can create an unrestorable autosave.

Required outcome: support transient input text without committing invalid model values; validate at
command and persistence/share boundaries; test clear, blur, autosave, reload, and share.

### Never silently omit accepted layers (`sol.md` C-04)

Shape/image/group elements validate but do not render; diagnostics are discarded and export succeeds
with missing content.

Required outcome: preserve and visibly diagnose unsupported layers and block incomplete export until
they render. Removing/rejecting documented types is a model decision plus migration, not a shortcut.

### Make model controls honest (`sol.md` C-06, C-08, C-09)

Audit every serialized field and prove it changes output. Remaining gaps include stroke joins/dashes,
effect slot/order semantics, texture scale/rotation/assets, glow/shadow noise/range/jitter/choke,
reflection fade/blur, some paint geometry/intensity/variant/dither behavior, and logical-pixel scaling
for textures/post effects.

Required outcome: implement each accepted field or make a documented model/migration decision.
Group the near-term UI by truthful fixed render slots rather than implying arbitrary graph order.

Draft #185: spans ramp paints across the bounds' projection on the gradient axis instead of the diagonal.
Draft #189: draws bevel highlight and shadow layers with their own blend modes while a non-normal effect blend mode remains an override.
Draft #214: applies render scale to procedural texture and post-effect frequencies so 2x and 4x exports match the preview while 1x stays identical.
Draft #215: gives `textureOverlay` an optional stable seed, fixes preset seeds and keeps legacy grain through Duplicate.

### Fix text bounds and deterministic font behavior (`sol.md` C-05, C-13)

Native system fonts make layout, share links, warps, and export bounds machine-dependent. Arial Black
is not universal. Horizontal ink bounds ignore actual left/right overhang, clipping italics/swashes.

Required outcome:

- Small lazy OFL font shelf with one visual-test anchor font.
- Explicit font readiness/substitution warning and worker consistency.
- Content-addressed font assets, then shaping/outlines in the raster worker.
- Actual ink bounds plus antialias margin.
- Complex-script/RTL/variable-axis/feature acceptance fixtures.

Draft #187: keeps the legacy layout box for warps, paints and pivots and adds a measured ink box with antialias margin for selection, effects and export.
Draft #222: shows a warning when a bundled font fails to load and stops PNG, APNG and GIF raster export instead of drawing fallback glyphs.

### Make warp validation and bounds conservative (`sol.md` C-14)

Missing mesh data maps silently to identity; empty paths/degenerate perspective can validate; several
controls do nothing; render meshes can be denser than the fixed 24x12 bounds sampler, allowing sharp
control points to clip. Merged `#31` also widened persisted bend/adjustment ranges beyond `PLAN.md`
without a document-version transition.

Required outcome: reject unsafe runtime mappings, compute adaptive/conservative bounds, surface
unsupported semantics, and resolve range compatibility in plan/model/migrations. Later replace bitmap
triangulation with warped outlines/adaptive geometry.

Draft #219: maps path warps in the real pixel proportions of their box so the default curve keeps letters upright and readable.

### Repair corrupt-document recovery (`sol.md` C-16)

"Start a new document" starts autosave clean without replacing the corrupt active record. An
immediate reload can return to recovery.

Required outcome: quarantine/delete the bad record and persist the fresh document before leaving
recovery. Test reload without an intervening edit.

Draft #182: persists the fresh document before leaving recovery and replaces damaged fallback or share-link failures with plain errors.
Draft #196: retries failed autosaves with backoff and reports quota, conflict and storage errors distinctly.

### Validate nested identity (`sol.md` C-19)

Duplicate effect/animation IDs validate although commands and React keys assume uniqueness.

Required outcome: define ID scope and ship a document migration that repairs/rejects ambiguous IDs.

### Finish pointer transaction lifecycle (`sol.md` C-20)

Lost pointer capture or unmount can leave history in an active transaction, disabling undo/redo.

Required outcome: handle `lostpointercapture`, clean up active drag on unmount, cache the drag
rectangle, and test cancellation/commit semantics.

Draft #183: reads the artboard rectangle per frame, applies the release position and closes the drag on lost capture.
Draft #194: rolls back and cancels a single-finger drag transaction when a second finger starts a pinch.
Draft #197: snaps a dragged layer body to canvas and layer edges and centres with visible guides, Alt bypass and one undo step.
Draft #218: makes perspective corners, path nodes and mesh points draggable on the canvas, one drag as one undo step.

### Make export errors terminal and cancellable (`sol.md` C-22; PERF-05)

Any PNG worker rejection/timeout reruns the export on the main thread. Animated export evaluates
bounds/frames twice, renders on main, retains every frame, and cannot cancel.

Required outcome: fallback only on pre-work capability failure; propagate domain/timeouts; move
evaluation, bounds, render, and encode to workers; stream a bounded frame buffer; support progress
and `AbortSignal` with tested cancellation latency.

Draft #188: falls back to the main renderer only before worker work starts and propagates worker errors and timeouts.
Draft #193: renders animated exports in a worker with rendering and encoding phases, Cancel and `AbortSignal`, and restarts the silence timeout on progress; PNG still has no cancel.
Draft #184: keeps to-edge long shadows inside the export canvas and reports tile overlap limits with actionable wording.

### Prove alpha and blend guarantees (`sol.md` C-23)

Canvas2D readback is straight alpha, while CPU effect arrays and Canvas color/blend behavior are not
the planned premultiplied linear render graph. Merged tests are a start, not proof of the full claim.

Required outcome: exported soft colored glow/shadow fixtures over black/white, zero-alpha RGB checks,
blend references, preview/export comparisons, determinism, and structural cross-browser assertions.

Draft #199: composites warped mesh triangles with exact clips and `lighter` so translucent fills keep one alpha and folded warps add.

### Align animation names with behavior (`sol.md` C-24)

Bounce is whole-element motion, Gloss Sweep moves reflection, Sparkle pulses texture opacity, and
Typewriter erases during the final 30% instead of holding as documented.

Required outcome: rename approximations honestly or implement specified semantics after glyph-level
animation exists; add rendered loop-seam tests.

The animation contract also disagrees on per-character staggering: `PLAN.md` and TypeScript expose
it, while schema/evaluator reject it. Make one coordinated decision across plan, types, schema,
evaluator, UI, README, and tests; persisted changes require migration discipline.

Draft #223: adds the saved phase for specular sweep and scanline roll so a document starts and returns to its saved look.
Draft #198: repairs dead Turbine and Galaxy Spiral motion tracks and the other weak preset looks on transparent ground.

## P1: Performance and Responsiveness

The measured audited-main baseline was roughly 233 ms for a text edit, 317 ms for Gold Bar apply,
and a longest 478 ms long task on a local headless run. Treat these as diagnostic, not stable CI
benchmarks.

### Build a cached render graph (`sol.md` PERF-01)

All preview effects run synchronously on main. WebGL only uploads and displays the completed CPU
canvas, adding a full-frame copy.

Required sequence:

1. Instrument layout, raster, warp, SDF, each effect, composite, upload, and event-to-paint.
2. Cache text/layout/font, warp, coverage/SDF, individual effects, styled element, and composite.
3. Reuse styled surfaces for transform-only movement.
4. Render directly to visible 2D until WebGL does real work.
5. Move CPU raster/effects to a persistent worker, then implement planned GPU passes.

The final displayed WebGL surface currently uses `preserveDrawingBuffer: false`, unlike
`PLAN.md:1067`, so reliable preview readback is unavailable. Resolve this through a readable render
target, direct visible 2D, or an explicit justified plan change; final-surface thumbnails/tests must
not silently read a cleared buffer.

### Bound and pool CPU kernels (`sol.md` PERF-02)

After `#45`, continue with bounded/downsampled blur, pooled typed arrays/canvases, initial
`willReadFrequently` contexts, invariant texture hashes outside pixel loops, direct glitch channel
copies, and cached coverage/SDF. Preserve merged subpixel SDF behavior.

Draft #207: cuts per-frame allocations and repeated work in blurs, contours, shadows, extrudes and warp grids with pixel-identical output.

### Stop document updates on every pointer/slider event (`sol.md` PERF-03)

Continuous events run Immer, timestamps, React, autosave timer churn, and transaction-array copying;
patch accumulation is approximately quadratic.

Required outcome: transient interaction state outside the document; commit once at pointer-up or at
least once per frame; compact by path; timestamp/autosave at commit; one gesture equals one undo.

Draft #183: coalesces pointer moves during a drag to at most one transform update per animation frame.

### Isolate animation from React (`sol.md` PERF-04)

Even after static fast paths, active animation drives the entire App through React and clones the
document each frame.

Required outcome: external clock subscribed by renderer only, small evaluated-property overlays,
affected-pass invalidation, adaptive preview FPS, visibility pause, and no full App commits per frame.

### Split subscriptions and avoid redundant bounds state (`sol.md` PERF-07)

Presets, inspector, layers, canvas, history, and export rerender from one full-document subscription;
canvas bounds trigger a second React update.

Required outcome: narrowly subscribed components and bounds refs that update UI only on material
selection-bound changes. Profile before incidental memoization.

### Preprocess and adapt warps (`sol.md` PERF-08)

Preset bitmap warp uses 576 clipped full-source draws per element. Path tables and homographies can
be recomputed per sample.

Required outcome: preprocess path/homography per revision, share/cache grid vertices, adapt density to
curvature, and eventually use outlines or a GPU mesh.

Draft #207: caches warp destination grid corners and removes redundant passes in blur, shadow and warp work.

### Budget startup and offline feature chunks (`sol.md` PERF-09)

Animation/share codecs are eagerly reachable and Workbox broadly precaches generated assets (audited
precache 627.88 KiB).

Required outcome: dynamic/worker-only codecs where practical and CI bundle/precache budgets, while
retaining first-session offline APNG/GIF/share or introducing explicit offline readiness. Add offline
export/share tests, not shell reload only.

Draft #221: adds PNG home-screen and launcher icons beside the SVG icons, growing the precache and native bundles by about 61 KB.

### Remove redundant persistence/share work (`sol.md` PERF-10)

Autosave reads/clones whole documents redundantly; fallback stringify/localStorage and level-9 share
compression are synchronous.

Required outcome: separate revision metadata, remove redundant clones, and move large serialization
and compression to a worker.

### Enforce performance gates (`sol.md` PERF-11)

Add representative fixtures for keystroke/drag/slider p95, stage timings, long tasks, cancellation,
memory, bundle bytes, and 1x/2x/4x/large animation exports. Keep CPU-heavy correctness tests from
flaking under unconstrained parallel workers. Validate mobile on physical devices outside deterministic
CI.

## P1: UX, Accessibility, and Visual Quality

### Finish responsive controls and layout (`sol.md` UX-02, UX-03, UX-10, UX-19)

- Phone users still need visible Undo/Redo and Delete; tablet work is in `#35`.
- Opening Presets at tablet width can collapse Canvas to zero width; use explicit grid areas/portal.
- Replace the 642 px mobile minimum with `100dvh`; design short/landscape layouts.
- Use `pointer: coarse`, not viewport width, for 44 px target policy.

Draft #192: keeps every header action and phone Undo, Redo and Delete visible at narrow widths and in short landscape.
Draft #200: gives the canvas working space beside the rack and fits tall and wide documents inside the viewport.
Draft #204: separates the canvas size label from Add Stamp, removes the fake rulers, renames the duplicate 100% button to Reset and enlarges zoom targets.
Draft #208: makes presets and inspector mutually exclusive on phones and tablets and closes the rack after a style lands.

### Turn the effect list into an honest inspector (`sol.md` UX-04)

Build expandable cards with 4-6 working primary controls, typeable values, opacity/blend, and Advanced.
Start from solid colors in `#32`, then gradients/ramps, shadow/glow geometry, bevel/light, extrusion,
texture, reflection, and post controls. One slider drag must create one undo entry.

### Complete preset discovery (`sol.md` UX-05)

Merged `#29` gives truthful lazy previews. Add current-text audition on hover/focus/long press using
one debounced low-resolution surface, selected-preset state, favorites, and recent styles. Measure
30-card CPU/memory and honor reduced motion.

Draft #190: previews styles with the selected or first text layer's word, debounced, visible-only and cached by word.
Draft #206: adds favourites, Surprise me, English occasion aliases and safe preset search and ramp lookup.

### Build an Export Studio (`sol.md` UX-06)

Show exact dimensions, scale/target pixels, auto-fit/full canvas, padding, memory/file estimate,
background fringe preview, and format guidance. GIF should offer explicit matte versus one-bit dither
and recommend APNG for soft alpha. Add progress/cancel, Copy PNG, Save As, and iOS save guidance.

Draft #210: names PNG and animation exports from the artwork, adds Copy PNG when the clipboard accepts images and reports opaque PNGs as opaque.
Draft #203: encodes GIF frames with 5/6-bit palettes and omits the transparent flag on opaque frames.

### Complete direct manipulation and keyboard parity (`sol.md` UX-07, UX-08, UX-21)

Add numeric transforms first, then accessible scale/rotate handles, a yellow preset-warp handle,
shadow/gradient/extrusion handles, keyboard focus/nudge announcements, pan/pinch, and tap-vs-drag
thresholds. Restore native touch behavior wherever editor gestures are absent.

Draft #194: adds pointer-anchored wheel and touch zoom and pan with clamping and drag rollback on a second finger.
Draft #202: makes the canvas focusable and keyboard operable, adds skip links, live announcements, semantic groups and 44 px coarse-pointer handles.
Draft #216: zooms the native canvas toward the pointer or pinch midpoint while host zoom stays centred.
Draft #218: adds Edit warp mode and draggable yellow handles for perspective corners, path nodes and controls and mesh points.

### Add project and layer workflows (`sol.md` UX-09, UX-22)

Expose document title/autosave state and existing modified index as New/Recent/Duplicate/Rename/Delete.
Make shared-copy replacement reversible. Define lock semantics for every command, not only dragging,
then expose lock, opacity, blend mode, and rename. User presets need an independent DB migration.

Draft #191: adds a Projects dialog for rename, new, duplicate, switch, delete and validated `.wordwarp` save and open, with the shared file format unchanged.
Draft #196: retries failed autosaves with backoff and reports quota, conflict and storage errors distinctly.
Draft #217: keeps a layer selected through Undo and Redo in web and native, keeps a copy's style after Duplicate and survives effect reordering.

Add multi-select, alignment, and distribution only after single-layer transform/lock semantics are
complete; these serve text composition without expanding into a general vector editor.

### Expose canvas configuration

Canvas width/height, background, auto-fit, and export padding exist in the model but the UI fixes
users at 1200x630 transparent. Add common social presets plus exact dimensions, transparent/solid
background, auto-fit, and padding controls with immediate memory/export preflight.

### Make responsive sheets real sheets (`sol.md` UX-11)

Only one small-screen sheet at a time; backdrop, visible Close, Escape, initial focus, focus trap and
restoration, appropriate dialog/region semantics, and close Presets after apply.

Draft #208: makes small-screen panels replace one another, closes the preset rack after apply and repairs the tablet grid columns.

### Fix semantics, contrast, and state (`sol.md` UX-12, UX-13, UX-21)

Add semantic toolbars/groups and `aria-pressed`/selected state; raise muted contrast/type floor and
control boundaries; derive transparency/status from actual background; replace Layers `<footer>` with
a labeled region; add an `h1`; make render errors assertive/actionable. `#44` handles selection outline
only.

Draft #202: adds skip links, a focusable canvas application role and instructions, labelled group roles, `aria-current` on the selected layer, a layers region and list, an `h1` and alert render errors.
Draft #209: uses dark ink on all orb and bean flavours at 4.5:1 or better, raises small label sizes and adds pressed and current states and group roles.

### Remove false affordances (`sol.md` UX-15)

After `#27`/`#30`, remaining false chrome includes disabled Warp, hardcoded rulers, static transparency
status, decorative effect drag grips, and the misleading WEBGL2 renderer badge. Implement or remove;
replace ornamental status with autosave, coordinates, selected dimensions, and render quality.

Draft #204: removes hardcoded rulers and replaces implementation status wording with canvas dimensions and background.

Decide explicitly whether command Undo/Redo should override native text-field history. If global
document history wins, document it and ensure the merged typing transaction behaves predictably.

Restore the promised first interaction without reopening the mobile keyboard problem: the first
intentional text entry should replace the default `WordWarp`, not append to it. Use explicit
first-edit/select-all behavior rather than unconditional autofocus.

Draft #205: selects the untouched starter text when its Content field first receives focus so the first typing replaces WordWarp, while restored, shared and opened documents stay normal.

### Finish animation/export states (`sol.md` UX-16, UX-17)

After `#26`/`#39`, static APNG/GIF still encodes duplicate frames; disable/warn or export a still.
Provide visible import/update overlays, semantic progress and cancel, distinct toast tones, bounded
notifications, and actionable render/export recovery.

Draft #193: renders animated exports in a worker with rendering and encoding phases, Cancel and progress card; static documents still export 24 frames.
Draft #211: adds an animation time scrubber and Export frame that renders the evaluated frame without baking it into the document.

### Make empty states productive (`sol.md` UX-18)

Applying a preset with no text currently does nothing. Either create a text layer or disable with an
explanation. Turn empty/no-selection copy into Add Text and Choose Style actions.

Draft #212: applies presets to the topmost visible unlocked layer or creates a placed text layer on an empty canvas, refuses locked targets with a message and adds Add Text, Browse styles and Clear filters actions.

## Strategic Product Programs

| Program | Current gap | Exit criterion |
|---|---|---|
| Outline-native text | Browser bitmap text, no asset pipeline | Shaped outlines warped before raster; deterministic bundled/imported fonts; same preview/export surface |
| Real materials/render graph | CPU approximations and presentation-only WebGL | Cached premultiplied linear passes; normals/matcaps/Fresnel; measured interaction budgets |
| Warp Workshop | Mapping primitives but no authoring UI | Path, perspective, smooth mesh authoring with conservative bounds and accessible handles |
| Motion Studio | Preset-only tracks and approximate semantics | Add/edit/scrub four honest macros; deterministic loops; bounded worker export |
| Projects/assets/styles | Active document only | Recent projects, user styles, content-addressed assets, portable `.wordwarp` files |
| Text-serving scenes | Non-text layers silently skipped | Deterministic splat/grid/confetti/starburst/badge backdrops without becoming a vector editor |

P2 platform work: externalize hard-coded English strings and define the document/UI locale policy
before claiming i18n. Text transformation/rendering must remain deterministic for persisted inputs.

## Quality Gates Before Calling V1 Complete

1. Hero-preset golden images, then all built-ins, anchored by a bundled font.
2. Alpha fringe and zero-alpha RGB decode tests across representative blends/colors.
3. Preview versus 1x/2x/4x export comparisons and rendered-frame determinism.
4. Reference corner/midpoint plus image checks for all OOXML warps.
5. Structural export/offline tests in Chromium, desktop WebKit, Firefox, and mobile projects.
6. Complete 320 px Text -> Style -> Export journey with Undo/Delete and no horizontal overflow.
7. Performance/memory/cancellation/bundle budgets with representative multi-element fixtures.
8. Unsupported layers/fonts/effects produce visible diagnostics and cannot silently export partially.

## Delightful Near-Term Ideas

### Seeded Weird/Mellow Remix

Deterministically mutate safe warp, palette, bevel, glow, extrusion, and post ranges. Let users lock
parameters. Same source plus seed must serialize identically; one remix is one undo; no invalid bounds.

### Stack Autopsy

Hold Space for raw versus styled text, Shift-click to solo an effect, and scrub through
Back/Body/Front/Post passes. This teaches the model and makes complex styles debuggable.

### Better 1997 Energy

Keep the editor restrained but make the gallery feel like a mysterious late-90s CD-ROM: real warped
silhouettes, chrome/rainbow category plaques, recent/favorites, and Surprise Me. Add original, subtle
Warp Wizard/floppy/glint moments without copying Microsoft characters, blocking work, adding default
sound, or ignoring reduced motion. Keep the specific moments distinct: a tiny floppy glint after
autosave, a modem-inspired visual pulse with sound off by default, and a chrome sparkle after a
successful export.

Draft #206: brings favourites and a curated Surprise me to the style rack.

### Small High-Leverage Delights

| Idea | Value |
|---|---|
| Time scrubber + Export This Frame | Makes procedural motion understandable and useful for stills |
| Global-light sun dial | Turns the existing shared angle/altitude into direct visual play |
| WordArt tribute starter | One-click Office ramp + slant + extrusion nostalgia without locking users in |
| Deterministic meme templates | Reusable multi-layer VHS/title/top-bottom compositions |
| Ping-pong export | Smooth loops for tracks that are not naturally cyclic |
| Chromeless `?embed=1` mode | Share-card/Notion/website embeds from the same deterministic document |
| Copy PNG and optional JPEG/WebP | Faster creator workflow while keeping PNG transparency primary |

Draft #211: adds the time scrubber with Export frame and keeps scrubbed frames editable by mapping gestures back to the document transform.
Draft #210: adds Copy PNG, artwork-based filenames and opaque background wording.

### Existing-Primitive Style Pack

| Mood | Style | Recipe |
|---|---|---|
| Freaky | Haunted Fax | Wave4, ivory fill, double stroke, hard shadow, halftone, glitch, grain |
| Freaky | Dial-Up Portal | Ring Inside, Chrome II, cyan/magenta glows, scanline roll |
| Freaky | Printer Jam | Slant, monochrome ink, horizontal tears, misregistered shadow |
| Mellow | Mall Fountain | Calm Water ramp, soft bevel, pale inner glow, reflection, slow sweep |
| Mellow | Airbrush Yearbook | Pastel gradient, Arch Up, white outline, diffused shadow, fine grain |
| Mellow | Lavender Lava Lamp | Inflate, purple/pink gradient, pillow bevel, soft cyan glow |
| Fancy | Champagne Hologram | Gold/pearl angular gradient, white rim, restrained sparkle |
| Fancy | Velvet Rope | Burgundy satin, gold bevel, deep soft shadow, subtle grain |
| Astonishing | CD-ROM Deluxe | Holographic angular fill, bevel, rim, aberration, hue cycle |
| Maximal | Maximum Presentation | Fire ramp, Stop warp, deep extrusion, hard offset shadow |

Draft #220: adds seven looks from the style pack: Champagne Hologram, Velvet Rope, Dial-Up Portal, Maximum Presentation, CD-ROM Deluxe, Mall Fountain and Printer Jam.

### Ambitious Style Research

| Direction | Needed architecture |
|---|---|
| Lenticular Sticker | Real matcaps plus deterministic tilt-to-track capture |
| Infinite Word Tunnel | Ring warp, geometry depth echoes, effect-aware bounds |
| Mercury Screensaver | Outline mesh, circular noise, liquid-metal normals |
| Printer Jam Dissolve | Seeded tears, ink misregistration, ordered alpha dissolve |
| Magic Eye Headline | Text depth field and explicit opaque-background mode |
| Desktop Aquarium | Scene sprites, glass/pearl materials, caustic sweep |
| Laser-Etched Ice | Height/normals, cracks texture, refraction approximation |

Pointer/tilt state must be committed as parameters or converted to deterministic tracks before
export. Ephemeral input must never make output nondeterministic.

## Recommended Delivery Order

1. Land/reconcile the open small PRs, especially stacked bases `#26`/`#39` and `#27`/`#34`/`#43`.
2. Close P0 allocation, invalid-state, silent-omission, fill-mask, recovery, and export-error risks.
3. Establish alpha/golden/preview-export/performance gates before adding broad controls.
4. Deliver the first-minute UX: mobile actions, truthful presets, effect inspector, Export Studio,
   document title/autosave, and deterministic fonts.
5. Build cached worker/GPU rendering and outline text as explicit milestones.
6. Add Warp Workshop, Motion Studio, projects/assets/user styles, then the creative programs above.

Detailed evidence and original line references remain in `sol.md`; complementary live measurements,
screenshots, and the first implementation log remain in `k3.md`.

## Review of 30 December 2026

### Decisions for the owner

#### 1. May existing documents look different?

Today: seven drafts repair the renderer, and documents that use the repaired parts change their look. The test set was 127 documents: all 125 looks, a vertical chrome ramp and a coloured bevel.

| Draft | What is repaired | What changes |
|---|---|---|
| `#219` | Path warps follow the real proportions of their box | Every document with a path warp. The default curve becomes readable: in a word of 700 x 130 px the top and the bottom of a letter were 587 px apart sideways instead of 130 px |
| `#189` | Bevel lights and shadows use their own blend modes | 67 of 127 documents, 13 of them visibly |
| `#185` | Ramps run along the direction of the gradient | 11 of 127 documents, 10 of them visibly |
| `#214` | Grain, lines and offsets grow with the export size | 55 of 125 looks at 2x and 4x, none at 1x |
| `#195` | Effects of elements that stick out of the canvas are complete | Only documents with such elements, along the edge |
| `#198` | Fifteen weak looks get new recipes | No saved document, but the look you get when you apply one of them again |
| `#226` | Of a very long line only the visible part is drawn | Only lines of more than about 110 characters at the starter size and 2x: smoother edges, and lines that came out empty appear |

Choices: take them together in one release and say so in the changelog, or keep the old drawing for old documents behind a version of the document format.

Costs: people see a different picture once; the second way means two renderers to keep, test and explain for good.

#### 2. Version 0.1.0 was never released

Today: package files, README and changelog say 0.1.0, but no GitHub Release exists. The Mac job of the release run never got a machine, so packaging and publishing were skipped, and "Download" in the README leads to an empty page.

Choices: run the release workflow for the tag again, publish a new version once these drafts are merged, or let the README point to the website until then.

Costs: a rerun publishes the old state and needs a Mac machine too; a new version needs the merges first; the third way leaves people without a native app for longer.

#### 3. Where a refused document goes (`#225`)

Today: the native editors keep a document they refuse as a snapshot record with the document inside. The message names the file, but no editor opens it.

Choices: write the bare document as a `.wordwarp` file, which the web editor can open after `#191`, or give the three native apps an action "Save a copy of the refused document".

Costs: the first way changes the kept format and code in three hosts; the second needs an interface in three hosts, and the web editor still can't open the copy.

#### 4. What a lock means

Today: a locked layer can't be dragged, nudged, deleted or duplicated, but the inspector still changes its text, font, size, effects and position. `#212` keeps looks away from locked layers and says so.

Choices: enforce the lock in every command, or call it "Lock position" and leave the rest editable.

Costs: a strict lock needs a message and a test for every command and stops edits that work today; the other way needs only a new word.

#### 5. Starter text, and the style rack on phones (`#205`, `#208`)

Today: typing in Content adds to "WordWarp", and on a phone the style rack covers the picture after a look was applied. `#205` selects the starter text on the first click, `#208` closes the rack after a look was applied.

Choices: take both as they are, or replace the starter text only when somebody types, and leave the rack open with the picture above it.

Costs: a selection surprises somebody who wants to add to the text; a closed rack needs one more tap for the next look. The other ways need more state and more room.

#### 6. Animated export of a still document

Today: a document without motion is written as 24 identical frames (843 KB as GIF instead of 170 KB as PNG), and a test expects the 24 frames.

Choices: write one frame, switch the animated formats off for still documents, or keep it.

Costs: one frame changes the test and what other programs see; a switched-off format needs an explanation.

#### 7. Other canvas sizes

Today: width and height are plain fields. A changed size leaves the elements where they were, partly outside. There are no sizes to pick for a sticker, a banner, 16:9 or 9:16.

Choices: change only the canvas, move the artwork to the new centre, or scale it to fit.

Costs: the first can hide artwork, the other two change a composition that somebody has placed by hand.

#### 8. Stair steps on long shadows

Today: diagonal long shadows and extrusions have steps of one pixel along their edge, visible at 4x. A simple repair removed them, but changed many looks at 1x (Long Shadow Flat in 73,337 pixels), so there is no draft for it.

Choices: accept slightly different edges at 1x, or build a method that leaves 1x alone.

Costs: the first changes existing pictures a little; the second is a larger piece of work (N1).

#### 9. Settings that do nothing

Today: documents can store reflection fade and blur, diamond gradients, gradient dither, line joins, dashes, noise, range, jitter and choke of glows, texture images, matcap intensity and ramp variants. The renderer ignores or only approximates them.

Choices: build them one by one, or take them out of the format with a migration.

Costs: each one that is built changes documents that carry a value today; taking them out loses stored values.

#### 10. Broken paths and sharp corners in path warps

Today: a path that is empty or doesn't start with a move passes the check and then stops the drawing with an error. A path with sharp corners tears the text.

Choices: refuse or repair broken paths when a document is opened, and round the corners; or show a message and leave the drawing alone.

Costs: refusing can lock out an old shared link; rounding changes existing path warps once more.

#### 11. The logo in the header

Today: the logo is a picture of 2200 x 663 pixels and 131 KB, the largest file of the first visit, shown at 252 x 76. The code calls it the byte-identical official version.

Choices: export a vector or a version of twice the shown size from the original, or keep it.

Costs: about 15 KB instead of 131, but only the owner has the original.

### Drafts of this review

These drafts came into `main` together, through the branch
`review/all-drafts-2026-12`. The text below describes them as they were during
the review.

Each draft starts from `main` and works alone. The last column only makes the merge easier.

| PR | What somebody using the app notices | Best merged after |
|---|---|---|
| `#182` | A damaged save or cut-off share link shows a plain error; Start a new document persists before leaving recovery, reloading without an edit stays in the editor, and a damaged local fallback no longer blocks saves. | |
| `#183` | Canvas drags stay smooth on small artboards and large documents; the release position is kept across resizes and lost pointer capture, and the preview renders at displayed size times capped DPR. | |
| `#184` | Auto-fit exports with a to-edge long shadow fit the canvas plus artwork that sticks out instead of huge transparent margins; 4x still explains that the shadow needs more tile overlap. | |
| `#185` | Ramp paints span the projection on the gradient axis like linear gradients, which changes some ramp looks. | |
| `#187` | Overhanging glyphs, swashes, italics and multi-line ink stay inside selection, effect reach and auto-fit export while warps, paints and pivots keep the legacy box. | |
| `#188` | A failed PNG worker export reports its error instead of rerunning on the main thread; a worker script that fails to load still falls back before work starts. | |
| `#189` | Bevel highlights and shadows use their own blend modes, so coloured and very dark bevels look slightly different. | |
| `#190` | Style cards show the document's own word instead of Ww, updated with debounce and using the selected or first text layer. | |
| `#191` | A Projects dialog renames, creates, duplicates, switches and deletes saved projects and saves or opens validated .wordwarp files with the shared native format. | |
| `#192` | Header actions, phone Undo, Redo and Delete and the export controls stay reachable at narrow widths and in short landscape. | |
| `#193` | Animated exports run in a worker with rendering and encoding progress, a status card and Cancel; PNG shows an indeterminate status without cancel. | |
| `#194` | Wheel, trackpad and two-finger touch zoom and pan the canvas around the pointer or fingers, and a second finger cancels a one-finger drag. | |
| `#195` | Strokes, glows and bevels from elements at or past the canvas edge appear on the canvas; clipped documents change slightly. | |
| `#196` | Failed autosaves retry with backoff, storage full and another-tab conflict get their own messages, and a later save clears the error toast. | |
| `#197` | Dragging a layer body snaps its edges or centre to the canvas and other layers with yellow guides; Alt bypasses and handles do not snap. | |
| `#198` | Fifteen weak styles become readable on transparent, white and dark grounds, and Turbine and Galaxy Spiral start moving. | |
| `#199` | Translucent warped fills keep one uniform alpha instead of a hatch of double-composited mesh edges, and folded warps add. | `#187` |
| `#200` | The canvas gets working room beside the rack, tall and wide canvases fit the viewport, and narrow widths stop scrolling sideways. | |
| `#202` | Skip links reach the editor and canvas, the canvas takes focus and arrow nudge, Enter edits, Escape returns, live regions announce actions and semantic groups and 44 px coarse-pointer handles are present. | |
| `#203` | GIF frames use 5/6-bit colour palettes, look closer to PNG and do not mark opaque frames transparent; files are about 20-25% larger. | |
| `#204` | The canvas size label no longer collides with Add Stamp, fake rulers are gone, the duplicate 100% reset is called Reset and zoom buttons reach 44 px. | |
| `#205` | The first click or tap in Content selects untouched starter WordWarp so typing replaces it; restored, shared and opened documents edit normally. | `#196`, `#182`, `#191` |
| `#206` | The style rack gains favourites with a heart, a curated Surprise me with undo, English occasion aliases and safe search and ramp lookup. | `#212` |
| `#207` | Blur, shadow, extrude, contour and warp passes are much faster with pixel-identical output. | `#187`, `#199` |
| `#208` | On phones and tablets presets and inspector replace one another, applying a style closes the rack to show the artwork and the tablet grid stays aligned. | |
| `#209` | Orb and bean labels use dark ink at 4.5:1 or better, small labels grow, category filters and selected layers carry state and toolbars have group roles. | |
| `#210` | Exports use the artwork name including non-ASCII letters, Copy PNG copies at the chosen scale when available and opaque PNG toasts say so. | |
| `#211` | Animated documents get a time scrubber and Export frame; scrubbed gestures edit the document transform without baking the pose into it. | `#212` |
| `#212` | Presets always land on the topmost visible unlocked layer or a new placed text layer, locked targets get a message and empty states offer actions. | |
| `#214` | 2x and 4x exports of 55 looks get the preview's grain, scanline, glitch, aberration and halftone scale while 1x stays unchanged. | |
| `#215` | Applying the same style twice and Duplicating a layer keep the same procedural grain, with old documents unchanged. | |
| `#216` | Native canvas Ctrl+wheel and pinch zoom keep the point under the pointer or fingers fixed while host zoom stays centred. | |
| `#217` | Undo and Redo keep a sensible layer selected in web and native, and a duplicated or reordered styled layer keeps its style in native. | `#212` |
| `#218` | Perspective corners, path nodes and mesh points can be dragged as yellow handles after Edit warp mode, with one drag as one undo step. | |
| `#219` | Path warps use the real box proportions, so the default path reads as a word and existing path-warp documents change look. | |
| `#220` | Seven new styles appear in the web rack and native catalogues: Champagne Hologram, Velvet Rope, Dial-Up Portal, Maximum Presentation, CD-ROM Deluxe, Mall Fountain and Printer Jam. | |
| `#221` | iPhone home screens and launchers without SVG get PNG icons, the manifest keeps its SVG icons and precache and native bundles grow by about 61 KB. | |
| `#222` | A missing bundled font shows a warning on the artboard and blocks PNG, APNG and GIF export instead of writing fallback glyphs; choosing a system font clears it. | `#212` |
| `#223` | Specular sweep and scanline roll start from a saved matcap rotation or scanline offset and return to it at loop end. | |
| `#224` | README, bridge protocol, CI and plan documents stop claiming features the code does not ship. | |
| `#225` | Native editors refuse documents beyond layer, effect, track, path and JSON limits and keep a refused recovery copy aside with the file named in the message. | |
| `#226` | A very long line appears in preview and export instead of an empty picture, and wide text gets smooth edges; ordinary documents keep their pixels. | `#187` |

`#186` is closed: `#184` repairs the same crop and also keeps artwork that sticks out of the canvas.
`#213` is closed: `#182` does the same and also covers damaged records and share links.

### How the drafts fit together

All drafts were merged into one tree. With the choices below, types, lint, unit tests and the browser tests pass there (Chromium at desktop and phone size, the native pages in Chromium and WebKit). A sensible order:

1. Storage and documents: `#196`, `#182`, `#191`, `#205`.
2. Render and composition: `#187`, `#199`, `#207`, `#219`, `#195`, `#184`, `#185`, `#189`, `#214`, `#215`, `#198`, `#223`, `#220`, `#222`, `#226`.
3. Interface and canvas: `#202`, `#209`, `#212`, `#190`, `#206`, `#204`, `#200`, `#192`, `#208`, `#210`, `#194`, `#211`, `#183`, `#197`, `#218`.
4. Export and native: `#188`, `#193`, `#203`, `#217`, `#216`, `#221`, `#225`, `#224`.

Where pairs conflict or share lines, keep these parts:

- `#191` with `#182`: both new functions in `App.tsx` stay and both sets of storage tests stay.
- `#192` with `#191`: the Projects button stays in the action row and Share moves to the first row; check 390 px.
- `#192` with `#209`: keep the `.inspector-hint` 13 px rule plus the two `.canvas-licenses` rules.
- `#204` with `#209`: `.orb` keeps the light text shadow of `#209` and `white-space: nowrap` of `#204`.
- `#193` with `#192`: the export button keeps the markup of `#192` and the states of `#193`; `aria-label` only while nothing is exported, otherwise a screen reader never hears progress.
- `#197` with `#183`: snapping belongs in `applyDrag`; the pending move also carries `altKey`.
- `#202` with `#183`: the canvas has no width and height attributes any more because the renderer sets them.
- `#202` with `#209`: use one attribute for the selected layer, `aria-current`.
- `#202` with `#193`: the two spoken status lines stand in front of the toast region of `#193`.
- `#194` with `#204`: no rulers; the reset button is called Reset and calls `setZoomPan(1, ...)`.
- `#194` with `#183` and `#197`: when a second finger starts a pinch, clear the waiting drag frame and the guides as well; none of the three has that alone. `cancelActiveDrag` also has to cancel the waiting frame, clear `pendingMoveRef` and clear the guides.
- `#183` with `#197`: the test "commits the queued move when pointer capture is lost" needs `altKey: true` in its pointer event, otherwise the move snaps to a guide 12 units off.
- `#194` with `#204`: the tests of `#194` look for a button called "100%"; after `#204` it is called Reset.
- `#212` with `#202`: the eye of a layer is called "WordWarp visible" with `aria-pressed` after `#202`, not "Hide WordWarp".
- `#211` with `#192`: the landscape rule for `.canvas-panel` needs `auto` as its third row (`48px minmax(0, 1fr) auto`), otherwise the time line is cut.
- `#211` with `#193`, `#194` and `#204`: the time line strip stands above the zoom strip, and Play also sets the time to 0.
- `#212` with `#202`: the empty canvas gets its button; keyboard help for screen readers stays behind it and the error keeps `role="alert"`.
- `#187`, `#199`, `#207`: merge them in this order.
- `#226` with `#187`: cut the window from the surface that includes the overhang. `rasterWindow` gets `sourceBounds`, `pixelScaleX` and `pixelScaleY`; when it cuts, paint one surface shifted by the window's offset, draw it with `drawImage` at the window's place and leave out the second surface for the old box. With the margin of `#195` in `renderBounds`, 2 px more on each side are enough.
- `#219` with `#187` and `#207`: the shared grid of `#187` stays; pass `bounds.width, bounds.height` into both `mapWarpPoint` calls, the grid and `getWarpedInkBounds`, in `src/render/fallback2d/warp.ts`.
- `#210` with `#193`: keep the version of `src/export/animation.ts` from `#193`.
- `#206` with `#190` and `#212`: keep both imports and refs; take `applyPreset` of `#212` plus `lastPresetIdRef.current = preset.id`; `surpriseMe` has no failure message of its own; `PresetPreview` gets `previewText`; keep one `.preset-empty` block with "Show all styles" for favourites or "Clear filters".
- `#206` with `#212` tests: the empty search says "No styles match these filters."; Surprise me with nothing selected styles the topmost layer in one undo step instead of asking for a selection.
- `#206` with everything: the heart is called "Favourite: NAME", so tests take a style by `.preset-card` and its text, not by role button name.
- `#217` with `#192` and `#194`: `selectElement` in the store calls `selection.select(...)`; the rest of the store comes from the other two and both sets of tests stay.
- `#217` with `#212` test: a new text layer is called "New warp", not "Text N".
- `#200` with `#194` and `#204`: `.canvas-viewport` gets `ref={viewportRef}` and the style `--artboard-aspect`; the rulers stay removed.
- `#215` with `#217`: call `duplicateElement(source)` and carry styles by position through `presetIds.get(source.effects[index]!.id)`. `#215` with `#191`: the import of `createId` has to stay in `App.tsx`.
- `#222` with `#212` and `#194`: `.render-error, .font-warning` share their rule; `.font-warning` stands before `.empty-canvas` and the font warning line stands above the error line. In `src/native/style.css`, `.font-warning` can join the shared `.render-error, .empty-canvas-label` selector.
- `#202` with `#190`: both blocks in `App.tsx` stay, announcements beside the preview text.
- `#218` with `#194`, `#197` and `#202`: the second finger has to end a warp drag too, so `cancelActiveDrag` also clears `warpDragRef`; parts list and canvas both call `selectElementFromUi`; `aria-current` of `#202` stays; `effectFaceBounds` of the render drafts stays and the frame gets `warpSpace`.
- `#218` with `#204` test: "100%" is called Reset.
- `#210` with `#191` and `#192` at 320 px: with Projects and Copy both header rows are full, Redo and Projects overlap by 20 px and Copy sticks out. Add this rule after the block for 360 px, measured at 320, 340, 341 and 360 px: `@media (max-width: 340px) { .brand-logo { height: 26px; } .topbar-actions { gap: 2px; } .topbar-actions .orb-sm { padding: 0 6px; } .topbar-actions .export-format { width: 44px; } }`
- `#221`, `#223` and `#224` go in without conflicts.
- Storage drafts: `#196`, `#182`, `#191`, `#205`. `startFreshDocument` and `activateDocument` should start the automatic save of `#196` through one helper.
- `#205` with `#217`, `#191` and `#194`: `startWithDefaultDocument` in the store also calls `selection.select(firstElementId)`; `startFreshDocument`, New project and deleting the open project use it; an opened, duplicated or shared project calls `clearStarterText()` instead.
- `#225` with `#221` and `#215`: `MAX_DOCUMENT_BYTES` in `src/share/url.ts` gets its `export`, the messages for damaged links stay, and `src/native/main.ts` imports only `MAX_DOCUMENT_BYTES` because `createId` is no longer used there; both native tests stay.
- `#202` with `#194` and `#212` in `DocumentCanvas.tsx`: both lists of properties stay, and the keyboard help stands behind the empty state.
- `#208` with `#217`: both tests in `tests/editor.spec.ts` stay.

Older owner drafts outside the table, named where they touch the same code:

- `#172` text size autosave with `#182` and `#196`.
- `#173` mesh vertex bounds with `#184` and `#187`.
- `#174` wave saved phase with `#223`.
- `#175` Mac checks on request with the release workflow for the missing release.
- `#176` undo merge boundaries with `#217`.
- `#177` Linux snapshot readiness with the native bridge tests of `#216` and `#225`.
- `#178` small APNG with `#193` and `#203`.
- `#179` path start tangent with `#219`.
- `#180` final gradient edges with `#185`.
- `#181` independent fill coverage with the C-01 work and `#198`.

### New findings

#### Rendering and effects

**N1. Stair-stepped diagonal silhouettes on long shadows and extrusions (size L).** Where: `src/render/effects/cpu-effects.ts`, `renderBackEffect` and its offset union loop. What happens: at 4x export, Long Shadow Flat, Deep Extrude, Isometric Block, Miami Vice and WordArt Classic show one-device-pixel stair steps along the swept diagonal silhouette. Seen: 4x exports on white; a bilinear subpixel union removed the steps but changed 1x results on many looks, for example Long Shadow Flat by 73,337 pixels above 8/255 with a maximum of 191, so it was left unshipped. Proposal: find a 1x-preserving edge-only antialias method or obtain an owner decision for changed 1x edges, and extend the direct union loop.

**N2. To-edge long shadows inflate preview faces by the full canvas diagonal (size M).** Where: `src/render/fallback2d/renderer.ts`, `effectStackReach` returns `Math.hypot(viewport.width, viewport.height)` for a to-edge shadow. What happens: preview allocates and processes a face around 3,700 px across for a shadow that only paints to the canvas edge; `#184` fixes export bounds only. Seen: export review measured the face size for a to-edge shadow. Proposal: use a directional paint and read reach for the face while keeping the export bounds rule, and measure preview cost.

**N3. Effect edge cases remain approximate (size M).** Where: `src/render/effects/cpu-effects.ts`, `renderEffectStack`, `renderFaceEffect`, `renderTexture` and `renderBackEffect`. What happens: a zero-width stroke paints an antialiased hairline; `outerGlow.size = 0` is floored to 1 px; finite long shadow and extrusion steps are capped at 512, under-sampling very long thin shadows; unclipped procedural textures use a rectangle sized by the current element render bounds, which grows with other effect reach. Seen: code reading and effect renders. Proposal: define zero and no-op semantics with pixel tests, scale steps to depth or diagonal with a warning at the cap, and size procedural textures from the element box.

#### Text and warp

**N4. Malformed and collapsing warp mappings pass validation (size M).** Where: `src/model/schema.ts`, `pathDataSchema` and `warpSchema`; `src/warp/path.ts`, `mapPathPoint`; `src/geometry/path.ts`, `flattenPath`; `src/native/inspector.ts`, `applyInspectorAction`. What happens: an empty path or a first command that is not M validates, then `flattenPath` throws `Path command L requires an initial move command` in preview or export; `flattenPath` also throws after Z without a new M; `addPathNode` on an empty path pushes an L first; four identical perspective corners validate and map the word to one point. Seen: code reading and path tests. Proposal: refine the schema for a first M and non-degenerate corners with a migration or recovery decision for old malformed shares, let `flattenPath` continue from the closed subpath start, emit M from `addPathNode` on an empty path, and add unit tests.

**N5. Warp extremes fold or collapse text (size M).** Where: `src/warp/presets.ts`, `mapPresetPoint`, `presetTarget`, `ribbon`, and `src/warp/index.ts`, `mapWarpPoint`. What happens: `textDeflate` at bend 2 and shape 1.235 collapses to a zero-height line because ribbon clamps height before the bend mix, and other deflate or inflate presets fold past 1 even though the schema and `#31` admit those values. Seen: code reading and rendered presets. Proposal: show a visible diagnostic or constrain only new selections, without silently reinterpreting saved values.

**N6. Path warps with sharp corners tear (size M).** Where: `src/warp/path.ts`, `mapPathPoint`. What happens: one normal per flattened segment makes tight zigzags and loops fold or smear at corners. Seen: rendered zigzag and loop samples. Proposal: smooth the normals or add miter limits with a plan decision because it changes existing path warps, and add corner fixtures.

**N7. Very long text: warps, resolution and coarse edges (size M).** Where: `src/render/fallback2d/renderer.ts`, `sourceRasterScale` and `drawTextElement`; `src/render/fallback2d/raster-window.ts` after `#226`. What happens: the source surface covers the whole text. A line of 1,300 characters asks for 100,984 px, more than any browser allows, and came out empty. Draft `#226`: cuts the surface of an unwarped text to the visible part as soon as one side exceeds 16,384 px or the area 67 million px. Left: a warped text still gets its whole surface; the resolution is still limited by the area of the whole text, so an enlarged long line can be drawn at 1x although little of it is visible; and Chromium smooths letters less on surfaces wider than about 8,000 px. Seen: letters of 320 px have 256 shades at their edges on a surface of 2,400 px, 192 at 11,309 px and 106 at 41,464 px, and a slanted surface wider than 16,384 px is drawn without smoothing. Proposal: take the resolution from the window instead of the whole text, find the part of a warped source that is visible from its grid, and decide whether the window should start at 8,000 px, which changes the pixels of such documents.

**N8. The web UI discards render diagnostics (size S).** Where: `src/render/fallback2d/renderer.ts`, `drawTextElement` and `renderDocument2d`; `src/render/preview.ts`, `PreviewRenderer.render`; `src/ui/DocumentCanvas.tsx`. What happens: diagnostics for `keepUpright`, unsupported OpenType features and variable axes are produced and returned, then ignored by the web editor, so the UI never warns that the saved flag has no effect. Seen: code reading. Proposal: show diagnostics near the canvas or inspector, or remove the unused control from the model with a documented decision.

**N9. The font picker loads every bundled face when opened (size S).** Where: `src/ui/FontPicker.tsx`, the open-menu effect calling `ensureFontLoaded` for every bundled family. What happens: opening the picker fetches about 250 KB of woff2, and options can show fallback metrics until `document.fonts` resolves. Seen: code reading and a measurement of the requests. Proposal: preload small subsets or show a loading state for the selected family rather than a flash of fallback.

**N10. Weight control offers weights absent from single-weight faces (size S).** Where: `src/app/App.tsx`, the Weight select, and `src/text/fonts.ts`, `FONT_CATALOG`. What happens: bundled display faces ship weight 400, but the select offers Regular, Semibold, Bold and Black, so choosing 700 changes the serialized value without an honest face; changing family also resets italic. Seen: code reading. Proposal: derive available weights from the catalogue or mark synthesized or fallback weights clearly.

**N11. Mesh inspector is a long list of every point row (size M).** Where: `src/native/inspector.ts`, `warpSection`. What happens: a 16 x 16 mesh produces up to 17 row sections and 289 point fields, about 578 fields, which makes editing a mesh a long scroll even after canvas handles exist. Seen: code reading and inspector field count. Proposal: replace the list with a compact grid editor or a selected-point panel beside the canvas handles.

#### Canvas and editing

**N12. Escape does not cancel an in-flight drag (size S).** Where: `src/app/useKeyboardShortcuts.ts`, `onKeyDown`, and `src/ui/DocumentCanvas.tsx`, `beginDrag` and `endDrag`. What happens: pressing Escape during a drag deselects the layer while the drag keeps running and later commits its transaction, and `cancelTransaction` already exists in the document store. Seen: code reading and pointer tests. Proposal: cancel the active drag with `cancelTransaction`, restore the starting transform, keep selection and test cancellation; coordinate with the `onTransformCancel` hook of `#194`.

**N13. Canvas cursors do not describe locks or move versus pan (size S).** Where: `src/styles.css`, `.render-artboard canvas`, and `src/ui/DocumentCanvas.tsx`, `handleCursor` and `beginDrag`. What happens: the canvas always shows grab or grabbing, including over locked layers and when interaction is disabled, and handle cursors do not distinguish body move from pan. Seen: code reading and styles inspection. Proposal: choose cursor from locked state, active tool and drag mode, with a default or not-allowed cue on locked layers.

**N14. Lock semantics are not enforced across commands (size M).** Where: `src/app/App.tsx`, `applyInspectorValue` calls, `updateDocument` handlers, `removeSelected`, `duplicateSelected`, `applyPreset`; `src/native/inspector.ts`, `applyInspectorValue`. What happens: dragging and nudging refuse locked layers and Delete or Duplicate silently return, but font, size, effect, transform slider and background edits still change a locked layer; `#212` adds a locked target check only to preset application. Seen: code reading and use in the browser. Proposal: define one lock policy for every command, disable or reject with a message, and test inspector, preset, delete, duplicate and drag paths.

**N15. Editing text overwrites a custom layer name (size S).** Where: `src/app/App.tsx`, `updateText`. What happens: every content edit assigns `element.name = text.trim().slice(0, 24) || 'Text'`, erasing a name set in Layer properties. Seen: code reading and use in the browser. Proposal: update only default or automatic names, or track a custom-name flag, and add a regression test.

#### Documents and storage

**N16. Conflict recovery offers only a toast (size M).** Where: `src/persistence/autosave.ts`, `startAutosave`; `src/persistence/database.ts`, `saveDocument` and `saveLocalFallback`; `src/app/App.tsx`, autosave error callback. What happens: a same-document revision conflict shows a message to reload and leaves the stale tab's changes unsaved with no in-place Save a copy or Reload latest action; `#196` improves the wording and retry but no banner. Seen: code reading and a test with two tabs. Proposal: add a conflict banner with Save a copy and Reload latest, keep the local change safe, and test both actions.

**N17. Share-link size errors give no file fallback guidance (size S).** Where: `src/share/url.ts`, `encodeShareFragment`, and `src/app/App.tsx`, `handleShare`. What happens: a document over 1 MB serialized or an 8,000-character fragment throws a size message in a toast and does not point to saving a file, even though `#191` provides Save file. Seen: code reading. Proposal: when a share link is too long, offer Save file or a Projects action after `#191`.

**N18. Storage degradation has no visible read-only or file-only state (size M).** Where: `src/persistence/database.ts`, `loadActiveDocument`, `saveDocument` and `saveLocalFallback`; `src/app/App.tsx`, autosave error callback. What happens: when both IndexedDB and localStorage fail, the editor opens a default document and only warns after a failed save; the localStorage fallback holds one document, and a project list can look empty while editing that copy. Seen: code reading. Proposal: show a read-only or file-only status and explain the single-copy fallback in the Projects UI.

#### Export

**N19. Animation export holds every RGBA frame until encoding ends (size M).** Where: `src/export/animation.ts`, `exportAnimation`; `src/export/animation-budget.ts`, `MAX_RAW_FRAME_BYTES`. What happens: all rendered RGBA frames stay in memory until the encode worker finishes, the budget is 256 MB and the workers add their own buffers, encoding reports no accurate percentage, and 30 s mobile loops are untested. Seen: code reading and export measurements. Proposal: stream GIF frame encoding or lower the mobile budget, expose a real encoding stage or percentage where the codec allows, and test long loops on devices.

**N20. To-edge long shadows at 4x still cannot export (size M).** Where: `src/export/render-png.ts`, `renderRgbaOnSurface`; `src/render/fallback2d/renderer.ts`, `effectStackReach`. What happens: a to-edge shadow needs more than the 1,024 px tile overlap at 4x, so export rejects the picture even after `#184` improves the wording and bounds. Seen: export bounds tests and measurements. Proposal: render the edge shadow without per-tile full diagonal halo or raise the tiling limit with a bounded memory check.

#### Styles and motion

**N21. Gloss sweep jumps at the loop seam and long loop LCMs grow (size M).** Where: `src/animation/evaluate.ts`, `applyTrack` for `glossSweep`, and `documentAnimationDuration`. What happens: `glossSweep` sweeps reflection offset from -20 to +20 with `phase * 2 - 1`, jumping 40 px at the loop seam; track durations combine by LCM, so 9 s and 5 s tracks make a 45 s loop with no warning. Seen: code reading. Proposal: use a wrapped or sine offset contract and add phase 0 and phase 1 pixel tests for every track, plus a warning or cap for impractically long loops.

#### Interface and accessibility

**N22. Inspector order and controls are still awkward (size M).** Where: `src/app/App.tsx`, `renderTransformSection`, the Object tab and `object-details` card; `src/ui/InspectorControls.tsx`, `InspectorNumberInput`. What happens: the Object tab puts a large dashed Transform help box before the first control and repeats layer name, visibility, lock, opacity and blend in a second Layer properties card; sliders lack exact numeric entry beside them and double-click reset, and effect reorder has only up and down buttons. Seen: code reading and use in the browser. Proposal: use one compact Transform hint, merge duplicate layer fields, add numeric entry and reset affordances, and support drag or keyboard reordering while keeping labels used by existing tests.

**N23. Font picker lacks search, recents and a current-text preview (size S).** Where: `src/ui/FontPicker.tsx`, the listbox render and styles in `src/styles.css`, `.font-picker-option`. What happens: there is no search box, recent list or preview of the layer's own text, and options render at one 21 px size so long family names truncate. Seen: code reading and use in the browser. Proposal: add search, recents and a preview using the layer text while keeping listbox keyboard behaviour.

**N24. Stamp menu lacks search and recent stamps (size S).** Where: `src/app/App.tsx`, `addStamp` and the stamp menu; `src/model/types.ts`, `STAMP_GROUPS` and `STAMP_IDS_BY_GROUP`. What happens: 65 stamps sit in 7 sticky groups with small labels, with no search or recent list. Seen: count in the code and use in the browser. Proposal: add a small search field, recent stamps and remember the last group scrolled.

**N25. UI wording and region names vary and the update banner cannot be dismissed (size S).** Where: `src/app/App.tsx`, section headings, toast strings, layer action labels and the update banner; `src/state/ui-store.ts`, toast timers. What happens: labels mix `STYLE RACK`, `FILM` and `GOO CONTROLS` with creator vocabulary, `BACK` and `FWD` are ambiguous, toast copy mixes fragments with outcomes, and the update banner has no dismiss action and stays until update. Seen: code reading and use in the browser. Proposal: define a short tone guide, use readable region names with playful copy in moments, clarify layer order labels and add a dismiss action.

**N26. The preset placeholder text is not hidden from assistive technology (size S).** Where: `src/ui/PresetPreview.tsx`, the fallback `<span>Ww</span>`. What happens: while a thumbnail has not rendered, a screen reader includes the placeholder letters in the card name. Seen: code reading. Proposal: mark the placeholder `aria-hidden`.

**N27. Unused modal state remains in the UI store (size S).** Where: `src/state/ui-store.ts`, `activeModal` and `setModal`. What happens: these fields are never read or called anywhere, adding dead state to the store. Seen: search across `src`. Proposal: remove them or wire them to the real dialogs.

**N28. Header brand button only shows an unrelated toast (size S).** Where: `src/app/App.tsx`, the header `.brand` button. What happens: the logo is a button whose only action pushes a playful toast, while it could open Projects or be a non-interactive mark. Seen: code reading and use in the browser. Proposal: make it open Projects after `#191` or render it as a non-interactive logo.

**N29. Screen-reader announcements miss transforms, autosave and live resize values (size S).** Where: `src/app/App.tsx`, live region and autosave callback; `src/ui/DocumentCanvas.tsx`, transform commit; `src/native/inspector.ts`, numeric fields. What happens: selection, nudge, delete, duplicate, undo, redo and export completion are announced, but drag, scale and rotate commits, autosave state and live resize values are not. Seen: code reading. Proposal: announce committed transforms, autosave state and debounced live values in polite regions, without flooding during a drag.

**N30. Contrast and target size audit still leaves small controls (size M).** Where: `src/styles.css`, muted mint text rules around 68-75% opacity, `.orb-xs`, layer visibility and action strips, toolbar and ribbon controls, and focus rules. What happens: several small secondary labels sit below comfortable contrast or 12 px, and some `orb-xs`, layer and topbar or ribbon controls are below 44 px on coarse pointers even after drafts cover header and zoom targets; focus rings on new controls need a check. Seen: contrast and target measurements. Proposal: finish a contrast and 44 px coarse-pointer audit with computed checks and focus-ring screenshots.

#### Native editors

**N31. Native hosts cannot cancel an export or see its output size first (size M).** Where: `src/native/main.ts`, `exportArtwork`; `src/native/protocol.ts`, native command schema; host export UI in `native/macos/Sources/StudioModel.swift`, `native/linux/wordwarp.py`, `native/android/app/src/main/java/ch/lkmc/wordwarp/android/EngineSession.kt`. What happens: no host can cancel an export; macOS gives up after 180 s and Android after 120 s while retries answer that an export is already running, and `rendered` reports the document canvas rather than export bounds so no dialog can show output pixels. Seen: code reading. Proposal: add a cancel export command with an `AbortController` per export using `#193`'s signal, and a measure export command using `getExportBounds` with host Cancel and size display.

**N32. Native style discovery is colour bands, and text controls are buried (size M).** Where: `native/macos/Sources/WordWarpApp.swift`, `PresetRow`; `native/macos/Sources/EditorViews.swift`, `contextualInspector`; `native/linux/wordwarp.py`, `show_styles` and `section_widget`; Android style and inspector screens under `native/android/app/src/main/java/ch/lkmc/wordwarp/android/`. What happens: macOS and Android show style colour bands, Ubuntu shows a list of names, macOS puts the Content field sixth below layer properties, and Ubuntu collapses the Text & font child expander by default. Seen: code reading. Proposal: add a preset preview command using the shared preview renderer, open the text section first on macOS and Ubuntu, and show real previews in all hosts.

**N33. macOS host uses a private colour key and an outdated motion tooltip (size S).** Where: `native/macos/Sources/StudioModel.swift`, web view setup, and `native/macos/Sources/WordWarpApp.swift`, `PresetRow`. What happens: transparency uses private `drawsBackground` through KVC instead of public `underPageBackgroundColor` available since macOS 12, and the sparkle tooltip says animation is a still image although the app plays and scrubs animation. Seen: code reading. Proposal: use the public colour property and correct the tooltip.

**N34. macOS and Android write the whole snapshot on every state event (size S).** Where: `native/macos/Sources/StudioModel.swift`, `applyState` and `saveSnapshot`; `native/android/app/src/main/java/ch/lkmc/wordwarp/android/EngineSession.kt`, `applyState` and `persistSnapshot`. What happens: every `state` event writes the whole document; a 30-move drag produced 32 state events, 815 KB of JSON and identical documents at the first and last event, while Ubuntu debounces at 300 ms. Seen: code reading and drag measurement. Proposal: debounce persistence in both hosts as Ubuntu does, and test that a final state is saved.

**N35. Native PNG filenames differ from web filenames (size S).** Where: `src/native/main.ts`, `exportArtwork` PNG branch. What happens: the bridge keeps its own first-text ASCII slug and 60-character limit for PNG, while the web and animation path keep Unicode names, so `Café 日本` becomes `Café-日本.png` on the web and `Caf.png` in native. Seen: code reading. Proposal: use the shared export filename helper for PNG too after `#210`.

**N36. Android host version, file opening and rotation need work (size M).** Where: `native/android/app/build.gradle.kts`, `versionCode`; `native/android/app/src/main/AndroidManifest.xml`, activity declaration; `native/android/app/src/main/java/ch/lkmc/wordwarp/android/MainActivity.kt`, `launchOpenDocument`. What happens: `versionCode` is 1 for every build so no later build updates an earlier install; there is no intent filter for `.wordwarp` files so they open only from inside the app; and the activity lacks `configChanges`, so every rotation recreates the WebView and restores the snapshot. Seen: code reading. Proposal: derive a monotonic `versionCode` from the version, add a `.wordwarp` intent filter and handle the intent, and declare orientation and screen size changes.

**N37. Hosts register three MIME types for one .wordwarp file (size S).** Where: `native/linux/ch.lkmc.wordwarp.WordWarp.desktop`, `native/macos/Info.plist`, `native/android/app/src/main/java/ch/lkmc/wordwarp/android/MainActivity.kt`. What happens: Linux uses `application/x-wordwarp`, macOS `application/x-wordwarp+json` and Android `application/vnd.wordwarp+json` for the same plain JSON file. Seen: code reading. Proposal: pick one IANA-style type and keep compatibility aliases if needed.

**N38. Linux AppStream metadata lacks a provided binary and screenshots (size S).** Where: `native/linux/ch.lkmc.wordwarp.WordWarp.metainfo.xml`. What happens: the metadata has no `<provides><binary>` entry and no screenshots for software centres. Seen: code reading. Proposal: add the binary provide entry and a screenshot set.

**N39. Large native canvases can fail silently and render revisions can lag (size M).** Where: `src/model/schema.ts`, canvas width and height max 32767; `src/native/canvas.tsx`, `onRendered`; `src/ui/DocumentCanvas.tsx`, the render callback. What happens: a 32767 x 32767 canvas validates, Chromium fails the allocation without an error so the artboard is blank, and `rendered` still reports success; `onRendered` reports `prepared.revision` while the pass renders `deferredDocument`, so a reported revision can lag the picture. Seen: code reading and native measurements. Proposal: measure a device-appropriate canvas limit before bounding native documents, make allocation failure an error, and report the revision actually rendered.

**N40. Android message limits give a late or missing error (size M).** Where: `native/android/app/src/main/java/ch/lkmc/wordwarp/android/EngineSession.kt`, `parseExport`, `MAX_MESSAGE` and `MAX_EXPORT`. What happens: messages over 68 MB are dropped without a reply so the host waits for its 120 s timeout, and an image over 48 MB reports "The renderer returned an invalid image." only after the entire export has run. Seen: code reading. Proposal: send an explicit refusal before work or pass a byte budget to the bridge, and report the real size limit.

**N41. Native packages carry worker chunks they never start (size S).** Where: `src/export/animation.ts`, the worker URL; `src/native/main.ts`, `exportArtwork` with `useWorker: false`; native build configuration in `vite.native.config.ts`. What happens: each native package carries `encode.worker` today, about 74 KB, and draft `#193` adds an animation worker that native also never starts. Seen: contents of the built packages. Proposal: exclude worker chunks from the native build or load them only when the worker path is used.

#### Offline and loading

**N42. Service worker update can leave the shell inert (size S).** Where: `src/app/App.tsx`, `applyServiceWorkerUpdate`; `src/main.tsx`, `registerSW` callback. What happens: if `updateServiceWorker()` resolves without reloading, `isUpdating` stays true and the app shell stays `inert`; `#196`'s retry work does not cover this. Seen: code reading. Proposal: reset `isUpdating` after the await when the page is still alive, and test a resolved update without reload.

**N43. License page shows raw Markdown in a monospace block (size S).** Where: `src/build/licenses.ts`, `collectLicenses` license page template. What happens: the generated page shows source Markdown with headings and backticks in a monospace pre block, 16 px on a phone. Seen: code reading. Proposal: typeset the headings and links or render a short summary above each preformatted notice.

**N44. Production page has no CSP and nginx lacks security headers (size S).** Where: `nginx.conf`; `index.html`. What happens: nginx sends no `X-Content-Type-Options` or `Referrer-Policy`, and neither Pages nor Docker sends a content security policy; a meta policy would cover both, while the license page's inline style needs `style-src 'unsafe-inline'`. Seen: configuration reading. Proposal: add the headers per nginx location, add a meta policy and adjust the license page so it complies.

**N45. Update banner Save and reload stays clickable during an export (size S).** Where: `src/app/App.tsx`, update banner button and `handleExport`. What happens: Save and reload is enabled while an export runs and would reload the page and drop the export; the banner also cannot be dismissed. Seen: code reading. Proposal: disable update actions during export or ask before reloading, and add a dismiss action.

**N46. Header logo is the largest page asset (size M).** Where: `src/app/App.tsx`, brand image import; `src/assets/brand/wordwarp-logo.png`. What happens: the 2200 x 663 PNG is 130,863 bytes and in the precache, shown at 252 x 76 CSS px on desktop and 173 x 52 on a phone; it is the largest file the page loads. Seen: first-load measurement at 400 KB/s and asset inspection. Proposal: obtain a vector or 2x master from the owner for about 15 KB lossless, or decide explicitly to keep the byte-identical lockup.

#### Tests and build

**N47. Seeded history and share fuzz is not in CI (size M).** Where: `src/state/document-store.ts`, `createDocumentStore`; `src/share/url.ts`, `encodeShareFragment` and `decodeShareFragment`; `src/model/migrations/index.ts`, `loadDocument`. What happens: a throwaway run of 80 seeded edits, 400 undo and redo moves and share round-trips passed, but no compact deterministic test covers history-limit truncation, merge windows and transaction cancel or commit boundaries. Seen: a run that was not committed. Proposal: add a deterministic seeded test over those three modules and include history limit, merge window and transaction boundaries.

**N48. Browser tests can reuse another checkout's server locally (size S).** Where: `playwright.config.ts`, `webServer.reuseExistingServer`; `playwright.native.config.ts`, `webServer`. What happens: the web config reuses any server on port 4173 when not in CI, which can test another checkout's build; the native config already refuses a used port. Seen: configuration reading. Proposal: use a strict port or a unique port per checkout locally, as the native config does.

**N49. The local check script builds production twice (size S).** Where: `scripts/check.sh`; `package.json`, `check` and `build` scripts; `playwright.config.ts`, `webServer.command`. What happens: `npm run check` runs `npm run build`, then the browser test server runs `npm run build` again before preview. Seen: script and config reading. Proposal: let the browser test server reuse the built `dist` or skip the first build when browser tests follow, and keep the build deterministic.

**N50. Linux recovery tests require real GTK bindings to import (size S).** Where: `native/linux/wordwarp.py`, top-level `gi` import; `native/linux/test_recovery.py`. What happens: recovery tests need PyGObject with GTK 4 even though they open no window, because importing the module imports `gi` at the top; a small stand-in let them run outside CI. Seen: a test run without GTK. Proposal: lazy-import or split headless recovery logic from GTK, or provide a test double in CI.

**N51. Platform and layout test gaps remain (size M).** Where: `tests/editor.spec.ts`, `tests/native.spec.ts`, the browser projects in `playwright.config.ts`, and the clipboard and save dialog paths. What happens: real OS clipboard in Safari and Firefox and `showSaveFilePicker` are unverified, mobile skip-link targets have no mobile-Chromium or WebKit test, window blur and release outside the browser during a drag are not explicitly tested, the 200% zoom and 720 x 450 short landscape path is unverified, and long 30 s loops, real-device memory and the 120 s silence timeout were checked only with stubs or fake timers. Seen: reading the tests. Proposal: add targeted browser and device scenarios, with deterministic stubs only where hardware is unavailable.

**N52. No tiling seam pixel test for position-dependent effects (size S).** Where: `src/export/render-png.ts`, `renderRgbaOnSurface`; `src/export/tiling.ts`, `planTiles`. What happens: `planTiles` has unit tests, but no pixel test exports a tiled document with grain, scanlines or pixelate that depend on position across a seam. Seen: test review. Proposal: add a tiled versus untiled pixel comparison for position-dependent effects near a tile boundary.

**N53. Browser tests depend on Arial Black being installed (size S).** Where: `tests/editor.spec.ts` default document export tests and other pixel-size assertions; `src/model/defaults.ts`, `createDefaultDocument`. What happens: tests that compare exact pixel sizes of the default word depend on Arial Black being installed; a Linux CI measured 888 px instead of 1002 px for one case, and `#188` and some new tests moved to fixed canvases or bundled fonts. Seen: reading the tests, and a check on GitHub. Proposal: audit remaining default-word size assertions and use bundled fonts or fixed canvases.

**N54. Docker and nginx build hygiene has small gaps (size S).** Where: `.dockerignore`; `Dockerfile`; `nginx.conf`, `gzip_types`. What happens: `.dockerignore` lacks `artifacts`, `dist-native` and `media-sources`, so a developer machine that built native packages sends them to the build daemon; the Dockerfile builds with whatever Node 22 the digest gives instead of `.nvmrc`; `gzip_types` lists `application/javascript` but not `text/javascript`. Seen: configuration reading. Proposal: extend `.dockerignore`, pin or read the Node version in the Docker build, and add `text/javascript` after checking the pinned nginx type.

**N55. The animation encoders are part of the first download (size S).** Where: `src/app/App.tsx`, the import of `src/export/animation.ts`; `src/export/errors.ts`, its comment. What happens: pako, UPNG.js and gifenc make up 71 kB of the main file (about 25 kB compressed), although nobody needs them before the first animated export; the comment says they are kept out. Seen: contents of the built files. Proposal: load the module at its call in the web build, keep the static import for the native entry and correct the comment.

**N56. A document with very many layers opens slowly on the web (size M).** Where: `src/render/fallback2d/renderer.ts`, `renderDocument2d`; `src/model/schema.ts`. What happens: 200 text layers need about 8 s for the first picture, and nothing limits them. `#225` sets limits only in the native editors. Seen: measured with invented documents. Proposal: draw the first picture in parts with a visible progress, or cache finished layers (PERF-01).

### Ideas

**I1. Recent styles row and Back to previous look.** Keep a recent styles strip and an explicit back action beside Surprise me, which currently points only to Undo.

**I2. Preview background toggle.** Let the style rack switch its preview ground between transparent checkerboard, light and dark so glass and dark looks can be judged honestly.

**I3. Selection dimension badge.** Show width, height or angle near the selection handles while dragging, without adding permanent chrome.

**I4. Snap-to-grid and equal-gap guides.** Add optional grid snapping and spacing guides for layouts with several layers, after multi-select exists.

**I5. Zoom feedback and shortcuts.** Show a temporary zoom percentage near the pointer during wheel or pinch, add keyboard zoom shortcuts and a small pan reset or minimap.

**I6. On-canvas inline text editor.** Replace the jump to the inspector Content field with an overlay editor that supports IME and live warp preview, while keeping the current fast path as fallback.

**I7. Drawn paths and Fit path to box.** Add click-to-add or freehand path drawing with baseline snap, a Fit path to box action and a small warp preview in the inspector.

**I8. Warp source guides.** Show the source box, path and destination together while a warp handle is dragged, with Space toggling raw and warped text.

**I9. Real zoom-aware rulers.** Replace the removed hardcoded ruler row with ticks tied to document coordinates and zoom if users miss it.

**I10. Compact short-landscape film strip.** Give short landscape phones a single-row layer strip so the canvas keeps more height.

**I11. Selected style state.** Outline the last applied style in the rack once favourites and Surprise me land.

**I12. Project thumbnails.** Render a small cached preview per saved project in the Projects dialog with the shared renderer, capped at 1x or 2x.

**I13. Project search and pinning.** Add a filter and pin or favourite action to the project list once it has many rows.

**I14. Export padding report.** Offer an optional export padding override and show it beside the auto-fit result so ink bounds can be inspected.

**I15. Background transparency and gradient swatches.** Add a transparency slider and gradient swatch to the background controls instead of burying them in Background paint.

**I16. Tight text bounds option.** If tight alignment is wanted, make it an optional document or export setting so old documents keep advance-width alignment.

### Measured

Taken on `main` as of 29 December 2026 and on the branches of the drafts, on a busy computer. The times show proportions, not limits for a test.

- Canvas drag with `#183`, 120 steps at 1440 x 900: p95 50.1 ms to 16.7 ms, 123 of 311 frames over 33 ms to 0 frames over 17 ms, 50 to 70 ms long tasks to none.
- Canvas preview and layout with `#200`: at 1051 x 800 canvas width 387 px and 41 px sideways overflow before, 459 px and 0 overflow after, artboard 371 px; at 1440 x 900 the artboard grew from about 340 x 179 CSS px; 200 x 3000 and 3000 x 200 documents fit after the content-height cap.
- Ink bounds with `#187`, 378 fill-only documents at 1x: 5,517,387 old visible pixels, 3,876,012 solid with 6 changed above 2/255 (max 14), 19,795 antialiased boundary pixels changed, 26,159 new pixels and 3 old visible pixels lost. Cost: default 1x 43.5 to 44.0 ms and 1.45 to 2.03 MB; default 4x 1619.5 to 1619.1 ms and 23.13 to 32.29 MB; long text 4x 1447.6 to 1477.1 ms and 17.85 to 23.21 MB. Default selection box grew from 842.89 to 848.23 units.
- Translucent warp seams with `#199`: origin 7,815 of 38,290 visible pixels (20.4%) above expected plus 6, max alpha 235; branch 0 of 38,355, max alpha 89; largest alpha 89 in software Chromium and 90 in WebKit, opaque holes 0.
- Warp handles with `#218`: a 16 x 16 mesh has 289 handles and 1,156 SVG nodes; opening Edit warp took 37 ms at 1440 x 900 and 41 ms at 390 x 844; all 289 handles were elementFromPoint reachable; 40 drag moves over 4.06 s gave 121 frames, average 33.5 ms (about 29.8 fps), p95 66.7 ms and 41 frames over 33 ms.
- Path warps with `#219`: default path on 700 x 130 spread letters 586.7 px sideways before and kept separation at 130 px within 3 degrees of the normal after; a square 1 x 1 box keeps legacy values.
- Readability with `#198`: 11 of 15 repaired presets failed at least one ground before (Neon Grid 0.00 transparent, 0.00 white, 0.00 dark; after 0.76, 0.33, 0.39; Laser Beam 0.00/0.00/0.00 to 0.75/0.31/0.52). Thresholds were transparent 0.50 and white/dark 0.10 at 3:1 contrast, tested over transparency, white and dark grounds.
- Scale parity with `#214`: 125 looks at 1x, 2x and 4x; 70 unaffected looks identical; 55 affected looks improved mean absolute difference 4.79 to 3.52 at 2x and 5.05 to 3.77 at 4x; 1x hashes identical 125 of 125.
- Bevel blend with `#189`: 127 fixed documents, 67 changed, 13 with pixels above 8/255, largest channel change 255; black face changed 771 pixels with max 5/255 blue, dark face changed 769 pixels with max 5/255 blue.
- Ramp axis with `#185`: 11 of 127 fixed documents changed, 10 above 8/255, Lava Flow at or below 8/255.
- Clipped effect margin with `#195`: 0 of 127 fixed documents changed; clipped edge document changed 147 pixels, 69 above 8/255; tile seam comparison 10 pixels to 7 pixels above 8/255 with no interior seam line; inner bevel test pixel 183 instead of 128.
- CPU effect pass with `#207`, headless Chromium medians: default preview 1x 34.0 to 21.8 ms, preview 2x 209.0 to 94.1 ms, export 2x 195.6 to 101.8 ms; Deep Extrude export 2x 617.4 to 142.2 ms; Long Shadow Flat 1286.4 to 157.5 ms; 4x CPU throttle default preview 1x 142.9 to 84.2 ms and Long Shadow Flat 5490.5 to 816.5 ms; 128 documents pixel-identical at 1x and 2x. Profile hotspots before: blurAlpha 37 to 47%, blurFloat 10 to 17%, EDT 9 to 16%, offsetAlpha 36 to 63%.
- Stair-step trial not shipped: bilinear union on 125 looks changed Long Shadow Flat by 73,337 pixels above 8/255 (max 191), Meltorama II 3,528, Topographic Taffy 3,251, Isometric Block 3,055, Comet 3,006, Cross-Polar Crystal 2,702, Miami Vice 1,882 and smaller changes in other looks.
- Export timings and memory, headless Chromium 1440 x 900, default document, RSS from 718 MB baseline: PNG 1x 1002 x 340, 170 KB, 0.14 s; PNG 2x 2004 x 680, 496 KB, 0.40 to 0.44 s, +56 MB; PNG 4x 4008 x 1360, 1.47 MB, 2.1 to 4.9 s, +180 MB; tiled PNG 4x with Violet 4800 x 2520, 1.55 MB, 2.5 s, +175 MB; static GIF 1x 843 KB, 1.5 s; Gold GIF 1x 468 KB, 1.06 s, +171 MB; Turbine APNG 48 frames 120 KB, 3.48 s; Turbine GIF 48 frames 1.25 MB, 3.85 s. Exported PNGs had zero non-zero RGB under alpha 0; GIF and APNG delays summed to loop duration; Glitter Text 2 s GIF last-to-first frame difference 0.04 within adjacent 0.02 to 0.06.
- Static and dead animation findings: static GIF exports 24 duplicate frames; all 48 decoded frames of 4 s Turbine APNG and GIF were pixel-identical.
- Animated export worker with `#193`: default GIF at 2x, 24 frames, total 7.5 to 7.0 s, main-thread long tasks over 50 ms 24 to 0, longest 292 ms to 0 ms; 120 s timeout restarts on progress; cancel after the first frame completed in under a second.
- GIF palette with `#203`: Molten Gold 1x versus PNG mean max-channel error 7.74 to 3.70, worst 23 to 12, pixels off above 8 levels 36.1% to 7.8%; file 467,745 to 581,937 bytes; transparent and opaque counts unchanged at 264,943 and 75,737.
- Style and contrast measurements: `#209` dark ink contrast across gradient stops reached at least 4.5:1, for example purple 1.69/3.48/6.09 before to 9.95/4.84/4.63 after, yellow 1.13/1.44/2.16 to 11.25/8.81/5.89. `#204` measured Add Stamp ending at 217.7 px and status label starting at 194.9 px before, zoom buttons 26 x 48, 27 x 48 and 35 x 48 px before to at least 44 x 44. `#208` at 1024 x 768 placed 69.3% of the artboard to the right of a 360 px rack, up from 34.2%, and at 800 x 1100 56.7%.
- First load at 400 KB/s with 150 ms latency, gzipped text: first artwork 1,122 ms and 244 KB, fonts ready 1,149 ms, service worker precache finished 9,266 ms; header logo 2200 x 663, 130,863 bytes; main chunk 642 kB raw and 208 kB gzipped; pako, UPNG.js and gifenc occupy 71 kB raw of the main chunk; zod 93 kB raw. Logo alternatives at 504 px wide: truecolour 97,780 bytes, 256-colour 26,016, WebP q80 34,550, WebP q90 40,080, WebP q95 44,324, WebP lossless 95,844. A vector or 2x master from source was expected around 15 KB lossless.
- Icons with `#221`: three PNGs at 8,282, 11,014 and 41,859 bytes, 61 KB total; precache 1,835 to 1,894 KiB (+3.3%), entries 49 to 52.
- Native bridge zoom with `#216`: canvas point under a fixed pointer moved 203 canvas units through a fivefold zoom before, under 6 after; pinch also stays under the fingers.
- Native oversized document table before `#225`: default document 25 KB per state and 75 inspector fields; path warp 20,000 nodes 675 KB file, 21,771 KB state and 60,078 fields, 1,364 ms per edit; 2,000 text layers 3.7 MB file, 3,904 KB state and no edit finished in 20 s; 200 text layers 372 KB file and 8.6 s first render; 1 MB document name 979 KB file and 1,979 KB state; 200 effects on one layer 648 KB state and 2,275 fields; 8192 x 8192 canvas 980 ms per edit; 32767 x 32767 canvas blank and allocation failure silent. With `#225`, the 20,000-node path is refused and with only the inspector bound its state fell from 21,771 KB to 830 KB and edit from 1,364 ms to 36 ms.
- Native host snapshot drag: 30 moves produced 32 state events, 815 KB of JSON with identical first and last documents.
- First minutes with the editor in Chromium: default desktop preview about 19.7 fps with a 1200 x 630 backing store shown at about 334 CSS px; default 1440 x 900 artboard about 334 x 172 CSS px; 390 px export at 2x 2212 x 724, 840,835 bytes, about 1.2 s; 72-frame 1x APNG about 14.2 s and 17.1 MB; reload restoration about 0.9 s; share link 1,452 characters.
- Seeded local history and share run: 80 seeded edits, 400 undo and redo moves and periodic share round-trips all passed; it was not committed.
- Verification limits: none of the native editors was built or run during the review except their shared bridge and canvas tests under WebKit and Chromium; the Swift sources were type-checked and the Kotlin change was not compiled.
