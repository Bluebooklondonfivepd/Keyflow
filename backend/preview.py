"""Serve the exported studio and API together for local development."""
from pathlib import Path

from starlette.staticfiles import StaticFiles

from main import app

app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent.parent / "out", html=True), name="studio")
