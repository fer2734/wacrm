import { jsPDF } from "jspdf";
import { formatInboxDate, inboxStageInfo, type ExportRow } from "./inbox-export";
import { stageTone } from "@/lib/whatsapp-display";

const MARGIN=8, GUTTER=4, TOP=25, BOTTOM=284, WIDTH=95;
const PAD=2.5, NOTE_WIDTH=27, NOTE_GAP=3, INFO_WIDTH=WIDTH-2*PAD-NOTE_WIDTH-NOTE_GAP;
const PRIMARY="#7135E8", INK="#191923", MUTED="#50545A", BORDER="#E4DFF0";
const tones: Record<string,[string,string]> = {
  gray:["#E8ECEF","#45545D"],blue:["#DBEAFE","#1E40AF"],cyan:["#CFFAFE","#155E75"],
  green:["#DCFCE7","#166534"],red:["#FEE2E2","#991B1B"],amber:["#FEF3C7","#92400E"],
  sky:["#E0F2FE","#075985"],orange:["#FFEDD5","#9A3412"],violet:["#EDE9FE","#5B21B6"],
};

type Placement={index:number;page:number;column:number;x:number;y:number;height:number};
type Card={name:string[];phone:string[];stage:string[];details:string[];date:string[];first:string[];agenda:string[];height:number;days:number|null;badgeW:number};

// PDF base fonts support Argentine Spanish and standard Western punctuation.
// Remove only unsupported decorative glyphs (e.g. color emoji). Excel retains the original strings.
function printText(v:string) {
  return v.replace(/[\r\n\t]+/g," ").replace(/[^\x20-\x7E\xA0-\xFF\u20AC\u2010-\u2014\u2018-\u201D\u2022\u2026]/gu,"").replace(/\s+/g," ").trim();
}
function font(doc:jsPDF,size:number,bold=false){doc.setFont("helvetica",bold?"bold":"normal");doc.setFontSize(size);}
function wrap(doc:jsPDF,v:string,width:number,size:number,bold=false,limit=4) {
  font(doc,size,bold);
  const lines=doc.splitTextToSize(printText(v),width) as string[];
  if(lines.length<=limit)return lines;
  const result=lines.slice(0,limit);
  let last=result[limit-1];
  while(last&&doc.getTextWidth(last+"...")>width)last=last.slice(0,-1);
  result[limit-1]=last+"...";
  return result;
}
function measure(doc:jsPDF,row:ExportRow,showAdvisor:boolean,now:number):Card{
  const name=printText(row.name)||printText(row.phone)||"Contacto";
  font(doc,7.6,true);
  const badgeW=row.unread>0?Math.max(5,doc.getTextWidth(String(row.unread))+2.7):0;
  const names=wrap(doc,name,INFO_WIDTH-(badgeW?badgeW+2:0),10.8,true,3);
  const phone=row.phone?wrap(doc,row.phone,INFO_WIDTH,10.2,true,2):[];
  const stage=wrap(doc,row.stage,INFO_WIDTH-3,8.5,true,3);
  const extra=[row.month,showAdvisor?row.advisor:undefined,row.derived?"Derivado":undefined].filter(Boolean).join(" · ");
  const details=extra?wrap(doc,extra,INFO_WIDTH,8.4,false,3):[];
  const info=inboxStageInfo(row,now);
  const date=wrap(doc,"Última etapa: "+(info.date||"Sin registro")+(info.days!==null?" · "+info.days+(info.days===1?" día":" días"):""),INFO_WIDTH,8.1,false,3);
  const first=wrap(doc,"Primer mensaje: "+(formatInboxDate(row.firstAt)||"Sin registro"),INFO_WIDTH,7.4,false,2);
  const agendaDate=formatInboxDate(row.agendaAt);
  const agenda=agendaDate?wrap(doc,"Agenda: "+agendaDate,INFO_WIDTH,8.3,true,2):[];
  const height=4+names.length*4.15+phone.length*3.9+stage.length*3.3+2.2+details.length*3.3+date.length*3.3+first.length*3.05+agenda.length*3.5;
  return {name:names,phone,stage,details,date,first,agenda,height,days:info.days,badgeW};
}
function lines(doc:jsPDF,content:string[],x:number,y:number,size:number,leading:number,color:string,bold=false){
  font(doc,size,bold);doc.setTextColor(color);
  for(const line of content){doc.text(line,x,y,{baseline:"top"});y+=leading;}
  return y;
}
function card(doc:jsPDF,row:ExportRow,c:Card,p:Placement,now:number){
  const {x,y,height,index}=p;const X=x+PAD;
  doc.setFillColor(index%2?"#F5F1FC":"#FFFFFF");doc.rect(x,y,WIDTH,height,"F");
  doc.setDrawColor(BORDER);doc.setLineWidth(0.15);doc.line(x,y+height,x+WIDTH,y+height);
  // Leave a dedicated blank area for handwritten notes in each printed card.
  doc.setDrawColor("#B8B1C6");doc.setLineWidth(0.2);
  doc.roundedRect(x+WIDTH-PAD-NOTE_WIDTH,y+2,NOTE_WIDTH,height-4,.7,.7,"S");
  if(c.badgeW){
    font(doc,7.6,true);const n=String(row.unread),w=c.badgeW,badgeX=X+INFO_WIDTH-w;
    doc.setFillColor("#087F63");doc.roundedRect(badgeX,y+1.4,w,4.8,2,2,"F");
    doc.setTextColor("#FFFFFF");doc.text(n,badgeX+w/2,y+3.8,{align:"center",baseline:"middle"});
  }
  let top=y+2;
  top=lines(doc,c.name,X,top,10.8,4.15,INK,true);
  top=lines(doc,c.phone,X,top,10.2,3.9,MUTED,true);
  const [bg,fg]=tones[stageTone(row.stage)]||tones.gray;
  font(doc,8.5,true);
  const pillW=Math.min(INFO_WIDTH,Math.max(...c.stage.map(t=>doc.getTextWidth(t)),2)+3);
  const pillH=c.stage.length*3.3+1.6;
  doc.setFillColor(bg);doc.roundedRect(X,top,pillW,pillH,.9,.9,"F");
  lines(doc,c.stage,X+1.5,top+.65,8.5,3.3,fg,true);top+=pillH+.6;
  top=lines(doc,c.details,X,top,8.4,3.3,MUTED);
  top=lines(doc,c.date,X,top,8.1,3.3,(c.days??0)>=3?"#B91C1C":(c.days??0)>=2?"#A16207":MUTED);
  top=lines(doc,c.first,X,top,7.4,3.05,MUTED);
  lines(doc,c.agenda,X,top,8.3,3.5,row.agendaAt&&Date.parse(row.agendaAt)<=now?"#B91C1C":PRIMARY,true);
}
export function buildInboxPdf(rows:readonly ExportRow[],showAdvisor:boolean,now:number,scope:string){
  const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true,putOnlyUsedFonts:true});
  pdf.setProperties({title:"Valle Automotores - "+scope,subject:"Listado de chats para control manual"});
  const placements:Placement[]=[];
  const pageHeader=()=>{
    font(pdf,13,true);pdf.setTextColor(INK);pdf.text("VALLE AUTOMOTORES",MARGIN,11);
    font(pdf,10,true);pdf.setTextColor(PRIMARY);pdf.text(printText(scope),MARGIN,16.5);
    font(pdf,8.7);pdf.setTextColor(MUTED);pdf.text(rows.length.toLocaleString("es-AR")+" conversaciones",202,11,{align:"right"});
    pdf.text(formatInboxDate(new Date(now).toISOString()),202,16.5,{align:"right"});
    pdf.setDrawColor(PRIMARY);pdf.setLineWidth(.45);pdf.line(MARGIN,20.5,202,20.5);
    pdf.setDrawColor(BORDER);pdf.setLineWidth(.22);pdf.line(MARGIN+WIDTH+GUTTER/2,TOP,MARGIN+WIDTH+GUTTER/2,BOTTOM);
  };
  pageHeader();
  let page=1,column=0,y=TOP;
  rows.forEach((row,index)=>{
    const measured=measure(pdf,row,showAdvisor,now);
    if(y+measured.height>BOTTOM&&y>TOP){
      if(column===0){column=1;y=TOP;}
      else{pdf.addPage();page++;column=0;y=TOP;pageHeader();}
    }
    const p={index,page,column,x:MARGIN+column*(WIDTH+GUTTER),y,height:measured.height};
    placements.push(p);card(pdf,row,measured,p,now);y+=measured.height;
  });
  const total=pdf.getNumberOfPages();
  for(let i=1;i<=total;i++){
    pdf.setPage(i);font(pdf,8);pdf.setTextColor(MUTED);
    pdf.text("Página "+i+" de "+total,202,291,{align:"right"});
  }
  return {pdf,placements};
}

export function makeInboxPdf(rows:readonly ExportRow[],showAdvisor:boolean,now:number,scope:string):ArrayBuffer{
  return buildInboxPdf(rows,showAdvisor,now,scope).pdf.output("arraybuffer");
}
