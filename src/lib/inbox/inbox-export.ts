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

export type ExportRow = {
  name: string;
  phone: string;
  stage: string;
  stageAt?: string | null;
  firstAt?: string | null;
  month?: string;
  advisor?: string;
  agendaAt?: string;
  unread: number;
  derived: boolean;
};

export function inboxDisplayName(c: Conversation, alias: string | undefined, unknownName: string): string {
  return displayLocalPhone(alias || c.contact?.name || c.contact?.phone) || unknownName;
}

export function inboxStageInfo(row: ExportRow, now: number) {
  const date = row.stage !== "Sin estado" ? formatInboxDate(row.stageAt) : "";
  const days = date ? Math.max(0, Math.floor((now - Date.parse(row.stageAt!)) / 86400000)) : null;
  return { date, days };
}
