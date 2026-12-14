// Склейка: строка → разбор → команда из таблицы → вывод (или файл при > / >>).
// Здесь нет eval, Function, fetch на сервер и т.п. Неизвестная команда — просто сообщение.
import { parse } from './parser.js';
import { FsError } from './fs.js';

export class Shell {
  constructor({ fs, history, commands, io }) {
    this.fs = fs;
    this.history = history;
    this.commands = commands;
    this.io = io;          // { print(text, cls), clear(), resetFs(), setTheme(name), save(), sleep(ms) }
    this.state = {};       // состояние игр и пасхалок
  }

  async execute(line) {
    this.history.add(line);
    const parsed = parse(line);
    if (!parsed.ok) { this.io.print('синтаксис: ' + parsed.error, 'err'); return; }
    if (!parsed.argv.length) return;

    const [name, ...args] = parsed.argv;
    const cmd = Object.prototype.hasOwnProperty.call(this.commands, name) ? this.commands[name] : null;
    if (!cmd) {
      this.io.print(name + ': команда не найдена. Наберите help — там всё, что я умею.', 'err');
      return;
    }

    const captured = [];
    const redirect = parsed.redirect;
    const ctx = {
      fs: this.fs, history: this.history, commands: this.commands, io: this.io, shell: this, state: this.state,
      out: (text, cls) => { if (redirect) captured.push(String(text)); else this.io.print(String(text), cls); },
      err: (text) => this.io.print(String(text), 'err'),
      sleep: (ms) => this.io.sleep(ms)
    };

    try {
      await cmd.run(ctx, args);
      if (redirect) this.fs.write(redirect.path, captured.length ? captured.join('\n') + '\n' : '', { append: redirect.mode === '>>', cmd: name });
    } catch (e) {
      if (e instanceof FsError) this.io.print(e.message, 'err');
      else { this.io.print(name + ': что-то пошло не так', 'err'); console.error(e); }
    }
    this.io.save();
  }
}
