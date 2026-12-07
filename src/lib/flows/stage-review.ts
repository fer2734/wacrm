export const STAGE_REVIEW_MS=48*60*60*1000;
export const STAGE_REVIEW_NOTICE_MS=STAGE_REVIEW_MS;
export function needsStageReview(stageName:string|null|undefined, reviewedAt:string|null|undefined, now=Date.now(), archived=false):boolean {
 if(archived||!stageName||!reviewedAt)return false;
 const name=stageName.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
 if(["no interesado","venta cerrada","venta concretada","ganado","ganada","won"].includes(name))return false;
 const reviewed=Date.parse(reviewedAt);
 return Number.isFinite(reviewed)&&now-reviewed>=STAGE_REVIEW_MS;
}
