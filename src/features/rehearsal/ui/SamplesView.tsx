import { useMemo } from 'react';
import { FlaskConical, Layers, PlayCircle } from 'lucide-react';
import type { Segment, TakeFixture, RehearsalVersion, Slot } from '../model/types';
import { sceneFor } from '../model/scene';

import { samplePreview } from './thumbnail';
import { confidenceLabel } from './RehearsalPanel';

const SCENARIO_LABEL: Record<TakeFixture['scenario'], string> = {
  held: '定点稳拍', handheld: '手持换机位', dropout: '掉帧', resume: '停止再录',
  replay: '旧提示重播', legacy: '旧版档案', masked: '前景遮挡',
};

export function SamplesView({ takes, segments, selected, toggle, readTake, readAll, buildReport, selectAll, busy, sources }: {
  takes: TakeFixture[];
  segments: Record<string, Segment>;
  selected: string[];
  toggle: (id: string) => void;
  readTake: (id: string) => void;
  readAll: () => void;
  buildReport: () => void;
  selectAll: () => void;
  busy: string;
  sources: { version: RehearsalVersion; slot: Slot }[];
}) {
  return <div className="rehearsal-body samples-body">
    <div className="samples-head">
      <p>这些样片是把设计记号实际投影后拍摄的手持片段。每段含机位漂移、掉帧、停机或遮挡——
        读片只看像素与档案，不看拍摄备注。</p>
      <div className="samples-actions">
        <button className="filled" onClick={readAll} disabled={!!busy}><PlayCircle size={15} />判读全部样片</button>
        <button className="subtle" onClick={selectAll}>全选片段</button>
        <button className="subtle" onClick={buildReport} disabled={!!busy || Object.keys(segments).length === 0}>
          <Layers size={14} />生成拼接报告
        </button>
      </div>
    </div>
    <div className="sample-grid">
      {takes.map(take => {
        const segment = segments[take.id];
        const source = sources.find(item => item.slot.id === take.sourceSlotId);
        return <article className={'sample-card' + (selected.includes(take.id) ? ' selected' : '')} key={take.id}>
          <header>
            <label><input type="checkbox" checked={selected.includes(take.id)}
              onChange={() => toggle(take.id)} aria-label={'纳入比对：' + take.label} />{take.label}</label>
            <span className="tag">{SCENARIO_LABEL[take.scenario]}</span>
          </header>
          {source && <SampleThumb take={take} source={source} />}
          <p className="dim">{take.note}</p>
          <p className="mono dim">机位 {take.frames[0]?.pose.angle ?? 0}°→{take.frames.at(-1)?.pose.angle ?? 0}° ·
            {take.frames.filter(frame => !frame.dropped).length}/{take.frames.length} 帧 · {take.duration}s</p>
          {segment ? <SampleResult segment={segment} /> : <button className="subtle" onClick={() => readTake(take.id)} disabled={!!busy}>
            <FlaskConical size={14} />判读此段</button>}
        </article>;
      })}
    </div>
  </div>;
}

function SampleThumb({ take, source }: { take: TakeFixture; source: { version: RehearsalVersion; slot: Slot } }) {
  const frame = take.frames.find(item => !item.dropped) ?? take.frames[0];
  const url = useMemo(() => {
    if (!frame) return '';
    return samplePreview(take, source.version, source.slot, frame, 300, 169);
  }, [take, source, frame]);
  if (!frame || !url) return <div className="sample-thumb" />;
  return <figure className="sample-thumb"><img src={url} alt={take.label + ' 样片帧'} /></figure>;
}

function SampleResult({ segment }: { segment: Segment }) {
  return <div className="sample-result">
    <p><strong>{segment.slotLabel}</strong></p>
    <p className="mono dim">V{segment.versionCode} · T{segment.token} · {segment.evidence.usableFrames}/{segment.evidence.frames} 帧 ·
      墙位 {segment.evidence.distinctMarks} · 遮挡 {segment.evidence.occludedReadings}</p>
    <span className={'confidence ' + segment.confidence}>{confidenceLabel(segment)}{segment.replay ? ' · 非正式时段' : ''}</span>
  </div>;
}

export function markAudit(segment: Segment, key: string) {
  return segment.candidates.flatMap(candidate => candidate.refutingMarks
    .filter(mark => mark.surfaceId + '#' + mark.markSlot === key)
    .map(mark => ({ candidate, mark })));
}
