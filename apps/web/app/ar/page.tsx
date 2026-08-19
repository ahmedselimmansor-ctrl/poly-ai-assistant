import { redirect } from "next/navigation";

// Bare /ar has no page of its own, so send it to the Arabic product overview
// (the primary landing surface) so /ar stops 404-ing. The /ar layout still
// wraps the destination with the RTL Arabic chrome.
export default function ArabicIndex() {
  redirect("/ar/product");
}
