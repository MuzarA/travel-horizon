// История команд. Хранилище передаётся снаружи (в браузере — localStorage), поэтому модуль тестируется в Node.

const KEY = 'babushkaos.history';
const MAX = 500;

export class History {
  constructor(storage = null) {
    this.storage = storage;
    this.items = [];
    this.cursor = 0;     // позиция при листании стрелками; items.length = «новая строка»
    this.draft = '';     // недописанная строка, чтобы не потерять её при листании
    this.load();
  }

  load() {
    try {
      const raw = this.storage && this.storage.getItem(KEY);
      const arr = raw ? JSON.parse(raw) : [];
      this.items = Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()).slice(-MAX) : [];
    } catch (e) { this.items = []; }
    this.cursor = this.items.length;
  }

  save() {
    try { if (this.storage) this.storage.setItem(KEY, JSON.stringify(this.items)); } catch (e) { /* хранилище недоступно — работаем без него */ }
  }

  // Возвращает true, если команда записана.
  add(line) {
    const cmd = String(line ?? '');
    this.cursor = this.items.length;
    this.draft = '';
    if (!cmd.trim()) return false;                                   // пустые и пробельные — не пишем
    if (this.items[this.items.length - 1] === cmd) return false;      // дубль подряд — не пишем
    this.items.push(cmd);
    if (this.items.length > MAX) this.items = this.items.slice(-MAX);
    this.cursor = this.items.length;
    this.save();
    return true;
  }

  clear() { this.items = []; this.cursor = 0; this.save(); }

  // Стрелка вверх. current — то, что сейчас в строке ввода.
  up(current) {
    if (!this.items.length) return current;
    if (this.cursor === this.items.length) this.draft = current;
    if (this.cursor > 0) this.cursor--;
    return this.items[this.cursor];
  }

  // Стрелка вниз.
  down(current) {
    if (this.cursor >= this.items.length) return current;
    this.cursor++;
    return this.cursor === this.items.length ? this.draft : this.items[this.cursor];
  }
}
