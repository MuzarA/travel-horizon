// Виртуальная файловая система: обычный объект в памяти. Никакого доступа к настоящим файлам.

export class FsError extends Error {}

export const HOME = ['home', 'traveller'];

const dir = (children = {}) => ({ type: 'dir', children });
const file = (content = '') => ({ type: 'file', content });

export function isValidName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 100 &&
    name !== '.' && name !== '..' && name !== '__proto__' && !name.includes('/');
}

// Только собственные ключи: имя файла "constructor" или "toString" не должно находить методы Object.
const own = (children, name) => (Object.prototype.hasOwnProperty.call(children, name) ? children[name] : undefined);

export class VirtualFS {
  constructor(tree) {
    this.root = tree || dir();
    this.cwd = [];
  }

  // Путь → массив имён от корня. Выше корня не поднимаемся.
  resolve(path, base = this.cwd) {
    const p = String(path ?? '');
    let parts;
    let rest = p;
    if (p === '~' || p.startsWith('~/')) { parts = [...HOME]; rest = p.slice(1); }
    else if (p.startsWith('/')) parts = [];
    else parts = [...base];
    for (const seg of rest.split('/')) {
      if (seg === '' || seg === '.') continue;
      if (seg === '..') { parts.pop(); continue; }   // pop() на пустом массиве ничего не делает — корень
      parts.push(seg);
    }
    return parts;
  }

  toPath(parts) { return '/' + parts.join('/'); }
  get pwd() { return this.toPath(this.cwd); }
  get displayCwd() {
    const h = this.toPath(HOME);
    const p = this.pwd;
    return p === h ? '~' : p.startsWith(h + '/') ? '~' + p.slice(h.length) : p;
  }

  node(parts) {
    let n = this.root;
    for (const name of parts) {
      if (n.type !== 'dir') return null;
      n = own(n.children, name);
      if (!n) return null;
    }
    return n;
  }

  stat(path) { return this.node(this.resolve(path)); }

  // Родительская папка и имя для создания нового узла.
  parentOf(path, cmd) {
    const parts = this.resolve(path);
    if (!parts.length) throw new FsError(cmd + ': ' + path + ': это корень');
    const name = parts[parts.length - 1];
    if (!isValidName(name)) throw new FsError(cmd + ': недопустимое имя: ' + name);
    const parent = this.node(parts.slice(0, -1));
    if (!parent) throw new FsError(cmd + ': ' + path + ': нет такой папки');
    if (parent.type !== 'dir') throw new FsError(cmd + ': ' + path + ': это не папка');
    return { parent, name, parts };
  }

  cd(path) {
    const target = path === undefined || path === '' ? [...HOME] : this.resolve(path);
    const n = this.node(target);
    if (!n) throw new FsError('cd: ' + path + ': нет такого файла или папки');
    if (n.type !== 'dir') throw new FsError('cd: ' + path + ': это не папка');
    this.cwd = target;
  }

  list(path = '.', { all = false } = {}) {
    const n = this.stat(path);
    if (!n) throw new FsError('ls: ' + path + ': нет такого файла или папки');
    if (n.type === 'file') return [{ name: this.resolve(path).pop() || path, type: 'file' }];
    return Object.keys(n.children)
      .filter((name) => all || !name.startsWith('.'))
      .sort((a, b) => a.localeCompare(b, 'ru'))
      .map((name) => ({ name, type: n.children[name].type }));
  }

  read(path, cmd = 'cat') {
    const n = this.stat(path);
    if (!n) throw new FsError(cmd + ': ' + path + ': нет такого файла или папки');
    if (n.type === 'dir') throw new FsError(cmd + ': ' + path + ': это папка');
    return n.content;
  }

  write(path, content, { append = false, cmd = 'echo' } = {}) {
    const { parent, name } = this.parentOf(path, cmd);
    const existing = own(parent.children, name);
    if (existing && existing.type === 'dir') throw new FsError(cmd + ': ' + path + ': это папка');
    if (existing && append) existing.content += content;
    else parent.children[name] = file(content);
  }

  touch(path) {
    const { parent, name } = this.parentOf(path, 'touch');
    if (!own(parent.children, name)) parent.children[name] = file('');
  }

  mkdir(path, { parents = false } = {}) {
    if (parents) {
      const parts = this.resolve(path);
      let n = this.root;
      for (const name of parts) {
        if (!isValidName(name)) throw new FsError('mkdir: недопустимое имя: ' + name);
        if (!own(n.children, name)) n.children[name] = dir();
        n = own(n.children, name);
        if (n.type !== 'dir') throw new FsError('mkdir: ' + path + ': на пути есть файл с таким именем');
      }
      return;
    }
    const { parent, name } = this.parentOf(path, 'mkdir');
    if (own(parent.children, name)) throw new FsError('mkdir: ' + path + ': уже существует');
    parent.children[name] = dir();
  }

  remove(path, { recursive = false } = {}) {
    const parts = this.resolve(path);
    if (!parts.length) throw new FsError('rm: корень удалять нельзя');
    const n = this.node(parts);
    if (!n) throw new FsError('rm: ' + path + ': нет такого файла или папки');
    if (n.type === 'dir' && !recursive) throw new FsError('rm: ' + path + ': это папка (нужен rm -r)');
    const inside = this.cwd.length >= parts.length && parts.every((p, i) => this.cwd[i] === p);
    if (inside) throw new FsError('rm: нельзя удалить папку, в которой вы находитесь');
    delete this.node(parts.slice(0, -1)).children[parts[parts.length - 1]];
  }

  // Имена в папке, начинающиеся с префикса (для Tab).
  complete(partial) {
    const slash = partial.lastIndexOf('/');
    const dirPart = slash >= 0 ? partial.slice(0, slash + 1) : '';
    const prefix = slash >= 0 ? partial.slice(slash + 1) : partial;
    const n = this.stat(dirPart || '.');
    if (!n || n.type !== 'dir') return [];
    return Object.keys(n.children)
      .filter((k) => k.startsWith(prefix) && (prefix.startsWith('.') || !k.startsWith('.')))
      .sort()
      .map((k) => dirPart + k + (n.children[k].type === 'dir' ? '/' : ''));
  }

  toJSON() { return { root: this.root, cwd: this.cwd }; }

  static fromJSON(data) {
    if (!data || !data.root || data.root.type !== 'dir' || !validTree(data.root)) return null;
    const fs = new VirtualFS(data.root);
    if (Array.isArray(data.cwd) && fs.node(data.cwd) && fs.node(data.cwd).type === 'dir') fs.cwd = data.cwd;
    return fs;
  }
}

// Проверка сохранённого дерева: только папки и файлы со строками, без лишних полей.
function validTree(n, depth = 0) {
  if (depth > 50 || !n || typeof n !== 'object') return false;
  if (n.type === 'file') return typeof n.content === 'string';
  if (n.type !== 'dir' || !n.children || typeof n.children !== 'object') return false;
  return Object.keys(n.children).every((k) => isValidName(k) && validTree(n.children[k], depth + 1));
}

export { dir, file };
