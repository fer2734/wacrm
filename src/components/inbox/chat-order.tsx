"use client";
export function ChatOrder({value,change}:{value:string;change:(v:string)=>void}){
 return <select aria-label="Ordenar conversaciones" title="Ordenar conversaciones" className="min-w-0 max-w-full flex-1 h-7 rounded-md border bg-background px-1 text-[11px]" value={value} onChange={e=>change(e.target.value)}>
 <option value="">Orden habitual</option>
 <option value="stage-">Última etapa ↓</option><option value="stage+">Última etapa ↑</option>
 <option value="first-">Primer mensaje del cliente ↓</option><option value="first+">Primer mensaje del cliente ↑</option>
 </select>
}
export function compareDate(order:string,a?:string|null,b?:string|null){
 if(!order)return 0;
 const x=Date.parse(a||""),y=Date.parse(b||"");
 if(!Number.isFinite(x)||!Number.isFinite(y))return Number(Number.isFinite(y))-Number(Number.isFinite(x));
 return order.endsWith("+")?x-y:y-x;
}
