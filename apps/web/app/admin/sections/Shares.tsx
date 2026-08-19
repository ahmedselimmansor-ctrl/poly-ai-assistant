"use client";

/** Admin · Shares — public share snapshots (the data-exposure surface). */

import { admin, type AdminShareRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { shortId, fmtTime } from "../EntityList";

export default function SharesSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminShareRow>
      title={ar ? "المشاركات العامة" : "Shares"}
      subtitle={ar ? "لقطات المشاركة العامة — سطح تعرّض البيانات." : "Public share snapshots — the data-exposure surface."}
      searchPlaceholder={ar ? "بحث بالعنوان أو البريد…" : "Search title or email…"}
      emptyTitle={ar ? "لا توجد مشاركات" : "No shares"}
      emptyHint={ar ? "ستظهر هنا الروابط المشاركة خارج مساحة العمل." : "Links shared outside the workspace will appear here."}
      fetcher={({ q, limit, offset }) => admin.shares({ q, limit, offset }).then((r) => r.shares)}
      rowKey={(s) => s.id}
      columns={[
        { key: "id", header: ar ? "المعرّف" : "ID", mono: true, width: "96px", render: (s) => shortId(s.id) },
        { key: "owner", header: ar ? "المالك" : "Owner", ellip: true, render: (s) => s.userEmail || (ar ? "مجهول" : "anonymous") },
        { key: "title", header: ar ? "العنوان" : "Title", ellip: true, render: (s) => s.title || "—" },
        { key: "created", header: ar ? "التاريخ" : "Created", num: true, width: "168px", render: (s) => fmtTime(s.createdAt) },
      ]}
    />
  );
}
