import type { ReactElement } from "react";

// Shared line-icon set for the public marketing pages (Product / Pricing /
// About). Clean 24px stroke icons that inherit color from .mkt-card-ic (cyan),
// replacing the old emoji glyphs for a more professional, consistent look.

function svg(children: ReactElement | ReactElement[]): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const MktIcon: Record<string, ReactElement> = {
  // Multi-model chat
  chat: svg(<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />),
  // Projects (stacked project cards)
  projects: svg(
    [
      <path key="a" d="M20 17a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.9a2 2 0 0 1-1.69-.9l-.81-1.2a2 2 0 0 0-1.67-.9H8a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2Z" />,
      <path key="b" d="M2 8v11a2 2 0 0 0 2 2h14" />,
    ],
  ),
  // Image & video (media): image frame with a play-triangle overlay for the video half
  media: svg(
    [
      <rect key="a" width="18" height="18" x="3" y="3" rx="2" ry="2" />,
      <circle key="b" cx="8.5" cy="8.5" r="1.5" />,
      <path key="c" d="M3 17.5 8 13l3 2.5" />,
      <path key="d" d="m14 11 4 2.5-4 2.5z" />,
    ],
  ),
  // Image generation (picture)
  image: svg(
    [
      <rect key="a" width="18" height="18" x="3" y="3" rx="2" ry="2" />,
      <circle key="b" cx="9" cy="9" r="2" />,
      <path key="c" d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />,
    ],
  ),
  // Video generation (play in frame)
  video: svg(
    [
      <rect key="a" width="18" height="14" x="3" y="5" rx="2" ry="2" />,
      <path key="b" d="m10 9 5 3-5 3z" />,
    ],
  ),
  // Presentations / Slides (deck)
  slides: svg(
    [
      <rect key="a" width="18" height="12" x="3" y="4" rx="2" />,
      <path key="b" d="M12 16v4" />,
      <path key="c" d="M8 20h8" />,
    ],
  ),
  // Cited answers (quote)
  quote: svg(
    [
      <path key="a" d="M9 7H5a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v2a2 2 0 0 1-2 2" />,
      <path key="b" d="M19 7h-4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v2a2 2 0 0 1-2 2" />,
    ],
  ),
  // Sparkle / AI accent (image & video studios, generation)
  sparkle: svg(
    [
      <path key="a" d="M12 3v4M12 17v4M3 12h4M17 12h4" />,
      <path key="b" d="M12 8a4 4 0 0 0 4 4 4 4 0 0 0-4 4 4 4 0 0 0-4-4 4 4 0 0 0 4-4Z" />,
    ],
  ),
  // Deep Research (search / scope)
  research: svg(
    [
      <circle key="a" cx="11" cy="11" r="7" />,
      <path key="b" d="m21 21-4.3-4.3" />,
    ],
  ),
  // Agent Mode (bot)
  agent: svg(
    [
      <path key="a" d="M12 8V4H8" />,
      <rect key="b" width="16" height="12" x="4" y="8" rx="2" />,
      <path key="c" d="M2 14h2" />,
      <path key="d" d="M20 14h2" />,
      <path key="e" d="M15 13v2" />,
      <path key="f" d="M9 13v2" />,
    ],
  ),
  // Arabic + English / RTL (globe)
  globe: svg(
    [
      <circle key="a" cx="12" cy="12" r="10" />,
      <path key="b" d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />,
      <path key="c" d="M2 12h20" />,
    ],
  ),
  // Credits pool (wallet)
  wallet: svg(
    [
      <path key="a" d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1" />,
      <path key="b" d="M3 6v13a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1v-4" />,
    ],
  ),
  // Predictable (bar chart)
  chart: svg(
    [
      <line key="a" x1="12" x2="12" y1="20" y2="10" />,
      <line key="b" x1="18" x2="18" y1="20" y2="4" />,
      <line key="c" x1="6" x2="6" y1="20" y2="16" />,
    ],
  ),
  // More models as you grow (trending up)
  growth: svg(
    [
      <polyline key="a" points="22 7 13.5 15.5 8.5 10.5 2 17" />,
      <polyline key="b" points="16 7 22 7 22 13" />,
    ],
  ),
  // Many models (layers)
  layers: svg(
    [
      <path key="a" d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />,
      <path key="b" d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />,
      <path key="c" d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />,
    ],
  ),
  // Context (folder)
  folder: svg(<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />),
  // Privacy (shield with check)
  shield: svg(
    [
      <path key="a" d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />,
      <path key="b" d="m9 12 2 2 4-4" />,
    ],
  ),
  // Calm by design (compass)
  compass: svg(
    [
      <circle key="a" cx="12" cy="12" r="10" />,
      <polygon key="b" points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />,
    ],
  ),
  // Use cases / goals (target)
  target: svg(
    [
      <circle key="a" cx="12" cy="12" r="10" />,
      <circle key="b" cx="12" cy="12" r="6" />,
      <circle key="c" cx="12" cy="12" r="2" />,
    ],
  ),
  // Models / intelligence (brain)
  brain: svg(
    [
      <path key="a" d="M12 5a3 3 0 0 0-5.99.14 3 3 0 0 0-2.34 4.6 3 3 0 0 0 .5 4.31A3 3 0 0 0 6 19a3 3 0 0 0 6 .5" />,
      <path key="b" d="M12 5a3 3 0 0 1 5.99.14 3 3 0 0 1 2.34 4.6 3 3 0 0 1-.5 4.31A3 3 0 0 1 18 19a3 3 0 0 1-6 .5" />,
      <path key="c" d="M12 5v14.5" />,
    ],
  ),
  // Effects / creative (palette)
  palette: svg(
    [
      <path key="a" d="M12 2a10 10 0 0 0 0 20 2.5 2.5 0 0 0 2-4 2.5 2.5 0 0 1 2-4h1.5a4.5 4.5 0 0 0 4.5-4.5A10 10 0 0 0 12 2Z" />,
      <circle key="b" cx="7.5" cy="10.5" r="1" />,
      <circle key="c" cx="12" cy="7.5" r="1" />,
      <circle key="d" cx="16.5" cy="10.5" r="1" />,
    ],
  ),
  // Writing (pen)
  pen: svg(
    [
      <path key="a" d="M12 20h9" />,
      <path key="b" d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />,
    ],
  ),
  // Coding & development (code brackets)
  code: svg(
    [
      <polyline key="a" points="16 18 22 12 16 6" />,
      <polyline key="b" points="8 6 2 12 8 18" />,
    ],
  ),
  // Research & academia (flask)
  flask: svg(
    [
      <path key="a" d="M9 3h6" />,
      <path key="b" d="M10 3v6.5L5 18a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-8.5V3" />,
      <path key="c" d="M7.5 14h9" />,
    ],
  ),
  // Files & analysis (table)
  table: svg(
    [
      <rect key="a" width="18" height="16" x="3" y="4" rx="2" />,
      <path key="b" d="M3 10h18" />,
      <path key="c" d="M9 4v16" />,
    ],
  ),
  // Terms / document (doc with lines)
  doc: svg(
    [
      <path key="a" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />,
      <path key="b" d="M14 2v6h6" />,
      <path key="c" d="M8 13h8" />,
      <path key="d" d="M8 17h6" />,
    ],
  ),
  // Refund (return / undo arrow)
  refund: svg(
    [
      <path key="a" d="M9 14 4 9l5-5" />,
      <path key="b" d="M4 9h11a5 5 0 0 1 0 10h-4" />,
    ],
  ),
};
