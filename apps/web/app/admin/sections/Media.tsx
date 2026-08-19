"use client";

/** Admin · Media — every image/video generation asset (metadata only). */

import { admin, type AdminMediaRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { Pill, statusTone, fmtBytes, fmtTime } from "../EntityList";

export default function MediaSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminMediaRow>
      title={ar ? "الوسائط" : "Media"}
      subtitle={ar ? "كل الصور والفيديوهات المولّدة — بيانات وصفية فقط." : "Every generated image and video — metadata only."}
      searchPlaceholder={ar ? "بحث بالبريد أو النص أو الموديل…" : "Search email, prompt, or model…"}
      emptyTitle={ar ? "لا توجد وسائط" : "No media"}
      emptyHint={ar ? "ستظهر هنا الصور والفيديوهات التي ينشئها المستخدمون." : "Images and videos created by users will appear here."}
      fetcher={({ q, filters, limit, offset }) =>
        admin.media({ q, kind: filters.kind, limit, offset }).then((r) => r.media)
      }
      rowKey={(m) => m.id}
      filters={[
        {
          key: "kind",
          label: ar ? "النوع" : "Type",
          options: [
            { value: "", label: ar ? "الكل" : "All" },
            { value: "image", label: ar ? "صورة" : "Image" },
            { value: "video", label: ar ? "فيديو" : "Video" },
          ],
        },
      ]}
      columns={[
        { key: "kind", header: ar ? "النوع" : "Type", width: "84px", render: (m) => <Pill text={m.kind} /> },
        { key: "owner", header: ar ? "المالك" : "Owner", ellip: true, render: (m) => m.userEmail || "—" },
        { key: "model", header: ar ? "الموديل" : "Model", mono: true, ellip: true, render: (m) => m.model || "—" },
        { key: "prompt", header: ar ? "النص" : "Prompt", ellip: true, render: (m) => m.prompt || "—" },
        { key: "status", header: ar ? "الحالة" : "Status", width: "110px", render: (m) => <Pill text={m.status} tone={statusTone(m.status)} /> },
        { key: "size", header: ar ? "الحجم" : "Size", num: true, width: "92px", render: (m) => fmtBytes(m.sizeBytes) },
        { key: "created", header: ar ? "التاريخ" : "Created", num: true, width: "168px", render: (m) => fmtTime(m.createdAt) },
      ]}
    />
  );
}
