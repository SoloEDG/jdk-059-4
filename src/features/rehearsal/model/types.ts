export type MarkKind = 'micro' | 'wide';

/** 5-bit version code, 3-bit screening token, 2-bit source group. */
export type MarkWord = { code: number; token: number; source: number; slot: number };

export type DesignSettings = {
  /** Additive luminance of one glyph cell, capped at 0.2 of full white. */
  strength: number;
  /** Max glyph copies per placement, capped at 3. */
  repeat: number;
  /** Total glyph copies across the facade, capped at 12. */
  total: number;
};

export type DesignMark = {
  id: string;
  /** Placement group (all copies share one word and one decoded slot). */
  slot: number;
  /** 0-based repetition copy inside the placement group. */
  copy: number;
  surfaceId: string;
  regionId: string;
  /** Physical wall coordinates kept for auditing (u,v on the surface quad). */
  u: number;
  v: number;
  /** Glyph size in metres; wU/hV are the same size in surface units. */
  sizeMeters: number;
  wU: number;
  hV: number;
  kind: MarkKind;
};

export type RehearsalVersion = {
  id: string;
  /** 1..31 version code carried by every glyph. */
  code: number;
  name: string;
  seed: number;
  createdAt: string;
  revision: string;
  note: string;
  settings: DesignSettings;
  marks: DesignMark[];
  archived: boolean;
};

export type SlotKind = 'rehearsal' | 'official';

export type Slot = {
  id: string;
  label: string;
  date: string;
  versionId: string;
  /** 1..7 token stamped into glyphs while this slot is projected. */
  token: number;
  /** 0..7 ordinal of the screening on that date, carried in the glyph too. */
  ordinal: number;
  /** 0 rehearsal master, 1 official master, 3 legacy archive. */
  source: 0 | 1 | 3;
  kind: SlotKind;
  /** Minutes after midnight, local time. */
  opensAt: number;
  closesAt: number;
  note: string;
};

export type Pose = { angle: number; elevation: number; ambient: number; blocker: boolean };

export type Scenario = 'held' | 'handheld' | 'dropout' | 'resume' | 'replay' | 'legacy' | 'masked';

export type Foreground = {
  id: string;
  name: string;
  /** Rect in normalised frame coordinates (0..1). */
  x: number;
  y: number;
  width: number;
  height: number;
};

export type FrameDesc = {
  index: number;
  /** Seconds since this take started recording (includes recording gaps). */
  t: number;
  /** Projector show time (s) used only to render the fixture pattern. */
  showTime: number;
  pose: Pose;
  dropped: boolean;
};

export type TakeFixture = {
  id: string;
  label: string;
  scenario: Scenario;
  date: string;
  /** Ground-truth source slot used only to render the sample; the decoder ignores it. */
  sourceSlotId: string;
  sourceVersionId: string;
  /** Wall clock at t=0, seconds after midnight. */
  startedAt: number;
  fps: number;
  duration: number;
  frames: FrameDesc[];
  foreground: Foreground[];
  note: string;
};

export type MarkReading = {
  versionId: string;
  markSlot: number;
  copy: number;
  surfaceId: string;
  regionId: string;
  /** Recovered physical wall position (from the photographed glyph centre). */
  physicalU: number;
  physicalV: number;
  /** Physical glyph size in metres. */
  sizeMeters: number;
  /** Screen position of the glyph centre in the decode-resolution frame. */
  projected: { x: number; y: number };
  code: number;
  token: number;
  source: number;
  /** 3-bit screening ordinal decoded from the source slot. */
  slot: number;
  parityOk: boolean;
  repaired: number;
  cellsRead: number;
  cellsErased: number;
  contrast: number;
  state: 'read' | 'occluded' | 'faint';
  note: string;
};

export type FrameObservation = {
  index: number;
  t: number;
  clock: number;
  dropped: boolean;
  pose: Pose;
  readings: MarkReading[];
  vote?: Vote;
  /** Mark copies that were on-screen but produced no glyph signal. */
  maskedMarks: number;
  thumbnail?: string;
};

export type Vote = {
  versionId: string;
  code: number;
  token: number;
  source: number;
  /** Decoded screening ordinal (not a slot id; resolved against the archive). */
  sourceSlot: number;
  agree: number;
  disagree: number;
  distinctMarks: number;
  minContrast: number;
  confidence: 'sure' | 'weak' | 'none';
  reason: string;
};

export type CandidateAudit = {
  slotId: string;
  label: string;
  versionId: string;
  token: number;
  date: string;
  windowFrom: number;
  windowTo: number;
  windowMatch: boolean;
  tokenMatch: boolean;
  versionMatch: boolean;
  ordinalMatch: boolean;
  supportMarks: { markSlot: number; copy: number; surfaceId: string; u: number; v: number; token: number }[];
  refutingMarks: { markSlot: number; copy: number; surfaceId: string; u: number; v: number; token: number; detail: string }[];
  verdict: 'supported' | 'refuted' | 'ambiguous';
  detail: string;
};

export type Evidence = {
  frames: number;
  usableFrames: number;
  dropped: number;
  distinctMarks: number;
  minContrast: number;
  occludedReadings: number;
  maskedMarks: number;
  note: string;
};

export type Segment = {
  id: string;
  takeId: string;
  takeLabel: string;
  scenario: Scenario;
  date: string;
  versionId: string;
  versionName: string;
  versionCode: number;
  archivedVersion: boolean;
  source: number;
  token: number;
  slotId: string;
  slotLabel: string;
  clockFrom: number;
  clockTo: number;
  windowFrom: number;
  windowTo: number;
  confidence: 'sure' | 'weak' | 'none';
  replay: boolean;
  official: boolean;
  noteIsReplay: boolean;
  evidence: Evidence;
  candidates: CandidateAudit[];
  frames: FrameObservation[];
  note: string;
};

export type MergeGap = { fromClock: number; toClock: number; reason: string; severity: 'recording' | 'slot' | 'replay' };

export type MergeReport = {
  takes: string[];
  segments: Segment[];
  gaps: MergeGap[];
  replays: Segment[];
  weak: Segment[];
  officialCoverage: number;
  note: string;
};

export type StoredRecord = {
  id: string;
  createdAt: string;
  takeId: string;
  label: string;
  segments: Segment[];
};

export type RehearsalArchive = {
  format: 'facade-rehearsal-v1';
  versions: RehearsalVersion[];
  slots: Slot[];
  records: StoredRecord[];
  activeVersionId: string;
  savedAt: string;
};

export type RehearsalState = {
  archive: RehearsalArchive;
  selectedTakes: string[];
  lastReport?: MergeReport;
  message: string;
};
