import { describe, it, expect } from 'vitest';
import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('reads plain rows and trims', () => { expect(parseCsv('a, b ,c\n1,2,3')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]); });
  it('handles quoted commas and doubled quotes', () => { expect(parseCsv('"Ade, Ltd","say ""hi"""')).toEqual([['Ade, Ltd', 'say "hi"']]); });
  it('handles CRLF, BOM and blank lines', () => { expect(parseCsv('\uFEFFa,b\r\n\r\n1,2\r\n')).toEqual([['a', 'b'], ['1', '2']]); });
  it('keeps line breaks inside quotes', () => { expect(parseCsv('"a\nb",c')).toEqual([['a\nb', 'c']]); });
});
