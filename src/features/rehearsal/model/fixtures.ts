import type { Foreground, FrameDesc, Pose, Scenario, Slot, TakeFixture } from './types';

const HELD: Pose = { angle: -13, elevation: 7, ambient: 0.18, blocker: true };
const HAND_A: Pose = { angle: -9, elevation: 9, ambient: 0.22, blocker: true };
const HAND_B: Pose = { angle: -17, elevation: 4, ambient: 0.26, blocker: true };
const LOW: Pose = { angle: -22, elevation: 12, ambient: 0.38, blocker: true };

/** Every second is one photo frame; real phones record per-scanline, no need to fake audio. */
const FPS = 1;
const SAMPLE_WITHIN_SLOT = 7;

function run(startedAt: number, duration: number, poses: Pose[], droppedEvery = 0): { frames: FrameDesc[]; duration: number } {
  const frames: FrameDesc[] = [];
  const count = Math.round(duration * FPS);
  for (let i = 0; i < count; i++) {
    const t = i / FPS;
    const pose = { ...poses[i % poses.length] };
    frames.push({
      index: i, t,
      showTime: 2 + t,
      pose: pose,
      dropped: droppedEvery > 0 && i % droppedEvery === Math.floor(droppedEvery / 2),
    });
  }
  return { frames, duration };
}

function block(id: string, name: string, x: number, y: number, w: number, h: number): Foreground {
  return { id, name, x, y, width: w, height: h };
}

export const HOME_CLOCK = 20 * 60 + 38; // 20:38, inside official 20:30–21:00

export type FixtureBag = {
  slots: Slot[];
  takes: TakeFixture[];
  official: Slot;
  rehearsal: Slot;
  earlier: Slot;
  legacy: Slot;
};

/**
 * Build the verification sample set. `official` is the in-window official
 * screening; `earlier` is the same version's alternate official window; the
 * rehearsal slot shares the version but is a different (non-official) window.
 */
export function buildFixtures(official: Slot, rehearsal: Slot, earlier: Slot, legacy: Slot): FixtureBag {
  const takes: TakeFixture[] = [];

  // A. Steady frame, entirely in the official slot.
  const a = run(HOME_CLOCK * 60, SAMPLE_WITHIN_SLOT, [HELD]);
  takes.push({
    id: 'take-steady', label: '样片 A · 定点稳拍', scenario: 'held', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: a.duration + HOME_CLOCK * 60 - 10,
    fps: FPS, duration: 5, frames: a.frames.slice(0, 5), foreground: [],
    note: '固定机位稳拍，整段同一放映时段。',
  });

  // B. Hand-held, camera changes position mid-take.
  const b = run(HOME_CLOCK * 60 + 5, SAMPLE_WITHIN_SLOT, [HAND_A, HAND_B]);
  takes.push({
    id: 'take-handheld', label: '样片 B · 手持换机位', scenario: 'handheld', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: HOME_CLOCK * 60 + 5,
    fps: FPS, duration: 7, frames: b.frames, foreground: [],
    note: '手持、机位从 -9° 漂到 -17°，同段记号必须仍能读出。',
  });

  // C. Frame drop: every other frame missing.
  const c = run(HOME_CLOCK * 60 + 2, 6, [HELD], 2);
  takes.push({
    id: 'take-dropout', label: '样片 C · 掉帧', scenario: 'dropout', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: HOME_CLOCK * 60 + 2,
    fps: FPS, duration: 6, frames: c.frames, foreground: [],
    note: '每 2 秒掉 1 帧；可用帧不连续，但不应被当成放映不连续。',
  });

  // D. Stop recording, then resume: 4 s gap in the recording clock.
  const d1 = run(HOME_CLOCK * 60 + 15, 3, [HELD]);
  const d2 = run(HOME_CLOCK * 60 + 24, 3, [HAND_B]);
  takes.push({
    id: 'take-resume', label: '样片 D · 停止再录', scenario: 'resume', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: HOME_CLOCK * 60 + 15,
    fps: FPS, duration: 12,
    frames: [...d1.frames, ...d2.frames.map((frame, index) => ({ ...frame, index: d1.frames.length + index, t: 9 + index / FPS }))],
    foreground: [],
    note: '录到 3 s 停机，9 s 再开机；两段之间是录像空档，不是放映空档。',
  });

  // E. Replay: the picture is the earlier rehearsal, projected during the official window.
  const e = run(HOME_CLOCK * 60 + 18, 3, [HELD, HAND_A]);
  takes.push({
    id: 'take-replay', label: '样片 E · 旧排练画面重播', scenario: 'replay', date: official.date,
    sourceSlotId: rehearsal.id, sourceVersionId: rehearsal.versionId,
    startedAt: HOME_CLOCK * 60 + 18, fps: FPS, duration: 3, frames: e.frames, foreground: [],
    note: '现场把上一场排练的画面重播一次；令牌属于排练场，不能当正式放映接续。',
  });

  // F. Foreground occlusion: sign boards and a lamp rig cover parts of the wall.
  const f = run(HOME_CLOCK * 60 + 10, 4, [LOW, HELD], 0);
  takes.push({
    id: 'take-masked', label: '样片 F · 前景遮挡', scenario: 'masked', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: HOME_CLOCK * 60 + 10,
    fps: FPS, duration: 4, frames: f.frames,
    foreground: [
      block('crowd', '前排举牌观众', 0.4, 0.34, 0.3, 0.32),
      block('lamp', '灯架', 0.78, 0.18, 0.07, 0.52),
      block('shoulder', '前排肩线', 0, 0.8, 1, 0.12),
    ],
    note: '真实立面遮挡 + 观众遮挡：部分记号不可见，须恢复墙面位置与源提示。',
  });

  // G. Earlier official window, same version: must be rejected by token/window.
  const g = run((earlier.opensAt + 10) * 60, 4, [HELD]);
  takes.push({
    id: 'take-earlier', label: '样片 G · 另一场正式放映', scenario: 'held', date: earlier.date,
    sourceSlotId: earlier.id, sourceVersionId: earlier.versionId, startedAt: (earlier.opensAt + 10) * 60,
    fps: FPS, duration: 4, frames: g.frames, foreground: [],
    note: '同版本、不同正式时段；令牌不同，用于排除串场。',
  });

  // H. Foreground swallows almost the whole facade: no word can be decoded.
  const hMask = run(HOME_CLOCK * 60 + 26, 3, [HELD]);
  takes.push({
    id: 'take-blind', label: '样片 H · 全场遮挡', scenario: 'masked', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: HOME_CLOCK * 60 + 26,
    fps: FPS, duration: 3, frames: hMask.frames,
    foreground: [block('crowd-wall', '整排观众', 0.03, 0.12, 0.94, 0.72)],
    note: '演出被整排观众挡住：只该判为证据不足，不能猜版本或时段。',
  });

  // I. Single usable frame, one mark: evidence too thin to certify a slot.
  const iShots = run(HOME_CLOCK * 60 + 29, 3, [{ ...LOW, angle: 47, elevation: 20 }]);
  takes.push({
    id: 'take-thin', label: '样片 I · 远角薄证据', scenario: 'held', date: official.date,
    sourceSlotId: official.id, sourceVersionId: official.versionId, startedAt: HOME_CLOCK * 60 + 29,
    fps: FPS, duration: 3, frames: iShots.frames,
    foreground: [block('thin-crowd', '人群剪影', 0.0, 0.12, 0.63, 0.78)],
    note: '三帧都在远角、大半画面被人群占住：只可报证据不足。',
  });

  // J. Legacy take shot against the archived version layout.
  const h = run((legacy.opensAt + 8) * 60, 3, [HELD]);
  takes.push({
    id: 'take-legacy', label: '旧片 · 上版档案', scenario: 'legacy', date: legacy.date,
    sourceSlotId: legacy.id, sourceVersionId: legacy.versionId,
    startedAt: (legacy.opensAt + 8) * 60, fps: FPS, duration: 3, frames: h.frames, foreground: [],
    note: '改版后用旧版本档案认回这段旧片。',
  });

  return { slots: [official, rehearsal, earlier, legacy], takes, official, rehearsal, earlier, legacy };
}

export const takeById = (bag: FixtureBag, id: string) => bag.takes.find(take => take.id === id);
