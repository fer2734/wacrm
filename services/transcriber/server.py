from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from faster_whisper import WhisperModel
import io,json,threading,hashlib,time,av,numpy as np,gc,ctypes,os
from collections import OrderedDict
model=None
lock=threading.Lock()
IDLE_SECONDS=max(30,int(os.getenv('WHISPER_IDLE_SECONDS','120')))
last_used=0.0

def get_model():
    global model,last_used
    if model is None:
        model=WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=1,num_workers=1,download_root='/models',local_files_only=True)
    last_used=time.monotonic()
    return model

def unload_idle():
    global model
    while True:
        time.sleep(5)
        if not lock.acquire(blocking=False): continue
        try:
            if model is not None and time.monotonic()-last_used>=IDLE_SECONDS:
                model=None
                gc.collect()
                try: ctypes.CDLL('libc.so.6').malloc_trim(0)
                except Exception: pass
        finally: lock.release()
threading.Thread(target=unload_idle,daemon=True).start()
cache=OrderedDict()
VERSION='small-es-valle-v3'
class Handler(BaseHTTPRequestHandler):
    def reply(self,status,obj):
        data=json.dumps(obj,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        try: self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError): pass
    def do_GET(self):
        self.reply(200 if self.path=='/health' else 404,{'ready':True,'model':VERSION,'loaded':model is not None,'idle_seconds':IDLE_SECONDS})
    def do_POST(self):
        global last_used
        if self.path!='/transcribe': return self.reply(404,{'error':'No disponible'})
        try: length=int(self.headers.get('Content-Length','0'))
        except ValueError: length=0
        if not 0<length<=16*1024*1024: return self.reply(413,{'error':'Audio de hasta 16 MB'})
        if not lock.acquire(blocking=False): return self.reply(429,{'error':'Otra transcripción en curso. Probá nuevamente.'})
        try:
            self.connection.settimeout(20)
            raw=self.rfile.read(length)
            key=hashlib.sha256(self.headers.get('X-User-Scope','').encode()+b'\x00'+raw).hexdigest()
            now=time.monotonic()
            if key in cache and now-cache[key][0]<3600: return self.reply(200,{'text':cache[key][1],'model':VERSION})
            chunks=[]; count=0
            with av.open(io.BytesIO(raw)) as container:
                if not container.streams.audio: raise ValueError('no audio')
                resampler=av.AudioResampler(format='s16',layout='mono',rate=16000)
                for frame in container.decode(audio=0):
                    for out in resampler.resample(frame):
                        count+=out.samples
                        if count>300*16000: return self.reply(413,{'error':'El audio supera los 5 minutos'})
                        chunks.append(out.to_ndarray().reshape(-1))
                for out in resampler.resample(None):
                    count+=out.samples
                    if count>300*16000: return self.reply(413,{'error':'El audio supera los 5 minutos'})
                    chunks.append(out.to_ndarray().reshape(-1))
            if not chunks: return self.reply(400,{'error':'Audio vacío'})
            audio=np.concatenate(chunks).astype(np.float32)/32768.0
            segments,_=get_model().transcribe(audio,language='es',beam_size=5,best_of=3,vad_filter=True,condition_on_previous_text=False,hotwords='Hilux, Amarok, Ranger, Corolla, CFMOTO, Neuquén, Cipolletti, General Roca, Valle Automotores',initial_prompt='Transcripción literal en español de Argentina.',temperature=[0.0,0.2,0.4],vad_parameters={'min_silence_duration_ms':700,'speech_pad_ms':400})
            result=' '.join(s.text.strip() for s in segments).strip()
            cache[key]=(now,result)
            while len(cache)>128: cache.popitem(last=False)
            return self.reply(200,{'text':result,'model':VERSION})
        except Exception:
            return self.reply(422,{'error':'No se pudo transcribir este audio'})
        finally:
            last_used=time.monotonic()
            lock.release()
    def log_message(self,*args): pass
ThreadingHTTPServer(('0.0.0.0',8080),Handler).serve_forever()