// Связь с браузером. ВАЖНО: всё, что печатается, идёт через textContent — никогда через innerHTML.
import { VirtualFS, HOME } from './fs.js';
import { History } from './history.js';
import { Shell } from './shell.js';
import { allCommands } from './registry.js';
import { initialTree } from './tree.js';
import { bootLines } from './boot.js';

const FS_KEY = 'thterm.fs';
const THEME_KEY = 'thterm.theme';
const FS_VERSION = 'thterm.v1';    // меняется, если стартовые файлы стали другими
export const THEMES = ['horizon', 'retro', 'cyber'];

// localStorage может быть недоступен (приватный режим, запрет cookies) — терминал всё равно работает.
const storage = (() => {
  try {
    const t = '__t';
    window.localStorage.setItem(t, t);
    window.localStorage.removeItem(t);
    return window.localStorage;
  } catch (e) { return null; }
})();
const load = (k) => { try { return storage ? storage.getItem(k) : null; } catch (e) { return null; } };
const store = (k, v) => { try { if (storage) storage.setItem(k, v); } catch (e) { /* место кончилось — не страшно */ } };

function freshFs() {
  const fs = new VirtualFS(initialTree(window.TH));
  fs.cwd = [...HOME];
  return fs;
}
function loadFs() {
  if (load(FS_VERSION + '.ok') !== '1') return freshFs();
  try { return VirtualFS.fromJSON(JSON.parse(load(FS_KEY))) || freshFs(); } catch (e) { return freshFs(); }
}

const screen = document.getElementById('screen');
const form = document.getElementById('line');
const input = document.getElementById('cmd');
const promptEl = document.getElementById('prompt');

let fs = loadFs();
const history = new History(storage);
let busy = false;

function line(cls) {
  const div = document.createElement('div');
  div.className = 'out' + (cls ? ' ' + cls : '');
  return div;
}
function print(text, cls) {
  const div = line(cls);
  div.textContent = text;              // ← текст, а не HTML: <script> так и останется текстом
  screen.appendChild(div);
  scroll();
  return { set(t) { div.textContent = t; } };   // для анимаций (полоска прогресса в hack)
}
function scroll() { window.scrollTo(0, document.body.scrollHeight); }
function promptText() { return 'traveller@horizon:' + fs.displayCwd + '$'; }
function updatePrompt() { promptEl.textContent = promptText(); }

function setTheme(name) {
  if (!THEMES.includes(name)) return false;
  document.documentElement.dataset.skin = name;
  store(THEME_KEY, name);
  return true;
}

const io = {
  print,
  clear() { screen.textContent = ''; },
  save() { store(FS_KEY, JSON.stringify(shell.fs)); store(FS_VERSION + '.ok', '1'); },
  resetFs() { fs = freshFs(); shell.fs = fs; io.save(); },
  setTheme,
  get theme() { return document.documentElement.dataset.skin; },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  siteUrl: location.origin
};

const shell = new Shell({ fs, history, commands: allCommands, io });

async function run(cmdLine) {
  const echo = line('echo');
  const p = document.createElement('span');
  p.className = 'prompt';
  p.textContent = promptText() + ' ';
  const c = document.createElement('span');
  c.textContent = cmdLine;
  echo.append(p, c);
  screen.appendChild(echo);

  busy = true;
  form.classList.add('busy');
  try { await shell.execute(cmdLine); } finally {
    busy = false;
    form.classList.remove('busy');
    fs = shell.fs;
    updatePrompt();
    scroll();
    input.focus();
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (busy) return;
  const value = input.value;
  input.value = '';
  run(value);
});

function complete() {
  const value = input.value;
  const words = value.split(/\s+/);
  const last = words[words.length - 1];
  let options;
  if (words.length === 1) options = Object.keys(allCommands).filter((n) => !allCommands[n].hidden && n.startsWith(last)).map((n) => n + ' ');
  else options = fs.complete(last.replace(/^["']/, ''));
  if (!options.length) return;
  if (options.length === 1) {
    input.value = value.slice(0, value.length - last.length) + options[0];
    return;
  }
  // общий префикс, иначе показать варианты
  let prefix = options[0];
  for (const o of options) while (!o.startsWith(prefix)) prefix = prefix.slice(0, -1);
  if (prefix.length > last.length) input.value = value.slice(0, value.length - last.length) + prefix;
  else { print(promptText() + ' ' + value, 'echo'); print(options.join('  '), 'ls'); }
}

input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp') { e.preventDefault(); input.value = history.up(input.value); moveEnd(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); input.value = history.down(input.value); moveEnd(); }
  else if (e.key === 'Tab') { e.preventDefault(); complete(); }
  else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); io.clear(); }
  else if (e.key === 'c' && e.ctrlKey && input.selectionStart === input.selectionEnd && window.getSelection().toString() === '') {
    e.preventDefault(); print(promptText() + ' ' + input.value + '^C', 'echo'); input.value = ''; history.cursor = history.items.length;
  }
});
function moveEnd() { requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length)); }

document.addEventListener('click', () => { if (window.getSelection().toString() === '') input.focus(); });

async function boot() {
  if (!setTheme(load(THEME_KEY))) setTheme('horizon');
  updatePrompt();
  const fast = new URLSearchParams(location.search).has('fast') || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  form.classList.add('busy');
  busy = true;
  for (const [text, cls, delay] of bootLines()) {
    if (!fast) await io.sleep(delay);
    print(text, cls);
  }
  busy = false;
  form.classList.remove('busy');
  input.focus();
}

boot();
