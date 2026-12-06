import type { Foreground, FrameDesc, RehearsalVersion, TakeFixture } from './types';
import { facade } from '../../facade';
import { makeView, worldPoint } from '../lib/geom';
import { foregroundRect, inForeground } from '../lib/geom';
import { glyphSpans } from '../lib/shoot';
import type { View } from '../lib/geom';

export type SceneMark = { markId: string; surfaceId: string; slot: number; copy: number; u: number; v: number; x: number; y: number; size: number; state: 'visible' | 'occluded' };

export type Scene = {
  width: number;
  height: number;
  surfaces: { surfaceId: string; points: { x: number; y: number }[] }[];
  marks: SceneMark[];
  foreground: { id: string; name: string; x0: number; y0: number; x1: number; y1: number }[];
  view: View;
};

/** Screen geometry for an evidence frame: wall polygons, mark hotspots, occluders. */
export function sceneFor(version: RehearsalVersion, take: TakeFixture, frame: FrameDesc, width: number, height: number): Scene {
  const view = makeView(frame.pose, width, height);
  const foreground = take.foreground.map(item => {
    const rect = foregroundRect(item, width, height);
    return { id: item.id, name: item.name, x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1 };
  });
  const surfaces = view.faces().map(face => ({ surfaceId: face.surface.id, points: face.corners }));
  const marks = version.marks.map(mark => {
    const surface = facade.find(item => item.id === mark.surfaceId);
    if (!surface) return undefined;
    const p = view.points(worldPoint(surface, mark.u, mark.v));
    const spans = glyphSpans(view, mark, surface);
    const hidden = inForeground(take.foreground, width, height, p);
    return {
      markId: mark.id, surfaceId: mark.surfaceId, slot: mark.slot, copy: mark.copy,
      u: mark.u, v: mark.v, x: p.x, y: p.y,
      state: hidden ? 'occluded' as const : 'visible' as const,
      size: Math.min(spans.u, spans.v),
    };
  }).filter((mark): mark is SceneMark => !!mark);
  return { width, height, surfaces, marks, foreground, view };
}

export type { Foreground };
