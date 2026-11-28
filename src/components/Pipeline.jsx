import { Fragment } from "react";
import { ARCHITECTURE } from "../data/model.js";

/**
 * The architecture figure, in two orientations.
 *
 * Drawn as SVG rather than a row of flex boxes, because the three things that make this
 * architecture what it is are all edges, not boxes: the frame fans out into three stems,
 * the stems merge at one fusion point, and the pyramid splits into two heads that read
 * different slices of it. A box layout can only imply those; lines show them.
 *
 * Wide viewports get the left-to-right figure. Below 900px it would need a horizontal
 * scroll of about three screens, so a second figure takes over: the same graph flowing
 * top to bottom, with every branch fanning off a rail down the left. Both are rendered
 * and CSS picks one, which keeps the switch free of a layout effect and of any flash on
 * first paint. Each carries its own title and description, and only the visible one is
 * reachable by a screen reader.
 *
 * Every string comes from ARCHITECTURE, which derives from MODEL. The numbers here are
 * figure geometry only — no fact is written into this file, and neither layout hardcodes
 * the number of stems or the number of outputs a head has.
 */

/* ---------------------------------------------------------------- primitives */

const mid = (b) => b.y + b.h / 2;
const cen = (b) => b.x + b.w / 2;

/** Baseline offsets from a box's centre, for a title over a mono sub-line. */
const T_DY = -4;
const S_DY = 14;

function Box({ box, title, sub, variant }) {
  const cy = mid(box);
  return (
    <g className={variant ? `ax-box ax-${variant}` : "ax-box"}>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx="8" />
      <text className="ax-t" x={cen(box)} y={sub ? cy + T_DY : cy + 5}>
        {title}
      </text>
      {sub ? (
        <text className="ax-s" x={cen(box)} y={cy + S_DY}>
          {sub}
        </text>
      ) : null}
    </g>
  );
}

function Chip({ box, label }) {
  return (
    <g className="ax-chip">
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx="6" />
      <text x={cen(box)} y={mid(box) + 4}>
        {label}
      </text>
    </g>
  );
}

/** A connector. `tip` draws the arrowhead, which must name the host figure's marker. */
function Edge({ d, tip }) {
  return <path className="ax-edge" d={d} markerEnd={tip ? `url(#${tip})` : undefined} />;
}

/**
 * An orthogonal polyline through `points`, with the corners rounded. Used for the
 * dog-legs that carry the vertical figure out to its rail and back; a fan's stubs stay
 * separate paths, because a fan is a set of T-junctions and not one line.
 */
function ortho(points, r = 10) {
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const [px, py] = points[i - 1];
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    const rr = Math.min(r, Math.abs(x - px) / 2, Math.abs(y - py) / 2, Math.abs(nx - x) / 2, Math.abs(ny - y) / 2);
    d += ` L${x - Math.sign(x - px) * rr},${y - Math.sign(y - py) * rr}`;
    d += ` Q${x},${y} ${x + Math.sign(nx - x) * rr},${y + Math.sign(ny - y) * rr}`;
  }
  const [lx, ly] = points[points.length - 1];
  return `${d} L${lx},${ly}`;
}

function Marker({ id }) {
  return (
    <defs>
      <marker
        id={id}
        markerUnits="userSpaceOnUse"
        markerWidth="10"
        markerHeight="10"
        refX="8.5"
        refY="5"
        orient="auto"
      >
        <path className="ax-tip" d="M1.5,1.5 L8,5 L1.5,8.5" />
      </marker>
    </defs>
  );
}

/** One sentence of the figure, for a screen reader. Identical in both orientations. */
function describe(spec) {
  const branches = spec.branches
    .map((b) => `${b.title.toLowerCase()} (${b.head.label} on ${b.edge}, giving ${b.outputs.join(" and ").toLowerCase()})`)
    .join(", and ");
  return (
    `A dive frame at ${spec.input.sub} fans out into ${spec.stems.length} color-corrected stems ` +
    `(${spec.stems.map((s) => s.label).join(", ")}), which merge at the ${spec.fusion.label} fusion ` +
    `point inside the ${spec.trunkFrame.title}. The shared ${spec.trunk.label} trunk feeds an ` +
    `${spec.neck.label} at ${spec.neck.sub}, which splits into ${branches}.`
  );
}

/* ------------------------------------------------- wide figure, left to right */

const H = {
  vb: { x: 0, y: 40, w: 1208, h: 300 },
  axis: 200,
  input: { x: 8, y: 172, w: 110, h: 56 },
  fanX: 132,
  frame: { x: 142, y: 48, w: 488, h: 272 },
  stem: { x: 164, w: 150, h: 52, top: 104, pitch: 70 },
  mergeX: 332,
  fusion: { x: 350, y: 172, w: 122, h: 56 },
  trunk: { x: 496, y: 170, w: 130, h: 60 },
  neck: { x: 666, y: 170, w: 112, h: 60 },
  splitX: 796,
  task: { x: 860, w: 340, h: 120, tops: [54, 210] },
  head: { x: 876, w: 168, h: 56, centers: [122, 278] },
  chip: { x: 1056, w: 128, h: 28, gap: 12 },
  chipFanX: 1050,
};

function Horizontal({ spec }) {
  const stems = spec.stems.map((s, i) => ({
    ...s,
    box: { x: H.stem.x, y: H.stem.top + i * H.stem.pitch, w: H.stem.w, h: H.stem.h },
  }));
  const stemYs = stems.map((s) => mid(s.box));
  const stemTop = stemYs[0];
  const stemBottom = stemYs[stemYs.length - 1];

  const branches = spec.branches.map((b, i) => {
    const cy = H.head.centers[i];
    const span = b.outputs.length * H.chip.h + (b.outputs.length - 1) * H.chip.gap;
    return {
      ...b,
      cy,
      frame: { x: H.task.x, y: H.task.tops[i], w: H.task.w, h: H.task.h },
      head: { ...b.head, box: { x: H.head.x, y: cy - H.head.h / 2, w: H.head.w, h: H.head.h } },
      chips: b.outputs.map((label, j) => ({
        label,
        box: { x: H.chip.x, y: cy - span / 2 + j * (H.chip.h + H.chip.gap), w: H.chip.w, h: H.chip.h },
      })),
    };
  });

  return (
    <svg
      className="arch arch-h"
      viewBox={`${H.vb.x} ${H.vb.y} ${H.vb.w} ${H.vb.h}`}
      role="img"
      aria-labelledby="arch-h-title arch-h-desc"
    >
      <title id="arch-h-title">MantaNet architecture</title>
      <desc id="arch-h-desc">{describe(spec)}</desc>
      <Marker id="ax-tip-h" />

      {/* The pretrained backbone: three stems, the fusion point, the shared trunk. */}
      <rect className="ax-frame" x={H.frame.x} y={H.frame.y} width={H.frame.w} height={H.frame.h} rx="12" />
      <text className="ax-frame-k" x={H.frame.x + 16} y={H.frame.y + 22}>
        {spec.trunkFrame.title.toUpperCase()}
        <tspan className="ax-frame-n"> &middot; {spec.trunkFrame.note}</tspan>
      </text>
      <text className="ax-cap" x={H.stem.x} y={H.stem.top - 10}>
        {spec.stemsCaption}
      </text>

      {branches.map((b) => (
        <Fragment key={b.key}>
          <rect className="ax-frame" x={b.frame.x} y={b.frame.y} width={b.frame.w} height={b.frame.h} rx="12" />
          <text className="ax-frame-k" x={b.frame.x + 16} y={b.frame.y + 22}>
            {b.title.toUpperCase()}
          </text>
        </Fragment>
      ))}

      {/* Edges, under the boxes so an arrowhead never sits on a border. */}
      <g>
        <Edge d={`M${H.input.x + H.input.w},${H.axis} H${H.fanX}`} />
        <Edge d={`M${H.fanX},${stemTop} V${stemBottom}`} />
        {stemYs.map((y) => (
          <Edge key={`fan-${y}`} d={`M${H.fanX},${y} H${H.stem.x}`} tip="ax-tip-h" />
        ))}

        {stemYs.map((y) => (
          <Edge key={`merge-${y}`} d={`M${H.stem.x + H.stem.w},${y} H${H.mergeX}`} />
        ))}
        <Edge d={`M${H.mergeX},${stemTop} V${stemBottom}`} />
        <Edge d={`M${H.mergeX},${H.axis} H${H.fusion.x}`} tip="ax-tip-h" />

        <Edge d={`M${H.fusion.x + H.fusion.w},${H.axis} H${H.trunk.x}`} tip="ax-tip-h" />
        <Edge d={`M${H.trunk.x + H.trunk.w},${H.axis} H${H.neck.x}`} tip="ax-tip-h" />

        <Edge d={`M${H.neck.x + H.neck.w},${H.axis} H${H.splitX}`} />
        <Edge d={`M${H.splitX},${branches[0].cy} V${branches[branches.length - 1].cy}`} />
        {branches.map((b) => (
          <Fragment key={`split-${b.key}`}>
            <Edge d={`M${H.splitX},${b.cy} H${H.head.x}`} tip="ax-tip-h" />
            <text className="ax-edge-k" x={(H.splitX + H.task.x) / 2} y={b.cy - 9}>
              {b.edge}
            </text>
          </Fragment>
        ))}

        {branches.map((b) => {
          const from = H.head.x + H.head.w;
          const ys = b.chips.map((c) => mid(c.box));
          if (ys.length === 1) {
            return <Edge key={`out-${b.key}`} d={`M${from},${ys[0]} H${H.chip.x}`} tip="ax-tip-h" />;
          }
          return (
            <Fragment key={`out-${b.key}`}>
              <Edge d={`M${from},${b.cy} H${H.chipFanX}`} />
              <Edge d={`M${H.chipFanX},${ys[0]} V${ys[ys.length - 1]}`} />
              {ys.map((y) => (
                <Edge key={`outf-${b.key}-${y}`} d={`M${H.chipFanX},${y} H${H.chip.x}`} tip="ax-tip-h" />
              ))}
            </Fragment>
          );
        })}
      </g>

      <Box box={H.input} title={spec.input.label} sub={spec.input.sub} />
      {stems.map((s) => (
        <Box key={s.key} box={s.box} title={s.label} sub={s.sub} />
      ))}
      <Box box={H.fusion} title={spec.fusion.label} sub={spec.fusion.sub} variant="accent" />
      <Box box={H.trunk} title={spec.trunk.label} sub={spec.trunk.sub} />
      <Box box={H.neck} title={spec.neck.label} sub={spec.neck.sub} />
      {branches.map((b) => (
        <Fragment key={`boxes-${b.key}`}>
          <Box box={b.head.box} title={b.head.label} sub={b.head.sub} variant="head" />
          {b.chips.map((c) => (
            <Chip key={c.label} box={c.box} label={c.label} />
          ))}
        </Fragment>
      ))}
    </svg>
  );
}

/* --------------------------------------------- narrow figure, top to bottom */

const V = {
  w: 380,
  railL: 12,          // branches fan off this rail, outside every frame
  railR: 368,         // the stems merge back along this one
  frame: { x: 28, w: 324 },
  box: { x: 44, w: 292 },
  head: { x: 64, w: 272 },   // task frames keep a left gutter for the level label
  chip: { w: 130, gap: 12, h: 28 },
  cx: 190,
  boxH: 56,
  stemH: 52,
  stemGap: 12,
  pad: 16,            // frame padding below its last box
  link: 18,           // a straight connector between two stacked boxes
};

/**
 * Lays the vertical figure out with a running cursor, so adding a stem or an output
 * pushes everything below it down instead of needing the numbers re-derived by hand.
 */
function verticalLayout(spec) {
  let y = 8;

  const input = { x: V.box.x, y, w: V.box.w, h: V.boxH };
  y += V.boxH;
  const fanTurnY = y + 12;

  const frameTop = y + 32;
  const stemsTop = frameTop + 70;
  const stems = spec.stems.map((s, i) => ({
    ...s,
    box: { x: V.box.x, y: stemsTop + i * (V.stemH + V.stemGap), w: V.box.w, h: V.stemH },
  }));
  const mergeTurnY = stems[stems.length - 1].box.y + V.stemH + 16;

  const fusion = { x: V.box.x, y: mergeTurnY + V.link, w: V.box.w, h: V.boxH };
  const trunk = { x: V.box.x, y: fusion.y + V.boxH + V.link, w: V.box.w, h: V.boxH };
  const frameBottom = trunk.y + V.boxH + V.pad;

  const neck = { x: V.box.x, y: frameBottom + V.link + 10, w: V.box.w, h: V.boxH };
  const splitTurnY = neck.y + V.boxH + 14;

  y = splitTurnY + 20;
  const branches = spec.branches.map((b) => {
    const top = y;
    const head = { x: V.head.x, y: top + 36, w: V.head.w, h: V.boxH };
    const row = b.outputs.length * V.chip.w + (b.outputs.length - 1) * V.chip.gap;
    const left = cen(head) - row / 2;
    const chipY = head.y + head.h + 34;
    const chips = b.outputs.map((label, j) => ({
      label,
      box: { x: left + j * (V.chip.w + V.chip.gap), y: chipY, w: V.chip.w, h: V.chip.h },
    }));
    const bottom = chipY + V.chip.h + V.pad;
    y = bottom + 20;
    return {
      ...b,
      frame: { x: V.frame.x, y: top, w: V.frame.w, h: bottom - top },
      head: { ...b.head, box: head },
      chips,
      fanY: head.y + head.h + 16,
    };
  });

  return {
    input,
    fanTurnY,
    frame: { x: V.frame.x, y: frameTop, w: V.frame.w, h: frameBottom - frameTop },
    stems,
    mergeTurnY,
    fusion,
    trunk,
    neck,
    splitTurnY,
    branches,
    height: y - 20 + 10,
  };
}

function Vertical({ spec }) {
  const L = verticalLayout(spec);
  const stemYs = L.stems.map((s) => mid(s.box));
  const lastStemY = stemYs[stemYs.length - 1];
  const headYs = L.branches.map((b) => mid(b.head.box));

  return (
    <svg
      className="arch arch-v"
      viewBox={`0 0 ${V.w} ${L.height}`}
      role="img"
      aria-labelledby="arch-v-title arch-v-desc"
    >
      <title id="arch-v-title">MantaNet architecture</title>
      <desc id="arch-v-desc">{describe(spec)}</desc>
      <Marker id="ax-tip-v" />

      <rect className="ax-frame" x={L.frame.x} y={L.frame.y} width={L.frame.w} height={L.frame.h} rx="12" />
      <text className="ax-frame-k" x={V.box.x} y={L.frame.y + 22}>
        {spec.trunkFrame.title.toUpperCase()}
      </text>
      <text className="ax-frame-n ax-frame-k" x={V.box.x} y={L.frame.y + 38}>
        {spec.trunkFrame.note}
      </text>
      <text className="ax-cap" x={V.box.x} y={L.frame.y + 56}>
        {spec.stemsCaption}
      </text>

      {L.branches.map((b) => (
        <Fragment key={b.key}>
          <rect className="ax-frame" x={b.frame.x} y={b.frame.y} width={b.frame.w} height={b.frame.h} rx="12" />
          <text className="ax-frame-k" x={V.head.x} y={b.frame.y + 22}>
            {b.title.toUpperCase()}
          </text>
        </Fragment>
      ))}

      <g>
        {/* out to the left rail, then one stub per stem */}
        <Edge
          d={ortho([
            [V.cx, L.input.y + L.input.h],
            [V.cx, L.fanTurnY],
            [V.railL, L.fanTurnY],
            [V.railL, lastStemY],
          ])}
        />
        {stemYs.map((y) => (
          <Edge key={`fan-${y}`} d={`M${V.railL},${y} H${V.box.x}`} tip="ax-tip-v" />
        ))}

        {/* back out to the right rail, then down into the fusion point */}
        {stemYs.map((y) => (
          <Edge key={`merge-${y}`} d={`M${V.box.x + V.box.w},${y} H${V.railR}`} />
        ))}
        <Edge
          d={ortho([
            [V.railR, stemYs[0]],
            [V.railR, L.mergeTurnY],
            [V.cx, L.mergeTurnY],
            [V.cx, L.fusion.y],
          ])}
          tip="ax-tip-v"
        />

        <Edge d={`M${V.cx},${L.fusion.y + L.fusion.h} V${L.trunk.y}`} tip="ax-tip-v" />
        <Edge d={`M${V.cx},${L.trunk.y + L.trunk.h} V${L.neck.y}`} tip="ax-tip-v" />

        {/* out to the left rail again, then one stub per task branch */}
        <Edge
          d={ortho([
            [V.cx, L.neck.y + L.neck.h],
            [V.cx, L.splitTurnY],
            [V.railL, L.splitTurnY],
            [V.railL, headYs[headYs.length - 1]],
          ])}
        />
        {L.branches.map((b, i) => (
          <Fragment key={`split-${b.key}`}>
            <Edge d={`M${V.railL},${headYs[i]} H${V.head.x}`} tip="ax-tip-v" />
            <text className="ax-edge-k" x={(V.railL + V.head.x) / 2} y={headYs[i] - 9}>
              {b.edge}
            </text>
          </Fragment>
        ))}

        {L.branches.map((b) => {
          const from = b.head.box.y + b.head.box.h;
          const xs = b.chips.map((c) => cen(c.box));
          if (xs.length === 1) {
            return <Edge key={`out-${b.key}`} d={`M${xs[0]},${from} V${b.chips[0].box.y}`} tip="ax-tip-v" />;
          }
          return (
            <Fragment key={`out-${b.key}`}>
              <Edge d={`M${cen(b.head.box)},${from} V${b.fanY}`} />
              <Edge d={`M${xs[0]},${b.fanY} H${xs[xs.length - 1]}`} />
              {xs.map((x, j) => (
                <Edge key={`outf-${b.key}-${x}`} d={`M${x},${b.fanY} V${b.chips[j].box.y}`} tip="ax-tip-v" />
              ))}
            </Fragment>
          );
        })}
      </g>

      <Box box={L.input} title={spec.input.label} sub={spec.input.sub} />
      {L.stems.map((s) => (
        <Box key={s.key} box={s.box} title={s.label} sub={s.sub} />
      ))}
      <Box box={L.fusion} title={spec.fusion.label} sub={spec.fusion.sub} variant="accent" />
      <Box box={L.trunk} title={spec.trunk.label} sub={spec.trunk.sub} />
      <Box box={L.neck} title={spec.neck.label} sub={spec.neck.sub} />
      {L.branches.map((b) => (
        <Fragment key={`boxes-${b.key}`}>
          <Box box={b.head.box} title={b.head.label} sub={b.head.sub} variant="head" />
          {b.chips.map((c) => (
            <Chip key={c.label} box={c.box} label={c.label} />
          ))}
        </Fragment>
      ))}
    </svg>
  );
}

export default function Pipeline({ spec = ARCHITECTURE }) {
  return (
    <div className="arch-scroll">
      <Horizontal spec={spec} />
      <Vertical spec={spec} />
    </div>
  );
}
