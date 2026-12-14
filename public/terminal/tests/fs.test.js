import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualFS, FsError, dir, file } from '../src/fs.js';

function makeFs() {
  return new VirtualFS(dir({
    home: dir({ traveller: dir({ 'readme.txt': file('привет'), recepty: dir({ 'borsch.txt': file('свёкла') }), '.sekret': file('тсс') }) }),
    tmp: dir()
  }));
}

test('cd ../../.. не уходит выше корня', () => {
  const fs = makeFs();
  fs.cd('/home/traveller');
  fs.cd('../../../../..');
  assert.equal(fs.pwd, '/');
  fs.cd('..');
  assert.equal(fs.pwd, '/');
});

test('cd в файл — ошибка, папка не меняется', () => {
  const fs = makeFs();
  fs.cd('/home/traveller');
  assert.throws(() => fs.cd('readme.txt'), (e) => e instanceof FsError && /это не папка/.test(e.message));
  assert.equal(fs.pwd, '/home/traveller');
});

test('cd в несуществующую папку — ошибка', () => {
  const fs = makeFs();
  assert.throws(() => fs.cd('nope'), /нет такого файла или папки/);
  assert.equal(fs.pwd, '/');
});

test('cd без аргумента и cd ~ ведут домой, ~ показывается в приглашении', () => {
  const fs = makeFs();
  fs.cd();
  assert.equal(fs.pwd, '/home/traveller');
  assert.equal(fs.displayCwd, '~');
  fs.cd('recepty');
  assert.equal(fs.displayCwd, '~/recepty');
  fs.cd('/tmp'); fs.cd('~/recepty');
  assert.equal(fs.pwd, '/home/traveller/recepty');
});

test('пути с . и // нормализуются', () => {
  const fs = makeFs();
  fs.cd('/home//traveller/./recepty/');
  assert.equal(fs.pwd, '/home/traveller/recepty');
});

test('cat несуществующего файла и cat папки — понятные ошибки', () => {
  const fs = makeFs();
  fs.cd('~');
  assert.throws(() => fs.read('net.txt'), /нет такого файла или папки/);
  assert.throws(() => fs.read('recepty'), /это папка/);
  assert.equal(fs.read('recepty/borsch.txt'), 'свёкла');
});

test('ls скрывает файлы с точкой, ls -a показывает', () => {
  const fs = makeFs();
  fs.cd('~');
  assert.deepEqual(fs.list().map((x) => x.name), ['readme.txt', 'recepty']);
  assert.ok(fs.list('.', { all: true }).some((x) => x.name === '.sekret'));
});

test('mkdir: ошибка на существующую, -p создаёт цепочку', () => {
  const fs = makeFs();
  fs.mkdir('/tmp/a');
  assert.throws(() => fs.mkdir('/tmp/a'), /уже существует/);
  assert.throws(() => fs.mkdir('/tmp/x/y'), /нет такой папки/);
  fs.mkdir('/tmp/x/y/z', { parents: true });
  assert.equal(fs.stat('/tmp/x/y/z').type, 'dir');
  fs.mkdir('/tmp/x/y/z', { parents: true }); // повтор без ошибки
});

test('touch не затирает существующий файл; запись и дозапись', () => {
  const fs = makeFs();
  fs.write('/tmp/n.txt', 'раз\n');
  fs.touch('/tmp/n.txt');
  assert.equal(fs.read('/tmp/n.txt'), 'раз\n');
  fs.write('/tmp/n.txt', 'два\n', { append: true });
  assert.equal(fs.read('/tmp/n.txt'), 'раз\nдва\n');
  fs.write('/tmp/n.txt', 'заново');
  assert.equal(fs.read('/tmp/n.txt'), 'заново');
});

test('имена вроде constructor и __proto__ не ломают ФС', () => {
  const fs = makeFs();
  assert.throws(() => fs.read('/tmp/constructor'), /нет такого/);
  assert.throws(() => fs.cd('/tmp/toString'), /нет такого/);
  assert.throws(() => fs.mkdir('/tmp/__proto__'), /недопустимое имя/);
  fs.touch('/tmp/constructor');
  assert.equal(fs.read('/tmp/constructor'), '');
});

test('rm: файл, папка только с -r, корень и текущую папку нельзя', () => {
  const fs = makeFs();
  fs.cd('/home/traveller/recepty');
  assert.throws(() => fs.remove('/'), /корень/);
  assert.throws(() => fs.remove('/home', { recursive: true }), /находитесь/);
  assert.throws(() => fs.remove('/tmp'), /rm -r/);
  fs.remove('/tmp', { recursive: true });
  assert.equal(fs.stat('/tmp'), null);
});

test('сохранение и загрузка; испорченные данные не принимаются', () => {
  const fs = makeFs();
  fs.cd('/tmp');
  const copy = VirtualFS.fromJSON(JSON.parse(JSON.stringify(fs)));
  assert.equal(copy.pwd, '/tmp');
  assert.equal(VirtualFS.fromJSON({ root: { type: 'dir', children: { x: { type: 'file', content: 5 } } } }), null);
  assert.equal(VirtualFS.fromJSON('мусор'), null);
});

test('Tab-дополнение имён', () => {
  const fs = makeFs();
  fs.cd('~');
  assert.deepEqual(fs.complete('re'), ['readme.txt', 'recepty/']);
  assert.deepEqual(fs.complete('recepty/b'), ['recepty/borsch.txt']);
  assert.deepEqual(fs.complete('.s'), ['.sekret']);
});
