import type {
  CandidateAudit, Evidence, FrameObservation, MarkReading, MergeGap, MergeReport, RehearsalArchive,
  RehearsalVersion, Segment, Slot, TakeFixture, Vote,
} from './types';
import { wordLabel } from '../lib/codebook';
import { readMark, DEFAULT_READ, maskedMarks, type ReadOptions } from '../lib/read';
import { shootFrame } from '../lib/shoot';
import { makeView } from '../lib/geom';
import { facade } from '../../facade';

export const CLOCK_SLACK = 20;
export const VOTE_MIN_COPIES = 2;
export const VOTE_MIN_DISTINCT = 2;
/** Minimum usable-frame count and distinct wall positions for a 'sure' segment. */
export const SURE_MIN_FRAMES = 2;

export function clockText(seconds: number) {
  const total = Math.round(seconds);
  const hour = Math.floor((total % 86400) / 3600);
  const minute = Math.floor((total % 3600) / 60);
  const second = total % 60;
  return [hour, minute, second].map(part => String(part).padStart(2, '0')).join(':');
}

export function slotWindow(slot: Slot) {
  return { from: slot.opensAt * 60, to: slot.closesAt * 60 };
}

export function inWindow(slot: Slot, clock: number) {
  const window = slotWindow(slot);
  return clock >= window.from - CLOCK_SLACK && clock <= window.to + CLOCK_SLACK;
}

export function ordinalOf(archive: RehearsalArchive, slot: Slot): number {
  const sameVersion = archive.slots.filter(item => item.versionId === slot.versionId).sort((a, b) => a.opensAt - b.opensAt);
  return sameVersion.findIndex(item => item.id === slot.id);
}

export function versionByCode(archive: RehearsalArchive, code: number): RehearsalVersion | undefined {
  return archive.versions.find(version => version.code === code);
}

const versionFor = versionByCode;

/** Frame-level majority vote: distinct decodable glyphs only, never occlusions. */
export function voteReadings(readings: MarkReading[]): Vote | undefined {
  const usable = readings.filter(reading => reading.state === 'read' && reading.parityOk && reading.contrast >= 0.02);
  if (!usable.length) return undefined;
  const groups = new Map<string, { code: number; token: number; source: number; sourceSlot: number; copies: number; marks: Set<string>; minContrast: number }>();
  for (const reading of usable) {
    const key = [reading.code, reading.token, reading.source, reading.slot].join(':');
    const entry = groups.get(key) ?? {
      code: reading.code, token: reading.token, source: reading.source, sourceSlot: reading.slot,
      copies: 0, marks: new Set<string>(), minContrast: 1,
    };
    entry.copies++;
    entry.marks.add(reading.surfaceId + '#' + reading.markSlot);
    entry.minContrast = Math.min(entry.minContrast, reading.contrast);
    groups.set(key, entry);
  }
  const best = [...groups.values()].sort((a, b) => b.marks.size - a.marks.size || b.copies - a.copies)[0];
  const distinctMarks = best.marks.size;
  const agree = best.copies;
  const disagree = usable.length - agree;
  const confidence: Vote['confidence'] = distinctMarks >= VOTE_MIN_DISTINCT && agree >= VOTE_MIN_COPIES ? 'sure' : 'weak';
  return {
    versionId: '', code: best.code, token: best.token, source: best.source, sourceSlot: best.sourceSlot,
    agree, disagree, distinctMarks, minContrast: best.minContrast, confidence,
    reason: '可读 ' + usable.length + ' 枚：' + agree + ' 同词（' + distinctMarks + ' 个墙面位置），' + disagree + ' 异词',
  };
}

/**
 * Candidate audit for the decoded word. The decoded glyphs carry a version code,
 * a screening token, a source kind and the screening ordinal; the photographed
 * physical positions must match that version's mark layout. A candidate is only
 * supported when every check agrees; refuting marks and out-of-window clocks are
 * retained so the exact mark that blocked a wrong attribution can be pointed at.
 */
export function auditCandidates(archive: RehearsalArchive, vote: Vote, readings: MarkReading[], clockFrom: number, clockTo: number): CandidateAudit[] {
  return archive.slots.map(slot => {
    const version = archive.versions.find(item => item.id === slot.versionId);
    const windowMatch = inWindow(slot, clockFrom) || inWindow(slot, clockTo)
      || (clockFrom < slotWindow(slot).from && clockTo > slotWindow(slot).to);
    const tokenMatch = slot.token === vote.token;
    const versionMatch = version?.code === vote.code;
    const ordinalMatch = !!version && ordinalOf(archive, slot) === vote.sourceSlot;
    const support: CandidateAudit['supportMarks'] = [];
    const refute: CandidateAudit['refutingMarks'] = [];
    const press = (item: CandidateAudit['refutingMarks'][number]) => {
      if (refute.length < 6 && !refute.some(old => old.surfaceId === item.surfaceId && old.markSlot === item.markSlot && old.copy === item.copy)) refute.push(item);
    };
    if (version) {
      for (const reading of readings) {
        if (reading.state !== 'read' || reading.code !== version.code) continue;
        const group = version.marks.filter(mark => mark.slot === reading.markSlot && mark.surfaceId === reading.surfaceId);
        const design = group.reduce<typeof group[number] | undefined>((near, mark) => {
          const distance = Math.hypot(mark.u - reading.physicalU, mark.v - reading.physicalV);
          const nearDistance = near ? Math.hypot(near.u - reading.physicalU, near.v - reading.physicalV) : Infinity;
          return distance < nearDistance ? mark : near;
        }, undefined);
        if (!design) {
          press({ markSlot: reading.markSlot, copy: reading.copy, surfaceId: reading.surfaceId,
            u: reading.physicalU, v: reading.physicalV, token: reading.token,
            detail: '本版该墙面位置没有记号，照片却在此解出 ' + wordLabel(reading.code, reading.token, reading.source) });
          continue;
        }
        const drift = Math.hypot(design.u - reading.physicalU, design.v - reading.physicalV);
        const copyDrift = Math.hypot(group[reading.copy]?.u - reading.physicalU, group[reading.copy]?.v - reading.physicalV);
        if (drift > 0.08) {
          press({ markSlot: reading.markSlot, copy: reading.copy, surfaceId: reading.surfaceId,
            u: reading.physicalU, v: reading.physicalV, token: reading.token,
            detail: '回算墙面位置偏 ' + (drift * 100).toFixed(1) + '%·，最近的同组记号在 ' + (design.u * 100).toFixed(1) + '%·/' + (design.v * 100).toFixed(1) + '%·' });
        } else if (reading.token === slot.token && reading.slot === ordinalOf(archive, slot)) {
          if (!support.some(old => old.surfaceId === reading.surfaceId && old.markSlot === reading.markSlot && old.copy === reading.copy)) {
            support.push({ markSlot: reading.markSlot, copy: reading.copy, surfaceId: reading.surfaceId,
              u: reading.physicalU, v: reading.physicalV, token: reading.token });
          }
        } else if (reading.token !== slot.token && versionMatch && windowMatch) {
          // The token bits themselves are the evidence that blocks this slot: point at the mark.
          press({ markSlot: reading.markSlot, copy: reading.copy, surfaceId: reading.surfaceId,
            u: reading.physicalU, v: reading.physicalV, token: reading.token,
            detail: '此记号在墙上解出令牌 T' + reading.token + '，与本时段 T' + slot.token + ' 不符' });
        }
      }
    }
    const verdict: CandidateAudit['verdict'] = refute.length ? 'refuted'
      : support.length && tokenMatch && versionMatch && ordinalMatch ? 'supported' : 'ambiguous';
    const detail = verdict === 'supported'
      ? '墙位、令牌、版本码、场次一致（' + support.length + ' 枚记号）'
        + (windowMatch ? '' : '；但实拍时钟 ' + clockText(clockFrom) + ' 在本时段之外，判为旧画面重播/错播')
      : verdict === 'refuted'
        ? refute.length + ' 处冲突，例如 ' + refute[0].detail
        : [!versionMatch ? '版本码不符' : '', !tokenMatch ? '令牌 T' + vote.token + ' ≠ 时段 T' + slot.token : '',
          !ordinalMatch ? '场次序号不符' : '', !windowMatch ? '实拍时钟 ' + clockText(clockFrom) + ' 不在时段内' : '',
          !support.length ? '无可用墙位证据' : ''].filter(Boolean).join('；') || '证据不足';
    return {
      slotId: slot.id, label: slot.label, versionId: slot.versionId, token: slot.token, date: slot.date,
      windowFrom: slot.opensAt * 60, windowTo: slot.closesAt * 60,
      windowMatch, tokenMatch, versionMatch, ordinalMatch, supportMarks: support, refutingMarks: refute, verdict, detail,
    };
  }).sort((a, b) => rank(a) - rank(b));
}

function rank(audit: CandidateAudit) {
  return audit.verdict === 'supported' ? 0 : audit.verdict === 'refuted' ? 2 : 1;
}

export type Shot = ReturnType<typeof shootFrame>;
export type TakeShots = { frame: ReturnType<typeof framesOf>[number]; shot: Shot }[];
function framesOf(take: TakeFixture) { return take.frames; }

/** Render the take once (the expensive step); every version is then read from the same pixels. */
export function shootTake(take: TakeFixture, sourceVersion: RehearsalVersion, sourceSlot: Slot): Map<number, Shot> {
  const shots = new Map<number, Shot>();
  for (const frame of take.frames) {
    if (frame.dropped) continue;
    shots.set(frame.index, shootFrame(sourceVersion, sourceSlot, frame.pose, take.foreground));
  }
  return shots;
}

/** Read every mark of one archive version out of the already-shot frames. */
export function observeWith(take: TakeFixture, version: RehearsalVersion, shots: Map<number, Shot>, read: ReadOptions = DEFAULT_READ): FrameObservation[] {
  return take.frames.map((frame, index) => {
    const clock = take.startedAt + frame.t;
    if (frame.dropped) return { index, t: frame.t, clock, dropped: true, pose: frame.pose, readings: [], maskedMarks: 0 };
    const shot = shots.get(frame.index);
    if (!shot) return { index, t: frame.t, clock, dropped: true, pose: frame.pose, readings: [], maskedMarks: 0 };
    const view = makeView(frame.pose, shot.read.width, shot.read.height);
    const occluders = facadeOccluders(view, version.marks);
    const readings = version.marks.map(mark => readMark(shot.read, view, version, mark, take.foreground, read, occluders));
    return {
      index, t: frame.t, clock, dropped: false, pose: frame.pose, readings,
      maskedMarks: maskedMarks(view, version, take.foreground).length,
    };
  });
}

/** Group a take's usable frames into one segment with one clock range. */
export function segmentTake(take: TakeFixture, archive: RehearsalArchive, observations: FrameObservation[]): Segment {
  const usable = observations.filter(frame => !frame.dropped);
  const votes = usable.map(frame => voteReadings(frame.readings)).filter((vote): vote is Vote => !!vote);
  const best = votes.slice().sort((a, b) => b.distinctMarks - a.distinctMarks || b.agree - a.agree)[0];
  const clockFrom = usable.length ? usable[0].clock : take.startedAt;
  const clockTo = usable.length ? usable[usable.length - 1].clock : take.startedAt;
  const allReadings = usable.flatMap(frame => frame.readings);
  const reads = allReadings.filter(reading => reading.state === 'read');
  const occluded = allReadings.filter(reading => reading.state === 'occluded');
  const distinct = new Set(reads.map(reading => reading.surfaceId + '#' + reading.markSlot)).size;
  const minContrast = reads.reduce((min, reading) => Math.min(min, reading.contrast), 1);
  const masked = observations.reduce((sum, frame) => sum + frame.maskedMarks, 0);
  const candidates = best ? auditCandidates(archive, best, reads, clockFrom, clockTo) : [];
  const winner = candidates.find(candidate => candidate.verdict === 'supported');
  const slot2 = winner ? archive.slots.find(item => item.id === winner.slotId) : undefined;
  // A picture whose clock sits outside the identified slot's window is a replay of
  // older content, even if that content was itself an official showing.
  const clockInside = !!winner?.windowMatch;
  const replayFlag = !!slot2 && (!clockInside || slot2.kind !== 'official');
  const version = best ? versionByCode(archive, best.code) : undefined;
  const confidence: Segment['confidence'] = winner && winner.supportMarks.length >= 2 && usable.length >= SURE_MIN_FRAMES
    ? 'sure' : winner ? 'weak' : 'none';
  const evidence: Evidence = {
    frames: observations.length,
    usableFrames: usable.length,
    dropped: observations.length - usable.length,
    distinctMarks: distinct,
    minContrast: reads.length ? minContrast : 0,
    occludedReadings: occluded.length,
    maskedMarks: masked,
    note: (best
      ? '主词 ' + wordLabel(best.code, best.token, best.source) + '（' + best.reason + '）'
      : '没有任何帧解出完整词')
      + '；去重墙位 ' + distinct + ' 处'
      + (occluded.length ? '；整枚被遮 ' + occluded.length + ' 次' : '')
      + (masked ? '；遮挡区内记号 ' + masked + ' 枚次' : ''),
  };
  return {
    id: 'seg-' + take.id + '-' + clockFrom, takeId: take.id, takeLabel: take.label, scenario: take.scenario, date: take.date,
    versionId: version?.id ?? '', versionName: version?.name ?? '未识别版本', versionCode: best?.code ?? 0,
    archivedVersion: !!version?.archived, source: best?.source ?? 0, token: best?.token ?? 0,
    slotId: slot2?.id ?? '', slotLabel: slot2?.label ?? '未能确认时段',
    clockFrom, clockTo,
    windowFrom: slot2 ? slotWindow(slot2).from : 0, windowTo: slot2 ? slotWindow(slot2).to : 0,
    confidence, replay: replayFlag, official: !!slot2 && slot2.kind === 'official' && clockInside, noteIsReplay: replayFlag,
    evidence, candidates, frames: observations,
    note: winner
      ? (replayFlag
        ? '记号属于「' + slot2!.label + '」，但实拍时钟 ' + clockText(clockFrom) + ' 落在该时段之外：这是旧画面重播，不是正式放映接续。'
        : winner.detail)
      : (best ? '没有候选同时满足墙位、令牌与时段，按证据不足处理。' : '实拍可读记号不足以确定版本，按证据不足处理。'),
  };
}

export type Identification = {
  segment: Segment;
  attempts: { versionId: string; name: string; archived: boolean; distinct: number; agrees: number; confidence: Segment['confidence']; note: string }[];
  shots: Map<number, Shot>;
};

/**
 * Unknown-take identification: every archive layout (active and archived) is
 * tried against the same photographed pixels. The layout whose decoded word
 * matches wall positions, token and version wins; archived layouts keep old
 * takes readable after a revision.
 */
/** Real facade faces that sit in front of a mark from this camera pose. */
export function facadeOccluders(view: ReturnType<typeof makeView>, marks: { surfaceId: string }[]) {
  const faces = view.faces();
  const ownDepth = new Map<string, number>();
  for (const face of faces) ownDepth.set(face.surface.id, face.depth);
  const relevant = new Set(marks.map(mark => mark.surfaceId));
  return faces
    .filter(face => !relevant.has(face.surface.id)
      && [...relevant].some(id => face.depth > (ownDepth.get(id) ?? -Infinity) + 0.01))
    .map(face => ({ surfaceId: face.surface.id, depth: face.depth, corners: face.corners }));
}

export function identifyTake(take: TakeFixture, archive: RehearsalArchive, source: { version: RehearsalVersion; slot: Slot }, read: ReadOptions = DEFAULT_READ): Identification {
  const shots = shootTake(take, source.version, source.slot);
  const attempts: Identification['attempts'] = [];
  let best: Segment | undefined;
  for (const version of archive.versions) {
    const observations = observeWith(take, version, shots, read);
    const segment = segmentTake(take, archive, observations);
    const distinct = segment.evidence.distinctMarks;
    attempts.push({
      versionId: version.id, name: version.name, archived: version.archived,
      distinct, agrees: segment.frames.flatMap(frame => frame.readings).filter(reading => reading.state === 'read' && reading.code === version.code).length,
      confidence: segment.confidence,
      note: segment.evidence.note,
    });
    if (!best || scoreSegment(segment) > scoreSegment(best)) best = segment;
  }
  const fallback = observationsFallback(take, archive, shots);
  return { segment: best ?? fallback, attempts, shots };
}

function scoreSegment(segment: Segment) {
  const supported = segment.candidates.filter(candidate => candidate.verdict === 'supported').length;
  const marks = segment.candidates.find(candidate => candidate.verdict === 'supported')?.supportMarks.length ?? 0;
  return (segment.confidence === 'sure' ? 100 : segment.confidence === 'weak' ? 10 : 0) + marks * 5 + supported;
}

function observationsFallback(take: TakeFixture, archive: RehearsalArchive, shots: Map<number, Shot>): Segment {
  void archive;
  return {
    id: 'seg-' + take.id + '-' + take.startedAt, takeId: take.id, takeLabel: take.label, scenario: take.scenario, date: take.date,
    versionId: '', versionName: '未识别版本', versionCode: 0, archivedVersion: false, source: 0, token: 0,
    slotId: '', slotLabel: '未能确认时段', clockFrom: take.startedAt, clockTo: take.startedAt,
    windowFrom: 0, windowTo: 0, confidence: 'none', replay: false, official: false, noteIsReplay: false,
    evidence: { frames: take.frames.length, usableFrames: shots.size, dropped: take.frames.length - shots.size,
      distinctMarks: 0, minContrast: 0, occludedReadings: 0, maskedMarks: 0,
      note: '没有任何档案布局能读出这组像素。' },
    candidates: [], frames: take.frames.map(frame => ({
      index: frame.index, t: frame.t, clock: take.startedAt + frame.t, dropped: frame.dropped,
      pose: frame.pose, readings: [], maskedMarks: 0,
    })), note: '实拍证据不足，无法确定版本或时段。',
  };
}

export function mergeSegments(segments: Segment[], archive: RehearsalArchive): MergeReport {
  const sorted = segments.slice().sort((a, b) => a.clockFrom - b.clockFrom);
  const gaps: MergeGap[] = [];
  // A stop-and-resume take hides two clocks inside one segment: surface that gap.
  for (const segment of sorted) {
    const usable = segment.frames.filter(frame => !frame.dropped).map(frame => frame.clock).sort((a, b) => a - b);
    for (let i = 1; i < usable.length; i++) {
      if (usable[i] - usable[i - 1] > 2) {
        gaps.push({ fromClock: usable[i - 1], toClock: usable[i], severity: 'recording',
          reason: '「' + segment.takeLabel + '」中途停机 ' + Math.round(usable[i] - usable[i - 1])
            + ' s 后重录：段内两段不能拼成一条连续放映' });
      }
    }
  }
  const dayOf = (segment: Segment) => segment.date;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1], next = sorted[i];
    if (dayOf(prev) !== dayOf(next)) continue; // different days are audited separately
    const sameTake = prev.takeId === next.takeId;
    if (sameTake && next.clockFrom - prev.clockTo > 2) {
      gaps.push({ fromClock: prev.clockTo, toClock: next.clockFrom,
        reason: '录像停机 ' + Math.round(next.clockFrom - prev.clockTo) + ' s；两段不能拼成一条连续放映', severity: 'recording' });
    }
    if (!sameTake && prev.slotId !== next.slotId && next.clockFrom - prev.clockTo > 2) {
      gaps.push({ fromClock: prev.clockTo, toClock: next.clockFrom,
        reason: '两个不连续放映区段（' + prev.slotLabel + ' → ' + next.slotLabel + '）', severity: 'slot' });
    }
    if (!sameTake && prev.slotId === next.slotId && next.clockFrom - prev.clockTo > 2) {
      const covered = segmentBetween(sorted, prev.clockTo, next.clockFrom, prev.slotId);
      if (!covered) gaps.push({ fromClock: prev.clockTo, toClock: next.clockFrom,
        reason: '同一放映时段内两段录像未重叠，中间 ' + Math.round(next.clockFrom - prev.clockTo) + ' s 无实拍证据', severity: 'recording' });
    }
  }
  const replays = sorted.filter(segment => segment.replay);
  for (const replay of replays) {
    const host = sorted.find(segment => segment.official && segment.confidence === 'sure'
      && segment.clockFrom <= replay.clockFrom && segment.clockTo >= replay.clockTo);
    const reason = host
      ? '「' + replay.takeLabel + '」的记号属于' + replay.slotLabel + '，但实拍落在' + host.slotLabel
        + '内：这是旧提示重播，不得当作正式放映接续'
      : '「' + replay.takeLabel + '」的记号属于' + replay.slotLabel + '，不是正式放映时段：旧提示重播不得当作正式放映接续';
    gaps.push({ fromClock: replay.clockFrom, toClock: replay.clockTo, severity: 'replay', reason });
  }
  const weak = sorted.filter(segment => segment.confidence !== 'sure');
  // Coverage is union of clock intervals per slot: overlapping takes must not double count.
  const official = sorted.filter(segment => segment.official && segment.confidence !== 'none');
  const bySlot = new Map<string, { from: number; to: number }[]>();
  for (const segment of official) {
    const list = bySlot.get(segment.slotId) ?? [];
    list.push({ from: segment.clockFrom, to: segment.clockTo });
    bySlot.set(segment.slotId, list);
  }
  let coverage = 0;
  for (const list of bySlot.values()) {
    list.sort((a, b) => a.from - b.from);
    let reach = -Infinity;
    for (const span of list) {
      if (span.to <= reach) continue;
      coverage += span.to - Math.max(reach, span.from);
      reach = Math.max(reach, span.to);
    }
  }
  const notes = [
    sorted.length + ' 段：' + sorted.map(segment => segment.slotLabel + ' [' + clockText(segment.clockFrom) + '–' + clockText(segment.clockTo) + ']').join('；'),
    replays.length ? '旧提示重播 ' + replays.length + ' 段（不计入正式放映）' : '',
    gaps.length ? '不连续 / 空档 ' + gaps.length + ' 处' : '',
    weak.length ? '实拍证据不足 ' + weak.length + ' 段' : '',
  ].filter(Boolean);
  void archive;
  return { takes: [...new Set(sorted.map(segment => segment.takeId))], segments: sorted, gaps, replays, weak, officialCoverage: coverage, note: notes.join('；') };
}

function segmentBetween(segments: Segment[], from: number, to: number, slotId: string) {
  return segments.some(segment => segment.slotId === slotId && segment.clockFrom <= from + 1 && segment.clockTo >= to - 1);
}

export { facade };
