import type { MarkWord } from '../model/types';

export const VERSION_BITS = 5;
export const TOKEN_BITS = 3;
export const SOURCE_BITS = 2;
export const SLOT_BITS = 3;
export const DATA_CELLS = VERSION_BITS + TOKEN_BITS + SOURCE_BITS + SLOT_BITS; // 13
export const PARITY_CELLS = 4;
export const GLYPH_COLS = 5;
export const GLYPH_ROWS = 4;
export const GLYPH_CELLS = GLYPH_COLS * GLYPH_ROWS; // 20
export const SYNC_START = 17;
export const MAX_VERSION = (1 << VERSION_BITS) - 1;
export const MAX_TOKEN = (1 << TOKEN_BITS) - 1;
export const MAX_SLOT = (1 << SLOT_BITS) - 1;

export const CODE_OFFSET = 0;
export const TOKEN_OFFSET = VERSION_BITS;
export const SOURCE_OFFSET = VERSION_BITS + TOKEN_BITS;
export const SLOT_OFFSET = VERSION_BITS + TOKEN_BITS + SOURCE_BITS;

export function wordOf(code: number, token: number, source: number, slot: number): MarkWord {
  return { code: code & MAX_VERSION, token: token & MAX_TOKEN, source: source & 3, slot: slot & MAX_SLOT };
}

/** 20-cell glyph vector: 13 data cells, 4 parity cells, 3 fixed sync cells. */
export function encodeWord(word: MarkWord): number[] {
  const bits: number[] = [];
  for (let i = 0; i < VERSION_BITS; i++) bits.push((word.code >> i) & 1);
  for (let i = 0; i < TOKEN_BITS; i++) bits.push((word.token >> i) & 1);
  for (let i = 0; i < SOURCE_BITS; i++) bits.push((word.source >> i) & 1);
  for (let i = 0; i < SLOT_BITS; i++) bits.push((word.slot >> i) & 1);
  const xor = (from: number, to: number) => bits.slice(from, to).reduce((a, b) => a ^ b, 0);
  bits.push(xor(CODE_OFFSET, CODE_OFFSET + VERSION_BITS));
  bits.push(xor(TOKEN_OFFSET, TOKEN_OFFSET + TOKEN_BITS));
  bits.push(xor(SOURCE_OFFSET, SOURCE_OFFSET + SOURCE_BITS));
  bits.push(xor(SLOT_OFFSET, SLOT_OFFSET + SLOT_BITS));
  bits.push(1, 1, 1);
  return bits;
}

export type WordDecode = { word: MarkWord; repaired: number; parityOk: boolean; cellsOk: number };

/**
 * Decode sampled cells. `null` means erased (a foreground object covered that
 * cell). One erasure per parity group is repaired, so marks half-hidden by a
 * foreground edge still yield the source word.
 */
export function decodeWord(cells: (number | null)[]): WordDecode | undefined {
  if (cells.length !== GLYPH_CELLS) return undefined;
  for (let cell = SYNC_START; cell < SYNC_START + 3; cell++) {
    if (cells[cell] === null || (cells[cell] as number) <= 0) return undefined;
  }
  const work = cells.slice();
  const xor = (list: (number | null)[]) => list.reduce((a: number, b) => a ^ (b as number), 0);
  const groups: { bits: number[]; parity: number }[] = [
    { bits: [0, 1, 2, 3, 4], parity: 13 },
    { bits: [5, 6, 7], parity: 14 },
    { bits: [8, 9], parity: 15 },
    { bits: [10, 11, 12], parity: 16 },
  ];
  let repaired = 0;
  for (const group of groups) {
    const missing = group.bits.filter(cell => work[cell] === null);
    if (missing.length === 1 && work[group.parity] !== null) {
      const others = group.bits.filter(cell => cell !== missing[0]);
      work[missing[0]] = xor(others.map(cell => work[cell])) ^ (work[group.parity] as number);
      repaired++;
    }
  }
  if (work.slice(0, DATA_CELLS).some(value => value === null)) return undefined;
  const bits = work.map(value => ((value ?? 0) > 0 ? 1 : 0));
  let code = 0, token = 0, source = 0, slot = 0;
  for (let i = 0; i < VERSION_BITS; i++) code |= bits[CODE_OFFSET + i] << i;
  for (let i = 0; i < TOKEN_BITS; i++) token |= bits[TOKEN_OFFSET + i] << i;
  for (let i = 0; i < SOURCE_BITS; i++) source |= bits[SOURCE_OFFSET + i] << i;
  for (let i = 0; i < SLOT_BITS; i++) slot |= bits[SLOT_OFFSET + i] << i;
  const parityOk = xor(bits.slice(CODE_OFFSET, CODE_OFFSET + VERSION_BITS)) === bits[13]
    && xor(bits.slice(TOKEN_OFFSET, TOKEN_OFFSET + TOKEN_BITS)) === bits[14]
    && xor(bits.slice(SOURCE_OFFSET, SOURCE_OFFSET + SOURCE_BITS)) === bits[15]
    && xor(bits.slice(SLOT_OFFSET, SLOT_OFFSET + SLOT_BITS)) === bits[16];
  const cellsOk = work.filter(value => value !== null).length;
  if (code < 1 || code > MAX_VERSION) return undefined;
  return { word: { code, token, source, slot }, repaired, parityOk, cellsOk };
}

/** Cell centre in glyph-local units: both axes span [-0.5, 0.5]. */
export function cellLocal(cell: number): { cu: number; cv: number } {
  const col = cell % GLYPH_COLS;
  const row = Math.floor(cell / GLYPH_COLS);
  return { cu: -0.5 + (col + 0.5) / GLYPH_COLS, cv: -0.5 + (row + 0.5) / GLYPH_ROWS };
}

export function wordLabel(code: number, token: number, source: number) {
  const sourceName = source === 3 ? '旧版档案' : source === 1 ? '正式放映' : '排练';
  return '版本 V' + code + ' · 令牌 T' + token + ' · ' + sourceName;
}
