// Compatible with older Safari/iOS: only the widely supported AbortController
// API is required. Keep the timeout active through response body consumption.
export function readTimeoutSignal(ms:number,parent?:AbortSignal|null):AbortSignal {
 const controller=new AbortController();
 const cleanup=()=>{clearTimeout(timer);parent?.removeEventListener("abort",cancel);};
 const cancel=()=>{cleanup();controller.abort(parent?.reason??new DOMException("Aborted","AbortError"));};
 const timer=setTimeout(()=>{cleanup();controller.abort(new DOMException("Request timed out","TimeoutError"));},ms);
 if(parent?.aborted)cancel();
 else parent?.addEventListener("abort",cancel,{once:true});
 return controller.signal;
}
