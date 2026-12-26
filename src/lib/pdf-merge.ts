"use client";

import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { PDFDocument } from "pdf-lib";
import { loadDocumentImage } from "@/lib/vault-db";
import type { VaultDocument } from "@/types/vault";

async function compressImageBlobToJpegBytes(blob: Blob): Promise<Uint8Array> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = url;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return new Uint8Array(await blob.arrayBuffer());
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.84)
    );
    if (!jpegBlob) {
      return new Uint8Array(await blob.arrayBuffer());
    }
    return new Uint8Array(await jpegBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function mergeDocumentsToPdf(
  vaultKey: CryptoKey,
  docs: VaultDocument[]
): Promise<{ blob: Blob; pageCount: number }> {
  const merged = await PDFDocument.create();

  for (const doc of docs) {
    if (doc.hasPdfAttachment) {
      const pdfBlob = await loadDocumentImage(vaultKey, doc.id, "pdf");
      if (pdfBlob) {
        const srcBytes = await pdfBlob.arrayBuffer();
        const srcPdf = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
        const copiedPages = await merged.copyPages(srcPdf, srcPdf.getPageIndices());
        for (const p of copiedPages) {
          merged.addPage(p);
        }
        continue;
      }
    }

    const sides: Array<"front" | "back"> = doc.hasBackImage
      ? ["front", "back"]
      : ["front"];

    for (const side of sides) {
      if (side === "front" && !doc.hasFrontImage) continue;
      if (side === "back" && !doc.hasBackImage) continue;
      const imgBlob = await loadDocumentImage(vaultKey, doc.id, side);
      if (!imgBlob) continue;

      const jpegBytes = await compressImageBlobToJpegBytes(imgBlob);
      const embedded = await merged.embedJpg(jpegBytes);
      // Fit onto A4-sized points (595 x 842) with clean margin
      const pageW = 595;
      const pageH = 842;
      const margin = 24;
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const ratio = Math.min(availW / embedded.width, availH / embedded.height);
      const drawW = embedded.width * ratio;
      const drawH = embedded.height * ratio;
      const page = merged.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  const outBytes = await merged.save();
  const copy = new Uint8Array(outBytes.length);
  copy.set(outBytes);
  return {
    blob: new Blob([copy.buffer], { type: "application/pdf" }),
    pageCount: merged.getPageCount(),
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function shareMergedPdf(
  blob: Blob,
  filename: string
): Promise<"shared" | "downloaded"> {
  const safeName = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;

  if (Capacitor.isNativePlatform()) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const base64 = uint8ToBase64(bytes);
    const written = await Filesystem.writeFile({
      path: safeName,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title: safeName,
      files: [written.uri],
    });
    return "shared";
  }

  const file = new File([blob], safeName, { type: "application/pdf" });
  if (
    typeof navigator !== "undefined" &&
    navigator.share &&
    navigator.canShare?.({ files: [file] })
  ) {
    await navigator.share({
      title: safeName,
      files: [file],
    });
    return "shared";
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return "downloaded";
}
