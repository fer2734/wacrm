import {describe,it,expect} from "vitest";
import {needsStageReview,STAGE_REVIEW_MS,STAGE_REVIEW_NOTICE_MS} from "./stage-review";
const at="2026-12-02T12:00:00Z", start=Date.parse(at);
describe("internal commercial stage review",()=>{
 it("waits a full 48 hours",()=>{expect(STAGE_REVIEW_MS).toBe(48*60*60*1000);expect(STAGE_REVIEW_NOTICE_MS).toBe(48*60*60*1000);expect(needsStageReview("Interesado",at,start+24*60*60*1000)).toBe(false);expect(needsStageReview("Nuevo",at,start+STAGE_REVIEW_MS-1)).toBe(false);expect(needsStageReview("Nuevo",at,start+STAGE_REVIEW_MS)).toBe(true);});
 it.each(["No interesado","Venta cerrada"," VENTA CERRADA ","Venta concretada","Ganado","Ganada","Won"])("never reminds for %s",stage=>expect(needsStageReview(stage,at,start+10*STAGE_REVIEW_MS)).toBe(false));
 it.each(["Nuevo","En gestión de unidades","Llamar más tarde / Agendado","Interesado","No responde llamada - Envié WhatsApp","No responde mensajes y corta llamada","Próximo a Cierre","Seguimiento futuro"])("continues reviewing %s",stage=>expect(needsStageReview(stage,at,start+STAGE_REVIEW_MS)).toBe(true));
 it("excludes archived chats even after 48 hours and restores eligibility when unarchived",()=>{expect(needsStageReview("Interesado",at,start+STAGE_REVIEW_MS,true)).toBe(false);expect(needsStageReview("Interesado",at,start+10*STAGE_REVIEW_MS,true)).toBe(false);expect(needsStageReview("Interesado",at,start+STAGE_REVIEW_MS,false)).toBe(true);});
 it("ignores missing dates and resumes timing after review",()=>{expect(needsStageReview("Nuevo",null,start)).toBe(false);expect(needsStageReview("Nuevo","invalid",start)).toBe(false);expect(needsStageReview("Nuevo",new Date(start+STAGE_REVIEW_MS).toISOString(),start+STAGE_REVIEW_MS)).toBe(false);});
});
