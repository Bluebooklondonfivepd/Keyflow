FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libfluidsynth3 fluid-soundfont-gm fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py .
RUN useradd -m keyflow && mkdir /data && chown keyflow /data
USER keyflow
ENV DATA_DIR=/data
ENV SOUNDFONT=/usr/share/sounds/sf2/FluidR3_GM.sf2
EXPOSE 8080
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8080","--no-access-log"]
