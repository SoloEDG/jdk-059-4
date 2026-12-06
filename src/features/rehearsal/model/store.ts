import type { RehearsalArchive, RehearsalVersion, Slot, StoredRecord, TakeFixture, DesignSettings, DesignMark } from './types';
import { createInitialArchive, RECORD_FORMAT } from './archive';
import { designMarks, MAX_PLACEMENTS, STRENGTH_CAP, REPEAT_CAP, TOTAL_CAP } from './design';
import { facade } from '../../facade';
import { initialRegions } from '../../mapping';

export const STORAGE_KEY = 'facade-rehearsal-archive-v1';

export type ArchiveFile = RehearsalArchive;

export function serializeArchive(archive: RehearsalArchive, records: StoredRecord[]): string {
  return JSON.stringify({ ...archive, records, savedAt: new Date().toISOString() }, null, 2);
}

/** Accepts either our own export or a bare archive; never trusts shape blindly. */
export function parseArchive(text: string): { archive?: RehearsalArchive; error?: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: '档案不是合法的 JSON。' }; }
  if (!raw || typeof raw !== 'object') return { error: '档案为空。' };
  const data = raw as Partial<RehearsalArchive>;
  if (data.format !== RECORD_FORMAT) return { error: '档案格式不是 ' + RECORD_FORMAT + '。' };
  if (!Array.isArray(data.versions) || !Array.isArray(data.slots)) return { error: '档案缺少版本或时段。' };
  const versions = data.versions.filter(validVersion);
  if (!versions.length) return { error: '档案中没有能读出的版本。' };
  const slots = data.slots.filter(validSlot).filter(slot => versions.some(version => version.id === slot.versionId));
  const records = Array.isArray(data.records) ? data.records.filter(validRecord) : [];
  return {
    archive: {
      format: RECORD_FORMAT, versions, slots, records,
      activeVersionId: typeof data.activeVersionId === 'string' && versions.some(v => v.id === data.activeVersionId)
        ? data.activeVersionId : versions[0].id,
      savedAt: typeof data.savedAt === 'string' ? data.savedAt : '',
    },
  };
}

function validVersion(value: unknown): value is RehearsalVersion {
  const version = value as RehearsalVersion;
  return !!version && typeof version.id === 'string' && typeof version.code === 'number'
    && Array.isArray(version.marks) && version.marks.every(mark =>
      typeof mark.surfaceId === 'string' && typeof mark.slot === 'number'
      && typeof mark.copy === 'number' && Number.isFinite(mark.u) && Number.isFinite(mark.v)
      && Number.isFinite(mark.wU) && Number.isFinite(mark.hV))
    && !!version.settings && Number.isFinite(version.settings.strength)
    && typeof version.archived === 'boolean';
}

function validSlot(value: unknown): value is Slot {
  const slot = value as Slot;
  return !!slot && typeof slot.id === 'string' && typeof slot.versionId === 'string'
    && typeof slot.token === 'number' && typeof slot.opensAt === 'number'
    && typeof slot.closesAt === 'number' && (slot.kind === 'rehearsal' || slot.kind === 'official');
}

function validRecord(value: unknown): value is StoredRecord {
  const record = value as StoredRecord;
  return !!record && typeof record.id === 'string' && typeof record.takeId === 'string'
    && typeof record.label === 'string' && Array.isArray(record.segments);
}

export function loadStored(): RehearsalArchive {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return createInitialArchive();
    const parsed = parseArchive(text);
    if (parsed.archive) return parsed.archive;
  } catch {
    // localStorage can be unavailable in private contexts; fall back to defaults.
  }
  return createInitialArchive();
}

export function persist(archive: RehearsalArchive) {
  try {
    localStorage.setItem(STORAGE_KEY, serializeArchive(archive, archive.records));
  } catch {
    // Storage full or blocked: the in-memory archive still works this session.
  }
}

export function makeVersion(
  archive: RehearsalArchive, code: number, revision: string, seed: number,
  settings: DesignSettings, options: { name?: string; note?: string; archived?: boolean; regions?: typeof initialRegions } = {},
): RehearsalVersion {
  const designRegions = options.regions ?? initialRegions;
  const version: RehearsalVersion = {
    id: 'rv-' + revision + '-' + (seed >>> 0).toString(16),
    code, name: options.name ?? '排练 ' + revision + ' · 微记号版', seed: seed >>> 0,
    createdAt: new Date().toISOString().slice(0, 10), revision,
    note: options.note ?? '微记号 4×4 格：版本码 / 令牌 / 场次 / 源类型，每格强度 ≤20%。',
    settings: { ...settings }, marks: [], archived: options.archived ?? false,
  };
  version.marks = designMarks(settings, version.seed, version.id, designRegions, facade);
  void archive;
  return version;
}

export function repairSettings(settings: DesignSettings): DesignSettings {
  return {
    strength: Math.max(0, Math.min(STRENGTH_CAP, settings.strength)),
    repeat: Math.max(1, Math.min(REPEAT_CAP, Math.round(settings.repeat))),
    total: Math.max(0, Math.min(TOTAL_CAP, Math.round(settings.total))),
  };
}

export function marksSummary(marks: DesignMark[]) {
  const placements = new Set(marks.map(mark => mark.surfaceId + '#' + mark.slot)).size;
  const perSurface = new Map<string, number>();
  for (const mark of marks) perSurface.set(mark.surfaceId, (perSurface.get(mark.surfaceId) ?? 0) + 1);
  return { placements, maxPerSurface: Math.max(0, ...perSurface.values()), limit: MAX_PLACEMENTS };
}

export function draftVersion(archive: RehearsalArchive, seed: number, settings: DesignSettings, regions: typeof initialRegions): RehearsalVersion {
  const code = Math.min(31, Math.max(1, ...archive.versions.map(version => version.code)) + 1);
  const revision = 'R' + (archive.versions.length + 1) + '.' + (seed >>> 0).toString(16);
  return makeVersion(archive, code, revision, seed, repairSettings(settings), {
    note: '草稿：调整强度与重复开销后，可保存为新排练版本或只导出设计表。',
    regions,
  });
}

export function nextSlots(archive: RehearsalArchive, version: RehearsalVersion): Slot[] {
  const date = version.createdAt;
  const base = 18 * 60 + 10;
  return [
    {
      id: 'slot-' + version.revision + '-r1', label: date + ' 排练场 18:10–18:40', date,
      versionId: version.id, token: 1, ordinal: 0, source: 0, kind: 'rehearsal',
      opensAt: base, closesAt: base + 30, note: '整场排练（含追机与故障演练）。',
    },
    {
      id: 'slot-' + version.revision + '-r2', label: date + ' 排练场 19:20–19:50', date,
      versionId: version.id, token: 2, ordinal: 1, source: 0, kind: 'rehearsal',
      opensAt: 19 * 60 + 20, closesAt: 19 * 60 + 50, note: '第二场排练，同版本不同时段。',
    },
    {
      id: 'slot-' + version.revision + '-o1', label: date + ' 正式放映 20:30–21:00', date,
      versionId: version.id, token: 3, ordinal: 2, source: 1, kind: 'official',
      opensAt: 20 * 60 + 30, closesAt: 21 * 60, note: '首场正式放映。',
    },
    {
      id: 'slot-' + version.revision + '-o2', label: date + ' 正式放映 21:30–22:00', date,
      versionId: version.id, token: 4, ordinal: 3, source: 1, kind: 'official',
      opensAt: 21 * 60 + 30, closesAt: 22 * 60, note: '第二场正式放映。',
    },
  ];
}

export function mergeRecords(records: StoredRecord[], added: StoredRecord): StoredRecord[] {
  const next = records.filter(record => record.id !== added.id);
  return [added, ...next].slice(0, 24);
}

export function takeLabelFor(take: TakeFixture) {
  return take.label;
}
