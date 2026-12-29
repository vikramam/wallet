import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import type { VaultDocument } from "@/types/vault";
import { formatDocDisplayNumber } from "./doc-parsers";

export async function renderSafeImageBlob(
  blob: Blob,
  watermarkText?: string
): Promise<Blob> {
  if (!watermarkText?.trim()) return blob;

  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return blob;

    ctx.drawImage(bitmap, 0, 0);

    // Stamp repeating diagonal watermark for privacy when sharing IDs
    const text = watermarkText.trim().toUpperCase();
    const fontSize = Math.max(18, Math.round(bitmap.width / 22));
    ctx.save();
    ctx.translate(bitmap.width / 2, bitmap.height / 2);
    ctx.rotate(-Math.PI / 7);
    ctx.font = `700 ${fontSize}px sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(220, 38, 38, 0.28)";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 2;

    for (let y = -bitmap.height; y <= bitmap.height; y += fontSize * 4) {
      ctx.strokeText(text, 0, y);
      ctx.fillText(text, 0, y);
    }
    ctx.restore();

    const out = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.88)
    );
    return out || blob;
  } finally {
    bitmap.close();
  }
}

export interface PdfBundleEntry {
  doc: VaultDocument;
  frontBlob?: Blob | null;
  backBlob?: Blob | null;
}

async function blobToJpegBytes(blob: Blob): Promise<Uint8Array> {
  if (blob.type === "image/jpeg") {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return new Uint8Array(await blob.arrayBuffer());
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    const jpegBlob = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, "image/jpeg", 0.88)
    );
    return new Uint8Array(await (jpegBlob || blob).arrayBuffer());
  } finally {
    bitmap.close();
  }
}

export async function buildSafeSharePdf(
  entries: PdfBundleEntry[],
  options: {
    maskSensitive?: boolean;
    watermark?: string;
    imagesOnly?: boolean;
  }
): Promise<Blob> {
  const pdf = await PDFDocument.create();
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);

  const pageWidth = 595.28; // A4 pt
  const pageHeight = 841.89;
  const margin = 42;

  for (const entry of entries) {
    const page = pdf.addPage([pageWidth, pageHeight]);
    let cursorY = pageHeight - margin;

    if (!options.imagesOnly) {
      page.drawText(entry.doc.title, {
        x: margin,
        y: cursorY,
        size: 18,
        font: fontBold,
        color: rgb(0.05, 0.08, 0.1),
      });
      cursorY -= 18;

      const subtitle = `${entry.doc.holderName} • ${formatDocDisplayNumber(
        entry.doc.type,
        options.maskSensitive ? entry.doc.maskedNumber : entry.doc.primaryNumber
      )}`;
      page.drawText(subtitle, {
        x: margin,
        y: cursorY,
        size: 11,
        font: fontRegular,
        color: rgb(0.35, 0.4, 0.48),
      });
      cursorY -= 20;
    }

    // Draw Front & Back images if present
    const imageBlobs = [entry.frontBlob, entry.backBlob].filter(
      (b): b is Blob => Boolean(b)
    );

    for (const rawBlob of imageBlobs) {
      const processed = options.watermark
        ? await renderSafeImageBlob(rawBlob, options.watermark)
        : rawBlob;
      const jpegBytes = await blobToJpegBytes(processed);
      const embedded = await pdf.embedJpg(jpegBytes);

      const maxImgW = pageWidth - margin * 2;
      const maxImgH = options.imagesOnly
        ? imageBlobs.length > 1
          ? (pageHeight - margin * 2 - 24) / 2
          : pageHeight - margin * 2
        : imageBlobs.length > 1
          ? 250
          : 380;
      const scale = Math.min(maxImgW / embedded.width, maxImgH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      if (!options.imagesOnly && cursorY - drawH < margin + 60) break;
      const drawX = options.imagesOnly ? (pageWidth - drawW) / 2 : margin;
      page.drawImage(embedded, {
        x: drawX,
        y: cursorY - drawH,
        width: drawW,
        height: drawH,
      });
      cursorY -= drawH + 18;
    }

    if (!options.imagesOnly) {
      // Draw clean extracted fields summary table
      cursorY -= 6;
      for (const field of entry.doc.fields) {
        if (cursorY < margin + 20) break;
        const val =
          options.maskSensitive && field.sensitive && field.maskedValue
            ? field.maskedValue
            : field.value;
        page.drawText(`${field.label}:`, {
          x: margin,
          y: cursorY,
          size: 10,
          font: fontBold,
          color: rgb(0.25, 0.3, 0.38),
        });
        page.drawText(String(val || "-"), {
          x: margin + 130,
          y: cursorY,
          size: 10,
          font: fontRegular,
          color: rgb(0.05, 0.08, 0.1),
        });
        cursorY -= 16;
      }
    }

    // Diagonal PDF watermark if requested
    if (options.watermark?.trim()) {
      page.drawText(options.watermark.trim().toUpperCase(), {
        x: 95,
        y: pageHeight / 2 - 40,
        size: 28,
        font: fontBold,
        color: rgb(0.85, 0.18, 0.18),
        opacity: 0.22,
        rotate: degrees(32),
      });
    }
  }

  const pdfBytes = await pdf.save();
  const copy = new Uint8Array(pdfBytes.length);
  copy.set(pdfBytes);
  return new Blob([copy.buffer], { type: "application/pdf" });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === "string" ? reader.result : "";
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error("Failed to read file bytes."));
    reader.readAsDataURL(blob);
  });
}

export async function shareOrDownloadFile(
  blob: Blob,
  filename: string,
  title: string
): Promise<"shared" | "downloaded"> {
  if (Capacitor.isNativePlatform()) {
    const base64Data = await blobToBase64(blob);
    const saved = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title,
      url: saved.uri,
      dialogTitle: title,
    });
    return "shared";
  }

  const file = new File([blob], filename, {
    type: blob.type || "application/octet-stream",
  });

  if (
    typeof navigator !== "undefined" &&
    navigator.share &&
    navigator.canShare?.({ files: [file] })
  ) {
    await navigator.share({
      files: [file],
      title,
    });
    return "shared";
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}
