import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeShell } from './helpers.js';
import { yakSay } from '../src/fun.js';

test('папки сделаны из текстов сайта: направления, маршруты, советы', async () => {
  const { text } = makeShell();
  const places = await text('ls napravleniya');
  for (const slug of ['issyk-kul.txt', 'song-kul.txt', 'kochkor.txt', 'ala-archa.txt']) assert.match(places, new RegExp(slug.replace('.', '\\.')), slug);
  assert.match(await text('cat napravleniya/song-kul.txt'), /СОН-КУЛЬ[\s\S]*Сезон: июнь – сентябрь[\s\S]*Высота: 3 016 м/);
  assert.match(await text('ls marshruty'), /culture-7\.txt[\s\S]*lakes-3\.txt[\s\S]*trails-5\.txt/);
  assert.match(await text('cat marshruty/lakes-3.txt'), /Остановки:[\s\S]*Чолпон-Ата/);
  assert.match(await text('ls pered-poezdkoy'), /vezd-i-vizy/);
  assert.match(await text('cat voprosy.txt'), /готовые туры/);
});

test('квест «Потерянный паспорт» проходится только через cd, ls -a и cat', async () => {
  const { text } = makeShell();
  assert.match(await text('kvest'), /cd ~\/kvest/);
  await text('cd ~/kvest');
  assert.match(await text('cat nachalo.txt'), /cd bishkek/);
  await text('cd bishkek');
  assert.match(await text('cat osh-bazar.txt'), /ПЕРВАЯ ЦИФРА — 4/);
  await text('cd ../kochkorka');
  assert.doesNotMatch(await text('ls'), /pod_shyrdakom/);            // спрятано под ковром
  assert.match(await text('ls -a'), /\.pod_shyrdakom\.txt/);
  assert.match(await text('cat .pod_shyrdakom.txt'), /ВТОРАЯ ЦИФРА — 2/);
  await text('cd ../son-kul');
  assert.match(await text('cat yurta.txt'), /ТРЕТЬЯ ЦИФРА — 9/);
  assert.match(await text('cd seyf'), /нет такого файла или папки/);   // сейф закрыт
  assert.match(await text('otkryt 123'), /не открывается/);
  assert.match(await text('otkryt 429'), /открылась/);
  await text('cd seyf');
  const win = await text('cat pasport.txt');
  assert.match(win, /ПАСПОРТ НАЙДЕН/);
  assert.match(win, /КВЕСТ ПРОЙДЕН/);
});

test('otkryt работает только на Сон-Куле', async () => {
  const { text } = makeShell();
  assert.match(await text('otkryt 429'), /Сейф — на Сон-Куле/);
});

test('после трёх неверных кодов — подсказка', async () => {
  const { text } = makeShell();
  await text('cd ~/kvest/son-kul');
  await text('otkryt 1'); await text('otkryt 2');
  assert.match(await text('otkryt 3'), /ls -a/);
});

test('reset возвращает квест в начало', async () => {
  const { sh, text } = makeShell();
  await text('cd ~/kvest/son-kul'); await text('otkryt 429');
  await text('reset');
  assert.equal(sh.fs.stat('~/kvest/son-kul/seyf'), null);
});

test('rm -rf / — пасхалка, ничего не удаляется', async () => {
  const { sh, text } = makeShell();
  assert.match(await text('rm -rf /'), /Горы так просто не удалить/);
  assert.ok(sh.fs.stat('/home/traveller/readme.txt'));
});

test('секретные файлы видны только через ls -a', async () => {
  const { text } = makeShell();
  assert.doesNotMatch(await text('ls'), /sekret/);
  assert.match(await text('ls -a'), /\.sekret/);
  assert.match(await text('cat .sekret'), /Wi-Fi/);
  assert.match(await text('ls -a foto'), /\.zakat_na_issyk_kule\.txt/);
});

test('пасхалки не показываются в help, но работают', async () => {
  const { text } = makeShell();
  const help = await text('help');
  for (const c of ['sudo', 'vim', 'exit', 'salam']) assert.doesNotMatch(help, new RegExp('^\\s+' + c + '\\b', 'm'), c);
  assert.match(await text('sudo rm -rf /'), /главный — погода/);
  assert.match(await text('sudo пожалуйста'), /Вежливо/);
  assert.match(await text('salam'), /Кош келиңиз/);
  assert.match(await text('help sudo'), /нет такой команды/);
});

test('свои команды: fortune, cowsay, coffee, hack, theme, zayavka, sayt', async () => {
  const { text } = makeShell();
  assert.ok((await text('fortune')).length > 10);
  assert.match(await text('cowsay "Салам!"'), /< Салам! >[\s\S]*як Жакшы/);
  assert.match(await text('coffee'), /чай/i);
  assert.match(await text('hack'), /zayavka/);
  assert.match(await text('theme retro'), /1985/);
  assert.match(await text('theme'), /\[retro\]/);
  assert.match(await text('theme розовая'), /нет такой темы/);
  assert.match(await text('zayavka'), /https:\/\/example\.test\/#planner/);
  assert.equal(await text('sayt'), 'https://example.test/');
});

test('cowsay переносит длинный текст и не ломается на пустом', () => {
  const art = yakSay('очень длинная фраза, которая точно не влезет в одну строку облачка');
  assert.ok(art.split('\n')[1].startsWith('/ '));
  assert.ok(yakSay('').includes('Мууу'));
});

test('fortune > файл — редирект работает и для своих команд', async () => {
  const { text } = makeShell();
  await text('fortune > /tmp/sovet.txt');
  assert.ok((await text('cat /tmp/sovet.txt')).length > 10);
});
