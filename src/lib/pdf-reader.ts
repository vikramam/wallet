"use client";

export interface PdfTextItem {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

export interface PdfPageSpatial {
  pageNumber: number;
  width: number;
  height: number;
  items: PdfTextItem[];
  lines: string[];
}

export interface PdfExtractionResult {
  lines: string[];
  pages: PdfPageSpatial[];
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
  const pages: PdfPageSpatial[] = [];
  const maxPages = Math.min(pdf.numPages, 9);

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const rowBuckets = new Map<number, PdfTextItem[]>();
    const pageItems: PdfTextItem[] = [];

    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const transform = item.transform as number[];
      const x = transform?.[4] ?? 0;
      const y = transform?.[5] ?? 0;
      const w = typeof item.width === "number" ? item.width : 0;
      const h = typeof item.height === "number" ? item.height : 10;
      const rec: PdfTextItem = { x, y, w, h, text: item.str };
      pageItems.push(rec);

      const yBucket = Math.round(y / 4) * 4;
      const bucket = rowBuckets.get(yBucket) || [];
      bucket.push(rec);
      rowBuckets.set(yBucket, bucket);
    }

    const pageLines: string[] = [];
    const sortedYs = Array.from(rowBuckets.keys()).sort((a, b) => b - a);
    const colGapThreshold = Math.max(28, vp1.width * 0.05);
    for (const y of sortedYs) {
      const parts = rowBuckets.get(y)!.sort((a, b) => a.x - b.x);
      // Split into separate segments when there is a large horizontal column/cell gap
      const segments: PdfTextItem[][] = [];
      let curSeg: PdfTextItem[] = [];
      for (const part of parts) {
        if (curSeg.length === 0) {
          curSeg.push(part);
        } else {
          const prev = curSeg[curSeg.length - 1];
          const prevEnd = prev.x + Math.max(0, prev.w);
          const gap = part.x - prevEnd;
          if (gap > colGapThreshold) {
            segments.push(curSeg);
            curSeg = [part];
          } else {
            curSeg.push(part);
          }
        }
      }
      if (curSeg.length > 0) segments.push(curSeg);

      for (const seg of segments) {
        const segText = seg
          .map((part) => part.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        if (segText) {
          pageLines.push(segText);
          lines.push(segText);
        }
      }
    }

    pages.push({
      pageNumber: p,
      width: vp1.width,
      height: vp1.height,
      items: pageItems,
      lines: pageLines,
    });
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
    pages,
    previewBlob,
    isDigitalText: lines.length >= 4,
  };
}
