import { DocVaultNative, isNativeAndroid } from "@/lib/docvault-native";
import { prepareImageForOcr } from "@/lib/image-preprocess";
import type { OcrWorkerResponse } from "@/workers/ocr.worker";

let workerInstance: Worker | null = null;

function blobToBase64Data(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.readAsDataURL(blob);
  });
}

function getOcrWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(
      new URL("../workers/ocr.worker.ts", import.meta.url),
      { type: "module" }
    );
  }
  return workerInstance;
}

export async function runLocalDocumentScan(
  imageBlob: Blob,
  onProgress?: (stage: string) => void
): Promise<{ qrText: string | null; lines: string[]; timingMs: number }> {
  if (isNativeAndroid()) {
    try {
      const t0 = performance.now();
      onProgress?.("Scanning with on-device Android ML Kit...");
      const base64 = await blobToBase64Data(imageBlob);
      const nativeRes = await DocVaultNative.recognizeImage({ base64 });
      if (nativeRes.qrText || (nativeRes.lines && nativeRes.lines.length > 0)) {
        return {
          qrText: nativeRes.qrText ?? null,
          lines: nativeRes.lines ?? [],
          timingMs: Math.round(performance.now() - t0),
        };
      }
    } catch {
      // Fall back to WASM PP-OCR + ZXing if ML Kit model isn't ready
    }
  }

  onProgress?.("Preparing image...");
  const { width, height, rgba } = await prepareImageForOcr(imageBlob, 2400);
  const worker = getOcrWorker();
  const id = crypto.randomUUID();

  return new Promise((resolve, reject) => {
    const handleMessage = (event: MessageEvent<OcrWorkerResponse>) => {
      const data = event.data;
      if (data.id !== id) return;

      if (data.type === "progress" && data.stage) {
        onProgress?.(data.stage);
      } else if (data.type === "result") {
        worker.removeEventListener("message", handleMessage);
        worker.removeEventListener("error", handleError);
        resolve({
          qrText: data.qrText ?? null,
          lines: data.lines ?? [],
          timingMs: data.timingMs ?? 0,
        });
      } else if (data.type === "error") {
        worker.removeEventListener("message", handleMessage);
        worker.removeEventListener("error", handleError);
        reject(new Error(data.error || "Local OCR error"));
      }
    };

    const handleError = (err: ErrorEvent) => {
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
      reject(new Error(err.message || "OCR worker crashed"));
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);

    const copy = new Uint8ClampedArray(rgba);
    worker.postMessage(
      {
        id,
        width,
        height,
        rgbaBuffer: copy.buffer,
        skipOcrIfQrFound: true,
      },
      [copy.buffer]
    );
  });
}
