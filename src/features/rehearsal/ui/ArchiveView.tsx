import { useRef } from 'react';
import { Archive, Download, History, Upload } from 'lucide-react';
import type { RehearsalArchive, StoredRecord } from '../model/types';
import { marksSummary } from '../model/store';

export function ArchiveView({ archive, onExport, onImport, onActivate, onArchiveVersion, onReset, onUpdateToken }: {
  archive: RehearsalArchive;
  onExport: () => void;
  onImport: (file: File) => void;
  onActivate: (id: string) => void;
  onArchiveVersion: (id: string) => void;
  onReset: () => void;
  onUpdateToken: (slotId: string, token: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const tokensUsed = new Map<string, number[]>();
  for (const slot of archive.slots) tokensUsed.set(slot.versionId, [...(tokensUsed.get(slot.versionId) ?? []), slot.token]);
  return <div className="rehearsal-body archive-body">
    <div className="archive-actions">
      <button className="subtle" onClick={onExport}><Download size={14} />导出档案</button>
      <button className="subtle" onClick={() => input.current?.click()}><Upload size={14} />载入档案</button>
      <button className="subtle" onClick={onReset}><History size={14} />恢复内置档案</button>
      <input ref={input} hidden type="file" accept="application/json,.json" aria-label="载入档案"
        onChange={event => { const file = event.currentTarget.files?.[0]; if (file) onImport(file); event.currentTarget.value = ''; }} />
    </div>
    <div className="version-list">
      <h4>版本（含旧版本与归档版本）</h4>
      {archive.versions.map(version => {
        const summary = marksSummary(version.marks);
        const active = version.id === archive.activeVersionId;
        return <div key={version.id} className={'version-row' + (active ? ' active' : '')}>
          <div>
            <p><strong>{version.name}</strong> <span className="mono">V{version.code}</span>
              {version.archived && <span className="tag archived">已归档</span>}</p>
            <p className="mono dim">{version.marks.length} 枚 · {summary.placements} 组 · 每纹样 ≤{summary.maxPerSurface} 次 ·
              强度 {Math.round(version.settings.strength * 100)}% · {version.createdAt}</p>
            {!!tokensUsed.get(version.id)?.length && <p className="mono dim">用过的令牌 T{tokensUsed.get(version.id)!.join('/T')}</p>}
          </div>
          <div className="version-actions">
            {!version.archived && !active && <button className="subtle" onClick={() => onActivate(version.id)}>设为当前</button>}
            {!version.archived && <button className="subtle" onClick={() => onArchiveVersion(version.id)}><Archive size={13} />归档</button>}
            {version.archived && <span className="tag">旧片仍可认出</span>}
          </div>
        </div>;
      })}
    </div>
    <div className="slot-list">
      <h4>放映时段</h4>
      <table>
        <thead><tr><th>时段</th><th>版本</th><th>令牌</th><th>开场</th><th>散场</th><th>改令牌</th></tr></thead>
        <tbody>{archive.slots.map(slot => {
          const used = tokensUsed.get(slot.versionId) ?? [];
          return <tr key={slot.id} className={slot.kind === 'official' ? 'official' : ''}>
            <td>{slot.label}</td>
            <td className="mono">{archive.versions.find(version => version.id === slot.versionId)?.code ?? '-'}</td>
            <td className="mono">T{slot.token}{used.filter(token => token === slot.token).length > 1 ? ' ⚠ 重号' : ''}</td>
            <td className="mono">{slot.opensAt}</td>
            <td className="mono">{slot.closesAt}</td>
            <td><select aria-label={'修改 ' + slot.label + ' 的令牌'} value={slot.token}
              onChange={event => onUpdateToken(slot.id, Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map(token => <option key={token} value={token}>T{token}</option>)}
            </select></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <div className="record-list">
      <h4>已归档的判读记录</h4>
      {archive.records.length ? archive.records.map((record: StoredRecord) => <p key={record.id} className="mono dim">
        {record.label} · {record.createdAt.slice(0, 16).replace('T', ' ')} · {record.segments.length} 段
      </p>) : <p className="dim">还没有保存的判读记录。</p>}
    </div>
  </div>;
}
