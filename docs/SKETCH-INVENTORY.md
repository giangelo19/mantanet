# Sketch inventory — "MantaNet Detection Console.html"

875 lines. Single HTML file: React 18.3.1 UMD + in-browser Babel 7.25.6 compiling one
`<script type="text/babel">`. Mounts `<App/>` into `#root`. No build step, no backend.
This is the design reference for the React rebuild.

## CONFLICTS WITH THE THESIS — resolve before porting

The sketch states a configuration that the thesis does not report. Panelists will catch
these. In every case the thesis reported config (docs/THESIS-SPEC.md section 3) wins.

| # | Sketch says | Thesis reports | Note |
|---|---|---|---|
| 1 | "RGB, LAB and HSV" color streams (hero lead, pipeline stems) | RGB + red-channel compensation + Shades of Gray | Lab+HSV+YCbCr was a *lower-scoring* ablation arm (52.89/58.29 vs 52.98/58.78). The sketch advertises the arm that lost. |
| 2 | "ConvNeXt-T backbone" (hero pill, pipeline, checkpoint filenames) | ConvNeXt-S | ConvNeXt-T was an ablation that scored much worse: 48.95/54.77 vs 52.98/58.78. |
| 3 | "192 / 384 / 768" trunk channels (ConvNeXt-T) | ConvNeXt-S stages | Channel figures follow from the backbone choice. |
| 4 | "480 x 360" input, "480x360 and 480x270" | 480 x 640 fixed canvas | Sketch canvases are 4:3; the model is 3:4 portrait. Affects every canvas aspect ratio. |
| 5 | Latin taxonomic class names: Actiniaria, Holothuroidea, Ophiuroidea, Crinoidea, Porifera, Teleostei | lowercase hyphenated common names: fish, crab, starfish, sponge, sea-cucumber, coral/sea-anemone, shrimp, jellyfish, machine, tunicate, shark, sea-spider, ray, ragworm | Entirely different label vocabulary. Thesis spelling must win. |
| 6 | 6 classes defined in `CLASSES` | 20 detection classes, 21 segmentation logits | Sketch's own header text says "20 classes"/"21 logits" while defining 6. |
| 7 | Per-frame `depth` metadata ("1,174 m", "862 m", "1,506 m") | No depth, dive, geolocation or timestamp metadata exists | **Fabricated.** JODD annotations are class label + bbox only. |
| 8 | mAP / mIoU / Latency as amber "--.-" placeholders | AP 52.98, mIoU 58.78 are reported | mAP and mIoU can be filled with real numbers. Latency genuinely does not exist. |
| 9 | "Total time 68 ms" tile from `TIMING` | No latency measured anywhere | Must not appear as a result. |
| 10 | Checkpoint names `mantanet_convnext_t_mcs_best.pt` / `_last.pt` | n/a | Rename to convnext_s if kept. |

Consistent with the thesis and safe to keep: FPN "P2-P7, 256 ch"; detection head
"20 logits + 4 distances" on P3-P7; "Semantic FPN, P2-P5" with "21 logits"; C2 fusion
"1x1 conv at C2", "288 -> 96"; "JODD, 8,151 frames"; "Detection + segmentation";
"CMSC 199.2 · UP Tacloban College".

## 1. Views

Hash routing, `const VIEWS={overview:Overview,detect:Console}`, unknown hash -> overview.
One view at a time.

| Hash | Component | Heading |
|---|---|---|
| `#overview` (default) | `Overview()` | h1 "One pass. Boxes *and* outlines." / eyebrow "CMSC 199.2 · UP Tacloban College" |
| `#detect` | `Console()` | rail "MantaNet console"; results "Top classes in frame", "Mask composition", "Instances" |

Shared chrome on both: `header.bar` (sticky, z-20, `rgba(6,14,22,.86)`, `backdrop-filter:blur(10px)`),
`.notice`, `footer.foot`. `App` holds `view`, initialised from `location.hash`, with a
`hashchange` listener that also does `window.scrollTo({top:0})`. Active nav link gets
`aria-current="page"`.

## 2. Layout

- `.wrap`: `max-width:1180px; margin:0 auto; padding:0 20px`.
- `.bar-in`: flex row, gap 18, wrap, padding `12px 20px`; `nav.links` has `margin-left:auto`.
- Overview: `section.hero` (`padding:54px 0 36px`), then two `section.band`
  (`padding:32px 0`, `border-top:1px solid var(--line-soft)`). Pipeline sits in
  `.flow-scroll` (`overflow-x:auto`) wrapping `.flow` (flex, `min-width:880px`).
- Console: `.console` = `grid-template-columns:302px minmax(0,1fr); gap:16px; padding:20px 0 40px; align-items:start`.
  Left `.rail` (flex column, gap 12, `position:sticky; top:94px`), 3 panels. Right: a grid
  with drop zone, thumb strip, stage panel, results.
- `.cols` gap 14, auto-fit: `.c2` `minmax(290px,1fr)`, `.c3` `minmax(200px,1fr)`, `.c4` `minmax(170px,1fr)`.
- **One breakpoint**, `@media (max-width:900px)`: `.console` -> `1fr`; `.rail` -> static;
  `.compare` -> `1fr`; `.bar-row` -> `104px minmax(0,1fr) 48px`.
- `@media (prefers-reduced-motion:reduce){*{transition:none!important}}`.
- No sidebar, no hamburger, no mobile nav (header just wraps).

## 3. Components

`Logo` inline SVG 22x22 (manta path `#3fc8e4`, circle r1.5 cx12 cy17.9 `#8a9420`) ·
`.brand` "MantaNet" · `.pill` (+ `.on` accent, `.good` green) · `nav.links a` x2 ·
`NoticeBar` · `.todo` (amber dotted, `title="Placeholder: fill in from the final run"`) ·
pipeline `.flow`/`.stage`/`.st-k`/`.node`(+`.accent`,`.head`)/`.n-sub`/`.arrow` ·
`.hero`/`.eyebrow`/`.lead`/`.meta-row` · `.tile`/`.k`/`.v`(mono 26px)/`.s` ·
`.panel`/`.panel-h`/`.panel-b` · `.btn`(+`.primary`,`.sm`,`:disabled`) ·
`.seg` segmented control (3 buttons, `aria-pressed`) · `select#ckpt` ·
`input#conf`/`input#op` range sliders · `.field`/`.val` · `label.switch` x4 custom checkbox ·
`.drop`(+`.over`) with hidden file input · `.canvas-box` > canvas(`role="img"`) + `.canvas-cap` ·
`.strip` > `button.thumb`(`aria-pressed`) with canvas + `.t-cap` · `.progress > i` ·
`.stageline > span` x3 (`done` green / `now` accent) · `.bars`/`.bar-row`/`.lab`/`.bar-track`/
`i.bar-fill`(+`.first`)/`.num` · `.verdict`/`.top1` · `.share > i` + `.legend`/`.sw`/`.lg-n` ·
`table.data` · `.empty` · `footer.foot`.

Absent: modals, toasts, tooltips (except native `title`), spinners, maps, image/video
elements (all visuals are canvas or inline SVG), icon set, chart library, CSS framework.

## 4. Table — "Instances" panel

Renders only when `run==="done"` and >=1 instance passes threshold.
Headers: `Class` · `Score` (right) · `Box x, y, w, h` (right) · `Mask area` (right).
Row `onMouseEnter` sets `hot` to `_i`, `onMouseLeave` clears; hovered row gets `.hot`.

Sample row (JODD-02714, thr 0.50, first instance): `.sw` swatch `#2fa0c0` + "Holothuroidea" ·
`0.940` · `82, 180, 149, 83` (box fractions x480 for x/w, x360 for y/h, rounded) · `5.8%`
(`share` = percent of frame, not pixel area). At default threshold that frame shows
Holothuroidea, Actiniaria 0.880, Ophiuroidea 0.710; Porifera 0.410 is filtered out.

## 5. Charts

No chart library — all hand-built.
- `FrameCanvas`: 2D canvas 960x720 (`IMG_W*2` x `IMG_H*2`). Draws an uploaded image
  letterboxed on `#04101a`, or a procedural synthetic scene (`drawScene`), plus `drawOverlay`:
  mask fills + outlines per instance at alpha `opacity`, boxes stroked in class colour,
  labels `"{name} {conf.toFixed(2)}"` in `500 Xpx "IBM Plex Mono"` on a class-colour tag
  with `#06131b` text. `detection` mode hides masks; `segmentation` mode hides boxes.
  Hover isolation dims non-hot items (boxes alpha 0.4, mask fill x0.45).
- `Thumb`: 480x360 canvas, scene only, no overlay.
- `TopKChart`: div bars, width `max(2, conf/maxConf*100)%`, value to 3 dp, top bar `--good`
  others `--steel`, max 5 rows. **No axes, no axis labels.**
- Mask composition: one stacked `.share` bar, segment width = share %, remainder
  `--hull-3`; legend lists each class share to 1 dp plus "Background".
- `.progress` 0->100%. No gauges, no maps.

## 6. Hardcoded data (exact shapes — the React port must preserve these)

```js
const IMG_W = 480, IMG_H = 360;           // conflicts with thesis 480x640

const CLASSES = [                          // 6 defined; thesis has 20
  {id:1, name:"Actiniaria",    common:"sea anemone",  color:"#d07f2e"},
  {id:2, name:"Holothuroidea", common:"sea cucumber", color:"#2fa0c0"},
  {id:3, name:"Ophiuroidea",   common:"brittle star", color:"#e05478"},
  {id:4, name:"Crinoidea",     common:"sea lily",     color:"#9568e0"},
  {id:5, name:"Porifera",      common:"sponge",       color:"#8a9420"},
  {id:6, name:"Teleostei",     common:"bony fish",    color:"#5b8bf0"},
];

// SAMPLES: {id, seed, depth, bg:"sediment"|"open"|"rock", inst:[...]}
// instance: {cls, conf, box:[x,y,w,h] as fractions, shape, share (% of frame)}
// shape: "cucumber"|"anemone"|"star"|"blob"|"fish"|"fan"
{id:"JODD-02714", seed:21,  depth:"1,174 m", bg:"sediment", inst:[
  {cls:2, conf:.94, box:[.17,.50,.31,.23], shape:"cucumber", share:5.8},
  {cls:1, conf:.88, box:[.61,.42,.17,.20], shape:"anemone",  share:3.1},
  {cls:3, conf:.71, box:[.40,.68,.21,.18], shape:"star",     share:2.4},
  {cls:5, conf:.41, box:[.05,.27,.13,.14], shape:"blob",     share:1.2}]},
{id:"JODD-04488", seed:77,  depth:"862 m",   bg:"open",     inst:[
  {cls:6, conf:.91, box:[.30,.30,.28,.17], shape:"fish",     share:4.0},
  {cls:4, conf:.83, box:[.66,.49,.20,.30], shape:"fan",      share:4.6},
  {cls:2, conf:.57, box:[.09,.70,.24,.17], shape:"cucumber", share:3.3}]},
{id:"JODD-07120", seed:140, depth:"1,506 m", bg:"rock",     inst:[
  {cls:5, conf:.90, box:[.52,.33,.26,.28], shape:"blob",     share:7.2},
  {cls:1, conf:.78, box:[.20,.56,.18,.21], shape:"anemone",  share:3.4},
  {cls:3, conf:.66, box:[.70,.70,.19,.17], shape:"star",     share:2.1},
  {cls:4, conf:.49, box:[.06,.26,.15,.22], shape:"fan",      share:1.8}]},

const TIMING = {preprocess:18, forward:41, postprocess:9};  // sums to 68 ms, fabricated
```

Derived shapes: `kept` = instances + `_i` index, filtered `conf >= threshold` ·
`topk` = `[{cls, conf}]` max conf per class, desc, top 5 · `shares` =
`{list:[{cls,share}], bg}` where `bg = max(0, 100 - sum(share))` ·
`upload` = `{img: HTMLImageElement, name: string}`.

## 7. JavaScript

Helpers: `byId(id)` · `mulberry(a)` seeded PRNG · `hex2rgb(h)` · `mix(h1,h2,t)` ->
`rgb()` string · `rgba(h,a)` · `shapePath(ctx,shape,x,y,w,h,rnd)` (fish, 5-point star,
fan, noisy blob; anemone = 16-point blob amp 0.30, default = 11-point amp 0.16) ·
`drawScene(ctx,W,H,sample)` (vertical gradient, seabed polygon + 26 ellipses unless
`bg==="open"`, radial lamp glow, per-instance shadow/gradient/outline, 340 particles,
vignette) · `drawOverlay(ctx,W,H,sample,opts)` with
`opts={showMasks,showBoxes,showLabels,opacity,hot,mode}`.

Components: `Logo` · `Todo` · `Nav({view})` · `NoticeBar` · `Pipeline` (local `col(k,nodes)`) ·
`Overview` · `FrameCanvas({sample,img,overlay,opts,caption})` · `Thumb({sample,active,onPick})` ·
`TopKChart({rows})` · `Console` · `App`.

`Console` state: `sampleIdx` 0 · `upload` null · `over` false · `conf` .5 (slider .05-.95
step .05) · `opacity` .45 (slider .1-.9 step .05) · `showBoxes`/`showMasks`/`showLabels`
true · `mode` "combined" · `compare` false · `run` "idle"|"busy"|"done"|"nomodel" ·
`prog` 0 · `stage` null · `hot` null. Refs: `fileRef`, `timers`.
`useMemo`: `kept`, `overlaySample`, `topk`, `shares`.

Handlers: `reset()` clears timers + state · `pickSample(i)` clears upload, sets index,
resets · `readFile(file)` accepts only `image/jpeg|image/png|image/jpg` (others silently
ignored), `FileReader.readAsDataURL` -> `new Image()` -> `setUpload({img,name})` ·
`start()` runs the fake pipeline.

**Simulated pipeline:** stages `[["preprocess",240],["forward",560],["postprocess",180]]`,
starting at cumulative 0 / 240 / 800 ms, each setting `stage` and `prog=(i/3)*100`.
At 980 ms: `stage=null`, `prog=100`, `run = upload ? "nomodel" : "done"`.
**No setInterval, no fetch, no XHR, no WebSocket.** "POST /api/predict" exists only as
display text. Uploaded images therefore never produce results.

## 8. Styling

Dark theme only (`:root{color-scheme:dark}`). No light palette, no toggle.

| Variable | Value | Used for |
|---|---|---|
| `--abyss` | `#060e16` | body bg, slider thumb border |
| `--hull` | `#0e1b26` | panels, tiles, drop zone, thumb bg |
| `--hull-2` | `#132430` | buttons, select, seg control, bar track, nodes |
| `--hull-3` | `#19303e` | button hover, active seg, hot row, progress track, switch track, share remainder |
| `--line` | `#223d4c` | button/select/pill/node borders |
| `--line-soft` | `#1a303d` | panel + header dividers |
| `--ink` | `#e4eef3` | primary text |
| `--ink-2` | `#9db2bf` | secondary text |
| `--ink-3` | `#6b8494` | tertiary text, eyebrows, th |
| `--accent` | `#3fc8e4` | brand cyan: primary btn, focus ring, slider thumb, switch knob, `.top1`, `.now` |
| `--accent-deep` | `#14526a` | `.pill.on`, `.node.accent`, active switch, active thumb ring borders |
| `--steel` | `#3c6b80` | non-top bar fill |
| `--good` | `#4cc98a` | top-1, first bar, `.done`, `.pill.good` |
| `--warn` | `#e0b445` | Todo placeholders, notice label, no-model pill |
| `--radius` | `10px` | panels, tiles, drop, strip |
| `--mono` | `"IBM Plex Mono",ui-monospace,Menlo,monospace` | |
| `--sans` | `"IBM Plex Sans",system-ui,-apple-system,Segoe UI,sans-serif` | |
| `--display` | `"Archivo","IBM Plex Sans",system-ui,sans-serif` | headings, brand |

Hardcoded outside variables: `#04131a` primary-btn text · `#63d6ee` primary-btn hover ·
`#14202a` notice bg · `#04101a` canvas bg/letterbox · `#235c44` `.pill.good` border ·
`#3b5a2a` `.node.head` border · canvas/JS colours `#123040 #1c3c4c #0a2a38 #07202c
#05161f #dceaf0 #06131b #dff0f6 #e2f1f7` · `rgba(6,14,22,.86)` header ·
`rgba(63,200,228,.07)` body radial glow · `rgba(63,200,228,.1)` `.pill.on` bg ·
`rgba(63,200,228,.08)` `.node.accent` bg · `rgba(63,200,228,.06)` `.drop.over` bg ·
`rgba(63,200,228,.22)` active switch track · `rgba(138,148,32,.09)` `.node.head` bg ·
`rgba(4,16,26,.82)` `.canvas-cap` bg · `rgba(0,0,0,.55)` canvas shadow.

Type: body 15/1.6 · `.lead` 17 · hero h1 `clamp(40px,7vw,66px)` w700 ls-.035em lh1.15 ·
`.sec-head h2` `clamp(20px,3vw,26px)` ls-.02em · h1-h3 Archivo 600 lh1.15 `text-wrap:balance` ·
`.panel-h h3` 13.5 ls.02em · `.drop h3` 15, `.drop p` 13 · `.eyebrow` 11.5 mono upper ls.14em ·
`.brand` 17 Archivo 700 ls-.015em · `nav.links a` 14 · `.notice` 12.5, `.notice b` 11 mono
upper · `.pill` 11 mono · `.btn` 14 (w500, primary 600), `.btn.sm` 13 · `.tile .k` 11 mono
upper ls.1em, `.v` 26 mono ls-.02em, `.s` 12.5 · `.field label` 12.5 · `select` 13.5 ·
`.switch` 13.5 · `.seg button` 13 · `.st-k` 10.5 mono upper · `.node` 13/1.35, `.n-sub` 11
mono · `.flow-note` 13.5 · `table.data` 13, `th` 10.5 mono upper · `.lab` 13, `.num` 12.5
mono · `.stageline` 11 mono · `.canvas-cap` / `.t-cap` 10.5 mono · `.top1` 24 Archivo 600,
`small` 13 mono · `.legend` 13, `.lg-n` 12.5 mono · `.empty` 13.5 · `footer.foot` 13.

Fonts (Google): IBM Plex Sans 400/500/600, IBM Plex Mono 400/500, Archivo 500/600/700.

Spacing: no formal scale. Used: 2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,18,20,22,24,26,28,32,36,40,54.
Common gaps 4,6,8,10,12,14,16,18.

Radii: 10 (`--radius`) · 8 (buttons, nodes, canvas box, thumbs, seg) · 7 (nav links, select) ·
6 (`.canvas-cap`, `.seg button`) · 4 (focus ring, bar-fill end) · 3 (share) · 2 (progress,
range track) · 999 (pills, switch) · 50% (slider thumb, switch knob) · `1.5px dashed` drop.

Shadows: only `.thumb[aria-pressed="true"]{box-shadow:0 0 0 1px var(--accent-deep)}`.
Header `backdrop-filter:blur(10px)`. Canvas shadows `rgba(0,0,0,.55)` blur `W*.015`.

Transitions: .15s (button bg, switch, drop), .18s linear (progress), .25s (bar fill).
Focus: `:focus-visible{outline:2px solid var(--accent); outline-offset:2px; border-radius:4px}`.

## 9. Dependencies

1. `https://fonts.googleapis.com` / `https://fonts.gstatic.com` preconnect
2. `https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap`
3. `https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js`
4. `https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js`
5. `https://unpkg.com/@babel/standalone@7.25.6/babel.min.js`

No SRI, no icon font, no images, no chart library.

## 10. What works vs what is decoration

**Works:** nav + hero button (hash change, scroll to top) · 3 demo thumbnails (select
frame, clear upload, reset) · drop zone (drag highlight, JPG/PNG load, browse button,
filename display) · display-mode segmented control · score-threshold slider (filters
live; updates tiles, chart, composition, table, empty text; only after a run) · mask-opacity
slider · 3 overlay switches · compare-with-original switch (two-column grid) · Run
detection (fake 980 ms pipeline, progress, stage line; disabled while busy, label ->
"Running"; demo frame -> `done` with results, upload -> `nomodel` with no results) ·
table row hover isolates the instance on canvas.

**Decoration / placeholder:** checkpoint `<select>` has **no `onChange`** and affects
nothing · "mock" pill static · Todo values (mAP, mIoU, Latency, Total time) · Overview
at-a-glance tiles static · pipeline diagram not interactive · hero meta pills, prototype
pill, eyebrow, footer static · "Total time 68 ms" is a constant · "Organism pixels" derived
from sample `share`, not a real mask · stage line driven by timers · **no backend call
anywhere** · no custom keyboard handling.

## 11. Text content (exact wording)

`<title>` "MantaNet Detection Console"

**Header:** brand "MantaNet" · pill "prototype" · nav "Overview", "Console"

**Notice:** b "Prototype" + "No checkpoint attached. Demo frames are synthetic and their
outputs are mock values. Amber dotted text marks a number to fill in."

**Overview:** eyebrow "CMSC 199.2 · UP Tacloban College" · h1 "One pass. Boxes *and*
outlines." (the "and" styled accent) · lead "MantaNet locates deep-sea organisms in
JAMSTEC dive frames and labels every pixel of them in a single forward pass. It reads each
frame as RGB, LAB and HSV, so the color loss of deep water costs it fewer detections."
**(the RGB/LAB/HSV clause is wrong — see Conflicts)** · btn "Open the console" ·
meta pills "ConvNeXt-T backbone", "JODD, 8,151 frames", "20 classes", "Detection +
segmentation" · h2 "Architecture" · pipeline: Input/"Dive frame"/"480 × 360" ·
Stems/"RGB","LAB","HSV" each "96 ch" · Fusion/"1×1 conv at C2"/"288 → 96" ·
Backbone/"ConvNeXt-T C3–C5"/"192 / 384 / 768" · Neck/"FPN"/"P2–P7, 256 ch" ·
Heads/"Detection, P3–P7"/"20 logits + 4 distances" and "Semantic FPN, P2–P5"/"21 logits,
full res" · flow note "Three stems keep separate early filters per color space. The 1×1
fusion folds them back to 96 channels, so the pretrained ConvNeXt-T stages and the shared
pyramid stay unchanged and the second task costs little." · h2 "At a glance", eyebrow
"Fill from the final run" · tiles "Frames"/"8,151"/"480×360 and 480×270",
"mAP 50-95"/"--.-"/"detection, test split", "mIoU"/"--.-"/"21 classes, segmentation",
"Latency"/"--"+" ms"/"per frame, RTX 4070 Ti"

**Console:** rail "MantaNet console" + "Detection and segmentation in one forward pass.
Pick a frame or upload one, set the score threshold, then run." · panel "Inference" pill
"mock" · "Checkpoint" + options · "Score threshold" · "Mask opacity" · panel "Overlay" +
switches "Bounding boxes", "Segmentation mask", "Class labels", "Compare with original" ·
drop "Drop a frame here" / "JPG, JPEG or PNG. Or " + "browse files" · eyebrow "Demo frames,
synthetic" · thumb cap "{id} · {depth}" · seg "Combined","Detection","Segmentation" ·
canvas caps "Input","Prediction","Not run yet","Uploaded frame","{id} · {depth}" ·
btn "Run detection"/"Running" · stage line "preprocess ›","forward ›","postprocess" ·
no-model pill "No model attached" + "The frame uploaded and the stages ran, but nothing is
predicted for your own images here. Wire the Run button to POST /api/predict and this fills
with the same layout the demo frames use." · tiles "Instances"/count/"at score ≥ {conf}",
"Organism pixels"/"{x}%"/"of the frame", "Total time"/"68"+" ms"/"measure on your GPU" ·
panel "Top classes in frame" pill "top-1 in green" · empty "Nothing scores above {conf}.
Lower the threshold." · panel "Mask composition", legend "Background" · panel "Instances"
pill "hover a row to isolate it" · th "Class","Score","Box x, y, w, h","Mask area" ·
idle empty "Results appear here: top-1 class, the top-5 chart, mask composition and the
instance table." · overlay label "{ClassName} {conf}" e.g. "Holothuroidea 0.94"

**Footer:** "MantaNet · CMSC 199.2 undergraduate thesis · UP Tacloban College"
