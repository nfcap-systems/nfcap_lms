/** Client-only helper for triggering a browser download from a base64 string returned by a
 * server action — same Blob/object-URL pattern DataIoView.tsx already uses for CSV exports, just
 * starting from base64 instead of plain text so it works for binary content like a PDF. */
export function downloadBase64File(base64: string, filename: string, mimeType: string): void {
  const bytes = atob(base64);
  const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    array[i] = bytes.charCodeAt(i);
  }
  triggerDownload(new Blob([array], { type: mimeType }), filename);
}

/** Starts a browser download. The anchor must be in the DOM and the object URL must outlive the
 * click — a detached anchor with an immediate revoke silently fails to download in some browsers. */
export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads already-built CSV text. The BOM makes Excel read accents/dashes as UTF-8. */
export function downloadCsvFile(filename: string, csv: string): void {
  triggerDownload(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }), filename);
}
