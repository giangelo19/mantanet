import { useEffect, useState } from "react";

/**
 * Load a frame's photograph, when it has one.
 *
 * Every exported frame carries `image: "/frames/JODD-01.jpg"`, and this hook supplies the
 * decoded element. A frame with no `image` is drawn procedurally instead, which is now
 * only a fallback path (see docs/MODEL-SETUP.md).
 *
 * Decode failures resolve to null rather than throwing, so a missing file degrades to the
 * procedural scene instead of a blank canvas.
 *
 * @param {{image?: string}|null} frame
 * @returns {HTMLImageElement|null}
 */
export function useFrameImage(frame) {
  const src = frame?.image ?? null;
  const [img, setImg] = useState(null);

  useEffect(() => {
    if (!src) {
      setImg(null);
      return;
    }
    let live = true;
    const el = new Image();
    el.decoding = "async";
    el.onload = () => {
      if (live) setImg(el);
    };
    el.onerror = () => {
      if (live) setImg(null);
    };
    el.src = src;
    return () => {
      live = false;
    };
  }, [src]);

  return src ? img : null;
}
