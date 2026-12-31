import qrcode from 'qrcode-generator';
import type jsPDF from 'jspdf';

/** QR matrix for a text (error correction M, size picked automatically). */
export function qrMatrix(text: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

/** Draws the QR as vector squares (crisp at any print size) with a white quiet zone around it. Returns the total size drawn. */
export function drawQr(doc: jsPDF, text: string, x: number, y: number, size: number): number {
  const m = qrMatrix(text), quiet = 2;
  const cell = size / (m.length + quiet * 2);
  doc.setFillColor(255, 255, 255); doc.rect(x, y, size, size, 'F');
  doc.setFillColor(0, 0, 0);
  m.forEach((row, r) => row.forEach((dark, c) => { if (dark) doc.rect(x + (c + quiet) * cell, y + (r + quiet) * cell, cell + 0.02, cell + 0.02, 'F'); }));
  return size;
}
