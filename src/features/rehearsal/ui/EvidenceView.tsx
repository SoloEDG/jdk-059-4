import { useEffect, useMemo, useRef } from 'react';
import type { RehearsalVersion, Segment, Slot, TakeFixture } from '../model/types';
import { sceneFor, type Scene } from '../model/scene';
import { shootFrame, READ_W, READ_H } from '../lib/shoot';
import type { Photo } from '../lib/photo';
import { confidenceLabel } from './RehearsalPanel';
import { samplePreview, photoUrl } from './thumbnail';

type EvidenceSource = { version: RehearsalVersion; slot: Slot };

/**
 * Shows the real sample photographs (rendered from the fixture's *true* source
 * slot) with the reader's findings overlaid, so a wrong attribution can be
 * traced back to the exact mark that blocked it.
 */
export function EvidenceView({ segment, take, source, selectedMark, pickMark }: {
  segment: Segment;
  take: TakeFixture;
  source: EvidenceSource;
  selectedMark: string;
  pickMark: (key: string) => void;
}) {
  const frames = segment.frames.filter(frame => !frame.dropped);
  const chosen = frames[0];
  const frameDesc = chosen ? take.frames.find(frame => frame.index === chosen.index) : undefined;
  const readingsByMark = useMemo(() => {
    const map = new Map<string, { copies: number[]; tokens: number[]; states: string[]; erasures: number; reads: number }>();
    for (const frame of frames) for (const reading of frame.readings) {
      const key = reading.surfaceId + '#' + reading.markSlot;
      const entry = map.get(key) ?? { copies: [], tokens: [], states: [], erasures: 0, reads: 0 };
      if (!entry.copies.includes(reading.copy)) entry.copies.push(reading.copy);
      if (!entry.tokens.includes(reading.token)) entry.tokens.push(reading.token);
      if (!entry.states.includes(reading.state)) entry.states.push(reading.state);
      if (reading.state === 'read') entry.reads++;
      entry.erasures = Math.max(entry.erasures, reading.cellsErased);
      map.set(key, entry);
    }
    return map;
  }, [frames]);
  const conflicts = useMemo(() => {
    const set = new Set<string>();
    for (const candidate of segment.candidates) for (const mark of candidate.refutingMarks) {
      set.add(mark.surfaceId + '#' + mark.markSlot);
    }
    return set;
  }, [segment]);
  const shot = useMemo(() => frameDesc
    ? shootFrame(source.version, source.slot, frameDesc.pose, take.foreground) : undefined, [frameDesc, source, take]);
  const scene = useMemo(() => frameDesc ? sceneFor(source.version, take, frameDesc, READ_W, READ_H) : undefined,
    [frameDesc, take, source]);

  return <div className="evidence-view">
    <div className="evidence-strip">
      {frames.slice(0, 5).map(frame => <EvidenceThumb key={frame.index} take={take} source={source}
        frameIndex={frame.index} active={frame.index === chosen?.index} />)}
    </div>
    {scene && shot && <EvidenceCanvas scene={scene} photo={shot.photo} selectedMark={selectedMark} />}
    <div className="mark-audit-list">
      <h5>逐枚记号（点选回到画面）</h5>
      {[...readingsByMark.entries()].map(([key, entry]) => {
        const surface = key.split('#')[0], slotIndex = Number(key.split('#')[1]);
        return <button key={key} aria-pressed={selectedMark === key}
          className={'mark-pill' + (entry.reads === 0 ? ' occluded' : '') + (conflicts.has(key) ? ' flagged' : '')}
          onClick={() => pickMark(key)}>
          <span className="mono">{surface} · 记号 {slotIndex + 1}.{entry.copies.join('/') || '?'}</span>
          <span className="mono dim">令牌 {entry.tokens.join('/') || '—'} · {entry.reads} 帧可读 ·
            {entry.states.includes('occluded') ? '有整体遮挡 · ' : ''}擦除最多 {entry.erasures} 格</span>
          {conflicts.has(key) && <span className="conflict-tag">此处有冲突记号</span>}
        </button>;
      })}
    </div>
    {selectedMark && <p className="dim mono">已选 {selectedMark}：对应的墙面记号已在放大图上描边。</p>}
    <p className="dim">记号热点为设计位置；放大图里是否真的解出，以右侧逐枚读数为准。{segment.evidence.note}</p>
    <span className={'confidence ' + segment.confidence}>{confidenceLabel(segment)}</span>
  </div>;
}

function EvidenceThumb({ take, source, frameIndex, active }: { take: TakeFixture; source: EvidenceSource; frameIndex: number; active: boolean }) {
  const frame = take.frames.find(item => item.index === frameIndex);
  const url = useMemo(() => frame ? samplePreview(take, source.version, source.slot, frame, 160, 90) : '',
    [take, source, frame]);
  return <figure className={'evidence-thumb' + (active ? ' active' : '')}>
    {url && <img src={url} alt={'样片第 ' + (frameIndex + 1) + ' 帧'} />}
    <span className="mono">{frameIndex + 1}</span>
  </figure>;
}

function EvidenceCanvas({ scene, photo, selectedMark }: { scene: Scene; photo: Photo; selectedMark: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const scale = 2;
    el.width = scene.width * scale;
    el.height = scene.height * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    paintPhoto(ctx, photo, scene.width, scene.height);
    for (const surface of scene.surfaces) {
      ctx.strokeStyle = 'rgba(255,175,130,.26)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      surface.points.forEach((point, index) => index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
      ctx.closePath();
      ctx.stroke();
    }
    for (const item of scene.foreground) {
      ctx.fillStyle = 'rgba(18,18,28,.24)';
      ctx.fillRect(item.x0, item.y0, item.x1 - item.x0, item.y1 - item.y0);
      ctx.strokeStyle = 'rgba(214,150,120,.5)';
      ctx.strokeRect(item.x0, item.y0, item.x1 - item.x0, item.y1 - item.y0);
    }
    for (const mark of scene.marks) {
      const key = mark.surfaceId + '#' + mark.slot;
      const active = selectedMark === key;
      ctx.strokeStyle = mark.state === 'occluded' ? '#c97d64' : active ? '#ffe4b3' : 'rgba(255,208,166,.62)';
      ctx.lineWidth = active ? 2 : 1;
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, active ? 10 : 6, 0, Math.PI * 2);
      ctx.stroke();
    }
  }, [scene, photo, selectedMark]);
  return <canvas ref={canvas} className="evidence-canvas" aria-label="样片放大与记号位置" style={{ width: '100%', aspectRatio: '16/9' }} />;
}

function paintPhoto(ctx: CanvasRenderingContext2D, photo: Photo, width: number, height: number) {
  const image = ctx.createImageData(width, height);
  const sx = photo.width / width, sy = photo.height / height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const px = Math.min(photo.width - 1, Math.floor(x * sx));
    const py = Math.min(photo.height - 1, Math.floor(y * sy));
    const src = (py * photo.width + px) * 4;
    const dst = (y * width + x) * 4;
    image.data[dst] = photo.data[src];
    image.data[dst + 1] = photo.data[src + 1];
    image.data[dst + 2] = photo.data[src + 2];
    image.data[dst + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}


