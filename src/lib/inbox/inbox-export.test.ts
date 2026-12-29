import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { formatInboxDate, inboxScope, inboxStageInfo } from "./inbox-export";
import { makeInboxXlsx } from "./inbox-xlsx";
import { buildInboxPdf, makeInboxPdf } from "./inbox-pdf";

const now=Date.parse("2026-12-29T12:00:00Z");
const row={name:'María; "López"',phone:"02984123456",stage:"Interesado",
  stageAt:"2026-12-27T14:00:00Z",firstAt:"2026-12-26T13:15:00Z",month:"DIC 2026",advisor:"Asesor A",
  agendaAt:"2026-12-30T15:00:00Z",unread:2,derived:true};
const sheet=(data:Uint8Array)=>strFromU8(unzipSync(data)["xl/worksheets/sheet1.xml"]);

describe("inbox export",()=>{
  it("creates an actual Excel workbook with protected text and numeric dates and age",()=>{
    const data=makeInboxXlsx([{...row,name:'=1+1 & María 💪'}],true,now);
    expect(data.slice(0,2)).toEqual(new Uint8Array([80,75]));
    const files=unzipSync(data);
    expect(files["[Content_Types].xml"]).toBeTruthy();
    const xml=sheet(data);
    expect(xml).toContain('=1+1 &amp; María 💪');
    expect(xml).not.toContain('<f>');
    expect(xml).toContain('r="B2" s="6" t="inlineStr"><is><t xml:space="preserve">02984123456');
    expect(xml).toContain('r="D2" s="4"><v>');
    expect(xml).toContain('r="E2" s="2"><v>1</v>');
    expect(xml).toContain("Control manual");
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('<autoFilter ref="A1:K2"/>');
  });
  it("uses exactly the date and advisor visibility of the inbox",()=>{
    expect(formatInboxDate(row.stageAt)).toBe("27/12/2026 11:00");
    expect(inboxStageInfo(row,now)).toEqual({date:"27/12/2026 11:00",days:1});
    expect(formatInboxDate("invalid")).toBe("");
    const xml=sheet(makeInboxXlsx([{...row,stage:"Sin estado",agendaAt:undefined}],false,now));
    expect(xml).toContain("Sin registro");
    expect(xml).not.toContain("Asesor");
  });
  it("exports every Excel row in order without a page cap",()=>{
    const rows=Array.from({length:1501},(_,i)=>({...row,name:"Contacto "+i}));
    const xml=sheet(makeInboxXlsx(rows,false,now));
    expect(xml.match(/<row r=/g)).toHaveLength(1502);
    expect(xml.indexOf("Contacto 0<")).toBeLessThan(xml.indexOf("Contacto 1500<"));
  });
  it("produces a direct A4 PDF with two columns, no clipped cards and complete order",()=>{
    const rows=Array.from({length:90},(_,i)=>({...row,name:i===3?"Nombre largo para verificar que se divide en varias líneas sin solaparse 💪":"Contacto "+i,
      stage:i%2?"Nuevo":"Propuesta enviada - Sin respuesta",month:i%3===0?"DIC 2026":"",advisor:"Asesor de prueba"}));
    const {pdf,placements}=buildInboxPdf(rows,true,now,"Bandeja de entrada");
    expect(placements).toHaveLength(rows.length);
    expect(placements.map(p=>p.index)).toEqual(rows.map((_,i)=>i));
    expect(placements[0].x).toBe(8);
    expect(placements.some(p=>p.page===1&&p.column===1&&p.x===107)).toBe(true);
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
    expect(placements.every(p=>p.y>=25&&p.y+p.height<=284&&p.x+95<=202)).toBe(true);
    for(let i=1;i<placements.length;i++){
      const prev=placements[i-1],cur=placements[i];
      if(prev.page===cur.page&&prev.column===cur.column)expect(cur.y).toBeGreaterThanOrEqual(prev.y+prev.height-0.001);
    }
    const bytes=new Uint8Array(makeInboxPdf(rows,false,now,"Bandeja de entrada"));
    expect(new TextDecoder().decode(bytes.slice(0,5))).toBe("%PDF-");
  });
  it("includes the first inbound message date and handles unknown dates without inventing them",()=>{
    const {pdf}=buildInboxPdf([row,{...row,firstAt:null}],false,now,"Bandeja de entrada");
    const operators=(pdf.internal as unknown as {pages:string[][]}).pages.flat().join("\n");
    expect(operators).toContain("Primer mensaje: 26/12/2026 10:15");
    expect(operators).toContain("Primer mensaje: Sin registro");
  });
  it("handles missing field values and exceptionally long text in PDF",()=>{
    const rows=[{name:"A".repeat(2000),phone:"",stage:"Sin estado",unread:0,derived:false},{...row,name:"💪"}];
    const {placements}=buildInboxPdf(rows,false,now,"Archivados");
    expect(placements).toHaveLength(2);
    expect(placements.every(p=>p.y+p.height<=284)).toBe(true);
  });
  it("isolates advisor and archive scope",()=>{
    const rows=[{id:"a",assigned_agent_id:"me"},{id:"b",assigned_agent_id:"other"},{id:"c",assigned_agent_id:"me"},{id:"d"}];
    const archived=new Set(["c"]);
    expect(inboxScope(rows,"agent","me",archived,false).map(r=>r.id)).toEqual(["a"]);
    expect(inboxScope(rows,"admin","me",archived,false).map(r=>r.id)).toEqual(["a","b","d"]);
    expect(inboxScope(rows,"agent","me",archived,true).map(r=>r.id)).toEqual(["c"]);
    expect(inboxScope(rows,undefined,"me",archived,false)).toEqual([]);
  });
});
