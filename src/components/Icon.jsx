/**
 * The project's only icon set.
 *
 * Three glyphs, and only three. Two are structural — the pipeline connector and the
 * stage-line separator. Both were text characters before ("→" and "›"), which meant they
 * picked up the font's own metrics and sat off the line they were meant to connect. The
 * third, `image`, labels the console's "Choose photo" button, where a picture of a picture
 * says in one glance what the words take a moment to say.
 *
 * One size (16), one stroke (1.5), always `currentColor`, so an icon takes the colour of
 * the text role it sits in and never gets a colour of its own.
 */
const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

const PATHS = {
  "arrow-right": <path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5" {...STROKE} />,
  "chevron-right": <path d="M6.5 4 10 8l-3.5 4" {...STROKE} />,
  image: (
    <>
      <rect x="2" y="3" width="12" height="10" rx="1.5" {...STROKE} />
      <circle cx="5.75" cy="6.25" r="1" {...STROKE} />
      <path d="M2.4 11.2 6 7.9l2.3 2.1L10.6 8l3 3.1" {...STROKE} />
    </>
  ),
};

export default function Icon({ name, size = 16, className }) {
  const glyph = PATHS[name];
  if (!glyph) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={className}
      aria-hidden="true"
      focusable="false"
      style={{ display: "block", flex: "0 0 auto" }}
    >
      {glyph}
    </svg>
  );
}
