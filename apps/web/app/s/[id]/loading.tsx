import SharedAnswerSkeleton from "./SharedAnswerSkeleton";

// Route-level loading UI for /s/<id> (public shared-answer view). Server
// component — no "use client". Renders the same skeleton the in-component
// loading branch uses, so the chrome never shifts when the data resolves.
export default function Loading() {
  return <SharedAnswerSkeleton />;
}
