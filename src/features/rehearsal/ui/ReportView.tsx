import { useMemo, useState } from 'react';
import { Bookmark } from 'lucide-react';
import type { MergeReport, Segment, Slot, TakeFixture, RehearsalVersion } from '../model/types';
import { clockText } from '../model/analyze';
import { EvidenceView } from './EvidenceView';
import { confidenceLabel } from './RehearsalPanel';

export function ReportView({ report, takes, sources, onStore, storeDisabled }: {
  report?: MergeReport;
  takes: TakeFixture[];
  sources: { take: TakeFixture; version: RehearsalVersion; slot: Slot }[];
  onStore: () => void;
  storeDisabled: boolean;
}) {
  const [openSegment, setOpenSegment] = useState('');
  const [selectedMark, setSelectedMark] = useState('');
  const chosen = useMemo(() => report?.segments.find(segment => segment.id === openSegment)
    ?? report?.segments[0], [report, openSegment]);
  const source = chosen ? sources.find(item => item.take.id === chosen.takeId) : undefined;
  const take = chosen ? takes.find(item => item.id === chosen.takeId) : undefined;
  if (!report) return <div className="rehearsal-body"><p className="dim">先到「验证样片」判读样片，或勾选片段后生成拼接报告。</p></div>;
  return <div className="rehearsal-body report-body">
    <div className="report-summary">
      <h3>拼接判读报告</h3>
      <p>{report.note}</p>
      <div className="report-actions">
        <button className="subtle" onClick={onStore} disabled={storeDisabled}><Bookmark size={14} />存入档案</button>
      </div>
    </div>
    <div className="segment-timeline">
      {report.segments.map(segment => <button key={segment.id} aria-pressed={chosen?.id === segment.id}
        className={'segment-block ' + segment.confidence + (segment.official ? ' official' : '')}
        onClick={() => { setOpenSegment(segment.id); setSelectedMark(''); }}>
        <span className="mono">{clockText(segment.clockFrom)}</span>
        <strong>{segment.takeLabel}</strong>
        <span className="dim">{segment.slotLabel}</span>
        <span className={'confidence ' + segment.confidence}>{confidenceLabel(segment)}{segment.replay ? ' · 重播' : ''}</span>
      </button>)}
    </div>
    {!!report.gaps.length && <div className="gap-list">
      <h4>不连续区段</h4>
      {report.gaps.map((gap, index) => <p key={index} className="gap">
        <span className="tag">{gap.severity === 'slot' ? '时段跳接' : gap.severity === 'replay' ? '旧提示重播' : '录像空档'}</span>
        <span className="mono">{clockText(gap.fromClock)} → {clockText(gap.toClock)}</span> {gap.reason}
      </p>)}
    </div>}
    <div className="coverage">
      <p><strong>正式放映覆盖 {Math.round(report.officialCoverage)} s</strong>
        <span className="dim"> · 计 {report.segments.filter(segment => segment.official).length} 段正式、{report.replays.length} 段重播、{report.weak.length} 段证据不足</span></p>
    </div>
    {!report.weak.length && !report.replays.length
      ? <p className="dim">本次所选片段全部确认，无重播、无证据不足段。</p>
      : <div className="weak-list">
        <h4>须人工复核</h4>
        {report.weak.map(segment => <p key={segment.id} className="dim">
          「{segment.takeLabel}」：{segment.note}
        </p>)}
        {report.replays.map(segment => <p key={segment.id} className="conflict">
          「{segment.takeLabel}」：{segment.note}
        </p>)}
      </div>}
    {chosen && take && source && <div className="evidence-panel">
      <h4>实拍证据 · {chosen.takeLabel}</h4>
      <EvidenceView segment={chosen} take={take} source={source}
        selectedMark={selectedMark} pickMark={setSelectedMark} />
      <CandidateAuditList segment={chosen} />
    </div>}
  </div>;
}

function CandidateAuditList({ segment }: { segment: Segment }) {
  return <div className="audit-list">
    {(['supported', 'refuted', 'ambiguous'] as const).map(verdict => {
      const rows = segment.candidates.filter(candidate => candidate.verdict === verdict);
      if (!rows.length) return null;
      return <div key={verdict} className="candidate-group">
        <h5>{verdict === 'supported' ? '成立的候选' : verdict === 'refuted' ? '被否证（保留现场证据）' : '证据不足'}</h5>
        {rows.map(candidate => <div key={candidate.slotId} className={'candidate ' + verdict}>
          <p><span className="tag">{verdict === 'supported' ? '成立' : verdict === 'refuted' ? '否证' : '不足'}</span>{candidate.label}</p>
          <p className="mono dim">窗口 {yes(candidate.windowMatch)} · 令牌 {yes(candidate.tokenMatch)} ·
            版本 {yes(candidate.versionMatch)} · 场次 {yes(candidate.ordinalMatch)}</p>
          <p className="dim">{candidate.detail}</p>
          {candidate.supportMarks.map(mark => <p key={'s' + mark.surfaceId + mark.markSlot} className="support mono">
            ✓ {mark.surfaceId} · 记号 {mark.markSlot + 1}.{mark.copy} @ u{mark.u.toFixed(3)} v{mark.v.toFixed(3)} T{mark.token}
          </p>)}
          {candidate.refutingMarks.map(mark => <p key={'r' + mark.surfaceId + mark.markSlot} className="conflict mono">
            ✗ {mark.surfaceId} · 记号 {mark.markSlot + 1}.{mark.copy} @ u{mark.u.toFixed(3)} v{mark.v.toFixed(3)} — {mark.detail}
          </p>)}
        </div>)}
      </div>;
    })}
    {!segment.candidates.length && <p className="dim">该段没有任何候选：实拍里没有能解出的完整记号。</p>}
  </div>;
}

const yes = (value: boolean) => value ? '✓' : '✗';

export function UnreadSegments({ segments, take }: { segments: Segment[]; take?: TakeFixture }) {
  if (!segments.length) return null;
  return <div className="weak-list">
    <h4>实拍证据不足，无法确定</h4>
    {segments.map(segment => <p key={segment.id} className="dim">
      {segment.takeLabel}：{segment.evidence.note}
    </p>)}
    {!take && null}
  </div>;
}

