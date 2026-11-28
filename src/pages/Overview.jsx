import { DATASET, THESIS } from "../data/model.js";
import { HEADLINE } from "../data/results.js";
import { CLASS_COUNT, classLabel } from "../data/classes.js";
import {
  frameById,
  organismShare,
  DEFAULT_THRESHOLD,
  DEFAULT_OPACITY,
} from "../data/frames.js";
import { useFrameImage } from "../lib/useFrameImage.js";
import { count, metric, pct, scoreShort } from "../lib/format.js";
import Button from "../components/Button.jsx";
import Pill from "../components/Pill.jsx";
import Pipeline from "../components/Pipeline.jsx";
import Tile from "../components/Tile.jsx";
import FrameCanvas from "../components/FrameCanvas.jsx";

/**
 * The hero frame.
 *
 * A real JODD test-split frame carrying real exported predictions — the same data the
 * console draws, through the same canvas component. Nothing here is illustrative: the
 * boxes, the mask and the score all come from `predictions.json`.
 *
 * JODD-07 is the choice because it is 16:9 (which suits a hero panel, and quietly makes
 * the point that these frames are not one aspect ratio) and because its two confident
 * detections read instantly at a glance instead of becoming a thicket of boxes.
 */
const HERO = frameById("JODD-07");
const HERO_OPTS = {
  showBoxes: true,
  showMasks: true,
  showLabels: true,
  opacity: DEFAULT_OPACITY,
  mode: "combined",
};

export default function Overview() {
  // The same filter the console applies by default, so the hero shows what a visitor
  // sees when they open it and press Run.
  const kept = (HERO.instances ?? [])
    .map((it, i) => ({ ...it, _i: i }))
    .filter((it) => it.conf >= DEFAULT_THRESHOLD);
  const lead = kept[0];
  const img = useFrameImage(HERO);

  return (
    <main>
      <div className="wrap">
        <section className="hero-split">
          <div className="hero-copy">
            <div className="eyebrow">CMSC 199.2 &middot; UP Tacloban College</div>
            <h1>Every organism, <em>every pixel</em></h1>
            <p className="lead">
              MantaNet runs detection and segmentation on deep-sea dive footage. It draws a box around each
              organism, outlines the pixels that belong to it, and names what it is.
            </p>
            <Button variant="primary" to="/console">Open the console</Button>
            <div className="meta-row">
              <Pill>Boxes</Pill>
              <Pill>Pixel masks</Pill>
              <Pill>Class labels</Pill>
              <Pill>Confidence scores</Pill>
            </div>
          </div>

          <figure className="hero-figure" style={{ margin: 0 }}>
            <FrameCanvas
              frame={HERO}
              img={img}
              overlay
              overlayInstances={kept}
              opts={HERO_OPTS}
              caption={`${HERO.id} · ${HERO.scene}`}
            />
            <figcaption className="hero-cap">
              <span className="hero-cap-k">
                Real output from the exported checkpoint, drawn by the same canvas the console uses
              </span>
              <span className="hero-cap-n">
                <span>
                  {kept.length} {kept.length === 1 ? "detection" : "detections"} at score &ge;{" "}
                  {DEFAULT_THRESHOLD.toFixed(2)}
                </span>
                {lead ? (
                  <>
                    <span className="sep">&middot;</span>
                    <span>
                      top {classLabel(lead.cls)} {scoreShort(lead.conf)}
                    </span>
                  </>
                ) : null}
                <span className="sep">&middot;</span>
                <span>{pct(organismShare(HERO.semantic))} of pixels labelled</span>
              </span>
            </figcaption>
          </figure>
        </section>
      </div>

      <section className="band"><div className="wrap">
        <div className="sec-head"><h2>Architecture</h2></div>
        <Pipeline />
      </div></section>

      <section className="band"><div className="wrap">
        <div className="sec-head"><h2>About this work</h2></div>
        <div className="about-split">
          <div>
            <p className="lead">
              MantaNet is an undergraduate thesis by {THESIS.author}, in {THESIS.degree} at the{" "}
              {THESIS.institution}. It asks whether <b>one convolutional network can do two jobs at once</b> on
              deep-sea survey frames: find each organism, and label every pixel.
            </p>
            <p className="lead">
              Most detectors read a frame once. MantaNet reads <b>three color-corrected versions of the same frame</b>{" "}
              and merges them early, so detection and segmentation share one backbone and one forward pass.{" "}
              <b>This site is the deployed half of that work.</b> It puts the model output beside the frame it
              came from, so you can see what it found without reading evaluation tables.
            </p>
            <p className="flow-note">
              Scope: convolutional networks only, no transformers. Trained and evaluated on the JODD dive-frame
              dataset, {count(DATASET.images)} frames across {CLASS_COUNT} organism classes, still images only. It
              does not attempt biological or ecological interpretation.
            </p>
          </div>
          <div>
            <div className="stat-lead">
              <Tile lead label="AP 50-95" value={metric(HEADLINE.ap)} sub={`detection, ${HEADLINE.split}`} />
              <Tile lead label="mIoU" value={metric(HEADLINE.miou)} sub="segmentation, 21 classes including background" />
            </div>
          </div>
        </div>
      </div></section>
    </main>
  );
}
