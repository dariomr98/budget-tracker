// File -> text, entirely on the device. PDFs with text are read directly (Soriana); scans and
// photos of paper tickets go through OCR (Carne Mart). The libraries load on first use.
import { parseTicket } from './parsers/index.js';

const lib = path => new URL(`../lib/${path}`, import.meta.url).href;

let pdfjs;
async function openPdf(data) {
  if (!pdfjs) {
    pdfjs = await import('../lib/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = lib('pdfjs/pdf.worker.min.mjs');
  }
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise;
}

// Rebuilds the printed rows: same height = same row, left to right, spaces from the gaps.
export function itemsToText(items) {
  const rows = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 6;
    let row = rows.find(r => Math.abs(r.y - y) < h / 2);
    if (!row) rows.push(row = { y, parts: [] });
    row.parts.push({ x, end: x + it.width, str: it.str, cw: it.width / it.str.length || 1 });
  }
  return rows.sort((a, b) => b.y - a.y).map(({ parts }) => {
    parts.sort((a, b) => a.x - b.x);
    return parts.reduce((s, p, i) => {
      const gap = i ? Math.round((p.x - parts[i - 1].end) / p.cw) : 0;
      return s + ' '.repeat(Math.max(0, gap)) + p.str;
    }, '');
  }).join('\n');
}

async function canvasFromPage(page) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(4, 2400 / Math.max(base.width, base.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
  return canvas;
}

async function canvasFromImage(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 2600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function ocr(canvases, onProgress) {
  const mod = await import('../lib/tesseract/tesseract.esm.min.js');
  const worker = await (mod.createWorker ?? mod.default.createWorker)('spa', 1, {
    workerPath: lib('tesseract/worker.min.js'),
    corePath: lib('tesseract/tesseract-core-simd-lstm.wasm.js'),
    langPath: lib('tesseract'),
    workerBlobURL: false,
    cacheMethod: 'none', // the service worker already keeps these files
    logger: m => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  });
  try {
    // 6 = one uniform block: keeps each ticket row on one line of text.
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    let text = '';
    for (const c of canvases) text += `${(await worker.recognize(c)).data.text}\n`;
    return text;
  } finally {
    await worker.terminate();
  }
}

// -> { ticket, source: 'pdf' | 'foto' }; ticket is null when the store is not recognized.
export async function readTicket(file, { storeId = null, onStep } = {}) {
  let canvases;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    onStep?.('Leyendo el PDF…');
    const pdf = await openPdf(new Uint8Array(await file.arrayBuffer()));
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
    const text = (await Promise.all(pages.map(async p => itemsToText((await p.getTextContent()).items)))).join('\n');
    if (text.replace(/\s/g, '').length > 40) return { ticket: parseTicket(text, storeId), source: 'pdf' };
    canvases = [];
    for (const p of pages) canvases.push(await canvasFromPage(p));
  } else {
    canvases = [await canvasFromImage(file)];
  }
  onStep?.('Leyendo la imagen…');
  const text = await ocr(canvases, p => onStep?.(`Leyendo la imagen… ${Math.round(p * 100)}%`));
  return { ticket: parseTicket(text, storeId), source: 'foto' };
}
