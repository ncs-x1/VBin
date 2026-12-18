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
        <div class="file-actions">
          <a href="${escapeHTML(file.downloadUrl)}" target="_blank" rel="noopener">
            Download →
          </a>
          <button
            class="share-button"
            type="button"
            data-action="share"
            data-url="${escapeHTML(file.downloadUrl)}"
            data-name="${escapeHTML(file.filename)}"
          >
            Share
          </button>
          <button
            class="delete-button"
            type="button"
            data-action="delete"
            data-id="${escapeHTML(file.id)}"
          >
            Delete
          </button>
        </div>
      </div>
    `).join("");
  } catch (error) {
    fileList.textContent = "Could not load files: " + error.message;
  }
}

fileList.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  if (button.dataset.action === "share") {
    await shareFile(button.dataset.url, button.dataset.name);
    return;
  }

  if (button.dataset.action === "delete") {
    await deleteFile(button.dataset.id, button);
  }
});

async function shareFile(url, filename) {
  const shareData = {
    title: filename,
    text: `Download ${filename}`,
    url,
  };

  try {
    if (navigator.share) {
      await navigator.share(shareData);
      statusBox.textContent = "Share dialog opened.";
      return;
    }

    await navigator.clipboard.writeText(url);
    statusBox.textContent = "Share link copied!";
  } catch (error) {
    if (error.name !== "AbortError") {
      statusBox.textContent = "Could not share this file.";
    }
  }
}

async function deleteFile(id, button) {
  if (!window.confirm("Delete this file? This cannot be undone.")) return;

  button.disabled = true;
  button.textContent = "Deleting...";

  try {
    const response = await fetch(`${API_BASE}/api/file/${id}`, {
      method: "DELETE",
    });
    const data = await response.json();

    if (!response.ok) throw new Error(data.error || "Delete failed.");

    statusBox.textContent = "File deleted.";
    await loadFiles();
  } catch (error) {
    statusBox.textContent = "Could not delete file: " + error.message;
    button.disabled = false;
    button.textContent = "Delete";
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

refreshButton.addEventListener("click", loadFiles);
loadFiles();
