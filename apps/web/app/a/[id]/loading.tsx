import PublicArtifactSkeleton from "./PublicArtifactSkeleton";

// Route-level loading UI for /a/<shareId> (the public shared-artifact reader).
// Server component — no "use client".
//
// Its presence is the fix: without a loading.tsx here the segment inherited
// app/loading.tsx, so a logged-out visitor opening someone's share link was
// shown the signed-in chat skeleton (greeting + composer + starter chips)
// before the artifact arrived.
export default function Loading() {
  return <PublicArtifactSkeleton />;
}
