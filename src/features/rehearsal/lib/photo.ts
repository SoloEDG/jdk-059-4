export type Photo = { width: number; height: number; data: Uint8ClampedArray };

export function emptyPhoto(width: number, height: number): Photo {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

type Rgb = [number, number, number];

function bounds(photo: Photo, x0: number, y0: number, x1: number, y1: number) {
  return {
    xs: Math.max(0, Math.floor(x0)), xe: Math.min(photo.width, Math.ceil(x1)),
    ys: Math.max(0, Math.floor(y0)), ye: Math.min(photo.height, Math.ceil(y1)),
  };
}

export function fillRect(photo: Photo, x0: number, y0: number, x1: number, y1: number, rgb: Rgb) {
  const b = bounds(photo, x0, y0, x1, y1);
  for (let y = b.ys; y < b.ye; y++) for (let x = b.xs; x < b.xe; x++) {
    const i = (y * photo.width + x) * 4;
    photo.data[i] = rgb[0]; photo.data[i + 1] = rgb[1]; photo.data[i + 2] = rgb[2]; photo.data[i + 3] = 255;
  }
}

export function addRect(photo: Photo, x0: number, y0: number, x1: number, y1: number, level: number) {
  const b = bounds(photo, x0, y0, x1, y1);
  const delta = Math.round(level * 255);
  for (let y = b.ys; y < b.ye; y++) for (let x = b.xs; x < b.xe; x++) {
    const i = (y * photo.width + x) * 4;
    photo.data[i] = Math.min(255, photo.data[i] + delta);
    photo.data[i + 1] = Math.min(255, photo.data[i + 1] + delta);
    photo.data[i + 2] = Math.min(255, photo.data[i + 2] + delta);
    photo.data[i + 3] = 255;
  }
}

function scanPolygon(photo: Photo, points: { x: number; y: number }[], paint: (index: number) => void) {
  let minY = Infinity, maxY = -Infinity;
  for (const p of points) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(photo.height - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const sy = y + 0.5, xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) xs.push(a.x + (sy - a.y) * (b.x - a.x) / (b.y - a.y));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.floor(xs[k] + 0.5)), x1 = Math.min(photo.width - 1, Math.ceil(xs[k + 1] - 0.5));
      for (let x = x0; x <= x1; x++) paint((y * photo.width + x) * 4);
    }
  }
}

export function fillPolygon(photo: Photo, points: { x: number; y: number }[], rgb: Rgb) {
  scanPolygon(photo, points, (i) => {
    photo.data[i] = rgb[0]; photo.data[i + 1] = rgb[1]; photo.data[i + 2] = rgb[2]; photo.data[i + 3] = 255;
  });
}

export function addPolygon(photo: Photo, points: { x: number; y: number }[], level: number) {
  const delta = Math.round(level * 255);
  scanPolygon(photo, points, (i) => {
    photo.data[i] = Math.min(255, photo.data[i] + delta);
    photo.data[i + 1] = Math.min(255, photo.data[i + 1] + delta);
    photo.data[i + 2] = Math.min(255, photo.data[i + 2] + delta);
    photo.data[i + 3] = 255;
  });
}

export function luminanceAt(photo: Photo, x: number, y: number): number {
  const px = Math.max(0, Math.min(photo.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(photo.height - 1, Math.round(y)));
  const i = (py * photo.width + px) * 4;
  return (photo.data[i] * 0.299 + photo.data[i + 1] * 0.587 + photo.data[i + 2] * 0.114) / 255;
}

export function medianAt(photo: Photo, x: number, y: number, half: number): number {
  const values: number[] = [];
  for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) values.push(luminanceAt(photo, x + dx, y + dy));
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}
