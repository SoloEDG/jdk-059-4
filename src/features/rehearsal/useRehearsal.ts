import { useEffect, useMemo, useState } from 'react';
import type {
  DesignSettings, MergeReport, RehearsalArchive, StoredRecord, Segment,
} from './model/types';
import { createInitialArchive } from './model/archive';
import { identifyTake, mergeSegments } from './model/analyze';
import { samplesFor, fixtureSlots } from './model/sample';
import {
  draftVersion, loadStored, makeVersion, mergeRecords, nextSlots, parseArchive, persist,
  repairSettings, serializeArchive,
} from './model/store';
import { DEFAULT_SETTINGS, capacityReport } from './model/design';
import { facade } from '../facade';
import { initialRegions } from '../mapping';

export type Tab = 'design' | 'samples' | 'report' | 'archive';

export function useRehearsal() {
  const [archive, setArchive] = useState<RehearsalArchive>(() => loadStored());
  const [tab, setTab] = useState<Tab>('design');
  const [draftSeed, setDraftSeed] = useState<number>(() => {
    const text = String(Date.now());
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return hash >>> 0;
  });
  const [settings, setSettings] = useState<DesignSettings>(DEFAULT_SETTINGS);
  const [selectedTakes, setSelectedTakes] = useState<string[]>(['take-steady', 'take-resume', 'take-replay']);
  const [segmentCache, setSegmentCache] = useState<Record<string, Segment>>({});
  const [report, setReport] = useState<MergeReport | undefined>();
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [selectedSegment, setSelectedSegment] = useState('');
  const [selectedMark, setSelectedMark] = useState('');
  const [criticalSet, setCriticalSet] = useState<string[]>([]);

  const samples = useMemo(() => samplesFor(archive), [archive]);
  const slots = useMemo(() => fixtureSlots(archive), [archive]);
  useEffect(() => {
    if (!samples) return;
    setSelectedTakes(current => current.filter(id => samples.takes.some(take => take.id === id)));
  }, [samples]);
  const capacity = capacityReport(initialRegions, facade);

  useEffect(() => { persist(archive); }, [archive]);

  const designRegions = useMemo(() => initialRegions.map(region => ({
    ...region, critical: criticalSet.includes(region.id) || !!region.critical,
  })), [criticalSet]);
  const activeVersion = archive.versions.find(version => version.id === archive.activeVersionId)
    ?? archive.versions.find(version => !version.archived);
  const draft = useMemo(() => draftVersion(archive, draftSeed, settings, designRegions),
    [archive, draftSeed, settings, designRegions]);

  function setSetting<K extends keyof DesignSettings>(key: K, value: DesignSettings[K]) {
    setSettings(current => repairSettings({ ...current, [key]: value }));
  }

  function reroll() {
    setDraftSeed(seed => {
      let next = (seed ^ 0x9e3779b1) >>> 0;
      next = Math.imul(next ^ (next >>> 15), 0x7feb352d) >>> 0;
      return next;
    });
  }

  function saveVersion() {
    const fresh = makeVersion(archive, draft.code, draft.revision + '-' + Date.now().toString(16), draftSeed, settings,
      { regions: designRegions });
    const newSlots = nextSlots(archive, fresh);
    setArchive(current => ({
      ...current,
      versions: [...current.versions, fresh],
      slots: [...current.slots, ...newSlots],
      activeVersionId: fresh.id,
    }));
    setMessage('已保存 ' + fresh.revision + '：投影令牌 T' + newSlots[2].token + '，排练 T' + newSlots[0].token);
  }

  function archiveVersion(versionId: string) {
    setArchive(current => ({
      ...current,
      versions: current.versions.map(version => version.id === versionId
        ? { ...version, archived: true } : version),
      activeVersionId: current.activeVersionId === versionId
        ? (current.versions.find(version => version.id !== versionId && !version.archived)?.id ?? '') : current.activeVersionId,
    }));
    setMessage('已归档该版本；旧片仍可按旧版布局认回。');
  }

  function activateVersion(versionId: string) {
    setArchive(current => ({ ...current, activeVersionId: versionId }));
  }

  function updateSlot(slotId: string, patch: { token?: number; label?: string }) {
    setArchive(current => ({
      ...current,
      slots: current.slots.map(slot => slot.id === slotId
        ? { ...slot, token: patch.token ?? slot.token, label: patch.label ?? slot.label, ordinal: slot.ordinal }
        : slot),
    }));
  }

  async function readTake(takeId: string, quiet = false) {
    const take = samples?.takes.find(item => item.id === takeId);
    if (!take) return;
    const source = archive.slots.find(slot => slot.id === take.sourceSlotId);
    const sourceVersion = archive.versions.find(version => version.id === take.sourceVersionId);
    if (!source || !sourceVersion) return;
    if (!quiet) setBusy('正在判读 ' + take.label);
    const identification = identifyTake(take, archive, { version: sourceVersion, slot: source });
    setSegmentCache(current => ({ ...current, [takeId]: identification.segment }));
    if (!quiet) {
      setSelectedSegment(identification.segment.id);
      setSelectedMark('');
      setMessage(take.label + '：' + (identification.segment.confidence === 'sure'
        ? '已确认 ' + identification.segment.slotLabel
        : '证据不足，需人工核对'));
    }
    setBusy('');
    return identification.segment;
  }

  async function readAll() {
    if (!samples) return;
    const results: Record<string, Segment> = {};
    setBusy('正在判读全部样片');
    // Two yields: let React paint the busy label, then run the synchronous reader.
    await new Promise(resolve => setTimeout(resolve, 24));
    await new Promise(resolve => setTimeout(resolve, 0));
    for (const take of samples.takes) {
      const source = archive.slots.find(slot => slot.id === take.sourceSlotId)!;
      const sourceVersion = archive.versions.find(version => version.id === take.sourceVersionId)!;
      results[take.id] = identifyTake(take, archive, { version: sourceVersion, slot: source }).segment;
    }
    setSegmentCache(results);
    const chosen = Object.values(results).filter(segment => selectedTakes.includes(segment.takeId));
    const merged = mergeSegments(chosen.length ? chosen : Object.values(results), archive);
    setReport(merged);
    setTab('report');
    setBusy('');
    setMessage('已判读 ' + Object.keys(results).length + ' 段样片。');
  }

  function toggleTake(takeId: string) {
    setSelectedTakes(current => current.includes(takeId)
      ? current.filter(id => id !== takeId) : [...current, takeId]);
  }

  function buildReport() {
    if (!samples) return;
    const missing = selectedTakes.filter(takeId => !segmentCache[takeId]);
    if (missing.length) {
      setMessage('所选片段还有 ' + missing.length + ' 段未判读，已先打开判读。');
      setTab('samples');
      return;
    }
    const chosen = selectedTakes
      .map(takeId => segmentCache[takeId])
      .filter((segment): segment is Segment => !!segment);
    const merged = mergeSegments(chosen, archive);
    setReport(merged);
    setTab('report');
    setMessage(merged.note);
  }

  function selectAllTakes() {
    if (!samples) return;
    setSelectedTakes(samples.takes.map(take => take.id));
  }

  function storeReport() {
    if (!report) return;
    const record: StoredRecord = {
      id: 'rec-' + Date.now().toString(16),
      createdAt: new Date().toISOString(),
      takeId: report.takes.join('+'),
      label: report.segments.map(segment => segment.takeLabel).join(' + '),
      segments: report.segments,
    };
    setArchive(current => ({ ...current, records: mergeRecords(current.records, record) }));
    setMessage('已把本次判读结果存入档案记录。');
  }

  function exportArchive() {
    const json = serializeArchive(archive, archive.records);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'rehearsal-archive-' + (archive.savedAt || new Date().toISOString()).slice(0, 10) + '.json';
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage('已导出档案（含版本、实拍记录与候选审计）。');
  }

  async function importArchive(file: File) {
    try {
      const text = await file.text();
      const parsed = parseArchive(text);
      if (!parsed.archive) { setMessage(parsed.error ?? '档案无法读取。'); return; }
      setArchive(parsed.archive);
      setSegmentCache({});
      setReport(undefined);
      setMessage('已载入档案：' + parsed.archive.versions.length + ' 个版本（'
        + parsed.archive.versions.filter(version => version.archived).length + ' 个归档），'
        + parsed.archive.slots.length + ' 个时段。');
    } catch {
      setMessage('档案读取失败。');
    }
  }

  function resetArchive() {
    setArchive(createInitialArchive());
    setSegmentCache({});
    setReport(undefined);
    setMessage('已恢复内置的排练版本与时段档案。');
  }

  function toggleCritical(regionId: string) {
    setMessage('记号布局按当前非关键纹样计算：' + regionId + ' 已设为' + (criticalRegion(regionId) ? '非关键' : '关键纹样（不放记号）'));
    setCritical(regionId, !criticalRegion(regionId));
  }

  function criticalRegion(id: string) { return criticalSet.includes(id); }
  function setCritical(id: string, on: boolean) {
    setCriticalSet(current => on ? [...current, id] : current.filter(item => item !== id));
  }

  function auditNote(segment: Segment) {
    const winner = segment.candidates.find(candidate => candidate.verdict === 'supported');
    if (!winner) return segment.note;
    const closer = segment.candidates.filter(candidate => candidate.verdict === 'refuted');
    if (!closer.length) return winner.detail;
    return winner.detail + '；已排除 ' + closer.length + ' 个候选，其中最近的是「' + closer[0].label + '」。';
  }

  function updateToken(slotId: string, token: number) {
    updateSlot(slotId, { token: Math.max(1, Math.min(7, token)) });
  }

  function pickMark(key: string) {
    setSelectedMark(current => current === key ? '' : key);
  }

  function selectSegment(segmentId: string) {
    setSelectedSegment(segmentId);
    setSelectedMark('');
  }

  return {
    archive, setArchive, tab, setTab, activeVersion, draft, settings, setSetting, reroll,
    samples, slots, capacity, busy, message, setMessage,
    selectedTakes, toggleTake, selectAllTakes, readTake, readAll, segmentCache, report, buildReport, storeReport, selectedSegment,
    selectSegment, selectedMark, pickMark, exportArchive, importArchive, resetArchive,
    saveVersion, archiveVersion, activateVersion, updateToken,
    designRegions, toggleCritical, criticalRegion, auditNote,
  };
}
