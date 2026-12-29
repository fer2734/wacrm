import { strToU8, zipSync } from "fflate";
import { formatInboxDate, inboxStageInfo, type ExportRow } from "./inbox-export";

// Inline strings are always data, even if a contact's name starts with "=".
function xml(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function serialDate(s: string): number | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  return (Date.UTC(+m[3], +m[2]-1, +m[1], +m[4], +m[5]) - Date.UTC(1899,11,30)) / 86400000;
}

type Cell = {value:string|number;kind?:"date"|"phone"};
const s=(value:string|number,kind?:Cell["kind"]):Cell=>({value,kind});
const col=(n:number)=>String.fromCharCode(65+n); // at most 11 columns

export function makeInboxXlsx(rows: readonly ExportRow[], showAdvisor: boolean, now: number): Uint8Array {
  const titles = ["Nombre","Teléfono","Etapa comercial","Última etapa","Días desde última etapa",
    "Mes de ingreso",...(showAdvisor?["Asesor"]:[]),"Agenda pendiente","Mensajes sin leer","Derivado","Control manual"];
  const widths = [35,19,35,23,28,18,...(showAdvisor?[24]:[]),23,21,13,32];
  const data = rows.map(row => {
    const stage = inboxStageInfo(row,now);
    const agenda = serialDate(formatInboxDate(row.agendaAt));
    const date = serialDate(stage.date);
    return [s(row.name),s(row.phone,"phone"),s(row.stage),date===null?s("Sin registro"):s(date,"date"),
      s(stage.days??""),s(row.month||""),...(showAdvisor?[s(row.advisor||"")]:[]),
      agenda===null?s(""):s(agenda,"date"),s(row.unread),s(row.derived?"Sí":""),s("")];
  });
  const valueCell = (cell:Cell, row:number, column:number, header=false) => {
    const alt = row % 2 === 1;
    const style = header?1:cell.kind==="date"?(alt?5:4):cell.kind==="phone"?(alt?7:6):(alt?3:2);
    const ref = col(column)+row;
    return typeof cell.value==="number"&&Number.isFinite(cell.value)
      ? `<c r="${ref}" s="${style}"><v>${cell.value}</v></c>`
      : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(String(cell.value))}</t></is></c>`;
  };
  const sheetRows = [
    `<row r="1" ht="25" customHeight="1">${titles.map((v,i)=>valueCell(s(v),1,i,true)).join("")}</row>`,
    ...data.map((row,i)=>`<row r="${i+2}">${row.map((v,j)=>valueCell(v,i+2,j)).join("")}</row>`),
  ].join("");
  const range = `A1:${col(titles.length-1)}${rows.length+1}`;
  const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const relns = "http://schemas.openxmlformats.org/package/2006/relationships";
  const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const xf = (fill:number, num=0, font=0) => `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFill="1"${num?' applyNumberFormat="1"':""}${font?' applyFont="1"':""} applyAlignment="1"><alignment vertical="center"/></xf>`;
  const styles = header+`<styleSheet xmlns="${ns}">
    <numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts>
    <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF7135E8"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF5F1FC"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="8">${xf(0)}${xf(2,0,1)}${xf(0)}${xf(3)}${xf(0,164)}${xf(3,164)}${xf(0,49)}${xf(3,49)}</cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;
  const files:Record<string,string> = {
    "[Content_Types].xml": header+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    "_rels/.rels": header+`<Relationships xmlns="${relns}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": header+`<workbook xmlns="${ns}" xmlns:r="${office}"><sheets><sheet name="Bandeja de entrada" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": header+`<Relationships xmlns="${relns}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml":styles,
    "xl/worksheets/sheet1.xml":header+`<worksheet xmlns="${ns}"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="19"/><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${sheetRows}</sheetData><autoFilter ref="${range}"/></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name,value])=>[name,strToU8(value)])),{level:6});
}
