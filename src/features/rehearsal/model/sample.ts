import { createInitialArchive } from './archive';
import { buildFixtures } from './fixtures';
import type { FixtureBag } from './fixtures';
import type { RehearsalArchive, Slot } from './types';

export function officialSlots(archive: RehearsalArchive): Slot[] {
  return archive.slots.filter(slot => slot.kind === 'official' && !slot.id.startsWith('slot-legacy'));
}

/** Four slots drive the sample set: two rehearsal, one official, one earlier official. */
export function fixtureSlots(archive: RehearsalArchive): { rehearsal: Slot; rehearsalB: Slot; official: Slot; earlier: Slot; legacy: Slot } | undefined {
  const modern = archive.slots.filter(slot => !slot.id.startsWith('slot-legacy'));
  const rehearsals = modern.filter(slot => slot.kind === 'rehearsal').sort((a, b) => a.opensAt - b.opensAt);
  const officials = modern.filter(slot => slot.kind === 'official').sort((a, b) => a.opensAt - b.opensAt);
  const legacy = archive.slots.find(slot => slot.id.startsWith('slot-legacy'));
  if (rehearsals.length < 2 || officials.length < 2 || !legacy) return undefined;
  return { rehearsal: rehearsals[0], rehearsalB: rehearsals[1], official: officials[0], earlier: officials[1], legacy };
}

export function samplesFor(archive: RehearsalArchive): FixtureBag | undefined {
  const slots = fixtureSlots(archive);
  if (!slots) return undefined;
  return buildFixtures(slots.official, slots.rehearsal, slots.earlier, slots.legacy);
}

export const DEFAULT_ARCHIVE = () => createInitialArchive();
