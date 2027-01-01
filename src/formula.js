// Spreadsheet formula engine (cell refs, arithmetic, criteria and the common
// aggregate/logical functions; see evalFormula). Used by sheet recalculation
// in ir-render and exported for business layers.

// ---------------------------------------------------------------------------
// Spreadsheet formula evaluation. Scope: the arithmetic/logic core a preview
// needs — cell refs and ranges within the same sheet, arithmetic, comparison,
// concatenation, percent, and the common aggregate/logical functions. Anything
// outside the subset (cross-sheet refs, unknown names, macro calls) raises and
// the cell falls back to showing the formula text.
// ---------------------------------------------------------------------------

const FORMULA_ERROR = { err: true };

function isErr(v) { return v && typeof v === 'object' && v.err; }
const num = (n) => ({ n });
const str = (s) => ({ s });
const bool = (b) => ({ b });
const errV = (code) => ({ err: true, code });

function toNumber(v) {
  if (isErr(v)) return v;
  if (v.n !== undefined) return num(v.n);
  if (v.b !== undefined) return num(v.b ? 1 : 0);
  if (v.s !== undefined) {
    const t = v.s.trim();
    if (t === '') return num(0);
    const parsed = parseNumericText(t);
    return parsed === null ? errV('#VALUE!') : num(parsed);
  }
  return num(0);
}

function toText(v) {
  if (isErr(v)) return v;
  if (v.n !== undefined) return str(trimNumber(v.n));
  if (v.b !== undefined) return str(v.b ? 'TRUE' : 'FALSE');
  if (v.s !== undefined) return v;
  return str('');
}

function toBool(v) {
  if (isErr(v)) return v;
  if (v.b !== undefined) return v;
  if (v.n !== undefined) return bool(v.n !== 0);
  if (v.s !== undefined) {
    const t = v.s.trim().toUpperCase();
    if (t === 'TRUE') return bool(true);
    if (t === 'FALSE') return bool(false);
    const parsed = parseNumericText(t);
    if (parsed !== null) return bool(parsed !== 0);
    return errV('#VALUE!');
  }
  return bool(false);
}

// parseNumericText parses a displayed cell value into a number: tolerant of
// group separators, currency symbols, a percent suffix (value scaled like
// Excel stores it) and simple fractions ("1/2").
function parseNumericText(t) {
  let s = String(t).trim();
  if (s === '') return null;
  let percent = false;
  if (s.endsWith('%')) { percent = true; s = s.slice(0, -1).trim(); }
  s = s.replace(/[,\s _]/g, '').replace(/^[¥$€£]/, '').replace(/[¥$€£]$/, '');
  if (/^-?\(.*\)$/.test(s)) { s = '-' + s.slice(1, -1); } // accounting negatives
  if (/^-?\d+\/\d+$/.test(s)) {
    const [a, b] = s.split('/').map(Number);
    return b === 0 ? null : (percent ? null : a / b);
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return percent ? n / 100 : n;
}

function trimNumber(n) {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const rounded = Number(n.toPrecision(12));
  return String(rounded);
}

// columnLabel renders a 1-based worksheet column as its letters (1→A, 27→AA).
function columnLabel(c) {
  let s = '';
  while (c > 0) {
    const rem = (c - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
}

// tokenizeFormula splits a formula body into tokens; returns null when the
// text contains characters the evaluator does not claim.
function tokenizeFormula(src) {
  const tokens = [];
  let i = 0;
  const push = (t, v) => tokens.push({ t, v });
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"') {
      let out = '';
      i++;
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') { out += '"'; i += 2; continue; }
          break;
        }
        out += src[i++];
      }
      if (src[i] !== '"') return null;
      i++;
      push('str', out);
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?/.exec(src.slice(i));
      if (!m) return null;
      push('num', Number(m[0]));
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_$\\]/.test(ch)) {
      const rest = src.slice(i);
      const ref = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,7})(?![A-Za-z0-9_])/.exec(rest);
      if (ref) {
        const col = refLettersToNumber(ref[1]);
        const row = Number(ref[2]);
        if (!col || row < 1) return null;
        i += ref[0].length;
        // range?
        const range = /^:\$?([A-Za-z]{1,3})\$?([0-9]{1,7})(?![A-Za-z0-9_])/.exec(rest.slice(ref[0].length));
        if (range) {
          const col2 = refLettersToNumber(range[1]);
          const row2 = Number(range[2]);
          if (!col2 || row2 < 1) return null;
          i += range[0].length; // ref[0] already consumed above
          push('range', { r1: Math.min(row, row2), c1: Math.min(col, col2), r2: Math.max(row, row2), c2: Math.max(col, col2) });
        } else {
          push('ref', { r: row, c: col });
        }
        continue;
      }
      const name = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest);
      if (!name) return null;
      i += name[0].length;
      push('name', name[0].toUpperCase());
      continue;
    }
    switch (ch) {
      case '(': push('lp'); break;
      case ')': push('rp'); break;
      case ',': push('comma'); break;
      case '+': push('op', 'plus'); break;
      case '-': push('op', 'minus'); break;
      case '*': push('op', 'mul'); break;
      case '/': push('op', 'div'); break;
      case '^': push('op', 'pow'); break;
      case '&': push('op', 'cat'); break;
      case '%': push('op', 'pct'); break;
      case '=': push('op', 'eq'); break;
      case '<': {
        if (src[i + 1] === '=') { push('op', 'le'); i++; } else if (src[i + 1] === '>') { push('op', 'ne'); i++; } else { push('op', 'lt'); }
        break;
      }
      case '>': {
        if (src[i + 1] === '=') { push('op', 'ge'); i++; } else { push('op', 'gt'); }
        break;
      }
      default:
        return null; // unsupported character
    }
    i++;
  }
  return tokens;
}

function refLettersToNumber(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const v = ch.charCodeAt(0) - 64;
    if (v < 1 || v > 26) return 0;
    n = n * 26 + v;
  }
  return n;
}

// parseFormula builds a tiny AST: nodes are arrays ['num', v] | ['str', v] |
// ['bool', b] | ['ref', r, c] | ['range', box] | ['fn', name, args] |
// ['un', op, a] | ['bin', op, a, b] | ['pct', a].
function parseFormula(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = () => tokens[pos++];

  function parseExpr() { return parseCompare(); }

  function parseCompare() {
    let a = parseConcat();
    while (peek() && peek().t === 'op' && ['eq', 'ne', 'lt', 'gt', 'le', 'ge'].includes(peek().v)) {
      const op = eat().v;
      const b = parseConcat();
      a = ['bin', op, a, b];
    }
    return a;
  }

  function parseConcat() {
    let a = parseAdd();
    while (peek() && peek().t === 'op' && peek().v === 'cat') {
      eat();
      a = ['bin', 'cat', a, parseAdd()];
    }
    return a;
  }

  function parseAdd() {
    let a = parseMul();
    while (peek() && peek().t === 'op' && (peek().v === 'plus' || peek().v === 'minus')) {
      const op = eat().v;
      a = ['bin', op, a, parseMul()];
    }
    return a;
  }

  function parseMul() {
    let a = parsePow();
    while (peek() && peek().t === 'op' && (peek().v === 'mul' || peek().v === 'div')) {
      const op = eat().v;
      a = ['bin', op, a, parsePow()];
    }
    return a;
  }

  function parsePow() {
    let a = parseUnary();
    while (peek() && peek().t === 'op' && peek().v === 'pow') {
      eat();
      a = ['bin', 'pow', a, parseUnary()];
    }
    return a;
  }

  function parseUnary() {
    if (peek() && peek().t === 'op' && (peek().v === 'plus' || peek().v === 'minus')) {
      const op = eat().v;
      return ['un', op, parseUnary()];
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let a = parsePrimary();
    while (peek() && peek().t === 'op' && peek().v === 'pct') {
      eat();
      a = ['pct', a];
    }
    return a;
  }

  function parsePrimary() {
    const tk = peek();
    if (!tk) throw new Error('unexpected end');
    if (tk.t === 'num') { eat(); return ['num', tk.v]; }
    if (tk.t === 'str') { eat(); return ['str', tk.v]; }
    if (tk.t === 'ref') { eat(); return ['ref', tk.v.r, tk.v.c]; }
    if (tk.t === 'range') { eat(); return ['range', tk.v]; }
    if (tk.t === 'lp') {
      eat();
      const e = parseExpr();
      if (!peek() || peek().t !== 'rp') throw new Error('missing )');
      eat();
      return e;
    }
    if (tk.t === 'name') {
      eat();
      if (peek() && peek().t === 'lp') {
        eat();
        const args = [];
        if (peek() && peek().t !== 'rp') {
          args.push(parseExpr());
          while (peek() && peek().t === 'comma') {
            eat();
            args.push(parseExpr());
          }
        }
        if (!peek() || peek().t !== 'rp') throw new Error('missing )');
        eat();
        return ['fn', tk.v, args];
      }
      if (tk.v === 'TRUE') return ['bool', true];
      if (tk.v === 'FALSE') return ['bool', false];
      throw new Error('unknown name ' + tk.v);
    }
    throw new Error('unexpected token');
  }

  const ast = parseExpr();
  if (pos !== tokens.length) throw new Error('trailing tokens');
  return ast;
}

const AGGREGATE_FUNCS = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK', 'PRODUCT']);

function evaluateNode(node, values, visiting) {
  const [tag] = node;
  switch (tag) {
    case 'num': return num(node[1]);
    case 'str': return str(node[1]);
    case 'bool': return bool(node[1]);
    case 'ref': {
      const entry = values.get(`${node[1]},${node[2]}`);
      if (!entry) return num(0); // blank cell in arithmetic acts as 0
      if (entry.num !== null) return num(entry.num);
      if (entry.text === '') return num(0);
      return str(entry.text);
    }
    case 'range': return errV('#VALUE!'); // bare range outside a function
    case 'un': {
      const v = toNumber(evaluateNode(node[2], values, visiting));
      if (isErr(v)) return v;
      return num(node[1] === 'minus' ? -v.n : v.n);
    }
    case 'pct': {
      const v = toNumber(evaluateNode(node[1], values, visiting));
      if (isErr(v)) return v;
      return num(v.n / 100);
    }
    case 'bin': return evaluateBinary(node, values, visiting);
    case 'fn': return evaluateFunction(node, values, visiting);
    default: return errV('#VALUE!');
  }
}

function evaluateBinary(node, values, visiting) {
  const op = node[1];
  let a = evaluateNode(node[2], values, visiting);
  let b = evaluateNode(node[3], values, visiting);
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  if (op === 'cat') {
    a = toText(a); b = toText(b);
    if (isErr(a) || isErr(b)) return errV('#VALUE!');
    return str(a.s + b.s);
  }
  if (['eq', 'ne', 'lt', 'gt', 'le', 'ge'].includes(op)) {
    let cmp;
    if (a.n !== undefined || b.n !== undefined) {
      const na = a.n !== undefined ? a.n : (a.b !== undefined ? (a.b ? 1 : 0) : Number(toNumber(a).n ?? NaN));
      const nb = b.n !== undefined ? b.n : (b.b !== undefined ? (b.b ? 1 : 0) : Number(toNumber(b).n ?? NaN));
      if (!Number.isFinite(na) || !Number.isFinite(nb)) return errV('#VALUE!');
      cmp = na - nb;
    } else if (a.b !== undefined && b.b !== undefined) {
      cmp = (a.b ? 1 : 0) - (b.b ? 1 : 0);
    } else {
      const sa = toText(a).s, sb = toText(b).s;
      cmp = sa < sb ? -1 : sa > sb ? 1 : 0;
    }
    switch (op) {
      case 'eq': return bool(cmp === 0);
      case 'ne': return bool(cmp !== 0);
      case 'lt': return bool(cmp < 0);
      case 'gt': return bool(cmp > 0);
      case 'le': return bool(cmp <= 0);
      default: return bool(cmp >= 0);
    }
  }
  a = toNumber(a); b = toNumber(b);
  if (isErr(a)) return a;
  if (isErr(b)) return b;
  switch (op) {
    case 'plus': return num(a.n + b.n);
    case 'minus': return num(a.n - b.n);
    case 'mul': return num(a.n * b.n);
    case 'div':
      if (b.n === 0) return errV('#DIV/0!');
      return num(a.n / b.n);
    case 'pow': return num(Math.pow(a.n, b.n));
    default: return errV('#VALUE!');
  }
}

function flattenArgs(args, values, visiting) {
  const out = [];
  for (const arg of args) {
    if (arg[0] === 'range') {
      const box = arg[1];
      for (let r = box.r1; r <= box.r2; r++) {
        for (let c = box.c1; c <= box.c2; c++) {
          out.push(entryToValue(values.get(`${r},${c}`)));
        }
      }
    } else {
      out.push(evaluateNode(arg, values, visiting));
    }
  }
  return out;
}

// entryToValue converts a rendered-cell entry into an evaluator value;
// null stands for a blank cell (aggregates skip it, arithmetic reads 0).
function entryToValue(entry) {
  if (!entry || entry.blank) return null;
  if (entry.num !== null && entry.num !== undefined) return num(entry.num);
  return str(entry.text);
}

// parseCriteria compiles an Excel criteria value into a matcher: an optional
// comparison operator prefix (">=5", "<>x") followed by a number or text;
// bare values match by equality (numbers numerically, text case-
// insensitively). Blank cells never match.
function parseCriteria(v) {
  let op = 'eq';
  let target;
  if (v !== null && typeof v === 'object' && v.n !== undefined) target = v.n;
  else if (v !== null && typeof v === 'object' && v.b !== undefined) target = v.b;
  else {
    const s = v === null ? '' : (typeof v === 'object' ? String(v.s ?? '') : String(v));
    const m = /^(>=|<=|<>|=|>|<)([\s\S]*)$/.exec(s);
    if (m) {
      op = { '>=': 'ge', '<=': 'le', '<>': 'ne', '=': 'eq', '>': 'gt', '<': 'lt' }[m[1]];
      const rest = m[2].trim();
      const parsed = parseNumericText(rest);
      target = parsed !== null ? parsed : rest;
    } else {
      const parsed = parseNumericText(s);
      target = s !== '' && parsed !== null ? parsed : s;
    }
  }
  return (item) => matchCriteria(item, op, target);
}

// matchCriteria applies one compiled criterion to an evaluator value. Ordered
// comparisons against a numeric target only accept numeric cells (Excel
// semantics); equality falls back to case-insensitive text comparison.
function matchCriteria(item, op, target) {
  if (item === null) return false;
  const numeric = typeof target === 'number';
  if (numeric && item.n === undefined && op !== 'eq' && op !== 'ne') return false;
  const asCmp = () => {
    if (numeric && item.n !== undefined) return item.n - target;
    const is = item.s !== undefined ? item.s
      : item.n !== undefined ? trimNumber(item.n)
      : item.b !== undefined ? (item.b ? 'TRUE' : 'FALSE') : '';
    const ts = typeof target === 'boolean' ? (target ? 'TRUE' : 'FALSE') : String(target);
    const a = is.toLowerCase(), b = ts.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  };
  switch (op) {
    case 'eq': return asCmp() === 0;
    case 'ne': return asCmp() !== 0;
    case 'gt': return asCmp() > 0;
    case 'lt': return asCmp() < 0;
    case 'ge': return asCmp() >= 0;
    default: return asCmp() <= 0;
  }
}

function evaluateFunction(node, values, visiting) {
  const name = node[1];
  if (AGGREGATE_FUNCS.has(name)) {
    const items = flattenArgs(node[2], values, visiting);
    const nums = [];
    let blanks = 0;
    for (const it of items) {
      if (it === null) { blanks++; continue; }
      if (isErr(it)) return it;
      if (it.n !== undefined) nums.push(it.n);
      else if (it.b !== undefined && name !== 'COUNT') nums.push(it.b ? 1 : 0);
      // strings are ignored by aggregates (Excel semantics)
    }
    switch (name) {
      case 'SUM': return num(nums.reduce((s, v) => s + v, 0));
      case 'PRODUCT': return num(nums.reduce((s, v) => s * v, 1));
      case 'AVERAGE': return nums.length ? num(nums.reduce((s, v) => s + v, 0) / nums.length) : errV('#DIV/0!');
      case 'MIN': return nums.length ? num(Math.min(...nums)) : num(0);
      case 'MAX': return nums.length ? num(Math.max(...nums)) : num(0);
      case 'COUNT': return num(nums.length);
      case 'COUNTA': return num(items.filter((it) => it !== null && !(it.n === undefined && it.s !== undefined && it.s === '' && it.b === undefined)).length);
      case 'COUNTBLANK': return num(items.filter((it) => it === null || (it.s !== undefined && it.s === '' && it.n === undefined && it.b === undefined)).length);
      default: return errV('#NAME?');
    }
  }
  const arg = (i, coerce) => {
    const v = evaluateNode(node[2][i], values, visiting);
    return isErr(v) ? v : coerce(v);
  };
  switch (name) {
    case 'IF': {
      if (node[2].length < 2) return errV('#VALUE!');
      const cond = arg(0, toBool);
      if (isErr(cond)) return cond;
      if (cond.b) return evaluateNode(node[2][1], values, visiting);
      return node[2].length > 2 ? evaluateNode(node[2][2], values, visiting) : bool(false);
    }
    case 'AND': {
      let result = true;
      for (const raw of flattenArgs(node[2], values, visiting)) {
        if (raw === null) continue;
        const v = toBool(raw);
        if (isErr(v)) return v;
        result = result && v.b;
      }
      return bool(result);
    }
    case 'OR': {
      let result = false;
      for (const raw of flattenArgs(node[2], values, visiting)) {
        if (raw === null) continue;
        const v = toBool(raw);
        if (isErr(v)) return v;
        result = result || v.b;
      }
      return bool(result);
    }
    case 'NOT': {
      const v = arg(0, toBool);
      return isErr(v) ? v : bool(!v.b);
    }
    case 'TRUE': return bool(true);
    case 'FALSE': return bool(false);
    case 'ISBLANK': {
      const raw = node[2][0];
      if (raw[0] === 'ref') {
        const entry = values.get(`${raw[1]},${raw[2]}`);
        return bool(!entry || !!entry.blank);
      }
      if (raw[0] === 'range') return bool(false);
      return bool(false);
    }
    case 'ABS': { const v = arg(0, toNumber); return isErr(v) ? v : num(Math.abs(v.n)); }
    case 'SQRT': { const v = arg(0, toNumber); return isErr(v) ? v : (v.n < 0 ? errV('#NUM!') : num(Math.sqrt(v.n))); }
    case 'INT': { const v = arg(0, toNumber); return isErr(v) ? v : num(Math.floor(v.n)); }
    case 'MOD': {
      const a = arg(0, toNumber); if (isErr(a)) return a;
      const b = arg(1, toNumber); if (isErr(b)) return b;
      if (b.n === 0) return errV('#DIV/0!');
      return num(a.n - b.n * Math.floor(a.n / b.n));
    }
    case 'POWER': {
      const a = arg(0, toNumber); if (isErr(a)) return a;
      const b = arg(1, toNumber); if (isErr(b)) return b;
      return num(Math.pow(a.n, b.n));
    }
    case 'ROUND': {
      const v = arg(0, toNumber); if (isErr(v)) return v;
      const d = node[2].length > 1 ? arg(1, toNumber) : num(0);
      if (isErr(d)) return d;
      const f = Math.pow(10, d.n);
      return num(Math.sign(v.n) * Math.round(Math.abs(v.n) * f) / f);
    }
    case 'ROUNDUP': {
      const v = arg(0, toNumber); if (isErr(v)) return v;
      const d = node[2].length > 1 ? arg(1, toNumber) : num(0);
      if (isErr(d)) return d;
      const f = Math.pow(10, d.n);
      return num(Math.sign(v.n) * Math.ceil(Math.abs(v.n) * f) / f);
    }
    case 'ROUNDDOWN': {
      const v = arg(0, toNumber); if (isErr(v)) return v;
      const d = node[2].length > 1 ? arg(1, toNumber) : num(0);
      if (isErr(d)) return d;
      const f = Math.pow(10, d.n);
      return num(Math.sign(v.n) * Math.floor(Math.abs(v.n) * f) / f);
    }
    case 'COUNTIF': case 'SUMIF': case 'AVERAGEIF': {
      const critV = evaluateNode(node[2][1], values, visiting);
      if (isErr(critV)) return critV;
      const matcher = parseCriteria(critV);
      const rangeArg = node[2][0];
      if (rangeArg[0] !== 'range') return errV('#VALUE!');
      const sumArg = name === 'COUNTIF' ? rangeArg : (node[2].length > 2 ? node[2][2] : rangeArg);
      if (sumArg[0] !== 'range') return errV('#VALUE!');
      const box = rangeArg[1], sbox = sumArg[1];
      let sum = 0, count = 0;
      for (let r = box.r1; r <= box.r2; r++) {
        for (let c = box.c1; c <= box.c2; c++) {
          const item = entryToValue(values.get(`${r},${c}`));
          if (!matcher(item)) continue;
          count++;
          if (name !== 'COUNTIF') {
            // the sum range rides the same shape offset by its top-left corner
            const sr = Math.min(sbox.r1 + (r - box.r1), sbox.r2);
            const sc = Math.min(sbox.c1 + (c - box.c1), sbox.c2);
            const sv = entryToValue(values.get(`${sr},${sc}`));
            if (sv !== null && sv.n !== undefined && Number.isFinite(sv.n)) sum += sv.n;
          }
        }
      }
      if (name === 'COUNTIF') return num(count);
      if (name === 'AVERAGEIF') return count ? num(sum / count) : errV('#DIV/0!');
      return num(sum);
    }
    default:
      return errV('#NAME?'); // unsupported function → caller falls back
  }
}

// evalFormula parses and evaluates; returns { value } or { error } with the
// Excel error code (parse/unsupported failures carry no code and become null).
function evalFormula(formula, values) {
  let ast;
  try {
    const tokens = tokenizeFormula(formula);
    if (!tokens) return { error: null, reason: 'tokenize' };
    ast = parseFormula(tokens);
  } catch (e) {
    return { error: null, reason: String(e && e.message) };
  }
  const visiting = new Set();
  const value = evaluateNode(ast, values, visiting);
  if (isErr(value)) return { error: value.code || '#VALUE!' };
  return { value };
}

// formatWithPattern renders a computed number through the cell's Excel number
// format, best effort: percent / thousands grouping / decimals / literal
// prefixes and suffixes of the first format section. Unsupported patterns
// fall back to the plain number.
function formatWithPattern(n, fmt) {
  if (!Number.isFinite(n)) return String(n);
  if (!fmt || /^general$/i.test(fmt.trim())) return trimNumber(n);
  const section = fmt.split(';')[0];
  if (/[ymdhs]/i.test(section.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, ''))) {
    return trimNumber(n); // date/time patterns: not rendered here
  }
  const percent = /%/.test(section);
  let value = percent ? n * 100 : n;
  const decimalsMatch = /\.(0+)/.exec(section);
  const decimals = decimalsMatch ? decimalsMatch[1].length : 0;
  const grouped = /#,#/.test(section) || /,0/.test(section);
  const negative = value < 0;
  value = Math.abs(value);
  let out = value.toFixed(decimals);
  if (grouped) {
    const parts = out.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    out = parts.join('.');
  }
  // literal prefixes/suffixes: quoted chunks and standalone currency symbols
  const prefixMatch = /^("([^"]*)"|[\s¥$€£_\\*])*/.exec(section);
  let prefix = '';
  if (prefixMatch && prefixMatch[0]) {
    prefix = prefixMatch[0].replace(/"/g, '').replace(/[_\\*]/g, '').trim();
  }
  let suffix = '';
  const suffixMatch = /("([^"]*)"|[\s¥$€£])*$/.exec(section);
  if (suffixMatch && suffixMatch[0] && !/%$/.test(section.trim())) {
    const candidate = suffixMatch[0].replace(/"/g, '').trim();
    if (candidate && !/[0#]/.test(candidate)) suffix = candidate;
  }
  if (percent) suffix = '%' + suffix;
  return (negative ? '-' : '') + prefix + out + suffix;
}

export { evalFormula, formatWithPattern, tokenizeFormula, parseNumericText, columnLabel };
