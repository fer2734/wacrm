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
 it("accepts common shorthand amounts without extra questions",()=>{
   expect(validateSalesAnswer("cuota","600")).toEqual({kind:"accept",value:"600000"});
   expect(validateSalesAnswer("capital","500")).toEqual({kind:"accept",value:"500000"});
   expect(validateSalesAnswer("cuota","600000")).toEqual({kind:"accept",value:"600000"});
   expect(validateSalesAnswer("modelo","208")).toEqual({kind:"accept",value:"208"});
   expect(validateSalesAnswer("capital","0")).toEqual({kind:"accept",value:"0"});
 });
 it("does not save obviously invalid year or capital",()=>{
   expect(validateSalesAnswer("anios","hola").kind).toBe("clarify");
   expect(validateSalesAnswer("capital","buenisimo").kind).toBe("clarify");
 });
});

it("accepts a used vehicle as capital without inventing an amount",()=>expect(validateSalesAnswer("capital","Tengo un usado para entregar")).toEqual({kind:"accept",value:"Tengo un usado para entregar"}));

import {isTechnicalMessageText,isValidCommercialIdentityAnswer} from "./sales-reply-guard";
it.each(["[Unsupported message type: unsupported]","[Interactive reply]","[Mensaje no compatible de WhatsApp]","[Respuesta interactiva sin contenido]"])("recognizes the display-only label %s",value=>{
 expect(isTechnicalMessageText(value)).toBe(true);
 expect(isValidCommercialIdentityAnswer("nombre",value)).toBe(false);
});
it.each(["25 de mayo","Hola","¿De dónde son?","OK","Gracias","soy de Neuquén"])("does not misclassify %s as someone's name",value=>expect(isValidCommercialIdentityAnswer("nombre",value)).toBe(false));
it.each(["Ricardo Valdez","María José","Me llamo Pedro","O'Connor"])("accepts a valid name %s",value=>expect(isValidCommercialIdentityAnswer("nombre",value)).toBe(true));
it("accepts numerical locality names",()=>expect(isValidCommercialIdentityAnswer("localidad","25 de Mayo, La Pampa")).toBe(true));
