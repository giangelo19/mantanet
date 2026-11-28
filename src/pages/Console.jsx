import { useState, useRef, useMemo, useEffect, useCallback } from "react";
import {
  FRAMES, organismShare, visibleShares, SHARE_DISPLAY_FLOOR,
  SIM_STAGE_MS, DEFAULT_THRESHOLD, DEFAULT_OPACITY,
} from "../data/frames.js";
import { byId, classLabel } from "../data/classes.js";
import { predictFrame, predictUpload, getHealth } from "../lib/api.js";
import { useFrameImage } from "../lib/useFrameImage.js";
import { score, pct } from "../lib/format.js";
import Panel from "../components/Panel.jsx";
import Pill from "../components/Pill.jsx";
import Tile from "../components/Tile.jsx";
import Button from "../components/Button.jsx";
import Empty from "../components/Empty.jsx";
import Seg from "../components/Seg.jsx";
import Slider from "../components/Slider.jsx";
import Switch from "../components/Switch.jsx";
import Progress from "../components/Progress.jsx";
import StageLine from "../components/StageLine.jsx";
import FrameCanvas from "../components/FrameCanvas.jsx";
import Thumb from "../components/Thumb.jsx";
import DropZone, { takeFile } from "../components/DropZone.jsx";
import Modal from "../components/Modal.jsx";
import Icon from "../components/Icon.jsx";
import TopKChart from "../components/TopKChart.jsx";
import ShareBar from "../components/ShareBar.jsx";
import InstanceTable from "../components/InstanceTable.jsx";

const MODES = [
  { value: "combined", label: "Combined" },
  { value: "detection", label: "Detection" },
  { value: "segmentation", label: "Segmentation" },
];

/**
 * What to say about the checkpoint. `model.checkpoint` is only set when MANTANET_CHECKPOINT
 * names one for this deployment; it is a label, not a loaded file. When an inference
 * service answered, a checkpoint certainly IS attached — on the service's side — and this
 * deployment simply does not know its name, so "none attached" would be wrong.
 */
function checkpointLabel(envelope) {
  if (envelope.model?.checkpoint) return envelope.model.checkpoint;
  if (envelope.source === "model") return "held by the inference service, not named here";
  return "none attached";
}

/**
 * Does this service name itself as a test double? A stand-in that replays
 * src/data/predictions.json is indistinguishable from the real service by its output
 * alone — it reproduces the stored export exactly, because the export is what it replays.
 * The only honest signal is what the service calls itself, so show that, and say plainly
 * when it is not a model.
 */
function looksLikeStandIn(service) {
  const text = `${service?.device ?? ""} ${service?.version ?? ""}`.toLowerCase();
  return /stand-?in|fake|mock|dummy/.test(text);
}

function ServiceLine({ health }) {
  if (!health || health.inferenceUrlConfigured !== true) return null;
  if (health.inferenceReachable !== true) {
    return <p className="flow-note">Service: configured, but not answering.</p>;
  }
  const svc = health.inferenceService;
  const name = [svc?.device, svc?.version].filter(Boolean).join(" · ");
  return (
    <>
      {looksLikeStandIn(svc) && <Pill tone="warn">stand-in, not the model</Pill>}
      <p className="flow-note">Service: {name || "answering, but unnamed"}</p>
    </>
  );
}

function InferenceStatus({ envelope, failure, health }) {
  if (failure) {
    return (
      <>
        <Pill tone="warn">no checkpoint</Pill>
        <p className="flow-note">{failure}</p>
      </>
    );
  }
  if (!envelope) {
    return (
      <>
        <p className="flow-note" style={{ marginTop: 0 }}>
          No run yet. Output source and checkpoint status appear here.
        </p>
        <ServiceLine health={health} />
      </>
    );
  }
  return (
    <>
      {envelope.simulated && <Pill tone="warn">simulated</Pill>}
      <p className="flow-note" style={{ marginTop: 0 }}>Source: {envelope.source ?? "api"}</p>
      <p className="flow-note">Checkpoint: {checkpointLabel(envelope)}</p>
      {envelope.notice && <p className="flow-note">{envelope.notice}</p>}
      <ServiceLine health={health} />
    </>
  );
}

export default function Console() {
  const [frameIdx, setFrameIdx] = useState(0);
  const [upload, setUpload] = useState(null);
  const [uploadError, setUploadError] = useState(null);
  const [chooser, setChooser] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [conf, setConf] = useState(DEFAULT_THRESHOLD);
  const [opacity, setOpacity] = useState(DEFAULT_OPACITY);
  const [showBoxes, setShowBoxes] = useState(true);
  const [showMasks, setShowMasks] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [mode, setMode] = useState("combined");
  const [compare, setCompare] = useState(false);
  const [run, setRun] = useState("idle");
  const [prog, setProg] = useState(0);
  const [stage, setStage] = useState(null);
  const [hot, setHot] = useState(null);
  const [instances, setInstances] = useState([]);
  const [envelope, setEnvelope] = useState(null);
  const [failure, setFailure] = useState(null);
  const [health, setHealth] = useState(null);
  const timers = useRef([]);
  const token = useRef(0);
  // One file input, mounted for the life of the page. It used to live inside the drop
  // zone, which now lives inside a dialog; an input that unmounts with the dialog is
  // unreachable to anything that is not a mouse click on that dialog.
  const fileRef = useRef(null);

  const frame = FRAMES[frameIdx];

  const reset = useCallback(() => {
    token.current += 1;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setRun("idle");
    setProg(0);
    setStage(null);
    setHot(null);
    setInstances([]);
    setEnvelope(null);
    setFailure(null);
  }, []);

  useEffect(() => () => {
    token.current += 1;
    timers.current.forEach(clearTimeout);
  }, []);

  // Stable, because Modal's keydown and focus effect depends on it.
  const closeChooser = useCallback(() => setChooser(false), []);

  // Who is actually behind /api/predict. Asked once, shown in Run status.
  useEffect(() => {
    let alive = true;
    getHealth().then((h) => {
      if (alive) setHealth(h);
    });
    return () => {
      alive = false;
    };
  }, []);

  const pickFrame = (id) => {
    setUpload(null);
    setUploadError(null);
    setFrameIdx(Math.max(0, FRAMES.findIndex((f) => f.id === id)));
    setChooser(false);
    reset();
  };

  const onFile = (file, err) => {
    if (!file) {
      setUploadError(err);
      return;
    }
    setUploadError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      const im = new Image();
      im.onload = () => {
        // Keep the data URL: the inference service needs the actual bytes, and the
        // natural size, since predictions come back as fractions of the frame.
        setUpload({
          img: im,
          name: file.name,
          dataUrl: e.target.result,
          width: im.naturalWidth,
          height: im.naturalHeight,
        });
        setChooser(false);
        reset();
      };
      im.src = e.target.result;
    };
    reader.readAsDataURL(file);
  };

  const start = async () => {
    reset();
    const mine = token.current;
    setRun("busy");
    const animation = new Promise((resolve) => {
      let t = 0;
      SIM_STAGE_MS.forEach((s, i) => {
        timers.current.push(setTimeout(() => {
          setStage(s.key);
          setProg((i / SIM_STAGE_MS.length) * 100);
        }, t));
        t += s.ms;
      });
      timers.current.push(setTimeout(resolve, t));
    });
    const request = upload ? predictUpload(upload.dataUrl, 0) : predictFrame(frame.id, 0);
    const [res] = await Promise.all([request, animation]);
    if (mine !== token.current) return;
    setStage(null);
    setProg(100);
    if (!res || res.ok === false) {
      setFailure(res?.message ?? "The service returned no prediction.");
      setRun("nomodel");
      return;
    }
    setEnvelope(res);
    setInstances(res.instances ?? []);
    setRun("done");
  };

  const kept = useMemo(
    () => instances.map((it, i) => ({ ...it, _i: i })).filter((it) => it.conf >= conf),
    [instances, conf]
  );

  const topk = useMemo(() => {
    const m = new Map();
    kept.forEach((it) => m.set(it.cls, Math.max(m.get(it.cls) || 0, it.conf)));
    return [...m.entries()].map(([cls, c]) => ({ cls, conf: c })).sort((a, b) => b.conf - a.conf).slice(0, 5);
  }, [kept]);

  const opts = useMemo(
    () => ({ showBoxes, showMasks, showLabels, opacity, hot, mode }),
    [showBoxes, showMasks, showLabels, opacity, hot, mode]
  );

  const done = run === "done";
  // Segmentation is per class and independent of the score threshold. Prefer the API
  // envelope; an upload has no bundled frame data to fall back on.
  const semantic = envelope?.semantic ?? (upload ? [] : frame.semantic ?? []);
  // Entries below the display floor get no band and no legend row. The total above is
  // still computed from every entry, so the two always agree with the response.
  const shown = useMemo(() => visibleShares(semantic), [semantic]);

  /**
   * The frame being DISPLAYED, which is not the selected frame when something is
   * uploaded. An upload has its own pixel size, its own segmentation (or none) and no
   * bundled instances, so it needs its own descriptor:
   *
   *   - Canvas size and aspect ratio come from the upload. Passing the selected frame's
   *     size letterboxed the photo inside a canvas of the wrong shape while the boxes
   *     were still drawn as fractions of the whole canvas, so every box sat off the
   *     object it belonged to unless the two aspect ratios happened to match.
   *   - `semantic` comes from the envelope. Passing the selected frame's array painted
   *     that frame's polygons over the uploaded photograph.
   *   - `synthetic: false` keeps drawOverlay out of its procedural-silhouette branch. A
   *     real photograph must never be given an invented mask, and an upload whose
   *     classes all come back with empty polygon arrays would otherwise fall through to
   *     exactly that.
   *
   * The service reports the size it actually decoded, which is authoritative over the
   * browser's own decode; `upload` is the fallback before the first run.
   */
  const view = useMemo(() => {
    if (!upload) return frame;
    return {
      id: "upload",
      scene: "uploaded",
      image: null,
      width: envelope?.size?.width || upload.width,
      height: envelope?.size?.height || upload.height,
      synthetic: false,
      instances: [],
      semantic,
      seed: 0,
      bg: "sediment",
    };
  }, [upload, frame, semantic, envelope?.size?.width, envelope?.size?.height]);

  // Exported frames carry an `image` path; a frame without one falls back to the
  // procedural scene. An upload always takes precedence over the selected frame.
  const frameImg = useFrameImage(upload ? null : frame);
  const img = upload ? upload.img : frameImg;
  const scene = (extra) => (
    <FrameCanvas frame={view} img={img} overlayInstances={kept} {...extra} />
  );
  const caption = upload ? "Uploaded frame" : `${frame.id} · ${frame.scene}`;
  const top = topk[0];

  return (
    <main className="wrap wide">
      <div className="console">
        {/* Left: what to do, and how to read what comes back. */}
        <div className="rail rail-guide">
          <Panel title="How to use this">
            <ol className="steps">
              <li>
                Press <b>Choose photo</b>, above the frame, to upload a JPG or PNG or to take
                one of the {FRAMES.length} JODD test-split frames. You can also drag an image
                straight onto the frame.
              </li>
              <li>
                Press <b>Predict</b>. Detection and segmentation come back from one forward pass.
              </li>
              <li>
                Use the controls to change what is drawn. The score threshold decides which
                detections are kept; nothing is re-run.
              </li>
            </ol>
            <p className="flow-note">
              Demo frames are stored output, run offline on the test split. An upload is predicted
              live and needs an inference service attached.
            </p>
          </Panel>
          <Panel title="Reading the overlay">
            <ul className="notes">
              <li>A labelled box is one detection, with its class and score.</li>
              <li>
                A colored tint is the segmentation mask. It labels every pixel with a class, so
                two animals of the same class share one tint — the mask is per class, not per
                instance.
              </li>
              <li>
                A tint with no box, or a box over an untinted region, is normal: the two heads
                decide separately.
              </li>
            </ul>
          </Panel>
        </div>

        {/* Middle: the frame, its actions, and the results underneath. */}
        <div className="stage-col">
          <Panel
            title={upload ? upload.name : frame.id}
            pill={upload ? "your upload" : "JODD test split"}
            action={
              <Button variant="accent" onClick={() => setChooser(true)} ariaHasPopup="dialog">
                <Icon name="image" />
                Choose photo
              </Button>
            }
          >
            <div
              className={dragOver ? "stage-wrap over" : "stage-wrap"}
              onDragOver={(e) => {
                e.preventDefault();
                if (run !== "busy") setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (run !== "busy") takeFile(e.dataTransfer.files[0], onFile);
              }}
            >
              {/* The one file input for the page. Hidden, never unmounted. */}
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png"
                hidden
                aria-label="Choose an image file"
                disabled={run === "busy"}
                onChange={(e) => {
                  takeFile(e.target.files[0], onFile);
                  e.target.value = "";
                }}
              />

              {compare ? (
                <div className="compare">
                  <FrameCanvas frame={view} img={img} overlay={false} caption="Input" />
                  {scene({ overlay: done, opts, caption: done ? "Prediction" : "Not run yet" })}
                </div>
              ) : (
                scene({ overlay: done, opts, caption, fit: true })
              )}

              {/* Predict sits under the frame: it is the last thing you do, after choosing
                  the photo at the top and before reading the results below it. */}
              <div className="run-row">
                <Button variant="primary" onClick={start} disabled={run === "busy"}>
                  {run === "busy" ? "Running" : "Predict"}
                </Button>
                <div style={{ flex: "1 1 160px", minWidth: 120 }}><Progress value={prog} /></div>
                <StageLine stages={SIM_STAGE_MS} current={run === "busy" ? stage : null}
                  complete={run === "done" || run === "nomodel"} />
              </div>

              {/* A drag onto the frame can be refused too, so the message has to exist
                  outside the dialog — but not twice over while the dialog is open. */}
              {uploadError && !chooser && <p className="flow-note" role="alert">{uploadError}</p>}
            </div>
          </Panel>

          <Modal
            open={chooser}
            title="Choose a photo"
            labelId="photo-chooser"
            onClose={closeChooser}
          >
            <DropZone
              onFile={onFile}
              onBrowse={() => fileRef.current?.click()}
              fileName={upload?.name}
              disabled={run === "busy"}
            />
            {uploadError && <p className="flow-note" role="alert">{uploadError}</p>}
            <div>
              <div className="eyebrow" style={{ marginBottom: "var(--s-2)" }}>
                Demo frames · JODD test split
              </div>
              <div className="chooser-grid">
                {FRAMES.map((f) => (
                  <Thumb key={f.id} frame={f} active={!upload && f.id === frame.id} onPick={pickFrame} />
                ))}
              </div>
            </div>
          </Modal>

          {run === "nomodel" && (
            <Panel>
              <Pill tone="warn">No model attached</Pill>
              <p className="flow-note">{failure}</p>
            </Panel>
          )}

          {done && (
            <>
              <div className="cols c2">
                <Tile label="Instances" value={kept.length} sub={`at score ≥ ${conf.toFixed(2)}`} />
                <Tile label="Organism pixels" value={pct(organismShare(semantic))} sub="of the frame" />
              </div>
              <div className="cols c2">
                <Panel title="Top classes in frame">
                  {top ? (
                    <>
                      <div className="verdict" style={{ marginBottom: "var(--s-4)" }}>
                        <span className="top1">{classLabel(top.cls)}<small>{score(top.conf)}</small></span>
                        <span className="flow-note" style={{ margin: 0 }}>{byId(top.cls).common}</span>
                      </div>
                      <TopKChart rows={topk} />
                    </>
                  ) : (
                    <Empty>Nothing scores above {conf.toFixed(2)}. Lower the threshold.</Empty>
                  )}
                </Panel>
                <Panel title="Mask composition" pill="per class, not per instance">
                  {shown.length ? (
                    <>
                      <ShareBar semantic={shown} />
                      {/* Without this, a class that the threshold filtered out of the
                          instance table still appears here, and it reads as a bug. */}
                      <p className="flow-note">
                        The segmentation head labels every pixel with a class, so these shares do not move with
                        the score threshold and a class may appear here without appearing in the instance table.
                      </p>
                    </>
                  ) : semantic.length ? (
                    <Empty>
                      Every predicted class covers less than {SHARE_DISPLAY_FLOOR}% of the frame, which is
                      too little to chart.
                    </Empty>
                  ) : (
                    <Empty>No segmentation output for this frame.</Empty>
                  )}
                </Panel>
              </div>
              {kept.length > 0 && (
                <Panel title="Instances">
                  <div style={{ overflowX: "auto" }}>
                    <InstanceTable instances={kept} hot={hot} onHot={setHot} width={view.width} height={view.height} />
                  </div>
                </Panel>
              )}
            </>
          )}

          {run === "idle" && (
            <div className="empty-card">
              <Empty>Results appear here: top-1 class, the top-5 chart, mask composition and the instance table.</Empty>
            </div>
          )}
        </div>

        {/* Right: everything that changes what is drawn, nothing that changes the prediction. */}
        <div className="rail rail-tune">
          <Panel title="Adjustments">
            <Slider id="conf" label="Score threshold" value={conf} min={0.05} max={0.95} step={0.05}
              onChange={setConf} format={(v) => v.toFixed(2)} />
            <Slider id="op" label="Mask opacity" value={opacity} min={0.1} max={0.9} step={0.05}
              onChange={setOpacity} format={(v) => `${Math.round(v * 100)}%`} />
          </Panel>
          {/* Which head is drawn and what it draws are the same question, so the mode
              switch belongs with the layer toggles rather than in a panel of its own. */}
          <Panel title="Overlay">
            <div className="field">
              <div className="eyebrow" style={{ marginBottom: "var(--s-2)" }}>Heads shown</div>
              <Seg options={MODES} value={mode} onChange={setMode} label="Display mode" />
            </div>
            <Switch id="sw-box" label="Bounding boxes" checked={showBoxes} onChange={setShowBoxes} />
            <Switch id="sw-mask" label="Segmentation mask" checked={showMasks} onChange={setShowMasks} />
            <Switch id="sw-lab" label="Class labels" checked={showLabels} onChange={setShowLabels} />
            <Switch id="sw-cmp" label="Compare with original" checked={compare} onChange={setCompare} />
          </Panel>
          <Panel title="Run status">
            <InferenceStatus envelope={envelope} failure={failure} health={health} />
          </Panel>
        </div>
      </div>
    </main>
  );
}
