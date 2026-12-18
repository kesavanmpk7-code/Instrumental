
const audioFileInput = document.getElementById("audioFile");
const fileInfo = document.getElementById("fileInfo");
const processButton = document.getElementById("processButton");
const statusMessage = document.getElementById("statusMessage");
const progressContainer = document.getElementById("progressContainer");
const progressBar = document.getElementById("progressBar");

const resultsSection = document.getElementById("resultsSection");
const instrumentalAudio = document.getElementById("instrumentalAudio");
const instrumentalDownload = document.getElementById("instrumentalDownload");
const stemsContainer = document.getElementById("stemsContainer");

let selectedFile = null;
let pollingTimer = null;

const API_URL = window.APP_CONFIG.API_BASE_URL;

function setStatus(message, type = "") {
    statusMessage.textContent = message;
    statusMessage.className = "status-message";

    if (type) {
        statusMessage.classList.add(type);
    }
}

function formatFileSize(bytes) {
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}

audioFileInput.addEventListener("change", () => {
    const file = audioFileInput.files[0];

    selectedFile = null;
    processButton.disabled = true;
    resultsSection.classList.add("hidden");

    if (!file) {
        fileInfo.textContent = "No file selected";
        return;
    }

    const maxBytes = window.APP_CONFIG.MAX_FILE_SIZE_MB * 1024 * 1024;
    const isMp3 = file.type === "audio/mpeg" ||
        file.name.toLowerCase().endsWith(".mp3");

    if (!isMp3) {
        fileInfo.textContent = "Please select an MP3 file.";
        setStatus("Only MP3 files are supported.", "error");
        return;
    }

    if (file.size > maxBytes) {
        fileInfo.textContent = "File is too large.";
        setStatus(
            `Maximum file size is ${window.APP_CONFIG.MAX_FILE_SIZE_MB} MB.`,
            "error"
        );
        return;
    }

    selectedFile = file;
    fileInfo.textContent = `${file.name} (${formatFileSize(file.size)})`;
    setStatus("File selected. Ready to upload.");
    processButton.disabled = false;
});

processButton.addEventListener("click", async () => {
    if (!selectedFile) {
        setStatus("Please select an MP3 file first.", "error");
        return;
    }

    processButton.disabled = true;
    audioFileInput.disabled = true;
    resultsSection.classList.add("hidden");
    progressContainer.style.display = "block";
    progressBar.style.width = "5%";

    setStatus("Uploading your MP3...");

    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
        const response = await fetch(`${API_URL}/api/jobs`, {
            method: "POST",
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "Upload failed.");
        }

        if (!data.job_id) {
            throw new Error("The server did not return a job ID.");
        }

        setStatus("Upload complete. Waiting for AI processing...");
        progressBar.style.width = "10%";

        await pollJob(data.job_id);

    } catch (error) {
        setStatus(error.message, "error");
        processButton.disabled = false;
        audioFileInput.disabled = false;
        progressContainer.style.display = "none";
    }
});

async function pollJob(jobId) {
    clearInterval(pollingTimer);

    let attempts = 0;
    const maxAttempts = 360;

    async function checkStatus() {
        attempts++;

        try {
            const response = await fetch(
                `${API_URL}/api/jobs/${encodeURIComponent(jobId)}`
            );

            const job = await response.json();

            if (!response.ok) {
                throw new Error(job.detail || "Could not check job status.");
            }

            if (job.status === "queued") {
                setStatus("Your audio is queued for processing...");
                progressBar.style.width = "12%";
            } else if (job.status === "processing") {
                setStatus(job.message || "AI is separating the audio tracks...");
                const progress = Number(job.progress || 20);
                progressBar.style.width = `${Math.min(progress, 95)}%`;
            } else if (job.status === "completed") {
                clearInterval(pollingTimer);
                progressBar.style.width = "100%";
                setStatus("Instrumental processing completed.", "success");
                displayResults(job.results || {});
                processButton.disabled = false;
                audioFileInput.disabled = false;
                return true;
            } else if (job.status === "failed") {
                clearInterval(pollingTimer);
                throw new Error(job.error || "Audio processing failed.");
            }

            if (attempts >= maxAttempts) {
                clearInterval(pollingTimer);
                throw new Error("Processing is taking too long. Please check again later.");
            }

            return false;

        } catch (error) {
            clearInterval(pollingTimer);
            setStatus(error.message, "error");
            processButton.disabled = false;
            audioFileInput.disabled = false;
            progressContainer.style.display = "none";
            return true;
        }
    }

    const finished = await checkStatus();

    if (!finished) {
        pollingTimer = setInterval(async () => {
            const done = await checkStatus();
            if (done) clearInterval(pollingTimer);
        }, 5000);
    }
}

function displayResults(results) {
    resultsSection.classList.remove("hidden");

    if (results.instrumental_url) {
        const url = resolveMediaUrl(results.instrumental_url);
        instrumentalAudio.src = url;
        instrumentalDownload.href = url;
        instrumentalDownload.classList.remove("hidden");
    } else {
        instrumentalAudio.removeAttribute("src");
        instrumentalDownload.classList.add("hidden");
    }

    stemsContainer.innerHTML = "";

    const stems = Array.isArray(results.stems) ? results.stems : [];

    if (stems.length === 0) {
        stemsContainer.textContent = "No individual stems were returned.";
        return;
    }

    stems.forEach((stem) => {
        const row = document.createElement("div");
        row.className = "stem-row";

        const title = document.createElement("strong");
        title.textContent = stem.name || "Audio track";

        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = resolveMediaUrl(stem.url);

        const download = document.createElement("a");
        download.className = "download-button";
        download.href = resolveMediaUrl(stem.url);
        download.download = "";
        download.textContent = "Download track";

        row.appendChild(title);
        row.appendChild(audio);
        row.appendChild(download);

        stemsContainer.appendChild(row);
    });
}

function resolveMediaUrl(path) {
    if (!path) return "";

    try {
        return new URL(path, API_URL).toString();
    } catch {
        return path;
    }
}
