FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 HF_HUB_DISABLE_TELEMETRY=1
RUN pip install --no-cache-dir faster-whisper==1.1.1 requests huggingface-hub==0.34.4 && pip check
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=1,download_root='/models')"
COPY server.py /app/server.py
RUN useradd -u 10001 -m transcriber && chmod -R a+rX /models /app
USER 10001
ENV HF_HUB_OFFLINE=1
CMD ["python","/app/server.py"]

