// Квест «Потерянный паспорт». Пройти можно только через cd, ls (в т.ч. ls -a) и cat.
import { dir, file, HOME } from './fs.js';

export const QUEST_CODE = '429';
export const QUEST_DIR = [...HOME, 'kvest'];
const LOCK_DIR = [...QUEST_DIR, 'son-kul'];

export function questTree() {
  return dir({
    'nachalo.txt': file(
      'КВЕСТ «ПОТЕРЯННЫЙ ПАСПОРТ»\n\n' +
      'Турист Алекс едет по маршруту Бишкек → Кочкорка → Сон-Куль.\n' +
      'На Сон-Куле он запер паспорт в сейф юрточного лагеря — и забыл код!\n' +
      'Завтра обратная дорога, без паспорта не улететь.\n\n' +
      'Алекс помнит одно: по дороге он записал три цифры кода в разных местах.\n' +
      'Пройдите его путь. Начните со столицы:\n' +
      '    cd bishkek\n' +
      '    ls\n' +
      'и читайте всё, что найдёте, командой cat.\n'
    ),
    bishkek: dir({
      'osh-bazar.txt': file(
        'Ошский базар. Пахнет специями и свежими лепёшками.\n' +
        'Алекс купил сушёный урюк, а на обороте чека написал:\n' +
        '    «ПЕРВАЯ ЦИФРА — 4»\n\n' +
        'Дальше он поехал в Кочкорку, село мастериц войлока.\n' +
        'Как туда попасть отсюда? Подсказка: cd ../kochkorka\n'
      ),
      'ala-too.txt': file('Площадь Ала-Тоо. Смена почётного караула каждый час. Цифр тут нет, но красиво.\n')
    }),
    kochkorka: dir({
      'masterskaya.txt': file(
        'Мастерская шырдаков. Мастерица показывает, как валяют войлок.\n' +
        'Алекс сидел на новом шырдаке и, говорят, сунул под него записку.\n\n' +
        'Под ковром обычным ls ничего не видно — ковёр же всё прячет!\n' +
        'Попробуйте ls -a.\n'
      ),
      '.pod_shyrdakom.txt': file(
        'Нашли! Под шырдаком — записка на салфетке из кафе:\n' +
        '    «ВТОРАЯ ЦИФРА — 2»\n\n' +
        'Третья — на Сон-Куле, в юрте, где Алекс ночевал: cd ../son-kul\n'
      ),
      'rynok.txt': file('Сельский рынок. Курут, кымыз, шерсть. Алекс купил шапку — в горах холодно.\n')
    }),
    'son-kul': dir({
      'yurta.txt': file(
        'Семейная юрта на берегу. Хозяйка наливает чай с молоком.\n' +
        'На столбике у входа Алекс нацарапал:\n' +
        '    «ТРЕТЬЯ ЦИФРА — 9»\n\n' +
        'Сейф стоит тут же, в лагере. Посмотрите: cat seyf.txt\n'
      ),
      'seyf.txt': file(
        'Металлический сейф лагеря. Кодовый замок на три цифры.\n' +
        'Соберите цифры в том порядке, в каком Алекс ехал (Бишкек, Кочкорка, Сон-Куль),\n' +
        'и наберите здесь же, на Сон-Куле:\n' +
        '    otkryt <код>\n'
      ),
      'zvezdy.txt': file('Ночью над Сон-Кулём столько звёзд, что Млечный Путь отражается в озере.\n')
    }),
    'naryn': dir({
      'zametka.txt': file('Нарын. Алекс сюда не доезжал — тут паспорта нет. Возвращайтесь: cd ..\n')
    })
  });
}

const PASSPORT = [
  '   ______________________',
  '  |  ПАСПОРТ / PASSPORT  |',
  '  |   ___                |',
  '  |  (o_o)   ALEX        |',
  '  |  /|_|\\   TRAVELLER   |',
  '  |______________________|'
].join('\n');

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

export const questCommands = {
  kvest: {
    group: 'квест', usage: 'kvest', desc: 'квест «Потерянный паспорт» — правила',
    run({ fs, out, state }) {
      if (!fs.node(QUEST_DIR)) { out('Квест куда-то пропал. Наберите reset — всё вернётся на места.', 'err'); return; }
      out('КВЕСТ «ПОТЕРЯННЫЙ ПАСПОРТ»', 'accent');
      out('Турист забыл код от сейфа с паспортом. Пройдите его маршрут, найдите три цифры и откройте сейф.');
      out('Пригодятся: cd, ls, ls -a, cat, pwd. Начните так:');
      out('    cd ~/kvest', 'ok');
      out('    cat nachalo.txt', 'ok');
      if (state.questWon) out('Вы уже вернули паспорт — Алекс улетел домой счастливым! (reset — пройти заново)', 'dim');
    }
  },

  otkryt: {
    group: 'квест', usage: 'otkryt код', desc: 'открыть сейф с кодовым замком',
    run({ fs, out, err, state }, args) {
      if (!same(fs.cwd, LOCK_DIR)) return err('otkryt: здесь нечего открывать. Сейф — на Сон-Куле (~/kvest/son-kul).');
      const camp = fs.node(LOCK_DIR);
      const seyf = own(camp.children, 'seyf');
      if (seyf && seyf.type === 'dir') return out('Сейф уже открыт. Загляните: cd seyf', 'dim');
      if (!args[0]) return err('otkryt: какой код? Пример: otkryt 123');
      if (args[0] !== QUEST_CODE) {
        state.questTries = (state.questTries || 0) + 1;
        return err('Пик-пик... не открывается. ' + (state.questTries >= 3
          ? 'Подсказка: чек с Ошского базара, записка под шырдаком (ls -a!) и столбик юрты.'
          : 'Соберите все три цифры по порядку маршрута.'));
      }
      camp.children.seyf = dir({
        'pasport.txt': file(PASSPORT + '\n\nПАСПОРТ НАЙДЕН! Алекс успевает на самолёт.\n' +
          '«Рахмат! В следующий раз поеду с Travel Horizon — пусть гид сам помнит коды.»\n\n' +
          'Квест пройден. Вы умеете: cd, ls, ls -a, cat. Можно ехать в горы!\n')
      });
      out('Пик! Замок щёлкнул, дверца сейфа открылась.', 'ok');
      out('Внутри что-то лежит. Зайдите и посмотрите: cd seyf, потом ls и cat.', 'dim');
    }
  }
};

// Хук: победа фиксируется, когда прочитан pasport.txt.
export function questOnCat(state, fs, path) {
  const parts = fs.resolve(path);
  if (parts[parts.length - 1] === 'pasport.txt' && same(parts.slice(0, -2), LOCK_DIR) && !state.questWon) {
    state.questWon = true;
    return true;
  }
  return false;
}
