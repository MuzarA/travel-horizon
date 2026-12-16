/* Frontend for the TravelHorizon API (https://travelhorizon-1.onrender.com/api-docs/).
   That API accepts only same-origin requests, so every call goes to /api/th1/* on this site,
   and the server forwards it (lib/app.js, th1Proxy). All API data is shown as text (textContent / esc). */
(function () {
  'use strict';

  var API = '/api/th1';
  var LANGS = ['ru', 'en', 'ky'];
  var T = {
    ru: {
      nav: { tours: 'Туры', experiences: 'Впечатления', contact: 'Заявка', login: 'Войти', register: 'Регистрация', account: 'Кабинет' },
      heroKicker: 'Кыргызстан · туры и впечатления', heroTitle: 'Горы, озёра и юрты — выберите свою поездку',
      heroText: 'Туры и впечатления из каталога TravelHorizon. Выберите поездку, оставьте заявку — команда ответит на почту.',
      seeTours: 'Смотреть туры', leaveRequest: 'Оставить заявку',
      toursTitle: 'Туры', toursLead: 'Поездки на день и больше: маршрут, что входит и цена.',
      expTitle: 'Впечатления', expLead: 'Короткие активности у местных: верховая езда, юрта, кухня, беркутчи.',
      all: 'Все', tagNames: { trekking: 'треккинг', water: 'вода', culture: 'культура' },
      topicNames: { horse: 'лошади', yurt: 'юрта', trek: 'треккинг', canyon: 'каньоны', food: 'еда', eagle: 'беркут' },
      includes: 'Что входит', request: 'Заявка на этот тур', more: 'Подробнее', photo: 'Фото',
      noCatalog: 'Каталог пока пуст.', loadFailed: 'Не удалось загрузить каталог.', retry: 'Повторить',
      waking: 'Сервер TravelHorizon на Render просыпается — это может занять до минуты…',
      down: 'Сервер TravelHorizon не отвечает. Попробуйте через минуту.',
      contactTitle: 'Заявка', contactLead: 'Расскажите, что хотите — команда TravelHorizon ответит на почту.',
      name: 'Ваше имя', email: 'Эл. почта', tour: 'Тур', anyTour: 'Пока не выбрал(а)', travelers: 'Сколько путешественников',
      interest: 'Что интересует', message: 'Сообщение', send: 'Отправить заявку', sending: 'Отправляем…',
      sentOk: 'Заявка отправлена! Ответ придёт на почту.', signedAs: 'Вы вошли как {name} — заявка уйдёт от вашего аккаунта.',
      interests: { general: 'Общий вопрос', experience: 'Впечатления', horse: 'Верховая езда', yurt: 'Юрта', food: 'Еда', trek: 'Треккинг', canyon: 'Каньоны', eagle: 'Беркутчи', partner: 'Сотрудничество' },
      regTitle: 'Регистрация', regLead: 'После регистрации на почту придёт 6-значный код.',
      password: 'Пароль', passHint: 'Не меньше 12 символов', create: 'Создать аккаунт', creating: 'Создаём…',
      loginTitle: 'Вход', loginLead: 'Почта и пароль от аккаунта TravelHorizon.', signIn: 'Войти', signingIn: 'Входим…',
      haveAcc: 'Уже есть аккаунт?', noAcc: 'Нет аккаунта?', forgot: 'Забыли пароль?',
      verifyTitle: 'Подтвердите почту', verifyLead: 'Мы отправили 6-значный код на {email}. Проверьте входящие и «Спам».',
      code: 'Код из письма', confirm: 'Подтвердить', resend: 'Отправить код ещё раз', resent: 'Новый код отправлен.',
      resendWait: 'Новый код можно запросить через {s} с.', otherEmail: 'Другая почта',
      forgotTitle: 'Сброс пароля', forgotLead: 'Пришлём на почту ссылку для нового пароля.', sendLink: 'Отправить ссылку',
      linkSent: 'Если аккаунт с этой почтой есть, ссылка уже в письме. Скопируйте её и вставьте на странице «Новый пароль».', haveLink: 'У меня есть ссылка из письма',
      resetTitle: 'Новый пароль', resetLead: 'Вставьте ссылку из письма (или код из неё) и придумайте новый пароль.',
      resetLink: 'Ссылка или код из письма', newPass: 'Новый пароль', save: 'Сохранить пароль', resetOk: 'Пароль изменён. Теперь войдите с новым паролем.',
      badLink: 'В ссылке не найден код. Скопируйте ссылку из письма целиком.',
      accTitle: 'Кабинет', hello: 'Здравствуйте, {name}!', logout: 'Выйти', toRequest: 'Оставить заявку',
      invalid: 'Проверьте отмеченные поля.', network: 'Нет связи с сервером. Попробуйте ещё раз.',
      tooMany: 'Слишком много попыток. Подождите немного.', timeout: 'Сервер TravelHorizon не ответил вовремя (он мог «спать»). Попробуйте ещё раз.',
      foot: 'Фронтенд для TravelHorizon API. Данные о турах и аккаунты — на сервере TravelHorizon (Render).'
    },
    en: {
      nav: { tours: 'Tours', experiences: 'Experiences', contact: 'Request', login: 'Sign in', register: 'Sign up', account: 'Account' },
      heroKicker: 'Kyrgyzstan · tours and experiences', heroTitle: 'Mountains, lakes and yurts — pick your trip',
      heroText: 'Tours and experiences from the TravelHorizon catalog. Pick a trip, send a request — the team replies by e-mail.',
      seeTours: 'See tours', leaveRequest: 'Send a request',
      toursTitle: 'Tours', toursLead: 'Day trips and longer: route, what is included and the price.',
      expTitle: 'Experiences', expLead: 'Short activities with locals: horse riding, a yurt, food, eagle hunters.',
      all: 'All', tagNames: { trekking: 'trekking', water: 'water', culture: 'culture' },
      topicNames: { horse: 'horses', yurt: 'yurt', trek: 'trekking', canyon: 'canyons', food: 'food', eagle: 'eagle' },
      includes: 'What is included', request: 'Request this tour', more: 'More', photo: 'Photo',
      noCatalog: 'The catalog is empty for now.', loadFailed: 'Could not load the catalog.', retry: 'Try again',
      waking: 'The TravelHorizon server on Render is waking up — this can take up to a minute…',
      down: 'The TravelHorizon server does not answer. Please try again in a minute.',
      contactTitle: 'Request', contactLead: 'Tell us what you would like — the TravelHorizon team replies by e-mail.',
      name: 'Your name', email: 'E-mail', tour: 'Tour', anyTour: 'Not decided yet', travelers: 'Number of travellers',
      interest: 'Interested in', message: 'Message', send: 'Send request', sending: 'Sending…',
      sentOk: 'Request sent! The reply will come by e-mail.', signedAs: 'Signed in as {name} — the request goes from your account.',
      interests: { general: 'General question', experience: 'Experiences', horse: 'Horse riding', yurt: 'Yurt', food: 'Food', trek: 'Trekking', canyon: 'Canyons', eagle: 'Eagle hunters', partner: 'Partnership' },
      regTitle: 'Sign up', regLead: 'After signing up you get a 6-digit code by e-mail.',
      password: 'Password', passHint: 'At least 12 characters', create: 'Create account', creating: 'Creating…',
      loginTitle: 'Sign in', loginLead: 'E-mail and password of your TravelHorizon account.', signIn: 'Sign in', signingIn: 'Signing in…',
      haveAcc: 'Already have an account?', noAcc: 'No account yet?', forgot: 'Forgot your password?',
      verifyTitle: 'Confirm your e-mail', verifyLead: 'We sent a 6-digit code to {email}. Check your inbox and spam.',
      code: 'Code from the e-mail', confirm: 'Confirm', resend: 'Send a new code', resent: 'A new code is on its way.',
      resendWait: 'You can ask for a new code in {s} s.', otherEmail: 'Use another e-mail',
      forgotTitle: 'Reset password', forgotLead: 'We will e-mail you a link to set a new password.', sendLink: 'Send link',
      linkSent: 'If an account with this e-mail exists, the link is in your inbox. Copy it and paste it on the "New password" page.', haveLink: 'I have the link from the e-mail',
      resetTitle: 'New password', resetLead: 'Paste the link from the e-mail (or the code in it) and choose a new password.',
      resetLink: 'Link or code from the e-mail', newPass: 'New password', save: 'Save password', resetOk: 'Password changed. Sign in with the new password.',
      badLink: 'No code found in the link. Copy the whole link from the e-mail.',
      accTitle: 'Account', hello: 'Hello, {name}!', logout: 'Sign out', toRequest: 'Send a request',
      invalid: 'Please check the marked fields.', network: 'Could not reach the server. Please try again.',
      tooMany: 'Too many tries. Please wait a little.', timeout: 'The TravelHorizon server did not answer in time (it may have been asleep). Please try again.',
      foot: 'Frontend for the TravelHorizon API. Tours and accounts live on the TravelHorizon server (Render).'
    },
    ky: {
      nav: { tours: 'Турлар', experiences: 'Таасирлер', contact: 'Өтүнмө', login: 'Кирүү', register: 'Катталуу', account: 'Кабинет' },
      heroKicker: 'Кыргызстан · турлар жана таасирлер', heroTitle: 'Тоолор, көлдөр жана боз үйлөр — сапарыңызды тандаңыз',
      heroText: 'TravelHorizon каталогундагы турлар жана таасирлер. Сапарды тандап, өтүнмө калтырыңыз — команда почта аркылуу жооп берет.',
      seeTours: 'Турларды көрүү', leaveRequest: 'Өтүнмө калтыруу',
      toursTitle: 'Турлар', toursLead: 'Бир күндүк жана андан узак сапарлар: маршрут, эмне кирет жана баасы.',
      expTitle: 'Таасирлер', expLead: 'Жергиликтүүлөр менен кыска иш-чаралар: ат минүү, боз үй, тамак, бүркүтчүлөр.',
      all: 'Баары', tagNames: { trekking: 'треккинг', water: 'суу', culture: 'маданият' },
      topicNames: { horse: 'аттар', yurt: 'боз үй', trek: 'треккинг', canyon: 'капчыгайлар', food: 'тамак', eagle: 'бүркүт' },
      includes: 'Эмне кирет', request: 'Бул турга өтүнмө', more: 'Кененирээк', photo: 'Сүрөт',
      noCatalog: 'Каталог азырынча бош.', loadFailed: 'Каталог жүктөлгөн жок.', retry: 'Кайра аракет',
      waking: 'Render\'деги TravelHorizon сервери ойгонуп жатат — бир мүнөткө чейин созулушу мүмкүн…',
      down: 'TravelHorizon сервери жооп бербей жатат. Бир мүнөттөн кийин кайталаңыз.',
      contactTitle: 'Өтүнмө', contactLead: 'Эмне каалап жатканыңызды жазыңыз — TravelHorizon командасы почта аркылуу жооп берет.',
      name: 'Атыңыз', email: 'Электрондук почта', tour: 'Тур', anyTour: 'Азырынча тандай элекмин', travelers: 'Саякатчылардын саны',
      interest: 'Эмне кызыктырат', message: 'Билдирүү', send: 'Өтүнмө жөнөтүү', sending: 'Жөнөтүлүүдө…',
      sentOk: 'Өтүнмө жөнөтүлдү! Жооп почтага келет.', signedAs: 'Сиз {name} катары кирдиңиз — өтүнмө аккаунтуңуздан кетет.',
      interests: { general: 'Жалпы суроо', experience: 'Таасирлер', horse: 'Ат минүү', yurt: 'Боз үй', food: 'Тамак', trek: 'Треккинг', canyon: 'Капчыгайлар', eagle: 'Бүркүтчүлөр', partner: 'Кызматташтык' },
      regTitle: 'Катталуу', regLead: 'Катталгандан кийин почтаңызга 6 сандан турган код келет.',
      password: 'Сырсөз', passHint: 'Кеминде 12 белги', create: 'Аккаунт түзүү', creating: 'Түзүлүүдө…',
      loginTitle: 'Кирүү', loginLead: 'TravelHorizon аккаунтуңуздун почтасы жана сырсөзү.', signIn: 'Кирүү', signingIn: 'Кирүүдө…',
      haveAcc: 'Аккаунтуңуз барбы?', noAcc: 'Аккаунтуңуз жокпу?', forgot: 'Сырсөздү унуттуңузбу?',
      verifyTitle: 'Почтаңызды ырастаңыз', verifyLead: '{email} дарегине 6 сандан турган код жөнөттүк. Кирүүчү каттарды жана «Спамды» текшериңиз.',
      code: 'Каттагы код', confirm: 'Ырастоо', resend: 'Кодду кайра жөнөтүү', resent: 'Жаңы код жөнөтүлдү.',
      resendWait: 'Жаңы кодду {s} секунддан кийин сурасаңыз болот.', otherEmail: 'Башка почта',
      forgotTitle: 'Сырсөздү калыбына келтирүү', forgotLead: 'Жаңы сырсөз үчүн почтаңызга шилтеме жөнөтөбүз.', sendLink: 'Шилтеме жөнөтүү',
      linkSent: 'Бул почта менен аккаунт болсо, шилтеме катта. Аны көчүрүп, «Жаңы сырсөз» барагына коюңуз.', haveLink: 'Менде каттагы шилтеме бар',
      resetTitle: 'Жаңы сырсөз', resetLead: 'Каттагы шилтемени (же андагы кодду) коюп, жаңы сырсөз ойлоп табыңыз.',
      resetLink: 'Каттагы шилтеме же код', newPass: 'Жаңы сырсөз', save: 'Сырсөздү сактоо', resetOk: 'Сырсөз өзгөрдү. Эми жаңы сырсөз менен кириңиз.',
      badLink: 'Шилтемеде код табылган жок. Каттагы шилтемени толугу менен көчүрүңүз.',
      accTitle: 'Кабинет', hello: 'Саламатсызбы, {name}!', logout: 'Чыгуу', toRequest: 'Өтүнмө калтыруу',
      invalid: 'Белгиленген талааларды текшериңиз.', network: 'Сервер менен байланыш жок. Кайра аракет кылыңыз.',
      tooMany: 'Аракет өтө көп. Бир аз күтө туруңуз.', timeout: 'TravelHorizon сервери убагында жооп берген жок (уктап калган болушу мүмкүн). Кайра аракет кылыңыз.',
      foot: 'TravelHorizon API үчүн фронтенд. Турлар жана аккаунттар TravelHorizon серверинде (Render).'
    }
  };

  var state = { lang: 'ru', catalog: null, catalogError: false, customer: null, meChecked: false, csrf: null,
    pendingEmail: '', tourFilter: 'all', expFilter: 'all', presetTour: '', flash: null };

  /* ------------------------------------------------------------- helpers */
  function t() { return T[state.lang]; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function safeUrl(u) { try { var x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch (e) { return ''; } }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }
  function $(sel, root) { return (root || document).querySelector(sel); }

  var statusEl = document.getElementById('api-status');
  var slowTimer = null, inFlight = 0;
  function showStatus(text, kind) { statusEl.textContent = text; statusEl.className = 'api-status' + (kind ? ' ' + kind : ''); statusEl.hidden = !text; }

  // One call to the TravelHorizon API through this site's server.
  function api(method, path, body, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.csrf) headers['X-CSRF-Token'] = opts.csrf;
    inFlight++;
    if (!slowTimer) slowTimer = setTimeout(function () { if (inFlight) showStatus(t().waking, ''); }, 3000);
    return fetch(API + path, { method: method, headers: headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) })
      .then(function (r) {
        return r.text().then(function (txt) {
          var data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
          if (!r.ok) { var err = new Error('http ' + r.status); err.status = r.status; err.body = data || {}; throw err; }
          return data;
        });
      }, function () { var err = new Error('network'); err.status = 0; err.body = {}; throw err; })
      .then(function (d) { done(); return d; }, function (e) { done(); throw e; });
    function done() {
      inFlight--;
      if (!inFlight) { clearTimeout(slowTimer); slowTimer = null; if (statusEl.textContent === t().waking) showStatus('', ''); }
    }
  }
  // Customer methods need a CSRF token that matches the CSRF cookie: GET /customer/csrf first.
  function withCsrf() {
    if (state.csrf) return Promise.resolve(state.csrf);
    return api('GET', '/customer/csrf').then(function (d) { state.csrf = d && d.csrfToken; return state.csrf; });
  }
  function errText(e) {
    var a = t();
    if (!e || e.status === 0) return a.network;
    if (e.status === 504) return a.timeout;
    if (e.status === 502) return a.down;
    if (e.status === 429) return a.tooMany;
    return (e.body && e.body.error) ? String(e.body.error) : a.network;   // the API's own message
  }

  /* --------------------------------------------------------------- views */
  function header() {
    var a = t(), view = route().view;
    var links = [['tours', a.nav.tours], ['experiences', a.nav.experiences], ['contact', a.nav.contact]];
    if (state.customer) links.push(['account', a.nav.account]);
    else links.push(['login', a.nav.login], ['register', a.nav.register]);
    document.getElementById('nav').innerHTML = links.map(function (l) {
      return '<a href="#' + l[0] + '"' + (view === l[0] || (view === 'home' && route().anchor === l[0]) ? ' aria-current="page"' : '') + '>' + esc(l[1]) + '</a>';
    }).join('');
    document.getElementById('langs').innerHTML = LANGS.map(function (l) {
      return '<button type="button" data-lang="' + l + '" aria-pressed="' + (l === state.lang) + '">' + l.toUpperCase() + '</button>';
    }).join('');
    document.getElementById('foot-text').textContent = a.foot;
    document.documentElement.lang = state.lang;
  }

  function f(fields) { return (fields && (fields[state.lang] || fields.en || fields.ru)) || {}; }
  function credit(img) {
    if (!img) return '';
    var src = safeUrl(img.sourceUrl), lic = safeUrl(img.licenseUrl);
    return '<figcaption>' + esc(t().photo) + ': ' + (src ? '<a href="' + esc(src) + '" rel="noopener">' + esc(img.credit) + '</a>' : esc(img.credit)) +
      (img.license ? ' · ' + (lic ? '<a href="' + esc(lic) + '" rel="noopener">' + esc(img.license) + '</a>' : esc(img.license)) : '') + '</figcaption>';
  }
  function picture(img, alt) {
    var u = img && safeUrl(img.url);
    return '<figure>' + (u ? '<img src="' + esc(u) + '" alt="' + esc(alt) + '" loading="lazy" referrerpolicy="no-referrer">' : '') + credit(img) + '</figure>';
  }
  function tourCard(tour) {
    var x = f(tour.fields), a = t();
    return '<article class="card">' + picture(tour.image, x.alt || x.title) +
      '<div class="card-body"><p class="label">' + esc(x.label) + '</p><h3>' + esc(x.title) + '</h3>' +
      '<div class="meta"><span>' + esc(x.location) + '</span><span>' + esc(x.activity) + '</span><span>' + esc(x.season) + '</span></div>' +
      '<p>' + esc(x.description) + '</p>' +
      (x.includes ? '<details><summary>' + esc(a.includes) + '</summary><p>' + esc(x.includes) + '</p></details>' : '') +
      '<div class="tags">' + (tour.tags || []).map(function (g) { return '<span class="tag">' + esc(a.tagNames[g] || g) + '</span>'; }).join('') + '</div>' +
      '<p class="price">' + esc(x.price) + '</p>' +
      '<div class="card-actions"><button class="btn btn-dark" type="button" data-request-tour="' + esc(tour.id) + '">' + esc(a.request) + '</button></div>' +
      '</div></article>';
  }
  function expCard(e) {
    var x = f(e.fields), a = t(), link = safeUrl(e.listingUrl);
    return '<article class="card">' + picture(e.image, x.alt || x.title) +
      '<div class="card-body"><p class="label">' + esc(x.kicker) + '</p><h3>' + esc(x.title) + '</h3>' +
      '<div class="meta"><span>' + esc(x.location) + '</span><span class="tag">' + esc(a.topicNames[e.topic] || e.topic) + '</span></div>' +
      '<p>' + esc(x.copy) + '</p>' +
      (x.includes ? '<details><summary>' + esc(a.includes) + '</summary><p>' + esc(x.includes) + '</p></details>' : '') +
      '<p class="price">' + esc(x.price) + '</p>' +
      '<div class="card-actions">' + (link ? '<a class="btn btn-ghost" href="' + esc(link) + '" rel="noopener" target="_blank">' + esc(a.more) + ' ↗</a>' : '') +
      '<button class="btn btn-dark" type="button" data-request-exp="' + esc(e.topic) + '">' + esc(a.leaveRequest) + '</button></div>' +
      '</div></article>';
  }
  function filterBar(kind, values, names, current) {
    if (values.length < 2) return '';
    return '<div class="filters" role="group">' + ['all'].concat(values).map(function (v) {
      return '<button type="button" data-filter="' + kind + '" data-value="' + esc(v) + '" aria-pressed="' + (v === current) + '">' + esc(v === 'all' ? t().all : (names[v] || v)) + '</button>';
    }).join('') + '</div>';
  }
  function catalogBlock(kind) {
    var a = t();
    if (state.catalogError) return '<div class="empty">' + esc(a.loadFailed) + ' <button class="btn-link" type="button" data-reload>' + esc(a.retry) + '</button></div>';
    if (!state.catalog) return '<div class="grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>';
    var list = state.catalog[kind] || [];
    if (!list.length) return '<div class="empty">' + esc(a.noCatalog) + '</div>';
    if (kind === 'tours') {
      var tags = []; list.forEach(function (x) { (x.tags || []).forEach(function (g) { if (tags.indexOf(g) < 0) tags.push(g); }); });
      var shown = state.tourFilter === 'all' ? list : list.filter(function (x) { return (x.tags || []).indexOf(state.tourFilter) >= 0; });
      return filterBar('tours', tags, a.tagNames, state.tourFilter) + '<div class="grid">' + shown.map(tourCard).join('') + '</div>';
    }
    var topics = []; list.forEach(function (x) { if (topics.indexOf(x.topic) < 0) topics.push(x.topic); });
    var shownE = state.expFilter === 'all' ? list : list.filter(function (x) { return x.topic === state.expFilter; });
    return filterBar('experiences', topics, a.topicNames, state.expFilter) + '<div class="grid">' + shownE.map(expCard).join('') + '</div>';
  }
  function field(name, label, type, extra, hint) {
    return '<div class="field"><label for="f-' + name + '">' + esc(label) + '</label><input id="f-' + name + '" name="' + name + '" type="' + type + '"' + (extra || '') + '>' +
      (hint ? '<p class="hint">' + esc(hint) + '</p>' : '') + '</div>';
  }
  function contactForm() {
    var a = t(), c = state.customer;
    var tours = (state.catalog && state.catalog.tours) || [];
    return '<form class="f" data-form="contact" novalidate>' +
      (c ? '<p class="status info">' + esc(fmt(a.signedAs, { name: c.name })) + '</p>' : '') +
      '<div class="row2">' + field('name', a.name, 'text', ' maxlength="100" autocomplete="name" required' + (c ? ' value="' + esc(c.name) + '"' : '')) +
      field('email', a.email, 'email', ' maxlength="254" autocomplete="email" inputmode="email" required' + (c ? ' value="' + esc(c.email) + '"' : '')) + '</div>' +
      '<div class="row2"><div class="field"><label for="f-tour">' + esc(a.tour) + '</label><select id="f-tour" name="tour"><option value="">' + esc(a.anyTour) + '</option>' +
      tours.map(function (x) { return '<option value="' + esc(x.id) + '"' + (state.presetTour === x.id ? ' selected' : '') + '>' + esc(f(x.fields).title) + '</option>'; }).join('') + '</select></div>' +
      field('travelers', a.travelers, 'number', ' min="1" max="50" step="1" value="2" required') + '</div>' +
      '<div class="field"><label for="f-interest">' + esc(a.interest) + '</label><select id="f-interest" name="interest">' +
      Object.keys(a.interests).map(function (k) { return '<option value="' + k + '"' + (state.presetInterest === k ? ' selected' : '') + '>' + esc(a.interests[k]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="f-message">' + esc(a.message) + '</label><textarea id="f-message" name="message" maxlength="2000"></textarea></div>' +
      '<div><button class="btn btn-primary" type="submit">' + esc(a.send) + '</button></div><div class="status" role="status" aria-live="polite"></div></form>';
  }
  function homeView() {
    var a = t();
    return '<section class="hero"><div class="wrap"><p class="kicker">' + esc(a.heroKicker) + '</p><h1>' + esc(a.heroTitle) + '</h1><p>' + esc(a.heroText) + '</p>' +
      '<div class="actions"><a class="btn btn-primary" href="#tours">' + esc(a.seeTours) + '</a><a class="btn btn-ghost" href="#contact">' + esc(a.leaveRequest) + '</a></div></div></section>' +
      '<section class="block" id="tours"><div class="wrap"><h2>' + esc(a.toursTitle) + '</h2><p class="lead">' + esc(a.toursLead) + '</p>' + catalogBlock('tours') + '</div></section>' +
      '<section class="block alt-bg" id="experiences"><div class="wrap"><h2>' + esc(a.expTitle) + '</h2><p class="lead">' + esc(a.expLead) + '</p>' + catalogBlock('experiences') + '</div></section>' +
      '<section class="block" id="contact"><div class="wrap"><h2>' + esc(a.contactTitle) + '</h2><p class="lead">' + esc(a.contactLead) + '</p><div class="panel">' + contactForm() + '</div></div></section>';
  }
  function page(title, lead, inner) {
    var fl = state.flash; state.flash = null;
    return '<section class="page-head"><div class="wrap"><h1>' + esc(title) + '</h1>' + (lead ? '<p>' + esc(lead) + '</p>' : '') + '</div></section>' +
      '<section class="block"><div class="wrap"><div class="panel narrow">' + (fl ? '<p class="status ' + fl.kind + '">' + esc(fl.text) + '</p>' : '') + inner + '</div></div></section>';
  }
  var status = '<div class="status" role="status" aria-live="polite"></div>';
  function registerView() {
    var a = t();
    return page(a.regTitle, a.regLead, '<form class="f" data-form="register" novalidate>' +
      field('name', a.name, 'text', ' maxlength="100" autocomplete="name" required') +
      field('email', a.email, 'email', ' maxlength="254" autocomplete="email" inputmode="email" required') +
      field('password', a.password, 'password', ' minlength="12" maxlength="1024" autocomplete="new-password" required', a.passHint) +
      '<div><button class="btn btn-primary" type="submit">' + esc(a.create) + '</button></div>' + status + '</form>' +
      '<p class="alt-link">' + esc(a.haveAcc) + ' <a href="#login">' + esc(a.nav.login) + '</a></p>');
  }
  function loginView() {
    var a = t();
    return page(a.loginTitle, a.loginLead, '<form class="f" data-form="login" novalidate>' +
      field('email', a.email, 'email', ' maxlength="254" autocomplete="email" inputmode="email" required' + (state.pendingEmail ? ' value="' + esc(state.pendingEmail) + '"' : '')) +
      field('password', a.password, 'password', ' maxlength="1024" autocomplete="current-password" required') +
      '<div><button class="btn btn-primary" type="submit">' + esc(a.signIn) + '</button></div>' + status + '</form>' +
      '<p class="alt-link"><a href="#forgot">' + esc(a.forgot) + '</a></p><p class="alt-link">' + esc(a.noAcc) + ' <a href="#register">' + esc(a.nav.register) + '</a></p>');
  }
  function verifyView() {
    var a = t();
    if (!state.pendingEmail) return registerView();
    return page(a.verifyTitle, fmt(a.verifyLead, { email: state.pendingEmail }), '<form class="f" data-form="verify" novalidate>' +
      field('code', a.code, 'text', ' inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" class="code-input" required') +
      '<div class="btn-row"><button class="btn btn-primary" type="submit">' + esc(a.confirm) + '</button>' +
      '<button class="btn btn-ghost" type="button" data-resend>' + esc(a.resend) + '</button></div>' + status + '</form>' +
      '<p class="alt-link"><a href="#register">' + esc(a.otherEmail) + '</a></p>');
  }
  function forgotView() {
    var a = t();
    return page(a.forgotTitle, a.forgotLead, '<form class="f" data-form="forgot" novalidate>' +
      field('email', a.email, 'email', ' maxlength="254" autocomplete="email" inputmode="email" required') +
      '<div><button class="btn btn-primary" type="submit">' + esc(a.sendLink) + '</button></div>' + status + '</form>' +
      '<p class="alt-link"><a href="#reset">' + esc(a.haveLink) + '</a></p>');
  }
  function resetView() {
    var a = t();
    return page(a.resetTitle, a.resetLead, '<form class="f" data-form="reset" novalidate>' +
      field('token', a.resetLink, 'text', ' autocomplete="off" spellcheck="false" required') +
      field('password', a.newPass, 'password', ' minlength="12" maxlength="1024" autocomplete="new-password" required', a.passHint) +
      '<div><button class="btn btn-primary" type="submit">' + esc(a.save) + '</button></div>' + status + '</form>');
  }
  function accountView() {
    var a = t(), c = state.customer;
    if (!state.meChecked) return page(a.accTitle, '', '<div class="skeleton short"></div>');
    if (!c) return loginView();
    return page(fmt(a.hello, { name: c.name }), '', '<div class="account"><p class="email">' + esc(c.email) + '</p></div>' +
      '<div class="btn-row top-gap"><a class="btn btn-primary" href="#contact">' + esc(a.toRequest) + '</a>' +
      '<button class="btn btn-ghost" type="button" data-logout>' + esc(a.logout) + '</button></div>' + status);
  }

  /* ------------------------------------------------------------- router */
  function route() {
    var h = (location.hash || '').replace(/^#/, '');
    if (['login', 'register', 'verify', 'forgot', 'reset', 'account'].indexOf(h) >= 0) return { view: h };
    return { view: 'home', anchor: ['tours', 'experiences', 'contact'].indexOf(h) >= 0 ? h : '' };
  }
  var lastView = null;
  function render(keepScroll) {
    var r = route();
    if (state.customer && (r.view === 'login' || r.view === 'register' || r.view === 'verify')) { location.replace('#account'); return; }
    var y = window.scrollY;
    var html = { home: homeView, login: loginView, register: registerView, verify: verifyView, forgot: forgotView, reset: resetView, account: accountView }[r.view]();
    document.getElementById('main').innerHTML = html;
    header();
    if (keepScroll) window.scrollTo(0, y);
    else if (r.view === 'home' && r.anchor) { var el = document.getElementById(r.anchor); if (el) el.scrollIntoView(); }
    else if (r.view !== lastView || r.view !== 'home') window.scrollTo(0, 0);
    lastView = r.view;
    var resetToken = new URLSearchParams(location.search).get('token');
    if (r.view === 'reset' && resetToken) { var ti = $('#f-token'); if (ti && !ti.value) ti.value = resetToken; }
  }

  /* -------------------------------------------------------------- forms */
  function val(form, n) { var el = form.querySelector('[name="' + n + '"]'); return el ? (el.type === 'password' ? el.value : el.value.trim()) : ''; }
  function mark(form, names) {
    form.querySelectorAll('[aria-invalid]').forEach(function (el) { el.removeAttribute('aria-invalid'); });
    names.forEach(function (n) { var el = form.querySelector('[name="' + n + '"]'); if (el) el.setAttribute('aria-invalid', 'true'); });
    if (names.length) { var first = form.querySelector('[name="' + names[0] + '"]'); if (first) first.focus(); }
  }
  function say(form, kind, text) { var s = form.querySelector('.status:last-of-type') || form.parentNode.querySelector('.status'); if (s) { s.className = 'status ' + kind; s.textContent = text; } }
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function busy(form, on, label) {
    var b = form.querySelector('button[type="submit"]'); if (!b) return;
    if (on) { b.dataset.label = b.textContent; b.textContent = label; b.disabled = true; } else { b.textContent = b.dataset.label || b.textContent; b.disabled = false; }
  }

  function submit(form) {
    var a = t(), kind = form.getAttribute('data-form'), bad = [];
    if (kind === 'contact') {
      var d = { name: val(form, 'name'), email: val(form, 'email'), travelers: parseInt(val(form, 'travelers'), 10), interest: val(form, 'interest'), message: val(form, 'message'), language: state.lang };
      var tour = val(form, 'tour'); if (tour) d.tour = tour;
      if (!d.message) delete d.message;
      if (!d.name) bad.push('name'); if (!EMAIL.test(d.email)) bad.push('email');
      if (!(d.travelers >= 1 && d.travelers <= 50)) bad.push('travelers');
      if (bad.length) { mark(form, bad); return say(form, 'err', a.invalid); }
      mark(form, []); busy(form, true, a.sending);
      return api('POST', '/contact', d).then(function () {
        busy(form, false); form.reset(); say(form, 'ok', a.sentOk); state.presetTour = '';
      }).catch(function (e) { busy(form, false); say(form, 'err', errText(e)); });
    }
    if (kind === 'register') {
      var r = { name: val(form, 'name'), email: val(form, 'email').toLowerCase(), password: val(form, 'password'), locale: state.lang };
      if (!r.name) bad.push('name'); if (!EMAIL.test(r.email)) bad.push('email'); if (r.password.length < 12) bad.push('password');
      if (bad.length) { mark(form, bad); return say(form, 'err', a.invalid); }
      mark(form, []); busy(form, true, a.creating);
      return withCsrf().then(function (tok) { return api('POST', '/customer/register', r, { csrf: tok }); }).then(function () {
        state.pendingEmail = r.email; location.hash = 'verify';
      }).catch(function (e) { busy(form, false); if (e.status === 403) state.csrf = null; say(form, 'err', errText(e)); });
    }
    if (kind === 'verify') {
      var code = val(form, 'code').replace(/\s+/g, '');
      if (!/^\d{6}$/.test(code)) { mark(form, ['code']); return say(form, 'err', a.invalid); }
      mark(form, []); busy(form, true, a.signingIn);
      return withCsrf().then(function (tok) { return api('POST', '/customer/verify-email', { email: state.pendingEmail, code: code, locale: state.lang }, { csrf: tok }); }).then(function (d) {
        signedIn(d);
      }).catch(function (e) { busy(form, false); if (e.status === 403) state.csrf = null; mark(form, ['code']); say(form, 'err', errText(e)); });
    }
    if (kind === 'login') {
      var l = { email: val(form, 'email').toLowerCase(), password: val(form, 'password'), locale: state.lang };
      if (!EMAIL.test(l.email)) bad.push('email'); if (!l.password) bad.push('password');
      if (bad.length) { mark(form, bad); return say(form, 'err', a.invalid); }
      mark(form, []); busy(form, true, a.signingIn);
      return withCsrf().then(function (tok) { return api('POST', '/customer/login', l, { csrf: tok }); }).then(function (d) {
        signedIn(d);
      }).catch(function (e) {
        busy(form, false);
        if (e.status === 403 && e.body && e.body.status === 'verification_required') { state.pendingEmail = l.email; location.hash = 'verify'; return; }
        if (e.status === 403) state.csrf = null;
        say(form, 'err', errText(e));
      });
    }
    if (kind === 'forgot') {
      var em = val(form, 'email').toLowerCase();
      if (!EMAIL.test(em)) { mark(form, ['email']); return say(form, 'err', a.invalid); }
      mark(form, []); busy(form, true, a.sending);
      return withCsrf().then(function (tok) { return api('POST', '/customer/password-reset/request', { email: em, locale: state.lang }, { csrf: tok }); }).then(function () {
        busy(form, false); say(form, 'ok', a.linkSent);
      }).catch(function (e) { busy(form, false); if (e.status === 403) state.csrf = null; say(form, 'err', errText(e)); });
    }
    if (kind === 'reset') {
      var raw = val(form, 'token'), m = /(?:token=)?([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/.exec(raw), pw = val(form, 'password');
      if (!m) bad.push('token'); if (pw.length < 12) bad.push('password');
      if (bad.length) { mark(form, bad); return say(form, 'err', !m && raw ? a.badLink : a.invalid); }
      mark(form, []); busy(form, true, a.sending);
      return withCsrf().then(function (tok) { return api('POST', '/customer/password-reset/confirm', { token: m[1], password: pw }, { csrf: tok }); }).then(function () {
        state.customer = null; state.csrf = null; state.flash = { kind: 'ok', text: a.resetOk }; location.hash = 'login';
      }).catch(function (e) { busy(form, false); if (e.status === 403) state.csrf = null; say(form, 'err', errText(e)); });
    }
  }
  function signedIn(d) {
    state.customer = d && d.customer; state.csrf = (d && d.csrfToken) || state.csrf; state.pendingEmail = '';
    location.hash = 'account';
  }

  /* ------------------------------------------------------------- events */
  document.addEventListener('submit', function (e) {
    var form = e.target.closest('form[data-form]'); if (!form) return;
    e.preventDefault(); submit(form);
  });
  document.addEventListener('click', function (e) {
    var el;
    if ((el = e.target.closest('[data-lang]'))) { state.lang = el.getAttribute('data-lang'); store('th1-lang', state.lang); render(true); return; }
    if ((el = e.target.closest('[data-filter]'))) {
      if (el.getAttribute('data-filter') === 'tours') state.tourFilter = el.getAttribute('data-value'); else state.expFilter = el.getAttribute('data-value');
      render(true); return;
    }
    if ((el = e.target.closest('[data-request-tour]'))) { state.presetTour = el.getAttribute('data-request-tour'); state.presetInterest = 'general'; goContact(); return; }
    if ((el = e.target.closest('[data-request-exp]'))) { state.presetTour = ''; state.presetInterest = el.getAttribute('data-request-exp'); goContact(); return; }
    if (e.target.closest('[data-reload]')) { loadCatalog(); return; }
    if ((el = e.target.closest('[data-resend]'))) {
      var form = el.closest('form'); el.disabled = true;
      withCsrf().then(function (tok) { return api('POST', '/customer/resend-code', { email: state.pendingEmail, locale: state.lang }, { csrf: tok }); }).then(function (d) {
        say(form, 'ok', d && d.retryAfterSeconds ? t().resent + ' ' + fmt(t().resendWait, { s: d.retryAfterSeconds }) : t().resent);
        setTimeout(function () { el.disabled = false; }, Math.max(30, (d && d.retryAfterSeconds) || 0) * 1000);
      }).catch(function (err) { el.disabled = false; if (err.status === 403) state.csrf = null; say(form, 'err', errText(err)); });
      return;
    }
    if ((el = e.target.closest('[data-logout]'))) {
      el.disabled = true;
      state.csrf = null;                          // a fresh token that surely matches the cookie
      withCsrf().then(function (tok) { return api('POST', '/customer/logout', {}, { csrf: tok }); }).catch(function () {}).then(function () {
        state.customer = null; state.csrf = null; location.hash = 'tours';
      });
    }
  });
  function goContact() {
    if (route().view === 'home' && location.hash === '#contact') { render(true); document.getElementById('contact').scrollIntoView({ behavior: 'smooth' }); }
    else location.hash = 'contact';
  }
  window.addEventListener('hashchange', function () { render(false); });

  /* -------------------------------------------------------------- start */
  function loadCatalog() {
    state.catalogError = false; state.catalog = null; if (route().view === 'home') render(true);
    api('GET', '/catalog').then(function (d) {
      state.catalog = (d && d.catalog) || { tours: [], experiences: [] };
    }).catch(function (e) {
      state.catalogError = true;
      showStatus(e.status === 504 || e.status === 502 ? t().down : '', 'err');
    }).then(function () { if (route().view === 'home' || route().view === 'contact') render(true); });
  }
  function start() {
    var saved = store('th1-lang'), nav = (navigator.language || 'ru').slice(0, 2);
    state.lang = LANGS.indexOf(saved) >= 0 ? saved : LANGS.indexOf(nav) >= 0 ? nav : 'ru';
    render(false);
    loadCatalog();
    api('GET', '/customer/me').then(function (d) { state.customer = d && d.customer; }).catch(function () { state.customer = null; })
      .then(function () { state.meChecked = true; render(true); });
  }
  start();
})();
