// MATLAB YOLO v2 stores one channel per anchor for each prediction component.
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

export function overlap(a, b) {
  const width = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const shared = width * height;
  return shared / (a.w * a.h + b.w * b.h - shared);
}

export function decodeTrunks(logits, dims, meta, sourceWidth, sourceHeight, threshold = meta.threshold) {
  const [, channels, gridHeight, gridWidth] = dims;
  const [, , inputHeight, inputWidth] = meta.inputShape;
  const count = meta.anchors.length;
  if (channels !== count * 6) throw new Error("Неожиданный формат выходных данных модели.");
  const gridArea = gridWidth * gridHeight;
  const scaleX = sourceWidth / inputWidth;
  const scaleY = sourceHeight / inputHeight;
  const candidates = [];

  for (let i = 0; i < gridArea; i += 1) {
    for (let anchor = 0; anchor < count; anchor += 1) {
      const value = (component) => logits[(component * count + anchor) * gridArea + i];
      const score = sigmoid(value(0));
      if (!(score >= threshold)) continue;
      const [height, width] = meta.anchors[anchor];
      const cx = ((i % gridWidth) + sigmoid(value(1))) * inputWidth / gridWidth;
      const cy = (Math.floor(i / gridWidth) + sigmoid(value(2))) * inputHeight / gridHeight;
      const halfW = width * Math.exp(value(3)) / 2;
      const halfH = height * Math.exp(value(4)) / 2;
      const x1 = Math.floor((Math.max(1, cx - halfW) - 1) * scaleX + 1);
      const y1 = Math.floor((Math.max(1, cy - halfH) - 1) * scaleY + 1);
      const x2 = Math.floor(Math.min(inputWidth, cx + halfW) * scaleX);
      const y2 = Math.floor(Math.min(inputHeight, cy + halfH) * scaleY);
      const w = x2 - x1 + 1;
      const h = y2 - y1 + 1;
      if (w > 0 && h > 0) candidates.push({ x: x1 - 1, y: y1 - 1, w, h, score });
    }
  }

  const kept = [];
  candidates.sort((a, b) => b.score - a.score);
  for (const box of candidates) {
    if (!kept.some((previous) => overlap(box, previous) > 0.5)) kept.push(box);
  }
  return kept.map(({ x, y, w, h, score }) => ({
    x: x / sourceWidth, y: y / sourceHeight, w: w / sourceWidth, h: h / sourceHeight, score,
  }));
}
