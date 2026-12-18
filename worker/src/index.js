const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function safeName(name) {
  return (name || "file")
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 100) || "file";
}

function encodeBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;

  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, Math.min(i + chunk, bytes.length))
    );
  }

  return btoa(binary);
}

async function github(env, path, options = {}) {
  const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`;

  return fetch(url, {
    ...options,
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "VBin",
      ...(options.headers || {}),
    },
  });
}

async function upload(request, env) {
  if (!env.GITHUB_TOKEN) {
    return response({ error: "Server is not configured." }, 500);
  }

  const form = await request.formData();
  const file = form.get("file");

  if (!file || typeof file.arrayBuffer !== "function") {
    return response({ error: "No file provided." }, 400);
  }

  const maxSize = Number(env.MAX_FILE_SIZE || 20971520);

  if (file.size === 0) {
    return response({ error: "Empty files are not supported." }, 400);
  }

  if (file.size > maxSize) {
    return response({
      error: `File exceeds the configured ${Math.floor(maxSize / 1048576)} MB limit.`
    }, 413);
  }

  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const filename = safeName(file.name);
  const path = `files/${id}-${filename}`;
  const bytes = new Uint8Array(await file.arrayBuffer());

  const uploadResult = await github(env, path, {
    method: "PUT",
    body: JSON.stringify({
      message: `VBin upload ${id}`,
      content: encodeBase64(bytes),
      branch: env.GITHUB_BRANCH || "main",
    }),
  });

  if (!uploadResult.ok) {
    const detail = await uploadResult.text();
    return response({
      error: "GitHub storage upload failed.",
      detail: detail.slice(0, 500),
    }, uploadResult.status);
  }

  const metadata = {
    id,
    filename: file.name,
    storedName: `${id}-${filename}`,
    size: file.size,
    type: file.type || "application/octet-stream",
    uploadedAt: new Date().toISOString(),
    downloadUrl: `https://raw.githubusercontent.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/${env.GITHUB_BRANCH || "main"}/${path}`,
  };

  const metadataResult = await github(env, `database/${id}.json`, {
    method: "PUT",
    body: JSON.stringify({
      message: `VBin metadata ${id}`,
      content: encodeBase64(new TextEncoder().encode(JSON.stringify(metadata, null, 2))),
      branch: env.GITHUB_BRANCH || "main",
    }),
  });

  if (!metadataResult.ok) {
    return response({
      error: "File uploaded, but metadata could not be saved.",
      id,
    }, 500);
  }

  return response({
    success: true,
    ...metadata,
    url: `${new URL(request.url).origin}/api/file/${id}`,
  }, 201);
}

async function getFile(id, env) {
  if (!/^[a-f0-9]{16}$/.test(id)) {
    return response({ error: "Invalid file ID." }, 400);
  }

  const result = await github(env, `database/${id}.json`);

  if (!result.ok) {
    return response({ error: "File not found." }, 404);
  }

  const data = await result.json();
  const binary = atob(data.content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const metadata = JSON.parse(new TextDecoder().decode(bytes));

  return response(metadata);
}

async function deleteFile(id, env) {
  if (!/^[a-f0-9]{16}$/.test(id)) {
    return response({ error: "Invalid file ID." }, 400);
  }

  const metadataResult = await github(env, `database/${id}.json`);

  if (metadataResult.status === 404) {
    return response({ error: "File not found." }, 404);
  }

  if (!metadataResult.ok) {
    return response({ error: "Could not load file metadata." }, 502);
  }

  const metadataData = await metadataResult.json();
  const binary = atob(metadataData.content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const metadata = JSON.parse(new TextDecoder().decode(bytes));
  const storedName = metadata.storedName;

  if (!storedName || !new RegExp(`^${id}-[a-zA-Z0-9._-]{1,100}$`).test(storedName)) {
    return response({ error: "Invalid file metadata." }, 500);
  }

  const fileResult = await github(env, `files/${storedName}`);

  if (fileResult.status === 404) {
    return response({ error: "Stored file not found." }, 404);
  }

  if (!fileResult.ok) {
    return response({ error: "Could not load stored file." }, 502);
  }

  const fileData = await fileResult.json();
  const fileDeleteResult = await github(env, `files/${storedName}`, {
    method: "DELETE",
    body: JSON.stringify({
      message: `VBin delete ${id}`,
      sha: fileData.sha,
      branch: env.GITHUB_BRANCH || "main",
    }),
  });

  if (!fileDeleteResult.ok) {
    return response({ error: "Could not delete stored file." }, 502);
  }

  const metadataDeleteResult = await github(env, `database/${id}.json`, {
    method: "DELETE",
    body: JSON.stringify({
      message: `VBin delete metadata ${id}`,
      sha: metadataData.sha,
      branch: env.GITHUB_BRANCH || "main",
    }),
  });

  if (!metadataDeleteResult.ok) {
    return response({
      error: "File deleted, but metadata could not be removed.",
      id,
    }, 500);
  }

  return response({ success: true, id });
}

async function listFiles(env) {
  const result = await github(env, "database");

  if (result.status === 404) return response({ files: [] });

  if (!result.ok) {
    return response({ error: "Could not list files." }, 502);
  }

  const entries = await result.json();
  const jsonFiles = entries.filter(
    item => item.type === "file" && item.name.endsWith(".json") && item.name !== "index.json"
  ).slice(0, 100);

  const files = await Promise.all(jsonFiles.map(async item => {
    const r = await fetch(item.download_url);
    if (!r.ok) return null;
    return r.json();
  }));

  return response({ files: files.filter(Boolean) });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const url = new URL(request.url);

    try {
      if (url.pathname === "/api/upload" && request.method === "POST") {
        return await upload(request, env);
      }

      if (url.pathname === "/api/files" && request.method === "GET") {
        return await listFiles(env);
      }

      const match = url.pathname.match(/^\/api\/file\/([a-f0-9]{16})$/);

      if (match && request.method === "GET") {
        return await getFile(match[1], env);
      }

      if (match && request.method === "DELETE") {
        return await deleteFile(match[1], env);
      }

      return response({ error: "Endpoint not found." }, 404);
    } catch (error) {
      return response({ error: error.message || "Internal error." }, 500);
    }
  },
};
