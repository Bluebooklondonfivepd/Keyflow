import asyncio
import json
import hashlib
import hmac
import logging
import os
import secrets
import shutil
import sqlite3
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Annotated, Literal

import httpx
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field, model_validator

from engine import PIANO_PROGRAMS, ffmpeg, midi_file, render_audio, render_video, transcribe

ROOT = Path(os.getenv("DATA_DIR", "data")).resolve()
ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
DEV = os.getenv("KEYFLOW_LOCAL_MODE") == "1"
MAX_SIZE = 64 * 1024 * 1024
LINK_SECRET = secrets.token_bytes(32)
POOL = ThreadPoolExecutor(max_workers=int(os.getenv("KEYFLOW_WORKERS", "1")))
app = FastAPI(title="KeyFlow AI")
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("APP_ORIGINS","http://localhost:3000").split(","),
                   allow_methods=["GET","POST","DELETE"], allow_headers=["Authorization","Content-Type"])
logging.basicConfig(level=logging.INFO)
log = logging.getLogger("keyflow")

def db():
    con = sqlite3.connect(ROOT / "jobs.sqlite3", timeout=15)
    con.row_factory = sqlite3.Row
    return con

with db() as con:
    con.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, project TEXT NOT NULL, kind TEXT NOT NULL,
      status TEXT NOT NULL, progress INTEGER NOT NULL, stage TEXT NOT NULL,
      error TEXT, created REAL NOT NULL, completed REAL, payload TEXT
    );
    CREATE INDEX IF NOT EXISTS jobs_owner ON jobs(owner,created);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created REAL NOT NULL);
    UPDATE jobs SET status='failed', stage='Interrupted', error='The service restarted. Please retry.', completed=unixepoch()
      WHERE status IN ('waiting','processing');
    """)

@app.middleware("http")
async def reject_oversized_requests(request: Request, call_next):
    limits = {"/transcriptions": MAX_SIZE + 1024 * 1024, "/exports": 5 * 1024 * 1024}
    limit = limits.get(request.url.path)
    if request.method == "POST" and limit:
        length = request.headers.get("content-length")
        if length is None:
            return JSONResponse({"detail":"Content-Length is required."},status_code=411)
        if not length.isdecimal() or int(length) > limit:
            return JSONResponse({"detail":"Request exceeds the upload limit."},status_code=413)
    return await call_next(request)

@app.get("/health")
def health():
    return {"ok":True,"localMode":DEV}

@app.get("/catalog")
async def catalog(term: str = Query(min_length=1,max_length=100), limit: int = Query(25,ge=1,le=75)):
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.get("https://itunes.apple.com/search",params={
                "term":term,"limit":limit,"country":"US","media":"music","entity":"song"})
            response.raise_for_status()
            return response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502,"Apple’s catalog is temporarily unavailable.")

@app.post("/session")
def session():
    if not DEV:
        raise HTTPException(404)
    token = secrets.token_urlsafe(32)
    with db() as con:
        con.execute("DELETE FROM sessions WHERE created < ?", (time.time()-7*86400,))
        con.execute("INSERT INTO sessions VALUES (?,?)", (token,time.time()))
    return {"token":token}

async def identity(authorization: Annotated[str | None, Header()] = None):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401,"Sign in to use the studio.")
    token = authorization[7:]
    if DEV:
        with db() as con:
            row = con.execute("SELECT token FROM sessions WHERE token=? AND created>?", (token,time.time()-7*86400)).fetchone()
        if row:
            return token
    if not SUPABASE_URL or not SUPABASE_KEY:
        raise HTTPException(503,"Supabase authentication needs to be configured.")
    try:
        async with httpx.AsyncClient(timeout=7) as client:
            response = await client.get(SUPABASE_URL+"/auth/v1/user", headers={"apikey":SUPABASE_KEY,"Authorization":authorization})
            if response.status_code == 200:
                return str(uuid.UUID(response.json()["id"]))
    except (httpx.HTTPError, ValueError, KeyError):
        raise HTTPException(503,"Could not verify your account.")
    raise HTTPException(401,"Sign in again to continue.")

Owner = Annotated[str, Depends(identity)]

class Note(BaseModel):
    pitch: int = Field(ge=21,le=108)
    start: float = Field(ge=0,le=1100,allow_inf_nan=False)
    end: float = Field(gt=0,le=1101,allow_inf_nan=False)
    velocity: int = Field(ge=1,le=127)
    hand: Literal["left","right"]
    @model_validator(mode="after")
    def validate_timing(self):
        if self.end <= self.start:
            raise ValueError("A note must end after it starts.")
        return self

class Visual(BaseModel):
    instrument: Literal["Grand Piano","Concert Grand","Soft Piano","Bright Piano","Electric Piano","Cinematic Piano"] = "Grand Piano"
    aspect: Literal["16:9","9:16","1:1"] = "16:9"
    resolution: Literal[1080,1440,2160] = 1080
    left: str = Field("#a777ff",pattern=r"^#[0-9a-fA-F]{6}$")
    right: str = Field("#35dcf1",pattern=r"^#[0-9a-fA-F]{6}$")
    theme: Literal["gradient","classic","minimal","custom"] = "gradient"
    background: str = Field("",max_length=800000,pattern=r"^(data:image/jpeg;base64,[A-Za-z0-9+/=]+)?$")
    title: str = Field("",max_length=150)
    artist: str = Field("",max_length=150)
    branding: bool = True
    labels: bool = False
    zoomed: bool = False
    lead: float = Field(3.2,ge=1,le=8)
    silent: bool = False

class Export(BaseModel):
    project: uuid.UUID
    notes: list[Note] = Field(min_length=1,max_length=30000)
    bpm: float = Field(120,ge=20,le=350)
    kind: Literal["mid","wav","mp3","mp4"]
    title: str = Field("KeyFlow",min_length=1,max_length=150)
    settings: Visual = Field(default_factory=Visual)

class Cancelled(Exception):
    pass

def directory(job_id):
    return ROOT / job_id

def owned(job_id, owner):
    with db() as con:
        row = con.execute("SELECT * FROM jobs WHERE id=? AND owner=?", (str(job_id),owner)).fetchone()
    if not row:
        raise HTTPException(404,"Job not found.")
    return dict(row)

def reserve(owner, project, kind):
    job_id = str(uuid.uuid4())
    now = time.time()
    with db() as con:
        con.execute("BEGIN IMMEDIATE")
        count = con.execute("SELECT count(*) FROM jobs WHERE owner=? AND created>?", (owner,now-3600)).fetchone()[0]
        pending = con.execute("SELECT count(*) FROM jobs WHERE status IN ('waiting','processing')").fetchone()[0]
        if count >= 20 or pending >= 12:
            raise HTTPException(429,"The queue is at capacity. Please try again later.")
        con.execute("INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (job_id,owner,str(project),kind,"waiting",0,"Waiting",None,now,None,None))
    directory(job_id).mkdir(mode=0o700)
    return job_id

def cleanup():
    now = time.time()
    with db() as con:
        rows = con.execute("SELECT id FROM jobs WHERE completed<?", (now-86400,)).fetchall()
        con.executemany("DELETE FROM jobs WHERE id=?", [(row["id"],) for row in rows])
    for row in rows:
        shutil.rmtree(directory(row["id"]),ignore_errors=True)

@app.on_event("startup")
async def schedule_cleanup():
    async def periodic():
        while True:
            await asyncio.to_thread(cleanup)
            await asyncio.sleep(300)
    app.state.cleanup_task = asyncio.create_task(periodic())

@app.on_event("shutdown")
async def stop_cleanup():
    app.state.cleanup_task.cancel()

def execute(job_id, task):
    def progress(value, stage):
        with db() as con:
            changed = con.execute("UPDATE jobs SET progress=?,stage=?,status='processing' WHERE id=? AND status IN ('waiting','processing')",
                                  (value,stage,job_id)).rowcount
        if not changed:
            raise Cancelled()
    try:
        progress(1,"Starting")
        payload = task(directory(job_id), progress)
        with db() as con:
            changed = con.execute("UPDATE jobs SET status='completed',progress=100,stage='Completed',payload=?,completed=? WHERE id=? AND status='processing'",
                                  (json.dumps(payload),time.time(),job_id)).rowcount
        if not changed:
            raise Cancelled()
    except Cancelled:
        shutil.rmtree(directory(job_id),ignore_errors=True)
    except Exception as error:
        log.exception("Job %s failed",job_id)
        message = str(error) if isinstance(error,ValueError) else "Processing failed. Try a different recording or contact support."
        with db() as con:
            con.execute("UPDATE jobs SET status='failed',stage='Failed',error=?,completed=? WHERE id=? AND status!='cancelled'",
                        (message,time.time(),job_id))
        shutil.rmtree(directory(job_id),ignore_errors=True)

@app.post("/transcriptions",status_code=202)
async def upload(owner: Owner, file: Annotated[UploadFile,File()], project: Annotated[uuid.UUID,Form()],
                 licensed: Annotated[bool,Form()]):
    if not licensed:
        raise HTTPException(422,"Confirm that you have permission to process this recording.")
    extension = Path(file.filename or "").suffix.lower()
    if extension not in {".mp3",".wav",".flac",".m4a"}:
        raise HTTPException(415,"Choose an MP3, WAV, FLAC or M4A recording.")
    job_id = reserve(owner,project,"transcript")
    source = directory(job_id) / ("source" + extension)
    try:
        size = 0
        with source.open("wb") as output:
            while chunk := await file.read(1024*1024):
                size += len(chunk)
                if size > MAX_SIZE:
                    raise HTTPException(413,"Audio files are limited to 64 MB.")
                output.write(chunk)
        if not size:
            raise HTTPException(422,"The audio file is empty.")
        signature = source.open("rb")
        with signature:
            head = signature.read(16)
        valid = {".wav":len(head)>=12 and head[:4] in {b"RIFF",b"RF64"} and head[8:12]==b"WAVE",
                 ".flac":head.startswith(b"fLaC"),".m4a":head[4:8]==b"ftyp",
                 ".mp3":head.startswith(b"ID3") or (len(head)>1 and head[0]==255 and head[1]&224==224)}
        if not valid[extension]:
            raise HTTPException(415,"The file contents do not match the selected audio format.")
    except BaseException:
        shutil.rmtree(directory(job_id),ignore_errors=True)
        with db() as con:
            con.execute("DELETE FROM jobs WHERE id=?",(job_id,))
        raise
    finally:
        await file.close()
    POOL.submit(execute,job_id,lambda path, progress: transcribe(source,path,progress))
    return {"id":job_id}

@app.post("/exports",status_code=202)
def export(request: Export, owner: Owner):
    job_id = reserve(owner,request.project,request.kind)
    def task(path,progress):
        notes = [n.model_dump() for n in request.notes]
        settings = request.settings.model_dump()
        kind = request.kind
        if kind == "mid":
            progress(40,"Writing two-hand MIDI")
            midi_file(notes,request.bpm,PIANO_PROGRAMS[settings["instrument"]],path/"keyflow.mid")
        else:
            wav = path/"keyflow.wav"
            if kind=="mp4" and settings["silent"]:
                duration = max(n["end"] for n in notes)+1.5
                render_video(notes,None,duration,settings,path/"keyflow.mp4",progress)
            else:
                progress(10,"Synthesizing piano performance")
                duration = render_audio(notes,settings["instrument"],wav,progress)
                if kind == "mp3":
                    progress(75,"Encoding 320 kbps MP3")
                    ffmpeg("-i",wav,"-b:a","320k",path/"keyflow.mp3")
                    wav.unlink()
                if kind == "mp4":
                    render_video(notes,wav,duration,settings,path/"keyflow.mp4",progress)
                    wav.unlink()
        return {"format":kind, "title":request.title}
    POOL.submit(execute,job_id,task)
    return {"id":job_id}

@app.get("/jobs/{job_id}")
def status(job_id: uuid.UUID, owner: Owner):
    row = owned(job_id,owner)
    row.pop("owner")
    row["payload"] = json.loads(row["payload"]) if row["payload"] else None
    return row

@app.delete("/jobs/{job_id}")
def cancel(job_id: uuid.UUID, owner: Owner):
    owned(job_id,owner)
    with db() as con:
        con.execute("UPDATE jobs SET status='cancelled',stage='Cancelled',completed=? WHERE id=? AND status IN ('waiting','processing')",
                    (time.time(),str(job_id)))
    return {"ok":True}

def signature(job_id, expires, mode):
    return hmac.new(LINK_SECRET, f"{job_id}:{expires}:{mode}".encode(), hashlib.sha256).hexdigest()

def media_response(row, mode):
    kind = row["kind"]
    path = directory(row["id"]) / ("keyflow."+kind)
    if row["status"]!="completed" or kind not in {"mp4","mp3","wav","mid"} or not path.is_file():
        raise HTTPException(404,"File unavailable or expired.")
    title = json.loads(row["payload"] or "{}").get("title", "KeyFlow")
    name = ''.join(char for char in title if char.isalnum() or char in ' _-').strip() or "KeyFlow"
    return FileResponse(path,filename=name+"."+kind,content_disposition_type=mode,
                        headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"})

@app.get("/exports")
def recent_exports(owner: Owner):
    with db() as con:
        rows = con.execute(
            "SELECT id,kind,payload FROM jobs WHERE owner=? AND status='completed' AND kind!='transcript' AND completed>? ORDER BY completed DESC LIMIT 100",
            (owner,time.time()-86400),
        ).fetchall()
    return [{"id":row["id"], "kind":row["kind"], "title":json.loads(row["payload"] or "{}").get("title","KeyFlow")} for row in rows]

@app.get("/jobs/{job_id}/file")
def download(job_id: uuid.UUID, owner: Owner):
    return media_response(owned(job_id,owner),"attachment")

@app.post("/jobs/{job_id}/link")
def media_link(job_id: uuid.UUID, owner: Owner, mode: Literal["inline","attachment"] = "attachment"):
    row = owned(job_id,owner)
    if row["status"]!="completed" or row["kind"]=="transcript" or not (directory(row["id"])/("keyflow."+row["kind"])).is_file():
        raise HTTPException(404,"File unavailable or expired.")
    expires = int(time.time()) + 1800
    token = signature(job_id,expires,mode)
    return {"path":f"/media/{job_id}?expires={expires}&mode={mode}&token={token}"}

@app.get("/media/{job_id}")
def open_media(job_id: uuid.UUID, expires: int, mode: Literal["inline","attachment"], token: str):
    if not token.isascii() or expires < time.time() or not hmac.compare_digest(token,signature(job_id,expires,mode)):
        raise HTTPException(404,"File unavailable or expired.")
    with db() as con:
        row = con.execute("SELECT * FROM jobs WHERE id=?", (str(job_id),)).fetchone()
    if not row:
        raise HTTPException(404,"File unavailable or expired.")
    return media_response(dict(row),mode)
