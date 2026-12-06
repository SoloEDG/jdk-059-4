import type { Region, Surface } from '../../../shared/document';
import { clamp } from '../../../shared/numeric';
import type { DesignMark, DesignSettings, MarkKind, RehearsalVersion } from './types';
import { between, formatSeed, hash32, makeRng } from '../lib/rng';
import { MAX_TOKEN, MAX_VERSION } from '../lib/codebook';

export const STRENGTH_CAP = 0.2;
export const REPEAT_CAP = 3;
export const TOTAL_CAP = 12;
export const MAX_PLACEMENTS = 6;

/** Sub-visible strength: each glyph cell adds <= 20% white over the artwork. */
export const DEFAULT_SETTINGS: DesignSettings = { strength: STRENGTH_CAP, repeat: REPEAT_CAP, total: TOTAL_CAP };

const KIND_CYCLE: MarkKind[] = ['micro', 'wide', 'micro'];

export function suggestCode(versions: RehearsalVersion[]): number {
  const used = new Set(versions.map(item => item.code));
  for (let code = 1; code <= MAX_VERSION; code++) if (!used.has(code)) return code;
  return MAX_VERSION;
}

export function suggestToken(slots: { token: number }[], versionId: string, versionCode: number, current = 0): number {
  const used = new Set(slots.map(slot => slot.token));
  for (let offset = 1; offset <= MAX_TOKEN; offset++) {
    const token = ((current + offset - 1) % MAX_TOKEN) + 1;
    if (!used.has(token)) return token;
  }
  void versionId;
  void versionCode;
  return 1;
}

export function defaultVersion(seedInput: string, versions: RehearsalVersion[], takenCodes: RehearsalVersion[]): RehearsalVersion {
  const seed = hash32(seedInput) || 0x5eed;
  const code = suggestCode(takenCodes);
  const revision = 'R' + versions.length + '.' + formatSeed(seed);
  return {
    id: 'rv-' + revision,
    code,
    name: '排练 ' + revision + ' · 微记号版',
    seed,
    createdAt: new Date().toISOString().slice(0, 10),
    revision,
    note: '分散记号版：每个记号 4×4 微格，承载版本码、放映令牌与奇偶校验。',
    settings: { ...DEFAULT_SETTINGS },
    marks: [],
    archived: false,
  };
}

/** Areas eligible for marks: receiving, non-critical, large enough, not a seam. */
export function eligible(regions: Region[], surface: Surface): Region[] {
  return regions.filter(region =>
    region.surfaceId === surface.id
    && !region.critical
    && region.width >= 0.3 && region.height >= 0.3
    && region.width * region.height >= 0.16
    && surfaceSize(surface).width >= 1.0 && surfaceSize(surface).height >= 0.7);
}

import { surfaceSize } from '../lib/geom';

const MARGIN_U = 0.08;
const MARGIN_V = 0.1;


/**
 * Scatter marks: at most `repeat` glyph copies per placement, at most `total`
 * glyphs overall, one placement from each eligible non-critical region.
 * Deterministic for a given version seed; positions stay in physical coords.
 */
export function designMarks(
  settings: DesignSettings,
  seed: number,
  versionId: string,
  regions: Region[],
  surfaces: Surface[],
): DesignMark[] {
  const repeat = clamp(Math.round(settings.repeat), 1, REPEAT_CAP);
  const total = clamp(Math.round(settings.total), 0, TOTAL_CAP);
  const strength = clamp(settings.strength, 0, STRENGTH_CAP);
  const rng = makeRng((seed ^ hash32(versionId)) >>> 0);
  const pairs = surfaces.flatMap(surface => eligible(regions, surface).map(region => ({ region, surface })));
  const ordered = pairs.slice().sort((a, b) =>
    hash32(versionId + a.region.id + a.surface.id) - hash32(versionId + b.region.id + b.surface.id));
  const marks: DesignMark[] = [];
  const perRegion = new Map<string, number>();
  if (!ordered.length) return marks;
  const maxRegions = Math.min(ordered.length, MAX_PLACEMENTS);
  // Pass 1 fills each region to `repeat`; pass 2 only continues if budget remains.
  for (let pass = 0; pass < 2 && marks.length < total; pass++) {
    for (let index = 0; index < maxRegions && marks.length < total; index++) {
      const host = ordered[(pass * maxRegions + index) % ordered.length];
      const used = perRegion.get(host.region.id) ?? 0;
      if (used >= repeat && pass > 0) continue;
      const kind = KIND_CYCLE[index % KIND_CYCLE.length];
      const sizeMeters = kind === 'micro' ? 0.46 : 0.54;
      const { width, height } = surfaceSize(host.surface);
      const wU = sizeMeters / Math.max(0.2, width);
      const hV = sizeMeters / Math.max(0.2, height);
      const placed: { u: number; v: number }[] = [];
      const copies = Math.min(repeat - used, total - marks.length, 3);
      const minU = Math.max(wU * 1.2, host.region.width * 0.11);
      const minV = Math.max(hV * 1.2, host.region.height * 0.11);
      const slot = pass * maxRegions + index;
      let made = 0;
      for (let copy = 0; copy < copies; copy++) {
        const spot = findSpot(rng, host.region, wU, hV, placed, minU, minV);
        if (!spot) break;
        placed.push(spot);
        marks.push({
          id: versionId + '-m' + slot + '-' + copy,
          slot, copy, surfaceId: host.surface.id, regionId: host.region.id,
          u: spot.u, v: spot.v, sizeMeters, wU, hV, kind,
        });
        made++;
      }
      perRegion.set(host.region.id, used + made);
    }
  }
  void strength;
  return marks;
}

function findSpot(rng: ReturnType<typeof makeRng>, region: Region, wU: number, hV: number, placed: { u: number; v: number }[], minU: number, minV: number) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const u = between(rng, region.u + MARGIN_U + wU / 2, region.u + region.width - MARGIN_U - wU / 2);
    const v = between(rng, region.v + MARGIN_V + hV / 2, region.v + region.height - MARGIN_V - hV / 2);
    if (u < wU / 2 || u > 1 - wU / 2 || v < hV / 2 || v > 1 - hV / 2) continue;
    if (placed.some(spot => Math.hypot(spot.u - u, spot.v - v) < Math.max(minU, minV) * 0.9)) continue;
    const edge = Math.min(u - region.u, region.u + region.width - u, v - region.v, region.v + region.height - v);
    if (edge < Math.max(wU, hV) * 0.5 + 0.015) continue;
    return { u, v };
  }
  return undefined;
}

export function capacityReport(regions: Region[], surfaces: Surface[]) {
  const hosts = surfaces.flatMap(surface => eligible(regions, surface).map(region => ({ surface: surface.id, region: region.id })));
  return {
    hosts,
    placements: Math.min(MAX_PLACEMENTS, hosts.length),
    glyphs: Math.min(TOTAL_CAP, Math.min(MAX_PLACEMENTS, hosts.length) * REPEAT_CAP),
  };
}

export function ruleSummary(settings: DesignSettings) {
  return '强度 ≤' + Math.round(STRENGTH_CAP * 100) + '%（当前 ' + Math.round(settings.strength * 100) + '%） · '
    + '每纹样 ≤' + REPEAT_CAP + ' 次（当前 ' + settings.repeat + '） · '
    + '总量 ≤' + TOTAL_CAP + '（当前 ' + settings.total + '）';
}
