// Bound simultaneous REST work per browser. Background work cannot consume
// every slot; mutations can take a reserved slot even while reads are busy.
export type Lane = "foreground" | "interactive" | "background" | "write";
type Job = {lane: Lane; start: () => void; reject: (error: unknown) => void; signal?: AbortSignal; abort: () => void};
export function createRequestGate(readLimit = 3, backgroundLimit = 1) {
  let active = 0, background = 0;
  const queue: Job[] = [];
  const order: Lane[] = ["write", "foreground", "interactive", "background"];
  const abortError = (signal?: AbortSignal) => signal?.reason ?? new DOMException("Aborted", "AbortError");
  function drain() {
    for (;;) {
      const index = order.map(lane => queue.findIndex(job => job.lane === lane &&
        (lane === "write" ? active < readLimit + 2 : lane === "foreground" ? active < readLimit + 1 : active < readLimit) &&
        (lane !== "background" || background < backgroundLimit))).find(i => i >= 0);
      if (index === undefined) return;
      const [job] = queue.splice(index,1);
      job.signal?.removeEventListener("abort",job.abort);
      if (job.signal?.aborted) {job.reject(abortError(job.signal));continue;}
      active++; if (job.lane === "background") background++;
      job.start();
    }
  }
  return {
    run<T>(lane: Lane, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      if (signal?.aborted) return Promise.reject(abortError(signal));
      return new Promise<T>((resolve,reject) => {
        const job: Job = {lane,signal,reject,abort:()=> {
          const i=queue.indexOf(job);if(i>=0){queue.splice(i,1);reject(abortError(signal));}
        },start:()=>{
          // Never retry writes here: a timeout is not evidence of rollback.
          void Promise.resolve().then(work).then(resolve,reject).finally(()=>{
            active--;if(lane==="background")background--;drain();
          });
        }};
        queue.push(job);signal?.addEventListener("abort",job.abort,{once:true});drain();
      });
    }
  };
}
