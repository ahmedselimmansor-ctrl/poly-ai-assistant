import ArtifactsSkeleton from "./ArtifactsSkeleton";

// Route-level loading UI for /artifacts (the artifact library). Server
// component — no "use client".
//
// This file exists to STOP the inheritance: without it App Router falls back to
// the nearest ancestor, app/loading.tsx, which is the home/chat skeleton — a
// greeting, a 132px composer and starter chips in front of a page that is
// actually a card grid.
export default function Loading() {
  return <ArtifactsSkeleton />;
}
