import { prepareImageForOcr } from "@/lib/image-preprocess";
import type { OcrWorkerResponse } from "@/workers/ocr.worker";

let workerInstance: Worker | null = null;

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
  onProgress?.("Preparing image...");
  const { width, height, rgba } = await prepareImageForOcr(imageBlob, 2200);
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
