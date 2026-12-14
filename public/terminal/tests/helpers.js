import { VirtualFS, HOME } from '../src/fs.js';
import { History } from '../src/history.js';
import { Shell } from '../src/shell.js';
import { allCommands } from '../src/registry.js';
import { initialTree } from '../src/tree.js';

export function makeShell() {
  const lines = [];
  const fs = new VirtualFS(initialTree());
  fs.cwd = [...HOME];
  let theme = 'babushka';
  const io = {
    print: (text, cls) => lines.push({ text, cls }),
    clear: () => { lines.length = 0; },
    save() {}, resetFs() { sh.fs = new VirtualFS(initialTree()); sh.fs.cwd = [...HOME]; },
    setTheme: (t) => (['babushka', 'retro', 'cyber'].includes(t) ? ((theme = t), true) : false),
    get theme() { return theme; }, sleep: async () => {}
  };
  const sh = new Shell({ fs, history: new History(), commands: allCommands, io });
  const run = async (line) => { lines.length = 0; await sh.execute(line); return lines; };
  const text = async (line) => (await run(line)).map((l) => l.text).join('\n');
  return { sh, run, text };
}

