/**
 * Manta silhouette, one flat colour.
 *
 * The prototype's mark carried a second olive dot (#8a9420) beneath the body. At 22px it
 * read as a stray yellow pixel, and it was the source of a fourth hue that spread into
 * the pipeline diagram's "head" nodes for no reason. One solid accent now.
 */
export default function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 3c2.3 0 4.1 1.1 5.6 2.7 1.3 1.4 2.2 3 3.4 3.9.7.5 1.3.7 1.8.7-.4 1-1.3 1.7-2.4 1.9-1.3.2-2.5-.2-3.6-.8.2 1.4-.1 2.8-.9 4-.8 1.2-2 2-3.4 2.3-1.4-.3-2.6-1.1-3.4-2.3-.8-1.2-1.1-2.6-.9-4-1.1.6-2.3 1-3.6.8C3.3 12 2.4 11.3 2 10.3c.5 0 1.1-.2 1.8-.7 1.2-.9 2.1-2.5 3.4-3.9C8.7 4.1 10.5 3 12 3Z"
        fill="#3fc8e4"
      />
    </svg>
  );
}
