// Квест «Где мои очки?». Пройти можно только через cd, ls (в т.ч. ls -a) и cat.
import { dir, file, HOME } from './fs.js';

export const QUEST_CODE = '731';
export const QUEST_DIR = [...HOME, 'kvest'];
const LOCK_DIR = [...QUEST_DIR, 'zal'];

export function questTree() {
  return dir({
    'nachalo.txt': file(
      'КВЕСТ «ГДЕ МОИ ОЧКИ?»\n\n' +
      'Внучек, беда: я потеряла очки! Без них не вижу экран.\n' +
      'Очки я заперла в шкафу в зале, а код от замка забыла.\n' +
      'Помню только, что записала три цифры в разных местах по дому.\n\n' +
      'Начни с кухни — я там пекла пирожки:\n' +
      '    cd kuhnya\n' +
      '    ls\n' +
      'и читай всё, что найдёшь, командой cat.\n'
    ),
    kuhnya: dir({
      'banka.txt': file(
        'Банка с малиновым вареньем. На крышке бабушкиным почерком:\n' +
        '    «ПЕРВАЯ ЦИФРА — 7»\n\n' +
        'А вторую я спрятала под скатертью. Обычным ls её не видно —\n' +
        'скатерть ведь скрывает! Попробуй ls -a.\n'
      ),
      '.pod_skatertyu.txt': file(
        'Нашёл! Под скатертью крошки от пирожков и записка:\n' +
        '    «ВТОРАЯ ЦИФРА — 3»\n\n' +
        'Третью ищи в зале, где я смотрю сериал. Как выйти из кухни\n' +
        'и зайти в зал? Подсказка: cd ../zal\n'
      ),
      'pirozhki.txt': file('Пирожки с картошкой. Тёплые. Возьми один, пока никто не видит.\n')
    }),
    zal: dir({
      'divan.txt': file(
        'Между подушками дивана: пульт, пуговица и бумажка:\n' +
        '    «ТРЕТЬЯ ЦИФРА — 1»\n\n' +
        'Шкаф тут же, в зале. Посмотри: cat shkaf.txt\n'
      ),
      'shkaf.txt': file(
        'Старый дубовый шкаф. На дверце кодовый замок на три цифры.\n' +
        'Собери цифры по порядку (кухня, скатерть, диван) и набери здесь же, в зале:\n' +
        '    otkryt <код>\n'
      ),
      'televizor.txt': file('Идёт сериал. Серия 1048. Все друг другу родственники.\n')
    }),
    balkon: dir({
      'spisok.txt': file(
        'Список покупок:\n- молоко\n- кефир\n- очки (запасные!)\n- нитки для вязания\n\n' +
        'Тут очков нет. Возвращайся: cd ..\n'
      )
    })
  });
}

const GLASSES = [
  '     ______        ______',
  '    /      \\______/      \\',
  '   |   ()   |    |   ()   |',
  '    \\______/      \\______/'
].join('\n');

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export const questCommands = {
  kvest: {
    group: 'квест', usage: 'kvest', desc: 'квест «Где мои очки?» — правила',
    run({ fs, out, state }) {
      const home = fs.node(QUEST_DIR);
      if (!home) { out('Квест куда-то пропал. Наберите reset — бабушка всё вернёт.', 'err'); return; }
      out('КВЕСТ «ГДЕ МОИ ОЧКИ?»', 'accent');
      out('Бабушка потеряла очки. Найди три цифры кода и открой шкаф.');
      out('Пригодятся: cd, ls, ls -a, cat, pwd. Начни так:');
      out('    cd ~/kvest', 'ok');
      out('    cat nachalo.txt', 'ok');
      if (state.questWon) out('Ты уже нашёл очки — бабушка тобой гордится! (reset — пройти заново)', 'dim');
    }
  },

  otkryt: {
    group: 'квест', usage: 'otkryt код', desc: 'открыть шкаф с кодовым замком',
    run({ fs, out, err, state }, args) {
      if (!same(fs.cwd, LOCK_DIR)) return err('otkryt: тут нечего открывать. Шкаф с замком — в зале (~/kvest/zal).');
      const zal = fs.node(LOCK_DIR);
      if (zal.children.shkaf && zal.children.shkaf.type === 'dir') return out('Шкаф уже открыт. Загляни: cd shkaf', 'dim');
      if (!args[0]) return err('otkryt: какой код? Пример: otkryt 123');
      if (args[0] !== QUEST_CODE) {
        state.questTries = (state.questTries || 0) + 1;
        return err('Щёлк... не открывается. ' + (state.questTries >= 3 ? 'Подсказка: цифры с банки, из-под скатерти (ls -a!) и с дивана.' : 'Собери все три цифры по порядку.'));
      }
      zal.children.shkaf = dir({
        'ochki.txt': file(GLASSES + '\n\nОЧКИ НАЙДЕНЫ! Бабушка снова видит экран.\n«Спасибо, внучек! Держи пирожок и 100 сом на мороженое.»\n\nКвест пройден. Ты умеешь: cd, ls, ls -a, cat. Настоящий хакер!\n')
      });
      out('Щёлк! Замок открылся. Дверца шкафа скрипит...', 'ok');
      out('Внутри что-то блестит. Зайди и посмотри: cd shkaf, потом ls и cat.', 'dim');
    }
  }
};

// Хук: победа фиксируется, когда прочитан ochki.txt.
export function questOnCat(state, fs, path) {
  const parts = fs.resolve(path);
  if (parts[parts.length - 1] === 'ochki.txt' && same(parts.slice(0, -2), LOCK_DIR) && !state.questWon) {
    state.questWon = true;
    return true;
  }
  return false;
}
