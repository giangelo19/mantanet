import Pill from "./Pill.jsx";

/**
 * Props: { title, pill, pillTone, action, children, as }.
 *
 * `action` is a control that belongs to the panel as a whole, pushed to the right-hand end
 * of the header row — the console's "Choose photo" button sits there, beside the name of
 * the frame it would replace.
 */
export default function Panel({ title, pill, pillTone, action, children, as: Tag = "section" }) {
  return (
    <Tag className="panel">
      {title ? (
        <div className="panel-h">
          <h3>{title}</h3>
          {pill ? <Pill tone={pillTone}>{pill}</Pill> : null}
          {action ? <div className="act">{action}</div> : null}
        </div>
      ) : null}
      <div className="panel-b">{children}</div>
    </Tag>
  );
}
