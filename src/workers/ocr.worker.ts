import * as ort from "onnxruntime-web/wasm";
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

function getOriginPrefix(): string {
  const origin = self.location?.origin;
  return origin && origin !== "null" ? origin : "";
}

async function ensureZXing() {
  if (zxingReady) return;
  const base = getOriginPrefix();
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string) =>
        path.endsWith(".wasm")
          ? `${base}/wasm/zxing_reader.wasm`
          : `${base}/wasm/${path}`,
    },
    fireImmediately: true,
  });
  zxingReady = true;
}

async function ensureOcrModels() {
  if (detSession && recSession && charDict.length > 0) return;

  const base = getOriginPrefix();
  ort.env.wasm.wasmPaths = `${base}/wasm/`;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.simd = true;

  const [detRes, recRes, dictRes] = await Promise.all([
    fetch(`${base}/models/det.onnx`).then((r) => {
      if (!r.ok) throw new Error(`Failed to load det.onnx (${r.status})`);
      return r.arrayBuffer();
    }),
    fetch(`${base}/models/rec.onnx`).then((r) => {
      if (!r.ok) throw new Error(`Failed to load rec.onnx (${r.status})`);
      return r.arrayBuffer();
    }),
    fetch(`${base}/models/dict.txt`).then((r) => {
      if (!r.ok) throw new Error(`Failed to load dict.txt (${r.status})`);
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

      // DBNet unclip expansion (~22% vertical, ~30% horizontal padding around box)
      const padY = Math.max(1, Math.round(bh * 0.22));
      const padX = Math.max(2, Math.round(bh * 0.3));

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

  return boxes.slice(0, 110);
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

function rotateRgba90CW(
  src: Uint8ClampedArray,
  w: number,
  h: number
): { crop: Uint8ClampedArray; w: number; h: number } {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const srcIdx = (y * w + x) * 4;
      const nx = h - 1 - y;
      const ny = x;
      const dstIdx = (ny * h + nx) * 4;
      out[dstIdx] = src[srcIdx];
      out[dstIdx + 1] = src[srcIdx + 1];
      out[dstIdx + 2] = src[srcIdx + 2];
      out[dstIdx + 3] = src[srcIdx + 3];
    }
  }
  return { crop: out, w: h, h: w };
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
  const maxSide = 960;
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

  // Stage 2: Recognition per box + row grouping so split words / MRZ stay on one line
  const recognized: Array<{ box: TextBox; text: string }> = [];
  const recH = 48;

  for (const box of boxes) {
    let { crop, w, h } = cropRgba(rgba, origW, box);
    if (h > w * 1.4) {
      ({ crop, w, h } = rotateRgba90CW(crop, w, h));
    }
    const targetW = Math.min(640, Math.max(24, Math.round((w / h) * recH)));
    const resized = resizeRgbaBilinear(crop, w, h, targetW, recH);

    const recFloat = new Float32Array(3 * recH * targetW);
    const recPlane = recH * targetW;
    for (let y = 0; y < recH; y++) {
      for (let x = 0; x < targetW; x++) {
        const p = (y * targetW + x) * 4;
        const dst = y * targetW + x;
        recFloat[dst] = (resized[p + 2] / 255 - 0.5) / 0.5;
        recFloat[recPlane + dst] = (resized[p + 1] / 255 - 0.5) / 0.5;
        recFloat[2 * recPlane + dst] = (resized[p] / 255 - 0.5) / 0.5;
      }
    }

    const recInput = new ort.Tensor("float32", recFloat, [1, 3, recH, targetW]);
    const recOut = await recSession.run({ [recSession.inputNames[0]]: recInput });
    const outTensor = recOut[recSession.outputNames[0]];
    const dims = outTensor.dims;
    const text = decodeCtc(
      outTensor.data as Float32Array,
      Number(dims[1]),
      Number(dims[2])
    );
    if (text) recognized.push({ box, text });
  }

  // Merge words that lie on the same horizontal line (crucial for Passport MRZ & full names)
  const mergedLines: string[] = [];
  let currentGroup: Array<{ box: TextBox; text: string }> = [];

  for (const item of recognized) {
    if (currentGroup.length === 0) {
      currentGroup.push(item);
      continue;
    }
    const prev = currentGroup[currentGroup.length - 1];
    const prevCy = (prev.box.y0 + prev.box.y1) / 2;
    const currCy = (item.box.y0 + item.box.y1) / 2;
    const minH = Math.min(prev.box.y1 - prev.box.y0, item.box.y1 - item.box.y0);
    if (Math.abs(currCy - prevCy) <= minH * 0.6) {
      currentGroup.push(item);
    } else {
      currentGroup.sort((a, b) => a.box.x0 - b.box.x0);
      mergedLines.push(currentGroup.map((g) => g.text).join(" "));
      currentGroup = [item];
    }
  }
  if (currentGroup.length > 0) {
    currentGroup.sort((a, b) => a.box.x0 - b.box.x0);
    mergedLines.push(currentGroup.map((g) => g.text).join(" "));
  }

  return mergedLines;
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

    const cropRgba = (
      src: Uint8ClampedArray,
      srcW: number,
      _srcH: number,
      x0: number,
      y0: number,
      cw: number,
      ch: number
    ): Uint8ClampedArray => {
      const out = new Uint8ClampedArray(cw * ch * 4);
      for (let y = 0; y < ch; y++) {
        const srcStart = ((y0 + y) * srcW + x0) * 4;
        out.set(src.subarray(srcStart, srcStart + cw * 4), y * cw * 4);
      }
      return out;
    };

    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    let barcodes = await readBarcodes(imgData, {
      tryHarder: true,
      formats: ["QRCode", "PDF417", "DataMatrix"],
    });

    // Multi-region QR pass for dense Secure QRs (e.g. combined Front+Back PVC Aadhaar)
    if (!barcodes[0]?.text && width >= 300 && height >= 300) {
      const regions: Array<[number, number, number, number]> = [
        // Bottom-right quadrant (back side QR in stacked Front+Back PVC or e-Aadhaar bottom-right)
        [Math.floor(width * 0.45), Math.floor(height * 0.45), Math.floor(width * 0.55), Math.floor(height * 0.55)],
        // Center-left region (large Secure QR on full-page A4 e-Aadhaar PDF/printout)
        [Math.floor(width * 0.15), Math.floor(height * 0.38), Math.floor(width * 0.42), Math.floor(height * 0.36)],
        // Right half (single-side back card QR)
        [Math.floor(width * 0.4), 0, Math.floor(width * 0.6), height],
      ];
      for (const [rx, ry, rw, rh] of regions) {
        if (rw < 64 || rh < 64) continue;
        const sub = cropRgba(rgba, width, height, rx, ry, rw, rh);
        const subRes = await readBarcodes(new ImageData(new Uint8ClampedArray(sub), rw, rh), {
          tryHarder: true,
          formats: ["QRCode", "PDF417", "DataMatrix"],
        });
        if (subRes[0]?.text) {
          barcodes = subRes;
          break;
        }
      }
    }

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
