import { encodeWord, wordOf, GLYPH_CELLS } from '../lib/codebook';

export function tableCells(code: number, token: number, source = 1, ordinal = 2) {
  return encodeWord(wordOf(code, token, source, ordinal)).slice(0, GLYPH_CELLS);
}
