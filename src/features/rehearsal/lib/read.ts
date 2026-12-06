import type { Surface } from '../../../shared/document';
import { facade } from '../../facade';
import type { DesignMark, Foreground, MarkReading, RehearsalVersion } from '../model/types';
import { GLYPH_CELLS, cellLocal, decodeWord } from './codebook';
import { inForeground, insidePolygon, screenToUV, worldPoint, type View } from './geom';
import { glyphSpans } from './shoot';
import { luminanceAt, type Photo } from './photo';

export type ReadOptions = { searchRadius: number };
export const DEFAULT_READ: ReadOptions = { searchRadius: 2 };

/** Mean luminance inside a cell footprint minus the glyph border ring. */
function cellMean(photo: Photo, x: number, y: number, w: number, h: number): number {
  const hx = Math.max(1, Math.round(w * 0.34)), hy = Math.max(1, Math.round(h * 0.34));
  let sum = 0, n = 0;
  for (let dy = -hy; dy <= hy; dy++) for (let dx = -hx; dx <= hx; dx++) { sum += luminanceAt(photo, x + dx, y + dy); n++; }
  return sum / n;
}

function glyphCells(photo: Photo, x: float, y: float, spans: { u: number; v: number }): number[] {
  const w = spans.u / 5, h = spans.v / 4;
  const values: number[] = [];
  for (let cell = 0; cell < GLYPH_CELLS; cell++) {
    const local = cellLocal(cell);
    values.push(cellMean(photo, x + local.cu * spans.u, y + local.cv * spans.v, w, h));
  }
  return values;
}

type float = number;

/** Background from the ring just outside the glyph box. */
function borderMean(photo: Photo, x: number, y: number, spans: { u: number; v: number }): number {
  const w = spans.u / 5, h = spans.v / 4;
  const halfW = Math.max(1, Math.round(spans.u * 0.5 + w * 0.4));
  const halfH = Math.max(1, Math.round(spans.v * 0.5 + h * 0.4));
  const band = Math.max(1, Math.round(h * 0.5));
  let sum = 0, n = 0;
  for (let dx = -halfW; dx <= halfW; dx++) {
    sum += luminanceAt(photo, x + dx, y - halfH); n++;
    sum += luminanceAt(photo, x + dx, y + halfH); n++;
  }
  for (let dy = -halfH; dy <= halfH; dy++) {
    sum += luminanceAt(photo, x - halfW, y + dy); n++;
    sum += luminanceAt(photo, x + halfW, y + dy); n++;
    void band;
  }
  return sum / n;
}

function locate(photo: Photo, expected: { x: number; y: number }, radius: number, spans: { u: number; v: number }, foreground: Foreground[]) {
  let best = { x: expected.x, y: expected.y, score: Number.NEGATIVE_INFINITY };
  const bg = borderMean(photo, Math.round(expected.x), Math.round(expected.y), spans);
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    const x = Math.round(expected.x + dx), y = Math.round(expected.y + dy);
    if (inForeground(foreground, photo.width, photo.height, { x, y })) continue;
    const values = glyphCells(photo, x, y, spans);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const score = mean - bg;
    if (score > best.score) best = { x, y, score };
  }
  return best;
}

/** 1-D two-cluster split: the low cluster is the 0.3x pedestal, the high cluster is a 1. */
function clusters(values: number[]): { low: number; high: number; ok: boolean } {
  const min = Math.min(...values), max = Math.max(...values);
  let low = min, high = max;
  for (let iter = 0; iter < 4; iter++) {
    const cut = (low + high) / 2;
    const lows = values.filter(value => value <= cut);
    const highs = values.filter(value => value > cut);
    if (!lows.length || !highs.length) return { low: min, high: max, ok: false };
    low = lows.reduce((a, b) => a + b, 0) / lows.length;
    high = highs.reduce((a, b) => a + b, 0) / highs.length;
  }
  return { low, high, ok: high - low >= 0.02 };
}

function baseReading(version: RehearsalVersion, mark: DesignMark): MarkReading {
  return {
    versionId: version.id, markSlot: mark.slot, copy: mark.copy,
    surfaceId: mark.surfaceId, regionId: mark.regionId,
    physicalU: mark.u, physicalV: mark.v, sizeMeters: mark.sizeMeters,
    projected: { x: 0, y: 0 }, code: 0, token: 0, source: 0, slot: 0,
    parityOk: false, repaired: 0, cellsRead: 0, cellsErased: 0, contrast: 0,
    state: 'occluded', note: '',
  };
}

/**
 * Reader side. It knows the active version's mark layout, the camera pose and
 * the physical facade. Hidden cells become erasures; parity rebuilds the word
 * when at most one cell of each group is missing.
 */
export type Occluder = { surfaceId: string; depth: number; corners: { x: number; y: number }[] };

function insideQuad(corners: { x: number; y: number }[], point: { x: number; y: number }) {
  return insidePolygon(corners, point);
}

export function readMark(photo: Photo, view: View, version: RehearsalVersion, mark: DesignMark,
  foreground: Foreground[], options: ReadOptions, occluders: Occluder[] = []): MarkReading {
  const ownDepth = view.faces().find(face => face.surface.id === mark.surfaceId)?.depth ?? -Infinity;
  const hiddenByFacade = (point: { x: number; y: number }) => occluders.some(face =>
    face.depth > ownDepth + 0.01 && insideQuad(face.corners, point));
  const surface = facade.find(item => item.id === mark.surfaceId);
  if (!surface) return { ...baseReading(version, mark), note: '解码布局中找不到该结构。' };
  const expected = view.points(worldPoint(surface, mark.u, mark.v));
  const spans = glyphSpans(view, mark, surface);
  if (inForeground(foreground, photo.width, photo.height, expected)) {
    return { ...baseReading(version, mark), state: 'occluded', note: '整枚记号被前景遮住，按擦除处理。' };
  }
  if (hiddenByFacade(expected)) {
    return { ...baseReading(version, mark), state: 'occluded', note: '机位下真实立面结构挡住整枚记号。' };
  }
  if (Math.min(spans.u, spans.v) < 12) {
    return { ...baseReading(version, mark), state: 'faint', note: '本机位下记号仅 ' + Math.min(spans.u, spans.v).toFixed(1) + ' px，低于取样下限。' };
  }
  let anchor = locate(photo, expected, options.searchRadius, spans, foreground);
  // Second pass: slide the window to maximise agreement with the first decode.
  const first = tryDecode(photo, anchor, spans, foreground);
  if (first?.bits) {
    let bestScore = readScore(photo, anchor, spans, foreground, first);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const candidate = { x: Math.round(anchor.x + dx), y: Math.round(anchor.y + dy) };
      if (inForeground(foreground, photo.width, photo.height, candidate)) continue;
      const score = readScore(photo, candidate, spans, foreground, first);
      if (score > bestScore) { bestScore = score; anchor = { ...candidate, score }; }
    }
  }
  const bg = borderMean(photo, anchor.x, anchor.y, spans);
  const values = glyphCells(photo, anchor.x, anchor.y, spans).map(value => value - bg);
  const split = clusters(values);

  let erased = 0;
  const cells: (number | null)[] = values.map((value, cell) => {
    const local = cellLocal(cell);
    const x = anchor.x + local.cu * spans.u, y = anchor.y + local.cv * spans.v;
    if (inForeground(foreground, photo.width, photo.height, { x, y }) || hiddenByFacade({ x, y })) { erased++; return null; }
    return value;
  });
  const usable = cells.filter((value): value is number => value !== null);
  const levels = clusters(usable);
  const cut = (levels.low + levels.high) / 2;
  const amplitude = levels.high - levels.low;
  const bits: (number | null)[] = cells.map(value => {
    if (value === null) return null;
    if (value >= cut) return 1;
    // Foreground-covered cells are erased; any remaining cell is a genuine 0.
    return 0;
  });
  const decoded = decodeWord(bits);
  const uv = screenToUV(surface, view, anchor);
  if (!decoded || !uv || !split.ok) {
    return {
      ...baseReading(version, mark), projected: { x: anchor.x, y: anchor.y }, cellsErased: erased,
      contrast: amplitude, state: 'faint',
      note: decoded && uv ? '两级电平间距过小，无法判读。' : '校验失败（' + (GLYPH_CELLS - erased) + '/20 格可读）。',
    };
  }
  const drift = Math.hypot(uv.u - mark.u, uv.v - mark.v);
  const ones = bits.filter(bit => bit === 1).length;
  return {
    ...baseReading(version, mark),
    physicalU: uv.u, physicalV: uv.v, projected: { x: anchor.x, y: anchor.y },
    code: decoded.word.code, token: decoded.word.token, source: decoded.word.source, slot: decoded.word.slot,
    parityOk: decoded.parityOk, repaired: decoded.repaired,
    cellsRead: decoded.cellsOk, cellsErased: erased, contrast: amplitude, state: 'read',
    note: '电平间距 ' + (amplitude * 100).toFixed(1) + '%；高 ' + ones + ' 格'
      + (erased ? '；擦除 ' + erased + ' 格' : '') + (decoded.repaired ? '，奇偶补 ' + decoded.repaired + ' 位' : '')
      + (drift > 0.02 ? '；墙面位置回算偏移 ' + (drift * 100).toFixed(1) + '%·' : ''),
  };
}

type PassResult = { bits: (number | null)[]; score: number };

function rawValues(photo: Photo, anchor: { x: number; y: number }, spans: { u: number; v: number }, foreground: Foreground[]) {
  const bg = borderMean(photo, anchor.x, anchor.y, spans);
  const values: (number | null)[] = [];
  for (let cell = 0; cell < GLYPH_CELLS; cell++) {
    const local = cellLocal(cell);
    const x = anchor.x + local.cu * spans.u, y = anchor.y + local.cv * spans.v;
    if (inForeground(foreground, photo.width, photo.height, { x, y })) { values.push(null); continue; }
    values.push(cellMean(photo, x, y, spans.u / 5, spans.v / 4) - bg);
  }
  return values;
}

function tryDecode(photo: Photo, anchor: { x: number; y: number }, spans: { u: number; v: number }, foreground: Foreground[]): PassResult | undefined {
  const values = rawValues(photo, anchor, spans, foreground);
  const usable = values.filter((value): value is number => value !== null);
  if (usable.length < GLYPH_CELLS - 6) return undefined;
  const levels = clusters(usable);
  if (!levels.ok) return undefined;
  const cut = (levels.low + levels.high) / 2;
  const amplitude = levels.high - levels.low;
  const bits = values.map(value => value === null ? null
    : value >= cut ? 1 : value >= levels.low - amplitude * 0.35 ? 0 : null);
  return { bits, score: amplitude };
}

/** Reward matching the first-pass bit pattern, but only accept it if the
 *  resulting word still passes its own parity check at this anchor. */
function readScore(photo: Photo, anchor: { x: number; y: number }, spans: { u: number; v: number }, foreground: Foreground[], first: PassResult) {
  const decoded = tryDecode(photo, anchor, spans, foreground);
  if (!decoded) return 0;
  const word = decodeWord(decoded.bits);
  if (!word || !word.parityOk) return 0;
  let matches = 0;
  for (let cell = 0; cell < first.bits.length; cell++) {
    if (first.bits[cell] === null || decoded.bits[cell] === null) continue;
    if (first.bits[cell] === decoded.bits[cell]) matches++;
  }
  return matches * 100 + decoded.score * 10 + (word.parityOk ? 1 : 0);
}

export function maskedMarks(view: View, version: RehearsalVersion, foreground: Foreground[]): DesignMark[] {
  return version.marks.filter(mark => {
    const surface = facade.find(item => item.id === mark.surfaceId);
    if (!surface) return false;
    const p = view.points(worldPoint(surface, mark.u, mark.v));
    if (p.x < 0 || p.y < 0 || p.x >= view.width || p.y >= view.height) return false;
    return !!inForeground(foreground, view.width, view.height, p);
  });
}

export function surfaceById(id: string): Surface | undefined {
  return facade.find(item => item.id === id);
}

export { DEFAULT_READ as defaultRead };
