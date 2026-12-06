import { facade } from '../../facade';
import type { Surface } from '../../../shared/document';
import type { DesignMark, Foreground, MarkWord, Pose, RehearsalVersion, Slot } from '../model/types';
import { encodeWord, wordOf, GLYPH_CELLS, cellLocal, GLYPH_COLS, GLYPH_ROWS } from './codebook';
import { makeView, worldPoint, foregroundRect, type View } from './geom';
import { addRect, emptyPhoto, fillRect, fillPolygon, luminanceAt, type Photo } from './photo';

/** Sample photos are rendered at phone-frame resolution, then downsampled once. */
export const PHOTO_W = 1440;
export const PHOTO_H = 810;
export const READ_W = 1440;
export const READ_H = 810;

export type Shot = { photo: Photo; read: Photo; view: View; visible: number; covered: number };

const SURFACE_TONE = { stone: 1, glass: 0.68, trim: 0.84, column: 0.76 } as const;

/** Render one fixture frame. Ground-truth slot data exists only inside this file. */
export function shootFrame(version: RehearsalVersion, slot: Slot, pose: Pose, foreground: Foreground[]): Shot {
  const view = makeView(pose, PHOTO_W, PHOTO_H);
  const photo = emptyPhoto(PHOTO_W, PHOTO_H);
  const base = 24 + pose.ambient * 46;
  fillRect(photo, 0, 0, PHOTO_W, PHOTO_H, [11, 12, 20]);
  for (const face of view.faces()) {
    const tone = SURFACE_TONE[face.surface.kind];
    fillPolygon(photo, face.corners, [
      Math.round(base * tone * 1.08), Math.round(base * tone * 0.95), Math.round(base * tone * 0.92 + 8),
    ]);
  }
  let visible = 0, covered = 0;
  for (const mark of version.marks) {
    const surface = facade.find(item => item.id === mark.surfaceId);
    if (!surface || (!pose.blocker && surface.movableBlock)) continue;
    const centre = view.points(worldPoint(surface, mark.u, mark.v));
    const span = glyphSpan(view, mark, surface);
    if (span < 4) continue;
    if (foreground.some(fg => {
      const rect = foregroundRect(fg, PHOTO_W, PHOTO_H);
      return centre.x >= rect.x0 && centre.x <= rect.x1 && centre.y >= rect.y0 && centre.y <= rect.y1;
    })) { covered++; continue; }
    visible++;
    stampGlyph(photo, view, version, slot, mark, surface);
  }
  for (const fg of foreground) {
    const rect = foregroundRect(fg, PHOTO_W, PHOTO_H);
    fillRect(photo, rect.x0, rect.y0, rect.x1, rect.y1, [9, 9, 15]);
    fillRect(photo, rect.x0, rect.y0, rect.x0 + 2, rect.y1, [66, 62, 78]);
    fillRect(photo, rect.x0, rect.y0, rect.x1, rect.y0 + 1, [54, 51, 64]);
  }
  return { photo, read: downsample(photo, READ_W, READ_H), view, visible, covered };
}

/**
 * Every glyph cell is projected, at one of two levels: low for bit 0, high for
 * bit 1. Peak addition never exceeds the design strength (<= 20% white).
 */
function stampGlyph(photo: Photo, view: View, version: RehearsalVersion, slot: Slot, mark: DesignMark, surface: Surface) {
  const word: MarkWord = wordOf(version.code, slot.token, slot.source, slot.ordinal);
  const bits = encodeWord(word);
  const centre = view.points(worldPoint(surface, mark.u, mark.v));
  const spans = glyphSpans(view, mark, surface);
  const strength = Math.min(0.2, version.settings.strength);
  const low = strength * 0.24;
  const padU = spans.u / GLYPH_COLS * 0.92;
  const padV = spans.v / GLYPH_ROWS * 0.92;
  for (let index = 0; index < GLYPH_CELLS; index++) {
    const local = cellLocal(index);
    const level = bits[index] ? strength : low;
    addRect(photo, centre.x + local.cu * spans.u - padU / 2, centre.y + local.cv * spans.v - padV / 2,
      centre.x + local.cu * spans.u + padU / 2, centre.y + local.cv * spans.v + padV / 2, level);
  }
}

function line(photo: Photo, a: { x: number; y: number }, b: { x: number; y: number }, rgb: [number, number, number]) {
  const steps = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
  for (let step = 0; step <= steps; step++) {
    const x = a.x + (b.x - a.x) * step / steps;
    const y = a.y + (b.y - a.y) * step / steps;
    fillRect(photo, x, y, x + 1.2, y + 1.2, rgb);
  }
}

export function glyphSpans(view: View, mark: DesignMark, surface: Surface) {
  const p0 = view.points(worldPoint(surface, mark.u, mark.v));
  const p1 = view.points(worldPoint(surface, mark.u + mark.wU, mark.v));
  const p2 = view.points(worldPoint(surface, mark.u, mark.v + mark.hV));
  return { u: Math.hypot(p1.x - p0.x, p1.y - p0.y), v: Math.hypot(p2.x - p0.x, p2.y - p0.y) };
}

export function glyphSpan(view: View, mark: DesignMark, surface: Surface) {
  const spans = glyphSpans(view, mark, surface);
  return Math.min(spans.u, spans.v);
}

export function downsample(photo: Photo, width: number, height: number): Photo {
  if (width === photo.width && height === photo.height) return photo;
  const out = emptyPhoto(width, height);
  const sx = photo.width / width, sy = photo.height / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px0 = Math.floor(x * sx), px1 = Math.max(px0 + 1, Math.floor((x + 1) * sx));
    const py0 = Math.floor(y * sy), py1 = Math.max(py0 + 1, Math.floor((y + 1) * sy));
    let r = 0, g = 0, b = 0;
    for (let py = py0; py < py1; py++) for (let px = px0; px < px1; px++) {
      const i = (py * photo.width + px) * 4;
      r += photo.data[i]; g += photo.data[i + 1]; b += photo.data[i + 2];
    }
    const n = (px1 - px0) * (py1 - py0);
    const o = (y * width + x) * 4;
    out.data[o] = r / n; out.data[o + 1] = g / n; out.data[o + 2] = b / n; out.data[o + 3] = 255;
  }
  return out;
}

export { luminanceAt };
