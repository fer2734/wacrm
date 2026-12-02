import {describe,it,expect} from "vitest";
import {salesAside,salesVehicleChoice,validateSalesAnswer} from "./sales-reply-guard";
describe("Valle sales intake guard",()=>{
 it.each(["¡Hola! Quiero más información","¡Hola! Me gustaría conseguir más información sobre esto.","Hola","Buenas tardes"])("does not capture greeting %s",text=>{
   expect(salesAside(text)?.kind).toBe("greeting");
   expect(validateSalesAnswer("modelo",text).kind).toBe("clarify");
 });
 it("answers location without treating the question as a name",()=>{
   expect(salesAside("De dónde son")?.message).toContain("General Roca");
   expect(validateSalesAnswer("nombre","De dónde son").kind).toBe("clarify");
 });
 it.each([["CAMIONETA","camioneta"],["Mejor una moto","moto"],["Prefiero un auto","auto"]])("recognizes explicit changes %s",(text,choice)=>expect(salesVehicleChoice(text)).toBe(choice));
 it("does not confuse actual models with a vehicle switch",()=>expect(salesVehicleChoice("Toyota Hilux")).toBeNull());
 it.each([["marca","No lo sé"],["marca","Toyota"],["modelo","Hilux SRX 2.8"],["modelo","208"],["anios","2015"],["anios","0 km"],["capital","4 millones"],["cuota","500.000"],["cuota","500 mil"],["nombre","Me llamo Pedro"],["localidad","General Roca"]])("preserves valid %s: %s",(key,text)=>expect(validateSalesAnswer(key,text)).toEqual({kind:"accept",value:text}));
 it("asks for the complete amount without guessing",()=>{
   expect(validateSalesAnswer("cuota","600")).toEqual({kind:"clarify",message:expect.stringContaining("600.000")});
   expect(validateSalesAnswer("cuota","600000").kind).toBe("accept");
 });
 it("does not save obviously invalid year or capital",()=>{
   expect(validateSalesAnswer("anios","hola").kind).toBe("clarify");
   expect(validateSalesAnswer("capital","buenisimo").kind).toBe("clarify");
 });
});
