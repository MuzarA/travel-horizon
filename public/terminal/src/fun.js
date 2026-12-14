// Уровень 2: характер — гид Travel Horizon. Свои команды и пасхалки.
import { splitFlags } from './parser.js';

export const SAYINGS = [
  'Конь — крылья человека. Но в Ала-Арчу лучше пешком.',
  'В горах погода меняется за час. Куртку — в рюкзак, даже в июле.',
  'Гость в юрте — самый важный человек. Чай отказываться не принято.',
  'Наличные сомы пригодятся в сёлах и юртах: карты там не любят.',
  'Тише едешь — больше видишь. Особенно по дороге на Сон-Куль.',
  'Лучшая карта — местный пастух. Спросите дорогу, он ещё и чаем угостит.',
  'Не торопитесь на перевале: высоте нужно время.',
  'Семь раз отмерь — один раз rm.',
  'Сделал дело — сделай git commit.',
  'Звёзды на Сон-Куле ярче, чем экран. Закройте ноутбук хоть на вечер.',
  'Хлеб не кладут вверх дном и не крошат — это уважение к дому.',
  'Лучше синица в руках, чем коммит без теста.'
];

function wrap(text, width) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > width && cur) { lines.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
    while (cur.length > width) { lines.push(cur.slice(0, width)); cur = cur.slice(width); }
  }
  if (cur || !lines.length) lines.push(cur);
  return lines;
}

// cowsay по-кыргызски: говорит як Жакшы.
export function yakSay(text) {
  const lines = wrap(text || 'Мууу. Где мой чай?', 32);
  const w = Math.max(...lines.map((l) => l.length));
  const top = ' ' + '_'.repeat(w + 2);
  const bottom = ' ' + '-'.repeat(w + 2);
  const body = lines.length === 1
    ? ['< ' + lines[0].padEnd(w) + ' >']
    : lines.map((l, i) => {
      const [a, b] = i === 0 ? ['/', '\\'] : i === lines.length - 1 ? ['\\', '/'] : ['|', '|'];
      return a + ' ' + l.padEnd(w) + ' ' + b;
    });
  return [top, ...body, bottom,
    '        \\   ^__^',
    '         \\  (oo)\\_________',
    '            (__)\\  ~~~~~~ )\\/\\',
    '                ||-~~~~~-||   як Жакшы',
    '                ||       ||'].join('\n');
}

const CHAI = [
  '      (  )   (   )  )',
  '       ) (   )  (  (',
  '     _____________',
  '    <_____________> ___',
  '    |  ЧАЙ  С      |/ _ \\',
  '    |  МОЛОКОМ     | | | |',
  '    |              |_| | |',
  ' ___|  + боорсоки  |\\___/',
  '/    \\____________/    \\',
  '\\______________________/'
].join('\n');

export const funCommands = {
  fortune: {
    group: 'характер', usage: 'fortune', desc: 'совет гида или кыргызская мудрость',
    run({ out }) { out(SAYINGS[Math.floor(Math.random() * SAYINGS.length)], 'accent'); }
  },

  cowsay: {
    group: 'характер', usage: 'cowsay текст', desc: 'як Жакшы повторит ваши слова',
    run({ out }, args) { out(yakSay(args.join(' ')), 'art'); }
  },

  coffee: {
    group: 'характер', usage: 'coffee', desc: 'попросить кофе',
    async run({ out, sleep }) {
      out('Кофе? В юрте кофе не варят. Зато есть чай с молоком, боорсоки и кымыз.', 'accent');
      await sleep(500);
      out('Наливаю чай — по традиции, неполную пиалу, чтобы подливать ещё.', 'ok');
      await sleep(300);
      out(CHAI, 'art');
    }
  },

  hack: {
    group: 'характер', usage: 'hack [цель]', desc: '«взломать» что-нибудь (понарошку)',
    async run({ io, sleep, out }, args) {
      const target = args.join(' ') || 'бронирование юрт на Сон-Куле';
      const steps = [
        'Подключаюсь к системе: ' + target + '...',
        'Обхожу файрвол через перевал Долон...',
        'Подбираю пароль: 123456... qwerty... beshbarmak...',
        'Скачиваю секретные маршруты...'
      ];
      for (const s of steps) { out(s, 'ok'); await sleep(450); }
      const bar = io.print('[          ] 0%', 'ok');
      for (let i = 1; i <= 10; i++) {
        await sleep(120);
        if (bar && bar.set) bar.set('[' + '█'.repeat(i) + ' '.repeat(10 - i) + '] ' + i * 10 + '%');
      }
      await sleep(400);
      out('ДОСТУП ПОЛУЧЕН', 'accent');
      await sleep(600);
      out('Гид: «Зачем взламывать? Просто отправьте заявку — поездку подберём бесплатно». Наберите zayavka.', 'err');
      out('(Ничего не взломано: это просто анимация. Настоящий взлом — преступление.)', 'dim');
    }
  },

  theme: {
    group: 'характер', usage: 'theme [horizon|retro|cyber]', desc: 'сменить оформление',
    run({ io, out, err }, args) {
      const themes = ['horizon', 'retro', 'cyber'];
      if (!args[0]) { out('Темы: ' + themes.map((t) => (t === io.theme ? '[' + t + ']' : t)).join('  ')); return; }
      if (!io.setTheme(args[0])) return err('theme: нет такой темы. Есть: ' + themes.join(', '));
      out({ horizon: 'Цвета сайта: озеро и абрикосовый закат.', retro: 'Зелёный монитор, как в 1985-м. Горы те же.', cyber: 'Неоновый Бишкек будущего.' }[args[0]], 'ok');
    }
  },

  zayavka: {
    group: 'характер', usage: 'zayavka', desc: 'как заказать поездку',
    run({ out, io }) {
      const site = io.siteUrl || '';
      out('Поездку под ваши даты и настроение собирает живой человек из команды.', 'accent');
      out('1. Откройте планировщик: ' + site + '/#planner');
      out('2. Выберите длительность (3, 5 или 7 дней) и настроение (озёра, тропы, культура).');
      out('3. Нажмите «Отправить запрос» — мы ответим по указанному контакту.');
      out('Идеи маршрутов есть и здесь: ls ~/marshruty', 'dim');
    }
  },

  sayt: {
    group: 'характер', usage: 'sayt', desc: 'адрес сайта Travel Horizon',
    run({ out, io }) { out((io.siteUrl || '') + '/'); }
  },

  // ---- пасхалки (не видны в help) ----
  sudo: {
    hidden: true, group: '', usage: 'sudo', desc: '',
    run({ out, err }, args) {
      if (args[0] === 'пожалуйста' || args[0] === 'please' || args[0] === 'суранам') out('Вежливо — это хорошо. Но в горах главный всё равно не вы, а погода.', 'ok');
      else err('В горах главный — погода. Ни вы, ни я. Попробуйте вежливо.');
    }
  },
  exit: { hidden: true, group: '', usage: 'exit', desc: '', run({ out }) { out('Уже уезжаете? А бешбармак на дорожку?', 'accent'); } },
  vim: { hidden: true, group: '', usage: 'vim', desc: '', run({ out }) { out('Из vim выбраться сложнее, чем из Ала-Арчи без карты. Не рискуйте.', 'accent'); } },
  ping: { hidden: true, group: '', usage: 'ping', desc: '', run({ out }) { out('Связь в горах так себе. Поднимитесь на перевал и попробуйте снова.', 'accent'); } },
  salam: { hidden: true, group: '', usage: 'salam', desc: '', run({ out }) { out('Салам алейкум! Кош келиңиз — добро пожаловать!', 'accent'); } }
};

// rm -rf / — отдельная пасхалка поверх обычного rm.
export function wrapRm(rm) {
  return Object.assign({}, rm, {
    run(ctx, args) {
      const { flags, rest } = splitFlags(args);
      if (flags.has('r') && rest.some((p) => p === '/' || p === '/*')) {
        ctx.out('Горы так просто не удалить. Они тут гораздо дольше нас с вами.', 'err');
        ctx.out('(В этом терминале ничего настоящего не удаляется: файлы — просто объект в памяти браузера.)', 'dim');
        return;
      }
      return rm.run(ctx, args);
    }
  });
}
