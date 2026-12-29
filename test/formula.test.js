import { describe, it, expect } from 'vitest';
import { evalFormula, formatWithPattern, tokenizeFormula } from '../src/owl-view.js';

// sheet builds an evaluator values map from a row-major array; numbers carry
// their formatted text the same way recalcSheet entries do.
function sheet(rows) {
  const m = new Map();
  rows.forEach((row, i) => row.forEach((v, j) => {
    const key = `${i + 1},${j + 1}`; // evaluator keys are "row,col"
    if (v === null || v === undefined || v === '') m.set(key, { blank: true, num: null, text: '' });
    else if (typeof v === 'number') m.set(key, { num: v, text: String(v) });
    else m.set(key, { num: null, text: v });
  }));
  return m;
}

const evalN = (f, s) => evalFormula(f, sheet(s)).value?.n;
const evalS = (f, s) => evalFormula(f, sheet(s)).value?.s;
const evalB = (f, s) => evalFormula(f, sheet(s)).value?.b;
const evalErr = (f, s) => evalFormula(f, sheet(s)).error;

describe('arithmetic and precedence', () => {
  it('respects operator precedence', () => {
    expect(evalN('1+2*3', [])).toBe(7);
    expect(evalN('(1+2)*3', [])).toBe(9);
    expect(evalN('2^3', [])).toBe(8);
    expect(evalN('-5+2', [])).toBe(-3);
  });
  it('percent postfix and comparison operators', () => {
    expect(evalN('50%*200', [])).toBe(100);
    expect(evalB('1<2', [])).toBe(true);
    expect(evalB('"a"&"b"="ab"', [])).toBe(true);
  });
  it('string concat', () => {
    expect(evalS('"Q"&1&"-FY"', [])).toBe('Q1-FY');
  });
  it('parse errors carry error=null', () => {
    expect(evalErr('1+', [])).toBeNull();
    expect(evalErr('SUM(', [])).toBeNull();
  });
  it('division by zero yields #DIV/0!', () => {
    expect(evalErr('1/0', [])).toBe('#DIV/0!');
  });
});

describe('references and aggregates', () => {
  const data = [
    [10, 'x', 1],
    [20, null, 2],
    ['30', 5, null], // numeric-looking text: aggregates ignore strings
  ];

  it('single cell reference', () => {
    expect(evalN('A1', data)).toBe(10);
    expect(evalS('B1', data)).toBe('x');
    expect(evalN('C3', data)).toBe(0); // a blank reference acts as 0
  });

  it('SUM/AVERAGE/MIN/MAX skip strings and blanks', () => {
    expect(evalN('SUM(A1:C3)', data)).toBe(38); // 10+20+1+2+5; "30" text ignored
    expect(evalN('AVERAGE(A1:A3)', data)).toBe(15);
    expect(evalN('MIN(A1:A3)', data)).toBe(10);
    expect(evalN('MAX(A1:A3)', data)).toBe(20);
  });

  it('COUNT counts numbers, COUNTA non-empties, COUNTBLANK blanks', () => {
    expect(evalN('COUNT(A1:C3)', data)).toBe(5);
    expect(evalN('COUNTA(A1:C3)', data)).toBe(7);
    expect(evalN('COUNTBLANK(A1:C3)', data)).toBe(2);
  });

  it('PRODUCT multiplies numeric cells', () => {
    expect(evalN('PRODUCT(A1:A2)', data)).toBe(200);
  });
});

describe('logic functions', () => {
  it('IF branches, with optional else', () => {
    const s = [[5]];
    expect(evalS('IF(A1>1,"big","small")', s)).toBe('big');
    expect(evalS('IF(A1>10,"big","small")', s)).toBe('small');
    expect(evalB('IF(A1>10,TRUE)', s)).toBe(false);
  });
  it('AND/OR/NOT', () => {
    expect(evalB('AND(TRUE,1)', [])).toBe(true);
    expect(evalB('AND(TRUE,0)', [])).toBe(false);
    expect(evalB('OR(FALSE,1)', [])).toBe(true);
    expect(evalB('NOT(0)', [])).toBe(true);
  });
  it('ISBLANK sees empties', () => {
    expect(evalB('ISBLANK(A1)', [[null]])).toBe(true);
    expect(evalB('ISBLANK(A1)', [[3]])).toBe(false);
  });
});

describe('numeric functions', () => {
  it('ABS/INT/SQRT/MOD/POWER', () => {
    expect(evalN('ABS(-4.2)', [])).toBe(4.2);
    expect(evalN('INT(-1.5)', [])).toBe(-2);
    expect(evalN('SQRT(16)', [])).toBe(4);
    expect(evalErr('SQRT(-1)', [])).toBe('#NUM!');
    expect(evalN('MOD(7,3)', [])).toBe(1);
    expect(evalN('POWER(2,10)', [])).toBe(1024);
  });
  it('ROUND family halves away from zero and honours digits', () => {
    expect(evalN('ROUND(2.5)', [])).toBe(3);
    expect(evalN('ROUND(-2.5)', [])).toBe(-3);
    expect(evalN('ROUND(1.234,2)', [])).toBe(1.23);
    expect(evalN('ROUNDUP(1.21,1)', [])).toBe(1.3);
    expect(evalN('ROUNDDOWN(1.29,1)', [])).toBe(1.2);
  });
});

describe('conditional aggregates', () => {
  const sales = [
    ['apple', 10, 'north'],
    ['banana', 25, 'south'],
    ['apple', 40, 'north'],
    ['cherry', null, 'north'],
  ];

  it('COUNTIF with numeric operator criteria', () => {
    expect(evalN('COUNTIF(B1:B4,">15")', sales)).toBe(2);
    expect(evalN('COUNTIF(B1:B4,">=10")', sales)).toBe(3);
    expect(evalN('COUNTIF(B1:B4,"<>apple")', sales)).toBe(3);
  });

  it('COUNTIF with text criteria matches case-insensitively', () => {
    expect(evalN('COUNTIF(A1:A4,"APPLE")', sales)).toBe(2);
    expect(evalN('COUNTIF(C1:C4,"north")', sales)).toBe(3);
  });

  it('SUMIF sums the matched cells when no sum range given', () => {
    expect(evalN('SUMIF(A1:A4,"apple",B1:B4)', sales)).toBe(50);
    expect(evalN('SUMIF(B1:B4,">15")', sales)).toBe(65);
  });

  it('SUMIF pairs positions with an offset sum range', () => {
    expect(evalN('SUMIF(A1:A4,"apple",B1:B4)', sales)).toBe(50);
    expect(evalN('SUMIF(C1:C4,"north",B1:B4)', sales)).toBe(50); // null cherry cell adds nothing
  });

  it('AVERAGEIF divides by matched count, #DIV/0! when none match', () => {
    expect(evalN('AVERAGEIF(C1:C4,"north",B1:B4)', sales)).toBeCloseTo(50 / 3);
    expect(evalErr('AVERAGEIF(A1:A4,"zzz",B1:B4)', sales)).toBe('#DIV/0!');
  });

  it('blank cells never match', () => {
    expect(evalN('COUNTIF(B1:B4,"<>")', sales)).toBe(3);
  });
});

describe('unsupported functions fall back', () => {
  it('unknown name yields #NAME? (caller keeps formula text)', () => {
    expect(evalErr('NOSUCHFN(1)', [])).toBe('#NAME?');
  });
});

describe('tokenizeFormula', () => {
  it('tokenizes numbers, refs, ranges and operators', () => {
    const tokens = tokenizeFormula('SUM(A1:B2)+3');
    expect(Array.isArray(tokens)).toBe(true);
    expect(tokens.length).toBeGreaterThan(0);
  });
  it('tokenizes partial input; the parser rejects it', () => {
    expect(Array.isArray(tokenizeFormula('SUM('))).toBe(true);
    expect(evalFormula('SUM(', new Map()).error).toBeNull();
  });
});

describe('formatWithPattern', () => {
  it('general/empty falls back to trimmed number', () => {
    expect(formatWithPattern(1.5, 'General')).toBe('1.5');
    expect(formatWithPattern(1, '')).toBe('1');
  });
  it('decimals', () => {
    expect(formatWithPattern(1.5, '0.00')).toBe('1.50');
    expect(formatWithPattern(1.234, '0.0')).toBe('1.2');
  });
  it('thousands grouping', () => {
    expect(formatWithPattern(1234567.89, '#,##0.00')).toBe('1,234,567.89');
    expect(formatWithPattern(1234, '#,##0')).toBe('1,234');
  });
  it('percent multiplies by 100', () => {
    expect(formatWithPattern(0.081, '0.0%')).toBe('8.1%');
    expect(formatWithPattern(1, '0%')).toBe('100%');
  });
  it('currency prefix and negatives keep sign', () => {
    expect(formatWithPattern(1234.5, '¥#,##0.00')).toBe('¥1,234.50');
    expect(formatWithPattern(-1234.5, '¥#,##0.00')).toBe('-¥1,234.50');
  });
  it('date patterns fall back to plain number', () => {
    expect(formatWithPattern(45658, 'yyyy-mm-dd')).toBe('45658');
  });
});
