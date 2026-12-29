import type { Conversation } from "@/types";
import { displayLocalPhone } from "@/lib/whatsapp/phone-utils";

const dateFormat = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta", day: "2-digit", month: "2-digit",
  year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatInboxDate(value?: string | null): string {
  return value && Number.isFinite(Date.parse(value))
    ? dateFormat.format(new Date(value)).replace(",", "")
    : "";
}

export function inboxScope<T extends Pick<Conversation, "id" | "assigned_agent_id">>(
  conversations: readonly T[], role: string | null | undefined, userId: string | null | undefined,
  archivedIds: ReadonlySet<string>, showArchives: boolean,
): T[] {
  if (!role || !userId) return [];
  return conversations.filter(c =>
    (role !== "agent" || c.assigned_agent_id === userId) &&
    archivedIds.has(c.id) === showArchives
  );
}

type ExportRow = {
  name: string;
  phone: string;
  stage: string;
  stageAt?: string | null;
  month?: string;
  advisor?: string;
  agendaAt?: string;
  unread: number;
  derived: boolean;
};

export function inboxDisplayName(c: Conversation, alias: string | undefined, unknownName: string): string {
  return displayLocalPhone(alias || c.contact?.name || c.contact?.phone) || unknownName;
}

// Quote every cell, double interior quotes, and neutralize spreadsheet formulas
// originating in contact names or other user-controlled text.
function csvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function makeInboxCsv(rows: readonly ExportRow[], showAdvisor: boolean, now: number): string {
  const header = ["Nombre", "Teléfono", "Etapa comercial", "Última etapa", "Días desde última etapa",
    "Mes de ingreso", ...(showAdvisor ? ["Asesor"] : []), "Agenda pendiente",
    "Mensajes sin leer", "Derivado", "Control manual"];
  const data = rows.map(row => {
    const stageDate = row.stage !== "Sin estado" ? formatInboxDate(row.stageAt) : "";
    const days = stageDate ? Math.max(0, Math.floor((now - Date.parse(row.stageAt!)) / 86400000)) : "";
    return [row.name, row.phone, row.stage, stageDate || "Sin registro", days, row.month || "",
      ...(showAdvisor ? [row.advisor || ""] : []), formatInboxDate(row.agendaAt),
      row.unread, row.derived ? "Sí" : "", ""];
  });
  return "\uFEFF" + [header, ...data].map(row => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
