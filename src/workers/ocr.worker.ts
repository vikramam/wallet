import * as ort from "onnxruntime-web";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

export interface OcrWorkerRequest {
  id: string;
  width: number;
  height: number;
  rgbaBuffer: ArrayBuffer;
  skipOcrIfQrFound?: boolean;
}

export interface OcrWorkerResponse {
  id: string;
  type: "progress" | "result" | "error";
  stage?: string;
  qrText?: string | null;
  lines?: string[];
  timingMs?: number;
  error?: string;
}

let zxingReady = false;
let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
let charDict: string[] = [];

async function ensureZXing() {
  if (zxingReady) return;
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string) =>
        path.endsWith(".wasm") ? "/wasm/zxing_reader.wasm" : `/wasm/${path}`,
    },
    fireImmediately: true,
  });
  zxingReady = true;
}

async function ensureOcrModels() {
  if (detSession && recSession && charDict.length > 0) return;

  ort.env.wasm.wasmPaths = "/wasm/";
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;

  const [detRes, recRes, dictRes] = await Promise.all([
    fetch("/models/det.onnx").then((r) => {
      if (!r.ok) throw new Error("Failed to load det.onnx");
      return r.arrayBuffer();
    }),
    fetch("/models/rec.onnx").then((r) => {
      if (!r.ok) throw new Error("Failed to load rec.onnx");
      return r.arrayBuffer();
    }),
    fetch("/models/dict.txt").then((r) => {
      if (!r.ok) throw new Error("Failed to load dict.txt");
      return r.text();
    }),
  ]);

  charDict = dictRes.split(/\r?\n/);
  detSession = await ort.InferenceSession.create(detRes, {
    executionProviders: ["wasm"],
  });
  recSession = await ort.InferenceSession.create(recRes, {
    executionProviders: ["wasm"],
  });
}

function resizeRgbaBilinear(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, y * scaleY);
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, x * scaleX);
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sx - x0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;
      const outIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 3; c++) {
        const top = src[i00 + c] * (1 - wx) + src[i10 + c] * wx;
        const bot = src[i01 + c] * (1 - wx) + src[i11 + c] * wx;
        dst[outIdx + c] = Math.round(top * (1 - wy) + bot * wy);
      }
      dst[outIdx + 3] = 255;
    }
  }
  return dst;
}

interface TextBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function extractBoxesFromProbMap(
  prob: Float32Array,
  mapW: number,
  mapH: number,
  validW: number,
  validH: number,
  origW: number,
  origH: number
): TextBox[] {
  const thresh = 0.32;
  const visited = new Uint8Array(mapW * mapH);
  const boxes: TextBox[] = [];
  const queueX = new Int32Array(mapW * mapH);
  const queueY = new Int32Array(mapW * mapH);

  const scaleX = origW / validW;
  const scaleY = origH / validH;

  for (let y = 0; y < validH; y++) {
    for (let x = 0; x < validW; x++) {
      const idx = y * mapW + x;
      if (visited[idx] || prob[idx] < thresh) continue;

      let head = 0;
      let tail = 0;
      queueX[tail] = x;
      queueY[tail] = y;
      tail++;
      visited[idx] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;

      while (head < tail) {
        const cx = queueX[head];
        const cy = queueY[head];
        head++;
        count++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [
          [cx - 1, cy],
          [cx + 1, cy],
          [cx, cy - 1],
          [cx, cy + 1],
        ];
        for (let n = 0; n < 4; n++) {
          const nx = neighbors[n][0];
          const ny = neighbors[n][1];
          if (nx >= 0 && nx < validW && ny >= 0 && ny < validH) {
            const nIdx = ny * mapW + nx;
            if (!visited[nIdx] && prob[nIdx] >= thresh) {
              visited[nIdx] = 1;
              queueX[tail] = nx;
              queueY[tail] = ny;
              tail++;
            }
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (count < 8 || bw < 4 || bh < 3) continue;

      // DBNet unclip expansion (~35% height padding around box)
      const padY = Math.max(2, Math.round(bh * 0.4));
      const padX = Math.max(3, Math.round(bh * 0.45));

      const x0 = Math.max(0, Math.floor((minX - padX) * scaleX));
      const y0 = Math.max(0, Math.floor((minY - padY) * scaleY));
      const x1 = Math.min(origW, Math.ceil((maxX + 1 + padX) * scaleX));
      const y1 = Math.min(origH, Math.ceil((maxY + 1 + padY) * scaleY));

      if (x1 - x0 >= 12 && y1 - y0 >= 8) {
        boxes.push({ x0, y0, x1, y1 });
      }
    }
  }

  // Sort reading order: top-to-bottom rows, left-to-right within similar row
  boxes.sort((a, b) => {
    const rowTol = Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.5;
    if (Math.abs(a.y0 - b.y0) <= rowTol) {
      return a.x0 - b.x0;
    }
    return a.y0 - b.y0;
  });

  return boxes.slice(0, 60);
}

function cropRgba(
  src: Uint8ClampedArray,
  srcW: number,
  box: TextBox
): { crop: Uint8ClampedArray; w: number; h: number } {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const crop = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcStart = ((box.y0 + y) * srcW + box.x0) * 4;
    const dstStart = y * w * 4;
    crop.set(src.subarray(srcStart, srcStart + w * 4), dstStart);
  }
  return { crop, w, h };
}

function decodeCtc(logits: Float32Array, seqLen: number, numClasses: number): string {
  let result = "";
  let prevIdx = 0;
  for (let t = 0; t < seqLen; t++) {
    const offset = t * numClasses;
    let bestIdx = 0;
    let bestVal = logits[offset];
    for (let c = 1; c < numClasses; c++) {
      if (logits[offset + c] > bestVal) {
        bestVal = logits[offset + c];
        bestIdx = c;
      }
    }
    if (bestIdx !== 0 && bestIdx !== prevIdx) {
      const ch = charDict[bestIdx];
      if (ch !== undefined && ch !== "#") {
        result += ch;
      }
    }
    prevIdx = bestIdx;
  }
  return result.trim();
}

async function runPpOcr(
  rgba: Uint8ClampedArray,
  origW: number,
  origH: number
): Promise<string[]> {
  if (!detSession || !recSession) return [];

  // Stage 1: Detection
  const maxSide = 736;
  const ratio = Math.min(1, maxSide / Math.max(origW, origH));
  const validW = Math.max(32, Math.round(origW * ratio));
  const validH = Math.max(32, Math.round(origH * ratio));
  const padW = Math.ceil(validW / 32) * 32;
  const padH = Math.ceil(validH / 32) * 32;

  const detResized = resizeRgbaBilinear(rgba, origW, origH, validW, validH);
  const detFloat = new Float32Array(3 * padH * padW);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const planeSize = padH * padW;

  for (let y = 0; y < validH; y++) {
    for (let x = 0; x < validW; x++) {
      const p = (y * validW + x) * 4;
      const dst = y * padW + x;
      // BGR order for PaddleOCR det
      detFloat[dst] = (detResized[p + 2] / 255 - mean[0]) / std[0];
      detFloat[planeSize + dst] = (detResized[p + 1] / 255 - mean[1]) / std[1];
      detFloat[2 * planeSize + dst] = (detResized[p] / 255 - mean[2]) / std[2];
    }
  }

  const detInput = new ort.Tensor("float32", detFloat, [1, 3, padH, padW]);
  const detOut = await detSession.run({ [detSession.inputNames[0]]: detInput });
  const probTensor = detOut[detSession.outputNames[0]];
  const probData = probTensor.data as Float32Array;

  const boxes = extractBoxesFromProbMap(
    probData,
    padW,
    padH,
    validW,
    validH,
    origW,
    origH
  );

  // Stage 2: Recognition per box
  const lines: string[] = [];
  const recH = 48;

  for (const box of boxes) {
    const { crop, w, h } = cropRgba(rgba, origW, box);
    const targetW = Math.min(640, Math.max(32, Math.round((w / h) * recH)));
    const alignedW = Math.ceil(targetW / 8) * 8;
    const resized = resizeRgbaBilinear(crop, w, h, targetW, recH);

    const recFloat = new Float32Array(3 * recH * alignedW);
    const recPlane = recH * alignedW;
    for (let y = 0; y < recH; y++) {
      for (let x = 0; x < targetW; x++) {
        const p = (y * targetW + x) * 4;
        const dst = y * alignedW + x;
        recFloat[dst] = (resized[p + 2] / 255 - 0.5) / 0.5;
        recFloat[recPlane + dst] = (resized[p + 1] / 255 - 0.5) / 0.5;
        recFloat[2 * recPlane + dst] = (resized[p] / 255 - 0.5) / 0.5;
      }
    }

    const recInput = new ort.Tensor("float32", recFloat, [1, 3, recH, alignedW]);
    const recOut = await recSession.run({ [recSession.inputNames[0]]: recInput });
    const outTensor = recOut[recSession.outputNames[0]];
    const dims = outTensor.dims;
    const text = decodeCtc(
      outTensor.data as Float32Array,
      Number(dims[1]),
      Number(dims[2])
    );
    if (text) lines.push(text);
  }

  return lines;
}

self.onmessage = async (event: MessageEvent<OcrWorkerRequest>) => {
  const { id, width, height, rgbaBuffer, skipOcrIfQrFound = true } = event.data;
  const started = performance.now();

  try {
    const postProgress = (stage: string) => {
      const msg: OcrWorkerResponse = { id, type: "progress", stage };
      self.postMessage(msg);
    };

    const rgba = new Uint8ClampedArray(rgbaBuffer);

    postProgress("Checking QR / Barcode locally...");
    await ensureZXing();
    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    const barcodes = await readBarcodes(imgData, {
      tryHarder: true,
      formats: ["QRCode", "PDF417", "DataMatrix"],
    });
    const qrText = barcodes[0]?.text || null;

    const isFullAadhaarQr =
      Boolean(qrText) &&
      (/^\d{100,}$/.test(qrText!.trim()) ||
        qrText!.includes("PrintLetterBarcodeData"));

    if (isFullAadhaarQr && skipOcrIfQrFound) {
      const msg: OcrWorkerResponse = {
        id,
        type: "result",
        qrText,
        lines: [],
        timingMs: Math.round(performance.now() - started),
      };
      self.postMessage(msg);
      return;
    }

    postProgress("Loading on-device PP-OCR models...");
    await ensureOcrModels();

    postProgress("Extracting text on-device...");
    const lines = await runPpOcr(rgba, width, height);

    const msg: OcrWorkerResponse = {
      id,
      type: "result",
      qrText,
      lines,
      timingMs: Math.round(performance.now() - started),
    };
    self.postMessage(msg);
  } catch (err) {
    const msg: OcrWorkerResponse = {
      id,
      type: "error",
      error: err instanceof Error ? err.message : "Local OCR failed.",
    };
    self.postMessage(msg);
  }
};
