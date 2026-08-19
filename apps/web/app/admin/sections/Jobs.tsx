"use client";

/** Admin · Jobs — async deck-generation jobs (triage stuck / failed runs). */

import { admin, type AdminDeckJobRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { Pill, statusTone, shortId, fmtTime } from "../EntityList";

export default function JobsSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminDeckJobRow>
      title={ar ? "المهام" : "Jobs"}
      subtitle={ar ? "مهام توليد العروض غير المتزامنة — تابع الواقف والفاشل." : "Async deck-generation jobs — track stuck and failed runs."}
      searchPlaceholder={ar ? "بحث بالبريد…" : "Search email…"}
      emptyTitle={ar ? "لا توجد مهام" : "No jobs"}
      emptyHint={ar ? "ستظهر هنا مهام التوليد غير المتزامنة." : "Async generation tasks will show up here."}
      fetcher={({ q, filters, limit, offset }) =>
        admin.deckJobs({ q, phase: filters.phase, limit, offset }).then((r) => r.jobs)
      }
      rowKey={(j) => j.id}
      filters={[
        {
          key: "phase",
          label: ar ? "المرحلة" : "Phase",
          options: [
            { value: "", label: ar ? "الكل" : "All" },
            { value: "structure", label: ar ? "البناء" : "Structure" },
            { value: "images", label: ar ? "الصور" : "Images" },
            { value: "saving", label: ar ? "الحفظ" : "Saving" },
            { value: "done", label: ar ? "تم" : "Done" },
            { value: "failed", label: ar ? "فشل" : "Failed" },
          ],
        },
      ]}
      columns={[
        { key: "id", header: ar ? "المعرّف" : "ID", mono: true, width: "96px", render: (j) => shortId(j.id) },
        { key: "owner", header: ar ? "المالك" : "Owner", ellip: true, render: (j) => j.userEmail || "—" },
        { key: "phase", header: ar ? "المرحلة" : "Phase", width: "110px", render: (j) => <Pill text={j.phase} tone={statusTone(j.phase)} /> },
        { key: "deck", header: ar ? "العرض" : "Deck", mono: true, width: "96px", render: (j) => (j.deckId ? shortId(j.deckId) : "—") },
        { key: "error", header: ar ? "الخطأ" : "Error", ellip: true, render: (j) => j.error || "—" },
        { key: "created", header: ar ? "بدأت" : "Started", num: true, width: "168px", render: (j) => fmtTime(j.createdAt) },
        { key: "updated", header: ar ? "آخر تحديث" : "Updated", num: true, width: "168px", render: (j) => fmtTime(j.updatedAt) },
      ]}
    />
  );
}
