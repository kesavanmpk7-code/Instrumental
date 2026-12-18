
import os
import uuid
import shutil
import asyncio
from pathlib import Path
from datetime import datetime, timezone
from typing import Optional

from fastapi import FastAPI, UploadFile, File, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles


APP_NAME = "AI Instrumental Creator"

MAX_FILE_SIZE_MB = int(os.getenv("MAX_FILE_SIZE_MB", "100"))
MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
OUTPUT_DIR = BASE_DIR / "outputs"

UPLOAD_DIR.mkdir(exist_ok=True)
OUTPUT_DIR.mkdir(exist_ok=True)

app = FastAPI(
    title=APP_NAME,
    version="1.0.0",
    description="Backend for AI-based instrumental audio processing."
)

allowed_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5500,http://127.0.0.1:5500"
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in allowed_origins],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

app.mount(
    "/media",
    StaticFiles(directory=str(OUTPUT_DIR)),
    name="media"
)

jobs = {}


def utc_now():
    return datetime.now(timezone.utc).isoformat()


async def save_upload(upload: UploadFile, destination: Path):
    total_size = 0

    try:
        with destination.open("wb") as output_file:
            while True:
                chunk = await upload.read(1024 * 1024)

                if not chunk:
                    break

                total_size += len(chunk)

                if total_size > MAX_FILE_SIZE_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Maximum upload size is {MAX_FILE_SIZE_MB} MB."
                    )

                output_file.write(chunk)

    except Exception:
        destination.unlink(missing_ok=True)
        raise

    finally:
        await upload.close()

    if total_size == 0:
        destination.unlink(missing_ok=True)
        raise HTTPException(
            status_code=400,
            detail="The uploaded file is empty."
        )


async def separate_audio_with_ai(input_path: Path, job_id: str):
    """
    AI PROVIDER INTEGRATION POINT

    Connect your selected cloud audio-separation provider here.

    Expected return format:

    {
        "instrumental": "/media/job-id/instrumental.mp3",
        "stems": [
            {
                "name": "Drums",
                "url": "/media/job-id/drums.mp3"
            },
            {
                "name": "Bass",
                "url": "/media/job-id/bass.mp3"
            }
        ]
    }

    The provider must return real processed audio files.
    Do not return placeholder URLs.
    """

    raise RuntimeError(
        "AI separation provider is not configured. "
        "Connect the selected cloud AI provider before processing."
    )


async def process_job(job_id: str, input_path: Path):
    jobs[job_id]["status"] = "processing"
    jobs[job_id]["progress"] = 15
    jobs[job_id]["message"] = "Preparing audio for AI processing."

    try:
        results = await separate_audio_with_ai(input_path, job_id)

        jobs[job_id]["status"] = "completed"
        jobs[job_id]["progress"] = 100
        jobs[job_id]["message"] = "Audio processing completed."
        jobs[job_id]["results"] = results
        jobs[job_id]["completed_at"] = utc_now()

    except Exception as error:
        jobs[job_id]["status"] = "failed"
        jobs[job_id]["error"] = str(error)
        jobs[job_id]["message"] = "Audio processing could not be completed."
        jobs[job_id]["completed_at"] = utc_now()

    finally:
        input_path.unlink(missing_ok=True)


@app.get("/")
async def home():
    return {
        "application": APP_NAME,
        "status": "online",
        "message": "Backend is running."
    }


@app.get("/health")
async def health():
    return {
        "status": "healthy",
        "timestamp": utc_now()
    }


@app.post("/api/jobs")
async def create_job(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...)
):
    filename = file.filename or ""

    if not filename.lower().endswith(".mp3"):
        raise HTTPException(
            status_code=400,
            detail="Only MP3 files are supported."
        )

    job_id = str(uuid.uuid4())
    input_path = UPLOAD_DIR / f"{job_id}.mp3"

    await save_upload(file, input_path)

    jobs[job_id] = {
        "job_id": job_id,
        "status": "queued",
        "progress": 0,
        "message": "Upload received.",
        "results": None,
        "error": None,
        "created_at": utc_now(),
        "completed_at": None
    }

    background_tasks.add_task(process_job, job_id, input_path)

    return {
        "job_id": job_id,
        "status": "queued",
        "message": "Upload received successfully."
    }


@app.get("/api/jobs/{job_id}")
async def get_job(job_id: str):
    job = jobs.get(job_id)

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found."
        )

    return job
  
