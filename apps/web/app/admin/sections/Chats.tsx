"use client";

/** Admin · Chats — chat sessions (metadata only; message bodies never listed). */

import { admin, type AdminChatRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { Pill, statusTone, fmtNum, fmtTime } from "../EntityList";

// Map the raw feature slug to a readable, localized label (mirrors the filter
// options) so the column shows "Presentation", not "presentation".
const FEATURE_LABELS: Record<string, [string, string]> = {
  image: ["Image", "صورة"],
  video: ["Video", "فيديو"],
  presentation: ["Presentation", "عرض تقديمي"],
};
function featureLabel(slug: string, ar: boolean): string {
  const m = FEATURE_LABELS[slug];
  return m ? (ar ? m[1] : m[0]) : slug;
}

export default function ChatsSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminChatRow>
      title={ar ? "المحادثات" : "Chats"}
      subtitle={ar ? "جلسات المحادثة — بيانات وصفية فقط، بدون نص الرسائل." : "Chat sessions — metadata only, message bodies never listed."}
      searchPlaceholder={ar ? "بحث بالعنوان أو البريد…" : "Search title or email…"}
      emptyTitle={ar ? "لا توجد محادثات" : "No chats"}
      emptyHint={ar ? "ستظهر هنا جلسات المحادثة التي ينشئها المستخدمون." : "Chat sessions created by users will appear here."}
      fetcher={({ q, filters, limit, offset }) =>
        admin.chats({ q, feature: filters.feature, deleted: filters.deleted, limit, offset }).then((r) => r.chats)
      }
      rowKey={(c) => c.id}
      filters={[
        {
          key: "feature",
          label: ar ? "الميزة" : "Feature",
          options: [
            { value: "", label: ar ? "الكل" : "All" },
            { value: "image", label: ar ? "صورة" : "Image" },
            { value: "video", label: ar ? "فيديو" : "Video" },
            { value: "presentation", label: ar ? "عرض تقديمي" : "Presentation" },
          ],
        },
        {
          key: "deleted",
          label: ar ? "الحالة" : "State",
          options: [
            { value: "", label: ar ? "الكل" : "All" },
            { value: "0", label: ar ? "نشطة" : "Active" },
            { value: "1", label: ar ? "محذوفة" : "Deleted" },
          ],
        },
      ]}
      columns={[
        { key: "title", header: ar ? "العنوان" : "Title", ellip: true, render: (c) => c.title || (ar ? "بدون عنوان" : "Untitled") },
        { key: "owner", header: ar ? "المالك" : "Owner", ellip: true, render: (c) => c.userEmail || "—" },
        { key: "model", header: ar ? "الموديل" : "Model", mono: true, ellip: true, render: (c) => c.model || "—" },
        { key: "feature", header: ar ? "الميزة" : "Feature", render: (c) => (c.featureSlug ? <Pill text={featureLabel(c.featureSlug, ar)} /> : "—") },
        { key: "messages", header: ar ? "الرسائل" : "Messages", num: true, width: "100px", render: (c) => fmtNum(c.messages) },
        {
          key: "state",
          header: ar ? "الحالة" : "State",
          width: "96px",
          render: (c) =>
            c.deletedAt ? <Pill text={ar ? "محذوفة" : "Deleted"} tone={statusTone("deleted")} /> : <Pill text={ar ? "نشطة" : "Active"} tone={statusTone("done")} />,
        },
        { key: "created", header: ar ? "التاريخ" : "Created", num: true, width: "168px", render: (c) => fmtTime(c.createdAt) },
      ]}
    />
  );
}
