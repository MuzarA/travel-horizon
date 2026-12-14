// Стартовое дерево файлов. Тексты берутся с сайта Travel Horizon (window.TH из /translations.js и /catalog.js),
// поэтому направления, маршруты и советы в терминале всегда те же, что на сайте.
import { dir, file } from './fs.js';
import { questTree } from './quest.js';

const LANG = 'ru';

function placeText(p, meta) {
  return [
    p.name.toUpperCase(),
    '',
    p.short,
    '',
    p.story,
    '',
    'Что посмотреть:',
    ...(p.highlights || []).map((h) => '  • ' + h),
    '',
    'Сезон: ' + p.season,
    'Откуда ехать: ' + p.gateway,
    meta && meta.altitude ? 'Высота: ' + meta.altitude.replace(',', ' ').replace(/ m$/, ' м') : ''
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n') + '\n';
}

function routeText(id, r, TH) {
  const days = id.split('-')[1];
  const mood = { lakes: 'озёра и отдых', trails: 'тропы и горы', culture: 'культура и люди' }[id.split('-')[0]] || '';
  return [
    r.title.toUpperCase(),
    days + ' дн. · ' + mood + ' · сезон: ' + r.season,
    '',
    r.text,
    '',
    'Остановки:',
    ...r.stops.map((s, i) => '  ' + (i + 1) + '. ' + s[0] + ' — ' + s[1]),
    '',
    'Хотите такую поездку? Наберите zayavka.'
  ].join('\n') + '\n';
}

function slugify(s) {
  const map = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya', ь: '', ъ: '' };
  return s.toLowerCase().split('').map((c) => (c in map ? map[c] : c)).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function initialTree(TH = globalThis.TH) {
  const places = TH && TH.places && TH.places[LANG];
  const routes = TH && TH.routes && TH.routes[LANG];
  const before = TH && TH.before && TH.before[LANG];
  const faq = TH && TH.faq && TH.faq[LANG];

  const napravleniya = {};
  if (places) {
    for (const [slug, p] of Object.entries(places)) {
      const meta = (TH.catalog || []).find((c) => c.slug === slug);
      napravleniya[slug + '.txt'] = file(placeText(p, meta));
    }
  } else {
    napravleniya['net-dannyh.txt'] = file('Данные сайта не загрузились. Откройте терминал на сайте Travel Horizon.\n');
  }

  const marshruty = {};
  if (routes) for (const [id, r] of Object.entries(routes)) marshruty[id + '.txt'] = file(routeText(id, r, TH));

  const pered = {};
  if (before) before.forEach((b, i) => {
    pered[(i + 1) + '-' + slugify(b.title) + '.txt'] = file(b.title.toUpperCase() + '\n\n' + b.text + '\n' + (b.link ? '\nОфициальный портал: ' + b.link + '\n' : ''));
  });

  return dir({
    home: dir({
      traveller: dir({
        'readme.txt': file(
          'Салам, путешественник! Это терминал Travel Horizon.\n\n' +
          'Здесь всё, что есть на сайте, только в виде папок и файлов:\n' +
          '  napravleniya/     места Кыргызстана (ls napravleniya)\n' +
          '  marshruty/        готовые идеи поездок на 3, 5 и 7 дней\n' +
          '  pered-poezdkoy/   визы, деньги, связь, безопасность\n' +
          '  voprosy.txt       частые вопросы\n\n' +
          'Ходить по папкам — cd, смотреть — ls, читать — cat. Все команды — help.\n' +
          'А ещё один турист потерял паспорт. Поможете? Наберите kvest.\n'
        ),
        napravleniya: dir(napravleniya),
        marshruty: dir(marshruty),
        'pered-poezdkoy': dir(pered),
        'voprosy.txt': file(faq ? faq.map(([q, a]) => '— ' + q + '\n  ' + a).join('\n\n') + '\n' : 'Вопросы — на сайте, раздел «Перед поездкой».\n'),
        foto: dir({
          'yurta.txt': file(
            '            /\\\n' +
            '        ___/  \\___\n' +
            '      /    ____    \\\n' +
            '     /____/    \\____\\\n' +
            '     |    | /\\ |    |\n' +
            '     |____|/__\\|____|   Юрта на Сон-Куле, июль.\n' +
            '  ~~~~~~~~~~~~~~~~~~~~~~  Вечером +8, ночью звёзды.\n'
          ),
          '.zakat_na_issyk_kule.txt': file('Секретный кадр: закат на южном берегу Иссык-Куля.\nГид просит не говорить, с какой именно скалы снято. Это его место.\n')
        }),
        '.sekret': file(
          'Нашли секретный файл гида!\n\n' +
          'Пароль от Wi-Fi в юрточном лагере: wifi-ne-nuzhen-smotri-na-zvezdy\n' +
          'Лучшие боорсоки — у тёти Гульмиры в Кочкорке. Только тсс.\n' +
          'Самый честный прогноз погоды в горах — посмотреть на небо.\n'
        ),
        kvest: questTree()
      })
    }),
    etc: dir({
      motd: file('Совет дня: в горах даже летом возьмите тёплую куртку. Погода меняется за час.\n'),
      passwd: file('traveller:x:1000:1000:Путешественник:/home/traveller:/bin/chai\n# Паролей тут нет. Гид не глупый.\n')
    }),
    tmp: dir({})
  });
}
