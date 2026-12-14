// Разбор строки команды. Никакого eval и никакого настоящего shell — только посимвольный проход.
// Возвращает { ok: true, argv: [...], redirect: { mode: '>' | '>>', path } | null }
// или { ok: false, error: 'текст ошибки' }.

export function parse(line) {
  const input = String(line ?? '');
  const words = [];          // { text, quoted } — quoted нужен, чтобы ">" в кавычках не стал редиректом
  let cur = '';
  let inWord = false;        // начато ли слово (важно для "" — пустого слова в кавычках)
  let quoted = false;
  let state = 'plain';       // plain | double | single

  const push = () => {
    if (inWord) words.push({ text: cur, quoted });
    cur = ''; inWord = false; quoted = false;
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (state === 'single') {
      if (ch === "'") state = 'plain';
      else cur += ch;
      continue;
    }
    if (state === 'double') {
      if (ch === '"') state = 'plain';
      else if (ch === '\\' && (input[i + 1] === '"' || input[i + 1] === '\\')) { cur += input[i + 1]; i++; }
      else cur += ch;
      continue;
    }
    // plain
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { push(); continue; }
    if (ch === '"') { state = 'double'; inWord = true; quoted = true; continue; }
    if (ch === "'") { state = 'single'; inWord = true; quoted = true; continue; }
    if (ch === '\\') {
      if (i + 1 < input.length) { cur += input[i + 1]; i++; inWord = true; quoted = true; }
      continue;
    }
    // > и >> — перенаправление, только если стоят отдельным словом: "echo hi > a.txt".
    // Внутри слова (<b>hi</b>, a>b) это обычный текст — так HTML печатается как есть.
    if (ch === '>' && !inWord) {
      const op = input[i + 1] === '>' ? '>>' : '>';
      const after = input[i + op.length];
      if (after === undefined || after === ' ' || after === '\t') {
        words.push({ text: op, op: true });
        i += op.length - 1;
        continue;
      }
    }
    cur += ch; inWord = true;
  }
  if (state !== 'plain') return { ok: false, error: 'незакрытая кавычка ' + (state === 'double' ? '"' : "'") };
  push();

  const argv = [];
  let redirect = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.op) {
      const target = words[i + 1];
      if (!target || target.op) return { ok: false, error: 'после ' + w.text + ' нужно имя файла' };
      if (redirect) return { ok: false, error: 'можно только одно перенаправление вывода' };
      redirect = { mode: w.text, path: target.text };
      i++;
      continue;
    }
    argv.push(w.text);
  }
  if (redirect && argv.length === 0) return { ok: false, error: 'нет команды перед ' + redirect.mode };
  return { ok: true, argv, redirect };
}

// Делит argv на флаги (-a, -p, -rf) и остальные аргументы. "--" заканчивает флаги.
export function splitFlags(args) {
  const flags = new Set();
  const rest = [];
  let done = false;
  for (const a of args) {
    if (!done && a === '--') { done = true; continue; }
    if (!done && /^-[A-Za-z]+$/.test(a)) { for (const c of a.slice(1)) flags.add(c); continue; }
    rest.push(a);
  }
  return { flags, rest };
}
