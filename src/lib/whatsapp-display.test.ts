import {describe,it,expect} from "vitest";
import {chatDay,chatListDate,chatTime,chatDateSeparator,stageTone,messagePreview} from "./whatsapp-display";
describe("WhatsApp dates and labels",()=>{
 const now=new Date("2026-12-03T04:00:00Z");
 it("uses Argentine day boundary and 24h time",()=>{expect(chatDay("2026-12-03T02:50:00Z")).toBe("2026-12-02");expect(chatTime("2026-12-03T04:00:00Z")).toBe("01:00");});
 it("labels today, yesterday, recent weekday and older date",()=>{expect(chatListDate("2026-12-03T03:30:00Z",now)).toBe("00:30");expect(chatListDate("2026-12-03T02:00:00Z",now)).toBe("Ayer");expect(chatListDate("2026-12-01T15:00:00Z",now)).toBe("martes");expect(chatListDate("2026-11-20T15:00:00Z",now)).toBe("20/11/26");expect(chatDateSeparator("2026-12-03T03:30:00Z",now)).toBe("Hoy");});
 it("does not label unknown dates or missing stages as new",()=>{expect(chatListDate(null,now)).toBe("");expect(chatListDate("bad",now)).toBe("");expect(stageTone("Sin estado")).toBe("gray");expect(stageTone("Sin Respuesta Inicial")).toBe("gray");expect(stageTone("Propuesta enviada - Sin respuesta")).toBe("orange");expect(stageTone("No interesado")).toBe("red");expect(stageTone("Próximo a Cierre")).toBe("violet");expect(stageTone("WhatsApp enviado, sin respuesta")).toBe("gray");expect(messagePreview("ptt")).toContain("Audio");});
});
