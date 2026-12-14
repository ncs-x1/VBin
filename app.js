const API_BASE = "https://vbin-api.vfilebin.workers.dev";

const fileInput = document.getElementById("fileInput");
const chooseButton = document.getElementById("chooseButton");
const dropzone = document.getElementById("dropzone");
const statusBox = document.getElementById("uploadStatus");
const resultBox = document.getElementById("result");
const fileList = document.getElementById("fileList");
const refreshButton = document.getElementById("refreshButton");

chooseButton.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) uploadFile(fileInput.files[0]);
});

dropzone.addEventListener("dragover", event => {
  event.preventDefault();
  dropzone.classList.add("dragging");
});

dropzone.addEventListener("dragleave", () => {
  dropzone.classList.remove("dragging");
});

dropzone.addEventListener("drop", event => {
  event.preventDefault();
  dropzone.classList.remove("dragging");

  if (event.dataTransfer.files[0]) {
    uploadFile(event.dataTransfer.files[0]);
  }
});

function uploadFile(file) {
  if (API_BASE.includes("YOUR-WORKER-URL")) {
    statusBox.textContent = "Configure your Worker URL in app.js first.";
    return;
  }

  resultBox.hidden = true;
  statusBox.textContent = `Uploading ${file.name}...`;

  const form = new FormData();
  form.append("file", file);

  const xhr = new XMLHttpRequest();
  xhr.open("POST", `${API_BASE}/api/upload`);

  xhr.upload.addEventListener("progress", event => {
    if (event.lengthComputable) {
      const percent = Math.round(event.loaded / event.total * 100);
      statusBox.textContent = `Uploading... ${percent}%`;
    }
  });

  xhr.onload = () => {
    let data;

    try {
      data = JSON.parse(xhr.responseText);
    } catch {
      statusBox.textContent = "Invalid server response.";
      return;
    }

    if (xhr.status < 200 || xhr.status >= 300) {
      statusBox.textContent = data.error || "Upload failed.";
      return;
    }

    statusBox.textContent = "Upload complete!";
    const link = data.url;

    resultBox.hidden = false;
    resultBox.innerHTML = `
      <strong>File uploaded successfully!</strong>
      <p>${escapeHTML(data.filename)}</p>
      <a href="${link}" target="_blank" rel="noopener">Open file details</a>
      <br>
      <button id="copyLinkButton" type="button">Copy share link</button>
    `;

    document.getElementById("copyLinkButton").onclick = async () => {
      await navigator.clipboard.writeText(data.downloadUrl);
      statusBox.textContent = "Download link copied!";
    };

    loadFiles();
  };

  xhr.onerror = () => {
    statusBox.textContent = "Network error. Please try again.";
  };

  xhr.send(form);
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

async function loadFiles() {
  if (API_BASE.includes("YOUR-WORKER-URL")) {
    fileList.textContent = "Waiting for API configuration.";
    return;
  }

  fileList.textContent = "Loading files...";

  try {
    const response = await fetch(`${API_BASE}/api/files`);
    const data = await response.json();

    if (!response.ok) throw new Error(data.error);

    if (!data.files.length) {
      fileList.textContent = "No uploads yet.";
      return;
    }

    fileList.innerHTML = data.files.map(file => `
      <div class="file-item">
        <div>
          <div class="file-name">${escapeHTML(file.filename)}</div>
          <div class="file-meta">
            ${formatSize(file.size)} · ${new Date(file.uploadedAt).toLocaleString()}
          </div>
        </div>
        <a href="${escapeHTML(file.downloadUrl)}" target="_blank" rel="noopener">
          Download →
        </a>
      </div>
    `).join("");
  } catch (error) {
    fileList.textContent = "Could not load files: " + error.message;
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

refreshButton.addEventListener("click", loadFiles);
loadFiles();
