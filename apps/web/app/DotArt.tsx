import { BARRIER, barrierField, type Dots, halftone, WORDMARK, wordmarkField } from "@/lib/dots";

// Computed once per server process: the pictures never change.
const barrier = halftone(barrierField, BARRIER.cols, BARRIER.rows, 8);
const wordmark = halftone(wordmarkField, WORDMARK.cols, WORDMARK.rows, 6);

function Art({ dots, className }: { dots: Dots; className: string }) {
  return (
    <svg className={`dot-art ${className}`} viewBox={`0 0 ${dots.width} ${dots.height}`} aria-hidden="true" focusable="false">
      {dots.layers.map((l) => (
        <path key={l.d} d={l.path} strokeWidth={l.d} />
      ))}
    </svg>
  );
}

/** A raised toll barrier in halftone dots. Decorative. */
export const Barrier = () => <Art dots={barrier} className="barrier" />;

/** The name in halftone dots, for the footer. Decorative: the footer text names the site. */
export const Wordmark = () => <Art dots={wordmark} className="wordmark" />;
