import { RehearsalPanel, MARK_RULES } from './RehearsalPanel';
import { DesignDesk } from './DesignDesk';
import { SamplesView } from './SamplesView';
import { ReportView } from './ReportView';
import { ArchiveView } from './ArchiveView';
import type { useRehearsal } from '../useRehearsal';
import type { RehearsalVersion } from '../model/types';

type RehearsalApi = ReturnType<typeof useRehearsal>;

export function RehearsalWorkspace({ rehearsal }: { rehearsal: RehearsalApi }) {
  const r = rehearsal;
  const sources = (r.samples?.takes ?? []).map(take => ({
    take,
    version: r.archive.versions.find(version => version.id === take.sourceVersionId)!,
    slot: r.archive.slots.find(slot => slot.id === take.sourceSlotId)!,
  })).filter(item => item.version && item.slot);
  return <section className="panel rehearsal-workspace" aria-labelledby="rehearsal-heading">
    <RehearsalPanel tab={r.tab} setTab={r.setTab} busy={r.busy} />
    {r.tab === 'design' && <DesignDesk version={r.draft} regions={r.designRegions}
      settings={r.settings} setSetting={(key, value) => r.setSetting(key, value)} reroll={r.reroll}
      capacity={r.capacity} toggleCritical={r.toggleCritical}
      onSave={r.saveVersion} onExport={() => exportDesign(r.draft)} rules={MARK_RULES} />}
    {r.tab === 'samples' && r.samples && <SamplesView takes={r.samples.takes} segments={r.segmentCache}
      selected={r.selectedTakes} toggle={r.toggleTake} readTake={r.readTake} readAll={r.readAll}
      buildReport={r.buildReport} selectAll={r.selectAllTakes} busy={r.busy} sources={sources} />}
    {r.tab === 'report' && <ReportView report={r.report} takes={r.samples?.takes ?? []} sources={sources}
      onStore={r.storeReport} storeDisabled={!r.report} />}
    {r.tab === 'archive' && <ArchiveView archive={r.archive} onExport={r.exportArchive} onImport={r.importArchive}
      onActivate={r.activateVersion} onArchiveVersion={r.archiveVersion} onReset={r.resetArchive}
      onUpdateToken={r.updateToken} />}
  </section>;
}

function exportDesign(version: RehearsalVersion) {
  const rows = [
    ['version', version.revision], ['code', version.code], ['seed', version.seed.toString(16)],
    ['strength', version.settings.strength], ['repeat', version.settings.repeat], ['total', version.settings.total],
    [], ['surface', 'region', 'u', 'v', 'size_m', 'group', 'copy'],
    ...version.marks.map(mark => [mark.surfaceId, mark.regionId, mark.u.toFixed(4), mark.v.toFixed(4),
      mark.sizeMeters.toFixed(2), mark.slot, mark.copy]),
  ];
  const text = rows.map(row => row.join(',')).join('\n');
  const blob = new Blob([text], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'rehearsal-design-' + version.revision + '.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}
