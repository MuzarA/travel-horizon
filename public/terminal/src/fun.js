// Уровень 2: характер. Бабушкины команды и пасхалки.
import { splitFlags } from './parser.js';

export const SAYINGS = [
  'Без труда не выловишь и рыбку из пруда. А без шапки — простудишься.',
  'Ешь, пока горячее. Компьютер подождёт.',
  'Кто рано встаёт — тому пирожки достаются.',
  'Семь раз отмерь — один раз rm.',
  'Не плюй в колодец — пригодится воды напиться. И не пиши пароль на бумажке.',
  'Делу время — потехе час. Уроки сделал?',
  'Терпение и труд всё перетрут. Даже баги.',
  'Тише едешь — дальше будешь. Особенно по Бишкеку в час пик.',
  'Утро вечера мудренее. Ложись спать, программист.',
  'Лучше синица в руках, чем коммит без теста.',
  'Сделал дело — сделай git commit.',
  'Худой мир лучше доброй ссоры. С компилятором тоже.'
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

export function catSay(text) {
  const lines = wrap(text || 'Мяу.', 32);
  const w = Math.max(...lines.map((l) => l.length));
  const top = ' ' + '_'.repeat(w + 2);
  const bottom = ' ' + '-'.repeat(w + 2);
  let body;
  if (lines.length === 1) body = ['< ' + lines[0].padEnd(w) + ' >'];
  else body = lines.map((l, i) => {
    const [a, b] = i === 0 ? ['/', '\\'] : i === lines.length - 1 ? ['\\', '/'] : ['|', '|'];
    return a + ' ' + l.padEnd(w) + ' ' + b;
  });
  return [top, ...body, bottom,
    '      \\    /\\_/\\',
    '       \\  ( o.o )',
    '           > ^ <    Мурка',
    '          /  |  \\'].join('\n');
}

const TEA = [
  '      (  )   (   )  )',
  '       ) (   )  (  (',
  '       ( )  (    ) )',
  '     _____________',
  '    <_____________> ___',
  '    |             |/ _ \\',
  '    |   ЧАЙ  С    | | | |',
  '    |   МЯТОЙ     |_| | |',
  ' ___|             |\\___/',
  '/    \\___________/    \\',
  '\\_____________________/'
].join('\n');

export const funCommands = {
  fortune: {
    group: 'бабушкино', usage: 'fortune', desc: 'бабушкина мудрость дня',
    run({ out }) { out(SAYINGS[Math.floor(Math.random() * SAYINGS.length)], 'accent'); }
  },

  cowsay: {
    group: 'бабушкино', usage: 'cowsay текст', desc: 'кошка Мурка повторит (коровы у бабушки нет)',
    run({ out }, args) { out(catSay(args.join(' ') || 'Мяу. Покорми меня.'), 'art'); }
  },

  coffee: {
    group: 'бабушкино', usage: 'coffee', desc: 'попросить кофе',
    async run({ out, sleep, io }) {
      out('Кофе? В твоём возрасте? Сердце посадишь!', 'err');
      await sleep(600);
      out('Вот тебе чай. С мятой. И варенье бери.', 'ok');
      await sleep(400);
      out(TEA, 'art');
      if (io.theme !== 'babushka') out('(наливаю в любимую кружку, даже в теме ' + io.theme + ')', 'dim');
    }
  },

  hack: {
    group: 'бабушкино', usage: 'hack [цель]', desc: '«взломать» что-нибудь (понарошку)',
    async run({ io, sleep, out }, args) {
      const target = args.join(' ') || 'Пентагон';
      const steps = [
        'Подключаюсь к ' + target + '...',
        'Обхожу файрвол бабушкиным спицами...',
        'Подбираю пароль: 123456... qwerty... pirozhki...',
        'Скачиваю секретные рецепты...'
      ];
      for (const s of steps) { out(s, 'ok'); await sleep(450); }
      const bar = io.print('[          ] 0%', 'ok');
      for (let i = 1; i <= 10; i++) {
        await sleep(120);
        if (bar && bar.set) bar.set('[' + '█'.repeat(i) + ' '.repeat(10 - i) + '] ' + i * 10 + '%');
      }
      await sleep(400);
      out('ДОСТУП ПОЛУЧЕН', 'accent');
      await sleep(700);
      out('Бабушка: «Это ещё что за хакерство?! А ну марш уроки делать!»', 'err');
      out('(Ничего не взломано: это просто анимация. Настоящий взлом — преступление.)', 'dim');
    }
  },

  theme: {
    group: 'бабушкино', usage: 'theme [babushka|retro|cyber]', desc: 'сменить оформление',
    run({ io, out, err }, args) {
      const themes = ['babushka', 'retro', 'cyber'];
      if (!args[0]) { out('Темы: ' + themes.map((t) => (t === io.theme ? '[' + t + ']' : t)).join('  ')); return; }
      if (!io.setTheme(args[0])) return err('theme: нет такой темы. Есть: ' + themes.join(', '));
      out({ babushka: 'Уютно, как дома. Накрыла салфеточкой.', retro: 'Как в 1985-м. Только без очереди за колбасой.', cyber: 'Внучек сказал, так модно. Ничего не видно, но модно.' }[args[0]], 'ok');
    }
  },

  // ---- пасхалки (не видны в help) ----
  sudo: {
    hidden: true, group: '', usage: 'sudo', desc: '',
    run({ out, err }, args) {
      if (args[0] === 'пожалуйста' || args[0] === 'please') out('Ну раз вежливо попросил... всё равно нет. Но молодец, что вежливо.', 'ok');
      else err('Бабушка не разрешает. Скажи волшебное слово.');
    }
  },
  exit: { hidden: true, group: '', usage: 'exit', desc: '', run({ out }) { out('Куда собрался? А покушать на дорожку?', 'accent'); } },
  vim: { hidden: true, group: '', usage: 'vim', desc: '', run({ out }) { out('Ой, внучек, я туда один раз зашла — до сих пор выйти не могу. Не надо.', 'accent'); } },
  babushka: { hidden: true, group: '', usage: 'babushka', desc: '', run({ out }) { out('Я тут, родной. Ты поел?', 'accent'); } },
  ping: { hidden: true, group: '', usage: 'ping', desc: '', run({ out }) { out('Алло? Алло! Тебя плохо слышно. Перезвони.', 'accent'); } }
};

// rm -rf / — отдельная пасхалка поверх обычного rm.
export function wrapRm(rm) {
  return Object.assign({}, rm, {
    run(ctx, args) {
      const { flags, rest } = splitFlags(args);
      if (flags.has('r') && rest.some((p) => p === '/' || p === '/*')) {
        ctx.out('Ишь чего удумал! Всё бабушкино добро удалить? Ремня захотел?', 'err');
        ctx.out('(В этом терминале ничего настоящего не удаляется: файлы — просто объект в памяти браузера.)', 'dim');
        return;
      }
      return rm.run(ctx, args);
    }
  });
}
