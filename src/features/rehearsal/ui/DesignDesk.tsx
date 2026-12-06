import { useState } from 'react';
import { BadgeCheck, RefreshCw, ScanLine, ShieldCheck } from 'lucide-react';
import type { DesignMark, RehearsalVersion } from '../model/types';
import { GlyphStrip } from './RehearsalPanel';

export type DesignRegion = { id: string; name: string; critical: boolean; surfaceId: string };

export function DesignDesk({ version, regions, settings, setSetting, reroll, capacity, toggleCritical, onSave, onExport, rules }: {
  version: RehearsalVersion;
  regions: DesignRegion[];
  settings: { strength: number; repeat: number; total: number };
  setSetting: (key: 'strength' | 'repeat' | 'total', value: number) => void;
  reroll: () => void;
  capacity: { hosts: { surface: string; region: string }[]; placements: number; glyphs: number };
  toggleCritical: (id: string) => void;
  onSave: () => void;
  onExport: () => void;
  rules: string[];
}) {
  const [showRules, setShowRules] = useState(false);
  const marks = version.marks;
  const groups = groupMarks(marks);
  const caps = [...groups.values()].map(group => group.length);
  return <div className="rehearsal-body design-body">
    <div className="design-copy">
      <div className="design-head">
        <h3>{version.name}</h3>
        <p className="mono">版本码 V{version.code} · 种子 {version.seed.toString(16).toUpperCase()} · {version.revision}</p>
      </div>
      <GlyphStrip version={version} />
      <div className="rule-list">
        <label className="range-field">
          <span>单格调制强度</span><output>{Math.round(settings.strength * 100)}%</output>
          <input type="range" min={4} max={20} step={1} aria-label="单格调制强度"
            value={Math.round(settings.strength * 100)} onChange={event => setSetting('strength', Number(event.target.value) / 100)} />
        </label>
        <label className="range-field">
          <span>同一纹样重复</span><output>{settings.repeat} 次</output>
          <input type="range" min={1} max={3} step={1} aria-label="同一纹样重复"
            value={settings.repeat} onChange={event => setSetting('repeat', Number(event.target.value))} />
        </label>
        <label className="range-field">
          <span>记号总量</span><output>{settings.total} / 12</output>
          <input type="range" min={0} max={12} step={1} aria-label="记号总量"
            value={settings.total} onChange={event => setSetting('total', Number(event.target.value))} />
        </label>
      </div>
      <p className="design-budget">
        {groups.size} 组落位 · {marks.length} 枚 · 每纹样最多 {Math.max(0, ...caps)} 次 ·
        可用非关键纹样 {capacity.hosts.length} 个 · 全立面上限 12 枚
      </p>
      <div className="design-actions">
        <button className="subtle" onClick={reroll}><RefreshCw size={14} />重掷散布</button>
        <button className="subtle" onClick={() => setShowRules(value => !value)}><ShieldCheck size={14} />约束说明</button>
        <button className="subtle" onClick={onExport}><ScanLine size={14} />导出设计表</button>
        <button className="filled" onClick={onSave}><BadgeCheck size={14} />保存为新版本</button>
      </div>
      {showRules && <ul className="rule-notes">{rules.map(rule => <li key={rule}>{rule}</li>)}</ul>}
      <div className="critical-list">
        <h4>关键纹样（不放记号）</h4>
        {regions.map(region => <label key={region.id}>
          <input type="checkbox" checked={region.critical} onChange={() => toggleCritical(region.id)} />
          <span>{region.name}<i className="mono dim"> {region.surfaceId}</i></span>
        </label>)}
      </div>
    </div>
    <div className="mark-table">
      <h4>记号落位 <span className="mono">物理墙面坐标（u / v）</span></h4>
      <table>
        <thead><tr><th>#</th><th>结构</th><th>区域</th><th>u</th><th>v</th><th>尺寸</th><th>组.复现</th></tr></thead>
        <tbody>{marks.map((mark, index) => <tr key={mark.id}>
          <td className="mono">{index + 1}</td>
          <td>{mark.surfaceId}</td>
          <td className="dim">{mark.regionId.replace('-pattern', '')}</td>
          <td className="mono">{mark.u.toFixed(3)}</td>
          <td className="mono">{mark.v.toFixed(3)}</td>
          <td className="mono">{mark.sizeMeters.toFixed(2)} m</td>
          <td className="mono">{mark.slot + 1}.{mark.copy + 1}</td>
        </tr>)}</tbody>
      </table>
      {!marks.length && <p className="dim">当前设置没有落位；可减小重复开销，或把某区域恢复为非关键纹样。若关键纹样全部关闭，说明没有可放记号的非关键纹样。</p>}
    </div>
  </div>;
}

function groupMarks(marks: DesignMark[]) {
  const groups = new Map<string, DesignMark[]>();
  for (const mark of marks) {
    const key = mark.surfaceId + '#' + mark.slot;
    groups.set(key, [...(groups.get(key) ?? []), mark]);
  }
  return groups;
}
