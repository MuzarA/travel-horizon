import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, splitFlags } from '../src/parser.js';

const argv = (line) => { const r = parse(line); assert.equal(r.ok, true, r.error); return r.argv; };

test('пустой ввод → нет слов', () => {
  assert.deepEqual(argv(''), []);
  assert.deepEqual(argv(undefined), []);
});

test('только пробелы и табы → нет слов', () => {
  assert.deepEqual(argv('    \t   '), []);
});

test('лишние пробелы между словами и по краям не создают пустых слов', () => {
  assert.deepEqual(argv('   ls    -a     /home   '), ['ls', '-a', '/home']);
});

test('двойные кавычки: echo "hello world" — один аргумент', () => {
  assert.deepEqual(argv('echo "hello world"'), ['echo', 'hello world']);
});

test('пробелы внутри кавычек сохраняются как есть', () => {
  assert.deepEqual(argv('echo "a    b"'), ['echo', 'a    b']);
});

test('одинарные кавычки: всё буквально, даже \\ и "', () => {
  assert.deepEqual(argv(`echo 'он сказал "привет" \\n'`), ['echo', 'он сказал "привет" \\n']);
});

test('экранированная кавычка внутри двойных', () => {
  assert.deepEqual(argv('echo "скажи \\"да\\""'), ['echo', 'скажи "да"']);
});

test('пустые кавычки — это пустой аргумент, а не ничего', () => {
  assert.deepEqual(argv('echo "" x'), ['echo', '', 'x']);
});

test('кавычки склеиваются с соседним текстом', () => {
  assert.deepEqual(argv('echo pre"fix  x"post'), ['echo', 'prefix  xpost']);
});

test('обратный слэш экранирует пробел вне кавычек', () => {
  assert.deepEqual(argv('cat my\\ file.txt'), ['cat', 'my file.txt']);
});

test('незакрытая кавычка — ошибка, а не молчаливая склейка', () => {
  const r = parse('echo "hello');
  assert.equal(r.ok, false);
  assert.match(r.error, /незакрытая кавычка/);
  assert.equal(parse("echo 'x").ok, false);
});

test('> перенаправляет вывод в файл', () => {
  const r = parse('echo hi > note.txt');
  assert.deepEqual(r.argv, ['echo', 'hi']);
  assert.deepEqual(r.redirect, { mode: '>', path: 'note.txt' });
});

test('>> дописывает; > внутри слова — обычный текст', () => {
  const r = parse('echo hi   >>   note.txt');
  assert.deepEqual(r.argv, ['echo', 'hi']);
  assert.deepEqual(r.redirect, { mode: '>>', path: 'note.txt' });
  const t = parse('echo a>b');
  assert.deepEqual(t.argv, ['echo', 'a>b']);
  assert.equal(t.redirect, null);
});

test('">" в кавычках — обычный текст, не редирект', () => {
  const r = parse('echo "a > b"');
  assert.deepEqual(r.argv, ['echo', 'a > b']);
  assert.equal(r.redirect, null);
});

test('> без имени файла — ошибка', () => {
  assert.equal(parse('echo hi >').ok, false);
  assert.equal(parse('> file').ok, false);
});

test('HTML в команде остаётся обычным текстом (XSS-демо из задания)', () => {
  assert.deepEqual(argv('echo <b>hi</b>'), ['echo', '<b>hi</b>']);
  assert.deepEqual(argv('echo <script>alert(1)</script>'), ['echo', '<script>alert(1)</script>']);
  assert.deepEqual(argv('echo <img src=x onerror=alert(1)>'), ['echo', '<img', 'src=x', 'onerror=alert(1)>']);
});

test('splitFlags: -a -p -rf и -- ', () => {
  const { flags, rest } = splitFlags(['-rf', 'x', '--', '-a']);
  assert.deepEqual([...flags].sort(), ['f', 'r']);
  assert.deepEqual(rest, ['x', '-a']);
});
