import { Link } from "react-router-dom";

/**
 * Props: { children, onClick, href, to, variant, size, disabled, type, ariaHasPopup }.
 *
 * `variant`: `"primary"` is the filled accent, and there is one per view. `"accent"` is the
 * outlined accent, a step below it, for a second real action that must not compete with the
 * filled one.
 *
 * `ariaHasPopup` is forwarded to the rendered `<button>` as `aria-haspopup`, for a button
 * that opens a dialog rather than navigating. The `<Link>` and `<a>` branches do not take
 * it: a link that opens a dialog is a button.
 */
export default function Button({
  children, onClick, href, to, variant, size, disabled, type, ariaHasPopup,
}) {
  const cls = [
    "btn",
    variant === "primary" && "primary",
    variant === "accent" && "accent",
    size === "sm" && "sm",
  ]
    .filter(Boolean)
    .join(" ");
  // A disabled link becomes a real disabled button, never a dead anchor.
  if (to && !disabled) {
    return (
      <Link className={cls} to={to} onClick={onClick}>
        {children}
      </Link>
    );
  }
  if (href && !disabled) {
    return (
      <a className={cls} href={href} onClick={onClick}>
        {children}
      </a>
    );
  }
  return (
    <button
      className={cls}
      type={type ?? "button"}
      onClick={onClick}
      disabled={disabled}
      aria-haspopup={ariaHasPopup}
    >
      {children}
    </button>
  );
}
