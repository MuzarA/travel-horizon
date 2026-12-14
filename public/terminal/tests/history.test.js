import { test } from 'node:test';
import assert from 'node:assert/strict';
import { History } from '../src/history.js';

function memoryStorage() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); } };
}

test('пустые и пробельные команды не попадают в историю', () => {
  const h = new History();
  assert.equal(h.add(''), false);
  assert.equal(h.add('    '), false);
  assert.deepEqual(h.items, []);
});

test('одинаковая команда подряд записывается один раз', () => {
  const h = new History();
  h.add('ls'); h.add('ls'); h.add('pwd'); h.add('ls');
  assert.deepEqual(h.items, ['ls', 'pwd', 'ls']);
});

test('история переживает «обновление страницы»', () => {
  const storage = memoryStorage();
  const a = new History(storage);
  a.add('cd kvest'); a.add('cat nachalo.txt');
  const b = new History(storage);           // новая страница, то же хранилище
  assert.deepEqual(b.items, ['cd kvest', 'cat nachalo.txt']);
});

test('стрелки вверх/вниз и сохранение недописанной строки', () => {
  const h = new History();
  h.add('один'); h.add('два');
  assert.equal(h.up('недописано'), 'два');
  assert.equal(h.up('два'), 'один');
  assert.equal(h.up('один'), 'один');          // дальше начала не уходим
  assert.equal(h.down('один'), 'два');
  assert.equal(h.down('два'), 'недописано');   // вернулась недописанная строка
});

test('сломанное хранилище не ломает терминал', () => {
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
  const h = new History(broken);
  assert.equal(h.add('ls'), true);
  assert.deepEqual(h.items, ['ls']);
  const bad = new History({ getItem: () => '{"не": "массив"}', setItem() {} });
  assert.deepEqual(bad.items, []);
});
