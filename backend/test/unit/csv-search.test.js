import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../../src/lib/csv.js';
import { cleanSearch, searchFilter } from '../../src/lib/search.js';

describe('CSV escaping & spreadsheet formula neutralization (N5)', () => {
  it('escapes embedded double quotes, commas, and newlines per RFC 4180', () => {
    expect(csvCell('Sharma, "Priya"')).toBe('"Sharma, ""Priya"""');
    expect(csvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
  });

  it('prefixes dangerous spreadsheet formula starters with a single quote', () => {
    expect(csvCell('=CMD()')).toBe("'=CMD()");
    expect(csvCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(csvCell('-1+2')).toBe("'-1+2");
    expect(csvCell('@IMPORT')).toBe("'@IMPORT");
  });

  it('builds UTF-8 BOM CSV output with CRLF rows', () => {
    const out = toCsv(['Sr', 'Name'], [[1, '=Evil,"Quote"']]);
    expect(out).toBe('\uFEFFSr,Name\r\n1,"\'=Evil,""Quote"""\r\n');
  });
});

describe('PostgREST search filter sanitization (N4)', () => {
  it('strips PostgREST operator characters (, ( ) % _ \\ ") from user search text', () => {
    const injected = 'priya%,roll_no.eq.ADMIN01),other.ilike.%x';
    const cleaned = cleanSearch(injected);
    expect(cleaned).not.toContain(',');
    expect(cleaned).not.toContain('(');
    expect(cleaned).not.toContain(')');
    expect(cleaned).not.toContain('%');
  });

  it('returns null when cleaned search is empty', () => {
    expect(searchFilter('   ,()%   ', ['name', 'roll_no'])).toBeNull();
  });

  it('formats a clean multi-column ilike filter', () => {
    expect(searchFilter('Priya', ['name', 'roll_no'])).toBe('name.ilike.%Priya%,roll_no.ilike.%Priya%');
  });
});
