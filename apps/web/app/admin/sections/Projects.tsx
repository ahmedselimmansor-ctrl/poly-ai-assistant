"use client";

/** Admin · Projects — RAG knowledge bases (counts only; never document text). */

import { admin, type AdminProjectRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { fmtNum, fmtTime } from "../EntityList";

export default function ProjectsSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminProjectRow>
      title={ar ? "المشاريع" : "Projects"}
      subtitle={ar ? "قواعد المعرفة (RAG) — أعداد الملفات فقط، بدون أي محتوى." : "Knowledge bases (RAG) — file/chunk counts only, never contents."}
      searchPlaceholder={ar ? "بحث بالاسم أو البريد…" : "Search name or email…"}
      emptyTitle={ar ? "لا توجد مشاريع" : "No projects"}
      emptyHint={ar ? "ستظهر هنا قواعد المعرفة التي ينشئها المستخدمون." : "Knowledge bases created by users will appear here."}
      fetcher={({ q, limit, offset }) => admin.projects({ q, limit, offset }).then((r) => r.projects)}
      rowKey={(s) => s.id}
      columns={[
        { key: "name", header: ar ? "الاسم" : "Name", ellip: true, render: (s) => `${s.icon ? s.icon + " " : ""}${s.name}` },
        { key: "owner", header: ar ? "المالك" : "Owner", ellip: true, render: (s) => s.userEmail || "—" },
        { key: "model", header: ar ? "الموديل الافتراضي" : "Default model", mono: true, ellip: true, render: (s) => s.defaultModel || "—" },
        { key: "files", header: ar ? "الملفات" : "Files", num: true, width: "84px", render: (s) => fmtNum(s.files) },
        { key: "chunks", header: ar ? "المقاطع" : "Chunks", num: true, width: "92px", render: (s) => fmtNum(s.chunks) },
        { key: "created", header: ar ? "التاريخ" : "Created", num: true, width: "168px", render: (s) => fmtTime(s.createdAt) },
        { key: "updated", header: ar ? "آخر تحديث" : "Updated", num: true, width: "168px", render: (s) => fmtTime(s.updatedAt) },
      ]}
    />
  );
}
