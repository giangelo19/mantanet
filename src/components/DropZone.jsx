import { useState } from "react";
import Button from "./Button.jsx";

const ACCEPTED = ["image/jpeg", "image/jpg", "image/png"];
const REJECTED = "Only JPG and PNG are supported.";

/**
 * Validate a dropped or chosen file and hand it on, or report why it was refused.
 *
 * Exported because three places take a file — this component, the console's canvas stage,
 * and the console's own hidden `<input type="file">` — and they must agree on what is
 * accepted. One list, one message.
 */
export function takeFile(file, onFile) {
  if (!file) return;
  if (ACCEPTED.includes(file.type)) onFile(file, null);
  else onFile(null, REJECTED);
}

/**
 * Props: { onFile, onBrowse, fileName, disabled }.
 *
 * A drop target and a button, nothing more. It does NOT own the file input: the console
 * keeps one hidden `<input type="file">` mounted at all times and passes `onBrowse` to
 * open it. That matters because this component now lives inside a dialog — an input that
 * unmounted with the dialog would be unreachable to anything but a mouse.
 */
export default function DropZone({ onFile, onBrowse, fileName, disabled }) {
  const [over, setOver] = useState(false);

  return (
    <div
      className={over ? "drop over" : "drop"}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) takeFile(e.dataTransfer.files[0], onFile);
      }}
    >
      <h3>Drop a frame here</h3>
      <div className="drop-row">
        <p>JPG, JPEG or PNG</p>
        <Button size="sm" disabled={disabled} onClick={onBrowse}>
          Browse files
        </Button>
      </div>
      {fileName ? <p className="mono">{fileName}</p> : null}
    </div>
  );
}
