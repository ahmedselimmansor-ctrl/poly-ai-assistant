"use client";

import { useParams } from "next/navigation";
import FeatureSkeleton from "./FeatureSkeleton";

// Instant Suspense fallback shown the moment a user navigates to a feature
// studio, before the route's data resolves. Client component so it can read the
// [slug] param and render the modality-matching skeleton (image/presentation
// have a sidebar) instead of one generic shell.
export default function Loading() {
  const { slug } = useParams<{ slug: string }>();
  return <FeatureSkeleton slug={slug} />;
}
