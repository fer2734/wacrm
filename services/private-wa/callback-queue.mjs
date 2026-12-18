// Keep maintenance and history from consuming all live-message capacity.
export function createCallbackQueue(limit=3,backgroundLimit=1){
 let active=0,background=0;const foreground=[],maintenance=[];
 function drain(){
  while(active<limit){
   const job=foreground.shift()||(background<backgroundLimit?maintenance.shift():null);
   if(!job)return;
   active++;if(job.background)background++;
   void Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{
    active--;if(job.background)background--;drain();
   });
  }
 }
 return {run(work,low=false){return new Promise((resolve,reject)=>{
  (low?maintenance:foreground).push({work,background:low,resolve,reject});drain();
 });}};
}
