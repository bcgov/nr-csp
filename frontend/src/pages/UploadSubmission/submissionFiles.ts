// Matches SubmissionUpload and UploadSizeConfig. Each API request still carries a single XML.
const MB = 1024 * 1024;
const MAX_BYTES = 20 * MB;
const MAX_ENTRIES = 64;

export interface SubmissionFile {
  file: File;
  label: string;
  error?: string;
}

export async function submissionFiles(file: File): Promise<SubmissionFile[]> {
  const refuse = (error: string) => [{ file, label: file.name, error }];
  if (file.size > MAX_BYTES) return refuse('File too large (max 20 MB).');
  if (!file.size) return refuse('The file is empty. Choose a file that contains a CSP submission.');
  if (/\.xml$/i.test(file.name)) return [{ file, label: file.name }];
  if (!/\.zip$/i.test(file.name)) return refuse('Choose an XML or ZIP file.');

  try {
    const { ZipReader, BlobReader, Uint8ArrayWriter } = await import('@zip.js/zip.js/lib/zip-core-native.js');
    const reader = new ZipReader(new BlobReader(file), {
      useWebWorkers: false,
      checkCrc32: true,
      checkOverlappingEntry: true,
      checkLocalDirectory: true,
    });
    const files: SubmissionFile[] = [];
    const paths = new Set<string>();
    let remaining = Math.min(MAX_BYTES, Math.max(MB, file.size * 100));
    let count = 0;
    try {
      for await (const entry of reader.getEntriesGenerator()) {
        if (++count > MAX_ENTRIES) return refuse('The ZIP contains too many entries (maximum 64).');
        const path = entry.filename.replaceAll('\\', '/');
        if (
          !path.trim() ||
          path.length > 255 ||
          path.startsWith('/') ||
          path.includes(':') ||
          path.split('/').includes('..') ||
          entry.symlink
        ) {
          return refuse('The ZIP contains an invalid file or folder name.');
        }
        // Check before allocation. zip.js also stops the stream if output exceeds the declared size.
        remaining -= entry.uncompressedSize;
        if (remaining < 0)
          return refuse('The ZIP expands too far. Upload the XML files directly (maximum 20 MB each).');
        const name = path.split('/').pop()!;
        if (entry.directory || path.startsWith('__MACOSX/') || name === '.DS_Store') continue;
        if (!/\.xml$/i.test(name)) return refuse('The ZIP must contain only XML files.');
        if (paths.has(path)) return refuse('The ZIP contains duplicate file paths. Rename the files and try again.');
        paths.add(path);
        const bytes = await entry.getData(new Uint8ArrayWriter());
        files.push({
          file: new File([bytes], name, { type: 'application/xml' }),
          label: file.name + ' / ' + path,
          error: bytes.length ? undefined : 'This XML file is empty. Add the submission and upload it again.',
        });
      }
    } finally {
      await reader.close();
    }
    return files.length ? files : refuse('The ZIP contains no XML files.');
  } catch {
    return refuse('The ZIP file cannot be read. Create it again without encryption.');
  }
}
