from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from faster_whisper import WhisperModel
import io,json,threading,hashlib,time,av,numpy as np
from collections import OrderedDict
model=WhisperModel('base',device='cpu',compute_type='int8',cpu_threads=1,num_workers=1,download_root='/models',local_files_only=True)
lock=threading.Lock()
cache=OrderedDict()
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
        self.reply(200 if self.path=='/health' else 404,{'ready':True})
    def do_POST(self):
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
            if key in cache and now-cache[key][0]<3600: return self.reply(200,{'text':cache[key][1]})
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
            segments,_=model.transcribe(audio,language='es',beam_size=5,best_of=3,vad_filter=True,condition_on_previous_text=False,hotwords='Hilux, Amarok, Ranger, Corolla, Toyota, Volkswagen, Ford, Chevrolet, Renault, Fiat, Peugeot, Citroën, Nissan, Saveiro, Oroch, Toro, Tornado, CFMOTO, Benelli, General Roca, Cipolletti, Neuquén, Allen, Río Negro, financiación, cuotas, anticipo, entrega pactada, scoring, gastos de carpeta, Valle Automotores',initial_prompt='Conversación comercial en español argentino sobre vehículos, precios, cuotas y financiación. Transcripción literal con puntuación.')
            result=' '.join(s.text.strip() for s in segments).strip()
            cache[key]=(now,result)
            while len(cache)>128: cache.popitem(last=False)
            return self.reply(200,{'text':result})
        except Exception:
            return self.reply(422,{'error':'No se pudo transcribir este audio'})
        finally: lock.release()
    def log_message(self,*args): pass
ThreadingHTTPServer(('0.0.0.0',8080),Handler).serve_forever()