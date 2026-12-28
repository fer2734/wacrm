import {describe,expect,it} from "vitest";
import {stageNoteQuestion,validStageNote} from "./stage-note";
describe("Notas al cambiar etapa",()=>{
 it.each(["No interesado","Seguimiento futuro","Próximo a cierre"])("exige nota para %s",name=>expect(stageNoteQuestion(name)).toBeTruthy());
 it.each(["Entrevista pactada","Derivar - Sin respuesta","Sin Respuesta Inicial","Propuesta enviada - Sin respuesta","Nuevo"])("permite %s sin nota",name=>expect(stageNoteQuestion(name)).toBeNull());
 it("rechaza texto vacío y respeta el límite de guardado",()=>{
  expect(validStageNote("   ")).toBe(false);
  expect(validStageNote("  Nota del asesor  ")).toBe(true);
  expect(validStageNote("a".repeat(2000))).toBe(true);
  expect(validStageNote("a".repeat(2001))).toBe(false);
 });
});
