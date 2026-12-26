// The page around the Flutter app: finds out the course, joins Telegram when
// opened there, then starts Flutter. Dart talks to `miniApp` through
// lib/core/mini_app/mini_app_web.dart.
// Of Firebase the web app needs only Remote Config.
window.flutterfire_ignore_scripts = ['analytics', 'messaging'];

// Flutter asks for a file once, so one lost connection would leave an icon or a
// picture out until the next start. Our own files are asked for again.
const load = window.fetch.bind(window);
window.fetch = async (file, options) => {
  const isOurs = typeof file === 'string' && new URL(file, document.baseURI).origin === location.origin;
  if (!isOurs || options?.method) return load(file, options);
  for (const wait of [500, 2000, 5000, 0]) {
    try {
      const answer = await load(file, options);
      // Read here, because a connection can also break halfway.
      return new Response(await answer.arrayBuffer(), answer);
    } catch (error) {
      if (!wait) throw error;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
};

// Not `const`: Dart looks for it on `window`.
window.miniApp = (() => {
  const courses = ['en', 'ru', 'de', 'ko'];
  const saved = 'bilagon_course';
  const query = new URLSearchParams(location.search);
  const byId = (id) => document.getElementById(id);

  let telegram = null;
  let course = null;
  /** Where a button of the bot leads, once: a reload opens the app as usual. */
  const link = query.get('open');
  let onBack = null;
  let onInsets = null;

  // Telegram's launch data is in the address, or kept by its script after a reload.
  const inTelegram =
    location.hash.includes('tgWebApp') ||
    sessionStorage.getItem('__telegram__initParams') !== null;

  const loadTelegram = () =>
    new Promise((done) => {
      const script = document.createElement('script');
      // A copy of https://telegram.org/js/telegram-web-app.js?59: one server
      // less to wait for.
      script.src = 'telegram-web-app.js';
      script.onload = () => done(window.Telegram.WebApp);
      script.onerror = () => done(null);
      document.head.append(script);
    });

  const isDark = () =>
    telegram ? telegram.colorScheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;

  /** Older Telegram apps only print a warning for what they do not know. */
  const setColor = (hex) => {
    // Seen beside the app on a computer.
    document.body.style.background = hex;
    if (!telegram) return;
    telegram.setHeaderColor(hex);
    telegram.setBackgroundColor(hex);
    if (telegram.isVersionAtLeast('7.10')) telegram.setBottomBarColor(hex);
  };

  const touch = (name) => {
    if (!telegram) return;
    const haptics = telegram.HapticFeedback;
    if (name === 'select') haptics.selectionChanged();
    else if (name === 'success' || name === 'error') haptics.notificationOccurred(name);
    else haptics.impactOccurred(name);
  };

  const setBack = (callback) => {
    if (!telegram) return;
    onBack = callback;
    if (callback) telegram.BackButton.show();
    else telegram.BackButton.hide();
  };

  /** Telegram on a Mac and on Windows or Linux. */
  const onComputer = () => ['macos', 'tdesktop'].includes(telegram?.platform);

  /** The app is then a column in the middle, see first_page.css. */
  const isWide = () => matchMedia('(min-width: 700px) and (min-aspect-ratio: 1)').matches;

  /** Telegram's bar is gone in full screen; its buttons float over the app. */
  const fillScreen = () => {
    if (telegram.platform !== 'ios' && !onComputer()) return;
    if (!telegram.isVersionAtLeast('8.0')) return;
    for (const event of ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged']) {
      telegram.onEvent(event, () => onInsets?.());
    }
    // On a computer once: whoever leaves it and changes the course has a reason.
    const asked = 'bilagon_full_screen';
    if (telegram.isFullscreen || (onComputer() && sessionStorage.getItem(asked))) return;
    sessionStorage.setItem(asked, '1');
    telegram.requestFullscreen();
  };

  /** Space kept free for the phone's own bars and Telegram's buttons. */
  const inset = (side) =>
    (telegram?.safeAreaInset?.[side] ?? 0) +
    // The buttons are in the corner, beside the column.
    (isWide() ? 0 : (telegram?.contentSafeAreaInset?.[side] ?? 0));

  /** One call to the user's own storage in Telegram. */
  const cloud = (method, ...values) =>
    new Promise((done, fail) => {
      telegram.CloudStorage[method](...values, (error, result) =>
        error ? fail(new Error(error)) : done(result),
      );
    });

  const wantedCourse = () => {
    if (query.has('pick')) return null;
    const link = telegram?.initDataUnsafe.start_param;
    return [query.get('course'), link, localStorage.getItem(saved)].find((c) => courses.includes(c));
  };

  const failed = () => {
    byId('splash').querySelector('img').style.animation = 'none';
    byId('loading').hidden = true;
    byId('failed').hidden = false;
  };

  const start = (chosen) => {
    course = chosen;
    localStorage.setItem(saved, course);
    // A reload opens the same course.
    history.replaceState(null, '', `${location.pathname}?course=${course}${location.hash}`);
    byId('courses').hidden = true;
    const splash = byId('splash');
    splash.dataset.course = course;
    splash.querySelector('img').src = `assets/assets/courses/${course}/mascot/wave.webp`;
    splash.hidden = false;
    const loading = byId('loading');
    setTimeout(() => {
      loading.textContent = 'Internet sekin, yana biroz kuting…';
    }, 12000);
    setColor(getComputedStyle(splash).getPropertyValue('--soft').trim());
    const flutter = document.createElement('script');
    flutter.src = 'flutter_bootstrap.js';
    flutter.onerror = failed;
    document.body.append(flutter);
  };

  const choose = () => {
    setColor(isDark() ? '#14112e' : '#fafafc');
    for (const button of byId('courses').querySelectorAll('button')) {
      button.onclick = () => {
        touch('light');
        start(button.dataset.course);
      };
    }
    byId('courses').hidden = false;
  };

  const open = async () => {
    if (inTelegram) telegram = await loadTelegram();
    document.documentElement.classList.toggle('dark', isDark());
    if (telegram) {
      telegram.BackButton.onClick(() => onBack?.());
      // Still shown when the user comes from the settings to change the course.
      telegram.BackButton.hide();
      telegram.expand();
      // Otherwise scrolling the lesson path down closes the app.
      if (telegram.isVersionAtLeast('7.7')) telegram.disableVerticalSwipes();
      fillScreen();
    }
    const known = wantedCourse();
    if (known) start(known);
    else choose();
    // After the first picture, and also while the user chooses.
    const code = document.createElement('link');
    Object.assign(code, { rel: 'preload', as: 'script', href: 'main.dart.js' });
    document.head.append(code);
    telegram?.ready();
  };
  open();

  return {
    get course() { return course; },
    get link() { return link; },
    get signedUser() { return telegram?.initData || null; },
    get userId() { return telegram?.initDataUnsafe.user?.id.toString() ?? null; },
    get hasCloud() { return telegram?.isVersionAtLeast('6.9') ?? false; },
    async readCloud(prefix) {
      const keys = (await cloud('getKeys')).filter((key) => key.startsWith(prefix));
      return JSON.stringify(keys.length ? await cloud('getItems', keys) : {});
    },
    saveToCloud: (key, value) => cloud('setItem', key, value),
    removeFromCloud: (keys) => cloud('removeItems', keys),
    get isDark() { return telegram ? isDark() : null; },
    /** Undefined fills the window. A window on a computer can still grow. */
    get flutterHost() { return isWide() || onComputer() ? byId('app') : undefined; },
    failed,
    touch,
    setColor,
    setBack,
    get insetTop() { return inset('top'); },
    get insetBottom() { return inset('bottom'); },
    setOnInsets(callback) { onInsets = callback; },
    openChat(link) {
      if (telegram) telegram.openTelegramLink(link);
      else window.open(link, '_blank');
    },
    changeCourse() { location.search = '?pick'; },
  };
})();

// Called by flutter_native_splash with the app's first frame.
function removeSplashFromWeb() {
  document.getElementById('splash')?.remove();
}
