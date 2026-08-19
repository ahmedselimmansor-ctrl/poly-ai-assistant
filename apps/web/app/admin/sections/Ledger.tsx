"use client";

/** Admin · Ledger — the append-only credit ledger, line by line. */

import { admin, type AdminLedgerRow } from "../../lib/api";
import { useUI } from "../../lib/ui-context";
import EntityList, { Pill, fmtTime } from "../EntityList";

// credits > 0 = consumed (debit); credits < 0 = grant/refund (credit).
function CreditCell({ credits }: { credits: number }) {
  if (credits === 0) return <span className="mono">0</span>;
  const debit = credits > 0;
  const shown = debit ? `−${credits.toLocaleString()}` : `+${Math.abs(credits).toLocaleString()}`;
  return (
    <span className="mono" style={{ color: debit ? "var(--ink)" : "var(--green, #22c55e)", fontVariantNumeric: "tabular-nums" }}>
      {shown}
    </span>
  );
}

export default function LedgerSection() {
  const ar = useUI().locale === "ar";
  return (
    <EntityList<AdminLedgerRow>
      title={ar ? "سجل الأرصدة" : "Credit Ledger"}
      subtitle={ar ? "كل حركة رصيد سطرًا بسطر — الموجب استهلاك، السالب منحة/استرداد." : "Every credit movement, line by line — positive = consumed, negative = grant/refund."}
      searchPlaceholder={ar ? "بحث بالبريد أو الموديل…" : "Search email or model…"}
      emptyTitle={ar ? "لا توجد قيود" : "No ledger entries"}
      emptyHint={ar ? "سيتم تسجيل كل حركة رصيد هنا." : "Every credit movement will be recorded here."}
      fetcher={({ q, filters, limit, offset }) =>
        admin.ledger({ q, operation: filters.operation, limit, offset }).then((r) => r.entries)
      }
      rowKey={(l) => l.id}
      filters={[
        {
          key: "operation",
          label: ar ? "العملية" : "Operation",
          options: [
            { value: "", label: ar ? "الكل" : "All" },
            { value: "chat", label: ar ? "محادثة" : "Chat" },
            { value: "deep_research", label: ar ? "بحث عميق" : "Deep research" },
            { value: "agent", label: ar ? "وكيل" : "Agent" },
            { value: "image", label: ar ? "صورة" : "Image" },
            { value: "video", label: ar ? "فيديو" : "Video" },
            { value: "presentation", label: ar ? "عرض تقديمي" : "Presentation" },
            { value: "voice-live", label: ar ? "صوت مباشر" : "Voice live" },
            { value: "admin_grant", label: ar ? "منحة إدارية" : "Admin grant" },
          ],
        },
      ]}
      columns={[
        { key: "created", header: ar ? "الوقت" : "Time", num: true, width: "168px", render: (l) => fmtTime(l.createdAt) },
        { key: "owner", header: ar ? "المستخدم" : "User", ellip: true, render: (l) => l.userEmail || "—" },
        { key: "operation", header: ar ? "العملية" : "Operation", render: (l) => <Pill text={l.operation} /> },
        { key: "credits", header: ar ? "الرصيد" : "Credits", num: true, width: "110px", render: (l) => <CreditCell credits={l.credits} /> },
        { key: "model", header: ar ? "الموديل" : "Model", mono: true, ellip: true, render: (l) => l.model || "—" },
        { key: "note", header: ar ? "ملاحظة" : "Note", ellip: true, render: (l) => l.note || "—" },
      ]}
    />
  );
}
