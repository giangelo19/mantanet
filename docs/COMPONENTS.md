# Component contract

Props and behaviour for every component in `src/components/`. Pages compose these and must
not reach past them into CSS classes. Written before the components existed, so this is the
spec, not a description — if an implementation disagrees with this file, the file wins.

JavaScript + JSX, React 18, function components, named default export per file.
No TypeScript, no prop-types, no CSS-in-JS. Styling comes from `src/styles/components.css`;
components only pick class names, they never carry inline style objects except where a
dynamic numeric value (a bar width, a mask opacity) genuinely requires one.

Already written (do not re-create): `Nav.jsx`, `Footer.jsx`, `Logo.jsx`, `ScrollToTop.jsx`.

## Primitives

### `Pill.jsx`
`{ children, tone }` — `tone` is `undefined | "on" | "good" | "warn"`.
Renders `<span className="pill">` plus `pill-{tone}` when tone is set. `warn` is new: use
the `--warn` token via a `.pill.warn` rule you add to components.css.

### `Todo.jsx`
`{ children }` — amber dotted placeholder for a number the thesis does not report.
`<span className="todo" title="Not measured in the thesis">`. Keep the title text exactly.

### `Panel.jsx`
`{ title, pill, pillTone, action, children, as }` — `as` defaults to `"section"`.
Renders `.panel` > `.panel-h` (`<h3>{title}` + optional `<Pill tone={pillTone}>{pill}</Pill>` +
optional `<div className="act">{action}</div>`) > `.panel-b` with children. Omit `.panel-h`
entirely when `title` is falsy.
- `action` (node, optional) is a control that belongs to the panel as a whole. It renders last in
  `.panel-h`, and CSS pushes it to the right-hand end (`margin-left: auto`). The console's
  "Choose photo" button sits there, beside the frame name and its pill.

### `Tile.jsx`
`{ label, value, unit, sub, todo }`
`.tile` > `.k`{label} + `.v`{value}{unit && ` ${unit}`} + `.s`{sub}.
When `todo` is true, wrap the value in `<Todo>`. `value` may be a string or number.

### `Button.jsx`
`{ children, onClick, href, to, variant, size, disabled, type, ariaHasPopup }`
- `to` set → render a react-router `<Link>`. `href` set → `<a>`. Otherwise `<button type={type ?? "button"}>`.
- `variant`: `undefined | "primary" | "accent"`. `size`: `undefined | "sm"`.
  `primary` is the filled accent and there is one per view; `accent` is the outlined accent
  (`.pill.on`'s treatment), a step below it, for a second real action that must not compete
  with the filled one — the console's "Choose photo" against its "Predict".
- Classes: `btn`, plus `primary` or `accent`, plus `sm`.
- A disabled link must render as a `<button disabled>` instead, never a dead `<a>`.
- `ariaHasPopup` is optional and is forwarded to the rendered `<button>` as `aria-haspopup`, for a
  button that opens a dialog (the console's "Choose photo" button passes `"dialog"`). The
  `<Link>` and `<a>` branches do not receive it.

### `Modal.jsx`
`{ open, title, onClose, children, labelId }` — `labelId` defaults to `"modal-title"`.
A dialog portalled into `document.body` with `createPortal`, so it escapes any `.panel`
stacking context or `overflow`. It is out of flow: opening it moves nothing behind it.
Markup: `.modal-back` > `.modal[role="dialog"][aria-modal="true"][aria-labelledby={labelId}]` >
`.modal-h` (`<h2 id={labelId}>{title}</h2>` + `<Button size="sm">Close</Button>`) and
`.modal-b` with children.
- Returns `null` when `open` is false (or there is no `document`), so `createPortal` is never
  reached during server rendering.
- Closes through `onClose` on Escape and on a backdrop `mousedown` (not `click`, so a drag that
  starts inside the dialog and ends on the backdrop does not close it).
- While open: sets `body` `overflow: hidden` and restores the previous value on close; focuses the
  dialog on open and returns focus to the element that had it (the trigger) on close.
- `onClose` is an effect dependency, so the parent should pass a stable function (`useCallback`).

### `Empty.jsx`
`{ children }` → `<p className="empty">`.

### `Seg.jsx`
`{ options, value, onChange, label }`
`options` is `[{ value, label }]`. Renders `.seg` with one `<button>` per option,
`aria-pressed={opt.value === value}`, calling `onChange(opt.value)`.
Wrap in `<div role="group" aria-label={label}>`.

### `Slider.jsx`
`{ id, label, value, min, max, step, onChange, format }`
`.field` > `<label htmlFor={id}>{label}<span className="val">{format(value)}</span></label>`
+ `<input id={id} type="range">`. `onChange` receives the parsed **number**, not the event.
`format` defaults to `String`.

### `Switch.jsx`
`{ id, label, checked, onChange }`
`<label className="switch">` wrapping `<input type="checkbox">` + a knob span + `{label}`.
`onChange` receives the **boolean**.

### `Progress.jsx`
`{ value }` 0–100. `.progress` > `<i style={{ width: `${value}%` }}/>`.
Add `role="progressbar"` with `aria-valuenow/min/max`.

### `StageLine.jsx`
`{ stages, current }` — `stages` is `[{ key, label }]`, `current` is a key or null.
`.stageline` > one `<span>` per stage. A stage before `current` gets class `done`; the
current one gets `now`; later ones get neither. Separator `›` goes after every stage but
the last. When `current` is null and the run finished, all get `done` — the page passes
`current={null}` plus `complete` for that, so accept a third prop `{ complete }`.

## Console components

### `FrameCanvas.jsx`
`{ frame, img, overlay, opts, caption, overlayInstances, fit }`

`frame` is the frame being **displayed**, which is not the same thing as the frame the user
picked from the chooser. When something is uploaded, the page passes a descriptor built from
the upload — its own `width`/`height`, the envelope's `semantic`, empty `instances` and
`synthetic: false` — never the selected JODD frame. Passing the selected frame caused two
bugs worth naming, because both looked like model errors rather than layout errors: the
canvas took the wrong aspect ratio, so `drawImageLetterboxed` bar-boxed the photo while the
boxes were still drawn as fractions of the whole canvas; and the selected frame's `semantic`
rode through the `{ ...frame, instances }` spread, painting one frame's polygons over
another frame's photograph. `synthetic: false` is what keeps a real photograph out of
`drawOverlay`'s procedural-silhouette branch.
- Imports `drawScene`, `drawOverlay`, `drawImageLetterboxed` from `src/lib/canvas/`.
- `useRef` on a `<canvas>`; a `useEffect` sizes it to `frame.width * 2` × `frame.height * 2`
  (device pixels), falling back to `MODEL_CANVAS` from `src/data/frames.js` when the frame
  carries no size. The frame's OWN native size, not one shared size: JODD frames are 480x360,
  480x270 and 480x320.
- The base layer is `drawImageLetterboxed` when `img` is an `HTMLImageElement`, otherwise
  `drawScene(ctx, W, H, frame)`. **An image base does not suppress the overlay.** When
  `overlay` is true, `drawOverlay(ctx, W, H, { ...frame, instances }, opts)` runs over either
  base, so a real exported frame still gets its boxes and masks drawn over the photograph; an
  upload simply arrives with nothing to draw until a prediction comes back.
- Effect deps must include every field of `opts` that affects drawing, not the `opts`
  object identity, or memoize `opts` in the parent.
- Markup: `.canvas-box` > `<canvas role="img" aria-label={caption}/>` + `.canvas-cap`{caption}.
- `fit` (boolean, optional) caps the stage by height so the frame is visible without scrolling.
  The root becomes `.canvas-box.fit` with an inline `maxWidth` of
  `calc(var(--stage-max-h) * <width / height>)`, the ratio taken from the frame's own native
  size. It caps width rather than height because a canvas stretches its bitmap to whatever box
  it is given: a max-height with `width: 100%` would squash the picture, whereas capping
  max-width at height budget × aspect lets the aspect-ratio rule derive a height that fits.

### `Thumb.jsx`
`{ frame, active, onPick }` — one demo frame in the console's `.chooser-grid`, inside the
photo-chooser dialog.
`<button className="thumb" aria-pressed={active} onClick={() => onPick(frame.id)}>` with a
`<canvas>` drawn by `drawScene` once per frame, plus `.t-cap` reading
`` `${frame.id} · ${frame.scene}` ``.
**Note:** the prototype's caption used a fabricated depth. Use `frame.scene`.

### `DropZone.jsx`
`{ onFile, onBrowse, fileName, disabled }`
`.drop`, gaining `.over` while a drag is in progress (local state).
Contains `<h3>Drop a frame here</h3>`, a `.drop-row` holding a `<p>` reading `JPG, JPEG or PNG` + a
`<Button size="sm" disabled={disabled} onClick={onBrowse}>Browse files</Button>`, and, when
`fileName` is set, `<p className="mono">{fileName}</p>`.
Accept only `image/jpeg`, `image/jpg`, `image/png`. **Unlike the prototype, a rejected file
must not fail silently** — call `onFile(null, "Only JPG and PNG are supported.")`.
Signature: `onFile(file | null, errorMessage | null)`.
`onDragOver` must `preventDefault`. A drop is ignored while `disabled`.

- **The component does not own a file input.** It is a drop target plus a button that calls
  `onBrowse`. The console keeps a single hidden `<input type="file">` mounted for the life of the
  page and passes `onBrowse` to click it, so the input stays reachable when the dialog holding
  this component is closed and does not unmount with it.
- Named export `takeFile(file, onFile)`: does nothing when `file` is falsy, calls
  `onFile(file, null)` for an accepted type and `onFile(null, "Only JPG and PNG are supported.")`
  otherwise. It exists because three places take a file (this component, the console's stage,
  which is also a drop target, and the console's hidden input), and they must agree on what is
  accepted: one list, one message.

### `TopKChart.jsx`
`{ rows }` — `[{ cls, conf }]`, already sorted desc, max 5.
`.bars` > `.bar-row` per row: `.lab`{classLabel(cls)} + `.bar-track` > `i.bar-fill`
(width `max(2, conf / rows[0].conf * 100)%`, class `first` on index 0) + `.num`{score(conf)}.
Use `classLabel` from `src/data/classes.js` and `score` from `src/lib/format.js`.

### `ShareBar.jsx`
`{ semantic }` — `[{ cls, share }]`, sorted by share descending; the background remainder is
derived inside from `100 - organismShare(semantic)`. Renders nothing when the array is empty.

It charts exactly what it is handed and filters nothing. Dropping negligible classes is the
caller's job, via `visibleShares()` and `SHARE_DISPLAY_FLOOR` in `src/data/frames.js`: the
live service reports shares to four decimals, so a class of a few stray pixels arrives at
0.0046% and would otherwise get a legend row reading "0.0%" next to an invisible band.
A `.share` bar with one `<i>` per entry (width `${share}%`, background `classColor(cls)`)
plus a final remainder `<i>` for `bg` using `--hull-3`.
Below it a `.legend`: one row per class with a `.sw` colour swatch, the class label, and
`.lg-n`{pct(share)}, then a final `Background` row.

### `InstanceTable.jsx`
`{ instances, hot, onHot, width, height }`
`<table className="data">` with headers `Class`, `Score`, `Box x, y, w, h`, `Mask area`
(the last three right-aligned). One row per instance; row gets class `hot` when
`inst._i === hot`. `onMouseEnter` → `onHot(inst._i)`, `onMouseLeave` → `onHot(null)`.
Cells: `.sw` swatch + `classLabel(cls)`; `score(conf)`; `boxLabel(box, width, height)`;
`pct(share)`.
**Accessibility fix over the prototype:** also fire `onHot` from `onFocus`/`onBlur` and give
each row `tabIndex={0}`, so isolation is reachable without a mouse.

## Shared display components

### `Pipeline.jsx`
`{ spec }` — defaults to `ARCHITECTURE` from `src/data/model.js`.

The architecture figure, drawn as inline SVG rather than a flex row, because the fan out
to three stems, the merge at the fusion point and the split into two heads are edges, and
a box layout can only imply them.

`.arch-scroll` holds **both** orientations and CSS picks one, so the switch needs no layout
effect and cannot flash on first paint:

| | Element | viewBox | Shown |
|---|---|---|---|
| Wide | `svg.arch.arch-h` | fixed `0 40 1208 300` | above 900px, `min-width:1000px` |
| Narrow | `svg.arch.arch-v` | `0 0 380 H`, H from the layout | 900px and below, capped at 440px |

The narrow figure flows top to bottom and fans every branch off a rail down the left
(`V.railL`), with the stems merging back along a second rail on the right (`V.railR`).
Its y positions come from `verticalLayout(spec)`, a running cursor — adding a stem or an
output pushes everything below it down rather than needing the numbers re-derived. The
`ortho()` helper draws the rail dog-legs as one rounded orthogonal polyline; a fan's stubs
stay separate paths, because a fan is a set of T-junctions and not one line.

Each orientation carries its own `<title>`/`<desc>` (ids suffixed `-h` / `-v`) and its own
arrowhead marker (`ax-tip-h` / `ax-tip-v`), so there are no duplicate ids and only the
visible figure is reachable by a screen reader. Both descriptions come from `describe()`.

`spec` shape: `{ input, trunkFrame, stemsCaption, stems[], fusion, trunk, neck, branches[] }`.
Each node is `{ label, sub }`; a branch is `{ key, title, edge, head: { label, sub }, outputs[] }`.
The component reads only those fields — the number of stems and the number of outputs per
branch are taken from the arrays, so neither is baked into the geometry.

Classes, all SVG-only: `.ax-box` (+ `.ax-accent` for the fusion point, `.ax-head` for a task
head) wrapping a `rect` with `.ax-t` title and `.ax-s` mono sub-line; `.ax-frame` for the
three dashed groups with `.ax-frame-k` / `.ax-frame-n` titles; `.ax-cap` for the stems
caption; `.ax-edge` connectors, arrowheads via the `ax-tip` marker, and `.ax-edge-k` for the
pyramid-level label on each head's incoming edge; `.ax-chip` for a terminal output.

Geometry constants live in `H` (wide) and `V` (narrow) and are figure layout only. No fact
is ever written into this component — every string comes from `spec`.

### `StatRow.jsx`
`{ items }` — `[{ label, value, unit, sub, todo }]` → a `.cols.c3` grid of `<Tile>`.

## Rules for both agents

- Import only from: `react`, `react-router-dom`, `src/data/*`, `src/lib/*`, and sibling
  components. Nothing else. Do not add dependencies.
- Never hardcode a class name, a metric, or a model detail that exists in `src/data/`.
- Never render a latency, FPS, inference-time, precision, recall, F1 or per-class figure.
  The thesis does not measure them (`docs/THESIS-SPEC.md` section 4).
- Unnamed JODD classes must display via `classLabel`, which yields "Class 10". Never
  invent a name.
- Every interactive element needs an accessible name. Every `<input>` needs a label.
- Keep components under ~120 lines. Split rather than nest deeply.
