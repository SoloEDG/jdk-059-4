import { facade } from '../../facade';
import type { Region } from '../../../shared/document';
import { initialRegions } from '../../mapping';
import type { RehearsalArchive, RehearsalVersion, Slot, StoredRecord, TakeFixture } from './types';
import { DEFAULT_SETTINGS, designMarks, suggestToken } from './design';

export const RECORD_FORMAT = 'facade-rehearsal-v1';

export function createVersion(code: number, revision: string, seed: number, options: {
  name?: string; note?: string; regions?: Region[]; archived?: boolean;
} = {}): RehearsalVersion {
  const regions = options.regions ?? initialRegions;
  const version: RehearsalVersion = {
    id: 'rv-' + revision + '-' + (seed >>> 0).toString(16),
    code,
    name: options.name ?? '排练 ' + revision + ' · 微记号版',
    seed: seed >>> 0,
    createdAt: '2026-12-05',
    revision,
    note: options.note ?? '微记号分散在非关键纹样内：4×4 微格，强度上限 20%，每纹样复现 3 次。',
    settings: { ...DEFAULT_SETTINGS },
    marks: [],
    archived: options.archived ?? false,
  };
  version.marks = designMarks(version.settings, version.seed, version.id, regions, facade);
  return version;
}

function slotsFor(version: RehearsalVersion, date: string, firstToken: number): Slot[] {
  const window = (opensAt: number, closesAt: number) => ({ opensAt, closesAt });
  return [
    {
      id: 'slot-' + version.revision + '-r1', label: date + ' 排练场 18:10–18:40', date,
      versionId: version.id, token: firstToken, ordinal: 0, source: 0, kind: 'rehearsal',
      ...window(18 * 60 + 10, 18 * 60 + 40),
      note: '正式放映前的整场排练（含追机、故障演练）。',
    },
    {
      id: 'slot-' + version.revision + '-r2', label: date + ' 排练场 19:20–19:50', date,
      versionId: version.id, token: (firstToken % 7) + 1, ordinal: 1, source: 0, kind: 'rehearsal',
      ...window(19 * 60 + 20, 19 * 60 + 50),
      note: '第二场排练，与首场同版本不同时段。',
    },
    {
      id: 'slot-' + version.revision + '-o1', label: date + ' 正式放映 20:30–21:00', date,
      versionId: version.id, token: ((firstToken + 1) % 7) + 1, ordinal: 2, source: 1, kind: 'official',
      ...window(20 * 60 + 30, 21 * 60 + 0),
      note: '首场正式放映。',
    },
    {
      id: 'slot-' + version.revision + '-o2', label: date + ' 正式放映 21:30–22:00', date,
      versionId: version.id, token: ((firstToken + 2) % 7) + 1, ordinal: 3, source: 1, kind: 'official',
      ...window(21 * 60 + 30, 22 * 60 + 0),
      note: '第二场正式放映。',
    },
  ];
}

export const LEGACY_VERSION_ID = 'rv-legacy-1';
export const LEGACY_DATE = '2026-12-04';

export function createLegacyVersion(): RehearsalVersion {
  return createVersion(3, 'R0.legacy', 0x0dec, {
    name: '排练 R0 · 旧版记号（已归档）',
    note: '旧版：记号只载版本码，不载放映令牌；介质位置与新版不同。',
    regions: initialRegions,
    archived: true,
  });
}

export function createInitialArchive(): RehearsalArchive {
  const current = createVersion(1, 'R1.c41', 0xc41d, {});
  const legacy = createLegacyVersion();
  const slots = slotsFor(current, '2026-12-05', 1);
  const legacySlot: Slot = {
    id: 'slot-legacy', label: LEGACY_DATE + ' 正式放映 20:30–21:00', date: LEGACY_DATE,
    versionId: legacy.id, token: 0, ordinal: 0, source: 3, kind: 'official',
    opensAt: 20 * 60 + 30, closesAt: 21 * 60,
    note: '旧版档案中的放映时段（无令牌，仅版本码可认）。',
  };
  return {
    format: RECORD_FORMAT,
    versions: [current, legacy],
    slots: [legacySlot, ...slots],
    records: [],
    activeVersionId: current.id,
    savedAt: '',
  };
}

export function archiveVersion(archive: RehearsalArchive, versionId: string): RehearsalArchive {
  const target = archive.versions.find(item => item.id === versionId);
  if (!target || target.archived) return archive;
  return {
    ...archive,
    versions: archive.versions.map(item => item.id === versionId ? { ...item, archived: true } : item),
    activeVersionId: archive.activeVersionId === versionId ? '' : archive.activeVersionId,
  };
}

export function recordOf(archive: RehearsalArchive, take: TakeFixture, segments: StoredRecord['segments'], label = take.label): StoredRecord {
  return {
    id: 'rec-' + take.id,
    createdAt: new Date().toISOString(),
    takeId: take.id,
    label,
    segments,
  };
}

export function loadArchive(input: unknown): { archive?: RehearsalArchive; error?: string } {
  if (!input || typeof input !== 'object') return { error: '档案不是对象。' };
  const archive = input as Partial<RehearsalArchive>;
  if (archive.format !== RECORD_FORMAT) return { error: '档案格式不匹配。' };
  if (!Array.isArray(archive.versions) || !Array.isArray(archive.slots) || !Array.isArray(archive.records)) {
    return { error: '档案缺少版本、时段或记录。' };
  }
  const versions = archive.versions.filter(version =>
    typeof version?.id === 'string' && typeof version?.code === 'number'
    && Array.isArray(version?.marks) && version.settings
    && typeof version.settings.strength === 'number');
  if (!versions.length) return { error: '档案中没有可识别的版本。' };
  const slots = archive.slots.filter(slot => typeof slot?.id === 'string'
    && typeof slot?.versionId === 'string' && typeof slot?.token === 'number');
  const records = archive.records.filter(record => typeof record?.id === 'string' && Array.isArray(record?.segments));
  return {
    archive: {
      format: RECORD_FORMAT,
      versions: versions.map(version => ({ ...version, archived: true })),
      slots,
      records,
      activeVersionId: '',
      savedAt: typeof archive.savedAt === 'string' ? archive.savedAt : '',
    },
  };
}

export function nextSlotToken(archive: RehearsalArchive, versionId: string): number {
  return suggestToken(archive.slots, versionId, 1, 0);
}
