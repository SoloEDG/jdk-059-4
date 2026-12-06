
import type { Tab } from '../useRehearsal';
import type { RehearsalVersion, Segment, Slot } from '../model/types';
import { tableCells } from './glyph';

export const MARK_RULES = [
  '每个记号是 4×4 微格：版本码 5 位、放映令牌 3 位、源类型 2 位、场次序号 3 位，余下 4 位奇偶校验。',
  '单格亮度增量 ≤ 20%；同一纹样最多重复 3 次，全立面最多 12 个记号。',
  '只放在非关键纹样内部，离区域边缘、拼缝与文字至少留一个记号宽度。',
  '遮挡时被盖住的格按擦除处理，奇偶位可在每组至多缺一格时恢复原本的版本与令牌。',
];

export function RehearsalPanel({ tab, setTab, busy }: { tab: Tab; setTab: (tab: Tab) => void; busy: string }) {
  return <section className="panel rehearsal-panel" aria-labelledby="rehearsal-heading">
    <div className="section-heading">
      <h2 id="rehearsal-heading">排练标记设计台</h2>
      <span>{busy || '手持片核对 · 版本/放映时段'}</span>
    </div>
    <nav className="rehearsal-tabs" aria-label="排练标记工作区">
      {([['design', '设计台'], ['samples', '验证样片'], ['report', '判读报告'], ['archive', '档案']] as const)
        .map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
    </nav>
  </section>;
}

export function GlyphStrip({ version, slotIndex = 0 }: { version: RehearsalVersion; slotIndex?: number }) {
  const tokens = [1, 2, 3, 4, 5, 6, 7];
  const token = tokens[slotIndex % tokens.length];
  return <div className="glyph-strip" aria-label="记号微格示意">
    <span className="dim">4×4 微格 · V{version.code} / T{token}</span>
    <div className="glyph-grid">
      {tableCells(version.code, token).map((on, index) => <i key={index} className={on ? 'on' : ''} />)}
    </div>
  </div>;
}

export function slotText(slot: Slot) {
  return slot.label;
}

export function confidenceLabel(segment: Segment) {
  return segment.confidence === 'sure' ? '确认' : segment.confidence === 'weak' ? '偏弱' : '不足';
}
