"use client";

export interface PdfExtractionResult {
  lines: string[];
  previewBlob: Blob;
  isDigitalText: boolean;
}

/**
 * Lazy-load pdfjs-dist only when a PDF is chosen, extract text lines from
 * pages 1-2, and render page 1 to a JPEG preview (also usable for OCR fallback).
 */
export async function extractPdfForScan(
  file: Blob,
  onProgress?: (stage: string) => void
): Promise<PdfExtractionResult> {
  onProgress?.("Loading offline PDF reader...");
  const pdfjs = await import("pdfjs-dist");
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = "/wasm/pdf.worker.min.mjs";
  }

  onProgress?.("Reading PDF pages locally...");
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  let pdf: Awaited<typeof loadingTask.promise>;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    const e = err as { name?: string; message?: string };
    if (e?.name === "PasswordException" || /password/i.test(e?.message || "")) {
      throw new Error(
        "PDF_PASSWORD_PROTECTED: This PDF is password-protected. Please remove the password or upload a screenshot instead."
      );
    }
    throw err;
  }

  const lines: string[] = [];
  const maxPages = Math.min(pdf.numPages, 9);

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rowBuckets = new Map<number, Array<{ x: number; text: string }>>();

    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const transform = item.transform as number[];
      const x = transform?.[4] ?? 0;
      const y = Math.round((transform?.[5] ?? 0) / 4) * 4;
      const bucket = rowBuckets.get(y) || [];
      bucket.push({ x, text: item.str });
      rowBuckets.set(y, bucket);
    }

    const sortedYs = Array.from(rowBuckets.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const parts = rowBuckets.get(y)!.sort((a, b) => a.x - b.x);
      const line = parts.map((part) => part.text).join(" ").replace(/\s+/g, " ").trim();
      if (line) lines.push(line);
    }
  }

  onProgress?.("Rendering page 1 preview...");
  const page1 = await pdf.getPage(1);
  const baseViewport = page1.getViewport({ scale: 1 });
  const targetScale = Math.min(2, Math.max(1.2, 1200 / Math.max(1, baseViewport.width)));
  const viewport = page1.getViewport({ scale: targetScale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not create canvas context for PDF preview.");
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page1.render({ canvasContext: ctx, viewport, canvas }).promise;

  const previewBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Failed to encode PDF preview."))),
      "image/jpeg",
      0.86
    );
  });

  await loadingTask.destroy();

  return {
    lines,
    previewBlob,
    isDigitalText: lines.length >= 4,
  };
}
