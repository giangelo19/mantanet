import { useEffect, useRef } from "react";
import { MODEL_CANVAS, frameAspect } from "../data/frames.js";
import { drawScene } from "../lib/canvas/scene.js";
import { drawOverlay, drawImageLetterboxed } from "../lib/canvas/overlay.js";

/**
 * Props: { frame, img, overlay, opts, caption, overlayInstances }.
 *
 * `frame` carries the FULL, unfiltered instance list and is used only by drawScene, so
 * organisms stay in the image itself whatever the confidence threshold is. The prototype
 * passed the filtered list to both layers, which made organisms vanish from the picture.
 * `overlayInstances` is the confidence-filtered list (each with an `_i` index) and is used
 * only by drawOverlay, via an overlay frame `{ ...frame, instances: overlayInstances ?? frame.instances }`,
 * which carries `frame.semantic` (the per-class masks) through unchanged.
 *
 * The canvas is sized from the frame's NATIVE size (2x for crispness) and its CSS
 * aspect-ratio is set inline from `frameAspect(frame)`, so 16:9 frames are not squashed.
 *
 * `img`, when given, replaces the procedural scene as the base layer but does NOT suppress
 * the overlay — a real exported frame still gets its boxes and masks drawn over the photo.
 * An uploaded image simply arrives with no instances, so nothing is drawn over it.
 */
export default function FrameCanvas({ frame, img, overlay, opts, caption, overlayInstances, fit }) {
  const ref = useRef(null);
  const isImg = typeof HTMLImageElement !== "undefined" && img instanceof HTMLImageElement;
  const o = opts || {};
  // Primitive keys stand in for list identity so the canvas redraws only on real changes.
  const sceneKey = frame ? JSON.stringify([frame.seed, frame.bg, frame.width, frame.height, frame.instances]) : "";
  const overlayKey = JSON.stringify([overlayInstances ?? frame?.instances ?? [], frame?.semantic ?? []]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas && canvas.getContext("2d");
    if (!ctx) return;
    const W = (frame?.width || MODEL_CANVAS.width) * 2;
    const H = (frame?.height || MODEL_CANVAS.height) * 2;
    canvas.width = W;
    canvas.height = H;
    // Base layer: a real photograph when one is loaded, otherwise the procedural scene.
    if (isImg) {
      drawImageLetterboxed(ctx, W, H, img);
    } else if (frame) {
      drawScene(ctx, W, H, frame);
    } else {
      return;
    }

    // Overlay layer: boxes and masks go on top of EITHER base. A real frame with real
    // predictions must still get its overlay — only an upload with no predictions skips it.
    if (overlay && frame) {
      const instances = overlayInstances ?? frame.instances ?? [];
      if (instances.length || frame.semantic?.length) {
        drawOverlay(ctx, W, H, { ...frame, instances }, o);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on primitives, see above
  }, [
    sceneKey, overlayKey, overlay, isImg, isImg ? img : null,
    o.showMasks, o.showBoxes, o.showLabels, o.opacity, o.hot, o.mode,
  ]);

  /**
   * `fit` caps the stage by HEIGHT rather than width, so the frame is visible without
   * scrolling. It cannot be a max-height on the canvas: a canvas scales its bitmap to
   * whatever box it is given, so clamping the height while the width stays 100% would
   * squash the picture. Capping max-width at (height budget x aspect) lets the
   * aspect-ratio rule derive a height that fits, and the ratio comes from the frame's
   * own native size, which differs per JODD frame.
   */
  const ratio = (frame?.width || MODEL_CANVAS.width) / (frame?.height || MODEL_CANVAS.height);
  const boxStyle = fit ? { maxWidth: `calc(var(--stage-max-h) * ${ratio.toFixed(4)})` } : undefined;

  return (
    <div className={fit ? "canvas-box fit" : "canvas-box"} style={boxStyle}>
      <canvas ref={ref} role="img" aria-label={caption} style={{ aspectRatio: frameAspect(frame) }} />
      <div className="canvas-cap">{caption}</div>
    </div>
  );
}
