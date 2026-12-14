// Базовые команды (уровень 1). Каждая команда — функция. Никаких настоящих процессов.
// ctx: { fs, history, out(text, cls), err(text), io, commands, shell }
import { splitFlags } from './parser.js';
import { HOME } from './fs.js';

function tree(fs, node, prefix, lines, depth) {
  const names = Object.keys(node.children).filter((n) => !n.startsWith('.')).sort((a, b) => a.localeCompare(b, 'ru'));
  names.forEach((name, i) => {
    const last = i === names.length - 1;
    const child = node.children[name];
    lines.push(prefix + (last ? '└── ' : '├── ') + name + (child.type === 'dir' ? '/' : ''));
    if (child.type === 'dir' && depth < 8) tree(fs, child, prefix + (last ? '    ' : '│   '), lines, depth + 1);
  });
}

export const baseCommands = {
  help: {
    group: 'база', usage: 'help [команда]', desc: 'список команд или справка по одной',
    run({ out, err, commands }, args) {
      if (args[0]) {
        const c = commands[args[0]];
        if (!c || c.hidden || !Object.prototype.hasOwnProperty.call(commands, args[0])) return err('help: нет такой команды: ' + args[0]);
        out(c.usage + ' — ' + c.desc);
        if (c.more) out(c.more, 'dim');
        return;
      }
      const groups = {};
      for (const [name, c] of Object.entries(commands)) {
        if (c.hidden) continue;
        (groups[c.group] = groups[c.group] || []).push([name, c]);
      }
      for (const [g, list] of Object.entries(groups)) {
        out(g.toUpperCase(), 'accent');
        for (const [, c] of list) out('  ' + c.usage.padEnd(26) + c.desc);
      }
      out('Подробнее: help <команда>. Стрелки ↑/↓ — история, Tab — дописать имя. С чего начать: cat readme.txt', 'dim');
    }
  },

  ls: {
    group: 'база', usage: 'ls [-a] [путь]', desc: 'что лежит в папке (-a — со скрытыми)',
    run({ fs, out }, args) {
      const { flags, rest } = splitFlags(args);
      const paths = rest.length ? rest : ['.'];
      paths.forEach((p, i) => {
        if (paths.length > 1) out((i ? '\n' : '') + p + ':', 'accent');
        const items = fs.list(p, { all: flags.has('a') });
        if (!items.length) return;
        out(items.map((x) => x.name + (x.type === 'dir' ? '/' : '')).join('  '), 'ls');
      });
    }
  },

  cd: {
    group: 'база', usage: 'cd [путь]', desc: 'перейти в папку (без пути — домой, .. — наверх)',
    run({ fs }, args) { fs.cd(args[0]); }
  },

  pwd: {
    group: 'база', usage: 'pwd', desc: 'где я сейчас',
    run({ fs, out }) { out(fs.pwd); }
  },

  cat: {
    group: 'база', usage: 'cat файл...', desc: 'показать содержимое файла',
    run({ fs, out, err }, args) {
      if (!args.length) return err('cat: укажите файл, например: cat readme.txt');
      for (const p of args) {
        try { out(fs.read(p).replace(/\n$/, '')); } catch (e) { err(e.message); }
      }
    }
  },

  mkdir: {
    group: 'база', usage: 'mkdir [-p] папка...', desc: 'создать папку (-p — вместе с родителями)',
    run({ fs, err }, args) {
      const { flags, rest } = splitFlags(args);
      if (!rest.length) return err('mkdir: укажите имя папки');
      for (const p of rest) { try { fs.mkdir(p, { parents: flags.has('p') }); } catch (e) { err(e.message); } }
    }
  },

  touch: {
    group: 'база', usage: 'touch файл...', desc: 'создать пустой файл',
    run({ fs, err }, args) {
      if (!args.length) return err('touch: укажите имя файла');
      for (const p of args) { try { fs.touch(p); } catch (e) { err(e.message); } }
    }
  },

  echo: {
    group: 'база', usage: 'echo текст [> файл]', desc: 'напечатать текст или записать в файл (> — заново, >> — дописать)',
    run({ out }, args) { out(args.join(' ')); }
  },

  clear: {
    group: 'база', usage: 'clear', desc: 'очистить экран (или Ctrl+L)',
    run({ io }) { io.clear(); }
  },

  history: {
    group: 'база', usage: 'history [-c]', desc: 'прошлые команды (-c — очистить)',
    run({ history, out }, args) {
      if (args[0] === '-c') { history.clear(); return out('История очищена.', 'dim'); }
      const w = String(history.items.length).length;
      history.items.forEach((c, i) => out(String(i + 1).padStart(w + 2) + '  ' + c));
    }
  },

  rm: {
    group: 'ещё', usage: 'rm [-r] путь...', desc: 'удалить файл (-r — папку)',
    run({ fs, err }, args) {
      const { flags, rest } = splitFlags(args);
      if (!rest.length) return err('rm: что удалить?');
      for (const p of rest) { try { fs.remove(p, { recursive: flags.has('r') }); } catch (e) { err(e.message); } }
    }
  },

  tree: {
    group: 'ещё', usage: 'tree [путь]', desc: 'дерево папок',
    run({ fs, out, err }, args) {
      const p = args[0] || '.';
      const n = fs.stat(p);
      if (!n) return err('tree: ' + p + ': нет такого файла или папки');
      if (n.type !== 'dir') return out(p);
      const lines = [p === '.' ? fs.displayCwd : p];
      tree(fs, n, '', lines, 0);
      out(lines.join('\n'));
    }
  },

  whoami: {
    group: 'ещё', usage: 'whoami', desc: 'кто я',
    run({ out }) { out('traveller — путешественник Travel Horizon'); }
  },

  date: {
    group: 'ещё', usage: 'date', desc: 'сегодняшняя дата',
    run({ out }) {
      out(new Date().toLocaleString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    }
  },

  reset: {
    group: 'ещё', usage: 'reset', desc: 'вернуть все файлы как были в начале',
    run({ io, out }) { io.resetFs(); out('Все файлы на местах, как в начале. Квест — заново.', 'ok'); }
  }
};

export { HOME };
