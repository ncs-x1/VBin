# VBin API

Base URL: your deployed Cloudflare Worker URL.

## Upload
POST /api/upload

Content-Type: multipart/form-data

Field:
- file: the file to upload

## List
GET /api/files

Returns recent uploaded file metadata.

## File information
GET /api/file/:id

Returns metadata for a file.

## Delete
DELETE /api/file/:id

Deletes the stored file and its metadata.

## Storage
Files are stored in the VBin GitHub repository.
