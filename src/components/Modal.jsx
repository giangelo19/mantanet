import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Button from "./Button.jsx";

/**
 * A modal dialog, rendered into `document.body`.
 *
 * It exists so that choosing a photo costs no layout. The console used to reveal its frame
 * picker inline, which pushed the frame and everything under it down the page — the exact
 * problem the three-column layout was meant to solve. A dialog is out of flow, so opening
 * and closing it leaves the page behind it untouched.
 *
 * Portalled rather than rendered in place: a dialog nested inside `.panel` would inherit
 * that panel's stacking context and its `overflow`, and could be clipped by the canvas box.
 * `createPortal` is only ever reached when `open` is true, so server rendering — which has
 * no `document` — never calls it.
 *
 * Props: { open, title, onClose, children, labelId }.
 */
export default function Modal({ open, title, onClose, children, labelId = "modal-title" }) {
  const panelRef = useRef(null);
  const returnTo = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    // Remember where focus came from, so closing returns it to the trigger rather than
    // dropping the keyboard user back at the top of the document.
    returnTo.current = document.activeElement;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (returnTo.current instanceof HTMLElement) returnTo.current.focus();
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="modal-back"
      // mousedown, not click: a drag that starts inside the dialog and ends on the backdrop
      // would otherwise close it.
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={labelId} ref={panelRef} tabIndex={-1}>
        <div className="modal-h">
          <h2 id={labelId}>{title}</h2>
          <Button size="sm" onClick={onClose}>Close</Button>
        </div>
        <div className="modal-b">{children}</div>
      </div>
    </div>,
    document.body
  );
}
