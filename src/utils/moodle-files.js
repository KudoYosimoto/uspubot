function sanitizeStoredFile(file) {
  if (!file || typeof file !== "object" || !file.filename) {
    return null;
  }

  let fileurl = file.fileurl || null;

  if (fileurl) {
    try {
      const url = new URL(fileurl);
      url.searchParams.delete("token");
      url.searchParams.delete("wstoken");
      fileurl = url.toString();
    } catch {
      fileurl = null;
    }
  }

  return {
    filename: file.filename,
    filepath: file.filepath || "/",
    filesize: file.filesize ?? null,
    fileurl,
    timemodified: file.timemodified ?? null,
    mimetype: file.mimetype || null,
  };
}

function sanitizeStoredFiles(files = []) {
  if (!Array.isArray(files)) return [];
  return files.map(sanitizeStoredFile).filter(Boolean);
}

function filesSignature(files = []) {
  return sanitizeStoredFiles(files)
    .map(file =>
      [file.filename, file.filesize, file.timemodified].join(":")
    )
    .sort()
    .join("|");
}

module.exports = {
  sanitizeStoredFile,
  sanitizeStoredFiles,
  filesSignature,
};
