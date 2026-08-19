"use client";

/** Admin · Features — per-user feature customisations (no instruction text). */

import { admin, type AdminFeatureRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { Pill, fmtNum, fmtTime } from "../EntityList";

export default function FeaturesSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminFeatureRow>
      title={ar ? "الميزات" : "Features"}
      subtitle={ar ? "تخصيصات الميزات لكل مستخدم — بدون نص التعليمات." : "Per-user feature customisations — instruction text omitted."}
      searchPlaceholder={ar ? "بحث بالبريد أو التصنيف…" : "Search email or category…"}
      emptyTitle={ar ? "لا توجد ميزات" : "No features"}
      emptyHint={ar ? "ستظهر هنا تخصيصات الميزات التي يعدّها المستخدمون." : "Feature customisations set by users will appear here."}
      fetcher={({ q, limit, offset }) => admin.features({ q, limit, offset }).then((r) => r.features)}
      rowKey={(f) => `${f.userId}:${f.slug}`}
      columns={[
        { key: "owner", header: ar ? "المالك" : "Owner", ellip: true, render: (f) => f.userEmail || "—" },
        { key: "slug", header: ar ? "التصنيف" : "Category", render: (f) => <Pill text={f.slug} /> },
        { key: "connectors", header: ar ? "الموصّلات" : "Connectors", num: true, width: "108px", render: (f) => fmtNum(f.connectors) },
        { key: "updated", header: ar ? "آخر تحديث" : "Updated", num: true, width: "168px", render: (f) => fmtTime(f.updatedAt) },
      ]}
    />
  );
}
