import { describe, expect, it } from "vitest";
import { formatInboxDate, inboxScope, makeInboxCsv } from "./inbox-export";

describe("inbox export", () => {
  const now=Date.parse("2026-12-29T12:00:00Z");
  const row={name:'María; "López"',phone:"2984123456",stage:"Interesado",
    stageAt:"2026-12-27T14:00:00Z",month:"DIC 2026",advisor:"Asesor A",
    agendaAt:"2026-12-30T15:00:00Z",unread:2,derived:true};
  it("includes the displayed details, Argentine date, age and a manual control field",()=>{
    const csv=makeInboxCsv([row],true,now);
    expect(csv).toContain('\uFEFF"Nombre";"Teléfono";"Etapa comercial"');
    expect(csv).toContain('"Días desde última etapa";"Mes de ingreso";"Asesor";');
    expect(csv).toContain('"María; ""López""";"2984123456";"Interesado";"27/12/2026 11:00";"1";"DIC 2026";"Asesor A";"30/12/2026 12:00";"2";"Sí";""');
    expect(csv).toContain('"Control manual"\r\n');
    expect(formatInboxDate("invalid")).toBe("");
  });
  it("does not display stage dates for Sin estado or expose advisor when not visible",()=>{
    const csv=makeInboxCsv([{...row,stage:"Sin estado",name:"=1+1",agendaAt:undefined}],false,now);
    expect(csv).toContain('"\'=1+1";"2984123456";"Sin estado";"Sin registro";""');
    expect(csv).not.toContain('Asesor');
  });
  it("exports the complete set without a page cap and preserves row order",()=>{
    const rows=Array.from({length:1501},(_,i)=>({...row,name:"Contacto "+i}));
    const csv=makeInboxCsv(rows,false,now);
    expect(csv.split("\r\n")).toHaveLength(1503);
    expect(csv.indexOf('"Contacto 0"')).toBeLessThan(csv.indexOf('"Contacto 1500"'));
  });
  it("isolates advisor and archive scope",()=>{
    const rows=[{id:"a",assigned_agent_id:"me"},{id:"b",assigned_agent_id:"other"},{id:"c",assigned_agent_id:"me"},{id:"d"}];
    const archived=new Set(["c"]);
    expect(inboxScope(rows,"agent","me",archived,false).map(r=>r.id)).toEqual(["a"]);
    expect(inboxScope(rows,"admin","me",archived,false).map(r=>r.id)).toEqual(["a","b","d"]);
    expect(inboxScope(rows,"agent","me",archived,true).map(r=>r.id)).toEqual(["c"]);
    expect(inboxScope(rows,undefined,"me",archived,false)).toEqual([]);
    expect(rows.map(r=>r.id)).toEqual(["a","b","c","d"]);
  });
});
