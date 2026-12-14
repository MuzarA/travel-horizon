import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeShell } from './helpers.js';
import { catSay } from '../src/fun.js';

test('квест проходится только через cd, ls -a и cat', async () => {
  const { text } = makeShell();
  assert.match(await text('kvest'), /cd ~\/kvest/);
  await text('cd ~/kvest');
  assert.match(await text('cat nachalo.txt'), /cd kuhnya/);
  await text('cd kuhnya');
  assert.doesNotMatch(await text('ls'), /pod_skatertyu/);              // скрыт от обычного ls
  assert.match(await text('cat banka.txt'), /ПЕРВАЯ ЦИФРА — 7/);
  assert.match(await text('ls -a'), /\.pod_skatertyu\.txt/);
  assert.match(await text('cat .pod_skatertyu.txt'), /ВТОРАЯ ЦИФРА — 3/);
  await text('cd ../zal');
  assert.match(await text('cat divan.txt'), /ТРЕТЬЯ ЦИФРА — 1/);
  assert.match(await text('cd shkaf'), /нет такого файла или папки/);   // шкаф закрыт
  assert.match(await text('otkryt 123'), /не открывается/);
  assert.match(await text('otkryt 731'), /Замок открылся/);
  await text('cd shkaf');
  const win = await text('cat ochki.txt');
  assert.match(win, /ОЧКИ НАЙДЕНЫ/);
  assert.match(win, /КВЕСТ ПРОЙДЕН/);
});

test('otkryt работает только в зале', async () => {
  const { text } = makeShell();
  assert.match(await text('otkryt 731'), /Шкаф с замком — в зале/);
});

test('после трёх неверных кодов — подсказка', async () => {
  const { text } = makeShell();
  await text('cd ~/kvest/zal');
  await text('otkryt 1'); await text('otkryt 2');
  assert.match(await text('otkryt 3'), /ls -a/);
});

test('reset возвращает квест в начало', async () => {
  const { sh, text } = makeShell();
  await text('cd ~/kvest/zal'); await text('otkryt 731');
  await text('reset');
  assert.equal(sh.fs.stat('~/kvest/zal/shkaf'), null);
});

test('rm -rf / — пасхалка, ничего не удаляется', async () => {
  const { sh, text } = makeShell();
  assert.match(await text('rm -rf /'), /Ишь чего удумал/);
  assert.ok(sh.fs.stat('/home/babushka/readme.txt'));
});

test('секретные файлы видны только через ls -a', async () => {
  const { text } = makeShell();
  assert.doesNotMatch(await text('ls'), /sekret/);
  assert.match(await text('ls -a'), /\.sekret/);
  assert.match(await text('cat .sekret'), /Пароль от вай-фая/);
});

test('пасхалки не показываются в help, но работают', async () => {
  const { text } = makeShell();
  const help = await text('help');
  for (const c of ['sudo', 'vim', 'exit']) assert.doesNotMatch(help, new RegExp('^\\s+' + c + '\\b', 'm'), c);
  assert.match(await text('sudo rm -rf /'), /волшебное слово/);
  assert.match(await text('sudo пожалуйста'), /вежливо/);
});

test('свои команды: fortune, cowsay, coffee, hack, theme', async () => {
  const { text } = makeShell();
  assert.ok((await text('fortune')).length > 10);
  assert.match(await text('cowsay "Мяу мяу"'), /< Мяу мяу >/);
  assert.match(await text('coffee'), /чай/i);
  assert.match(await text('hack школа'), /марш уроки/);
  assert.match(await text('theme retro'), /1985/);
  assert.match(await text('theme'), /\[retro\]/);
  assert.match(await text('theme розовая'), /нет такой темы/);
});

test('cowsay переносит длинный текст и не ломается на пустом', () => {
  const art = catSay('очень длинная фраза, которая точно не влезет в одну строку облачка');
  assert.ok(art.split('\n')[1].startsWith('/ '));
  assert.ok(catSay('').includes('Мяу'));
});

test('fortune > файл — редирект работает и для своих команд', async () => {
  const { text } = makeShell();
  await text('fortune > /tmp/mudrost.txt');
  assert.ok((await text('cat /tmp/mudrost.txt')).length > 10);
});
