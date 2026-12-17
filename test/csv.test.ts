import { describe, expect, it } from 'vitest';
import { csvEscape, toCsv } from '../src/domain/csv';

describe('csv', () => {
  it('escapes quotes, commas and newlines', () => {
    expect(csvEscape('Dinner, drinks')).toBe('"Dinner, drinks"');
    expect(csvEscape('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvEscape('a\nb')).toBe('"a\nb"');
    expect(csvEscape(null)).toBe('');
  });
  it('neutralizes formula injection but keeps negative numbers', () => {
    expect(csvEscape('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvEscape('+91 98765')).toBe("'+91 98765");
    expect(csvEscape('-12.50')).toBe('-12.50');
    expect(csvEscape(-5)).toBe('-5');
  });
  it('builds a table with CRLF line endings', () => {
    expect(toCsv([{ a: 'x', b: 1 }], [{ header: 'A', value: (r) => r.a }, { header: 'B', value: (r) => r.b }])).toBe('A,B\r\nx,1\r\n');
  });
});
