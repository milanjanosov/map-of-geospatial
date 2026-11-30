// Email capture popup. Self-contained: injects its own CSS and DOM, hooks the app only by
// listening for events, never touches main.js.
//
// Sign-ups go straight to the Substack list through Substack's own embeddable form
// (an iframe), so there is no backend, no key, and nothing for us to store.
// The iframe is created on first open, so no third-party request is made before that.
//
// When it opens (Milan 2026-11-20): 10 seconds after load, full stop. Once per page
// load, and not while a pointer is held down (it waits for the drag to end). Closing
// snoozes it for 14 days; "already subscribed" for a year.
// ?nopopup=1 or ?embed=1 turns the automatic popup off (for recording and embedding);
// the footer link always works.
(function () {
  'use strict';

  const SUBSTACK = 'https://milanjanosov.substack.com';
  const GOATCOUNTER = 'milanjanosov';        // same cookieless counter as Transit Pulse; '' = off
  const STORE_KEY = 'geokg_capture_v1';
  const SNOOZE_DAYS = 14, DONE_DAYS = 365;
  const SHOW_AFTER_S = 10;

  const Q = new URLSearchParams(location.search);
  const autoOff = !!(Q.get('nopopup') || Q.get('embed'));

  // ---- storage (can throw in private windows) ------------------------------------------
  function readStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  }
  function writeStore(patch) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(Object.assign(readStore(), patch))); } catch (e) { /* ignore */ }
  }
  const DAY = 86400000;

  // ---- visit counts / events ---------------------------------------------------------------
  function track(name) {
    if (window.goatcounter && window.goatcounter.count) {
      window.goatcounter.count({ path: name, title: name, event: true });
    }
  }
  if (GOATCOUNTER) {
    const g = document.createElement('script');
    g.async = true;
    g.src = 'https://gc.zgo.at/count.js';
    g.dataset.goatcounter = 'https://' + GOATCOUNTER + '.goatcounter.com/count';
    document.head.appendChild(g);
  }

  // ---- styles ---------------------------------------------------------------------------------
  const css = `
  #cap-backdrop { position: fixed; inset: 0; z-index: 1000; display: none; align-items: center; justify-content: center;
    padding: 16px; background: rgba(5,7,10,.66); -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px); }
  #cap-backdrop.open { display: flex; animation: cap-fade .22s ease-out; }
  #cap-card { position: relative; width: min(440px, 100%); max-height: calc(100vh - 32px); overflow-y: auto;
    background: radial-gradient(120% 70% at 50% -10%, #4cc9f026 0%, #4cc9f000 60%), #11151c;
    border: 1px solid #ffffff24; border-radius: 16px; padding: 26px 24px 18px;
    box-shadow: 0 24px 70px #000c, 0 0 0 1px #00000040; color: #e8eaf0; animation: cap-rise .26s ease-out; }
  #cap-card .kicker { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; color: #4cc9f0; font-weight: 600; }
  #cap-card h2 { margin: 8px 28px 8px 0; font-size: 23px; line-height: 1.2; font-weight: 600; letter-spacing: .01em; }
  #cap-card p { margin: 0 0 14px; font-size: 14px; line-height: 1.45; color: #8a93a5; }
  #cap-form { border-radius: 10px; overflow: hidden; background: #fff; height: 320px; max-height: 46vh; }
  #cap-form iframe { display: block; width: 100%; height: 100%; border: 0; background: #fff; }
  #cap-x { position: absolute; top: 12px; right: 12px; width: 32px; height: 32px; border: 0; border-radius: 50%;
    background: transparent; color: #8a93a5; font: 20px/32px -apple-system, sans-serif; cursor: pointer; }
  #cap-x:hover { background: #ffffff14; color: #fff; }
  #cap-actions { display: flex; justify-content: space-between; gap: 12px; margin-top: 12px; }
  #cap-actions button, #cap-open { font: inherit; font-size: 12px; background: none; border: 0; padding: 4px 0;
    color: #8a93a5; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
  #cap-actions button:hover, #cap-open:hover { color: #4cc9f0; }
  #cap-open { color: #4cc9f0; text-decoration: none; font-weight: 600; }
  #cap-open:hover { text-decoration: underline; }
  #cap-x:focus-visible, #cap-actions button:focus-visible, #cap-open:focus-visible { outline: 2px solid #4cc9f0; outline-offset: 2px; border-radius: 4px; }
  @keyframes cap-fade { from { opacity: 0 } to { opacity: 1 } }
  @keyframes cap-rise { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: none } }
  @media (max-width: 480px) { #cap-form { height: 440px; max-height: 62vh; } #cap-card { padding: 22px 18px 14px; } }
  @media (prefers-reduced-motion: reduce) { #cap-backdrop.open, #cap-card { animation: none; } }
  `;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // ---- DOM (static strings only) -----------------------------------------------------------
  const backdrop = document.createElement('div');
  backdrop.id = 'cap-backdrop';
  backdrop.innerHTML =
    '<div id="cap-card" role="dialog" aria-modal="true" aria-labelledby="cap-title">' +
      '<button id="cap-x" type="button" aria-label="Close">&times;</button>' +
      '<div class="kicker">From Milan Janosov</div>' +
      '<h2 id="cap-title">Liked this map? Get the next one.</h2>' +
      '<p>New maps like this one, plus data science and geospatial tutorials, by email. Free, unsubscribe any time.</p>' +
      '<div id="cap-form"></div>' +
      '<div id="cap-actions">' +
        '<button id="cap-later" type="button">Maybe later</button>' +
        '<button id="cap-done" type="button">I already subscribe</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(backdrop);

  const card = backdrop.querySelector('#cap-card');
  const closeBtn = backdrop.querySelector('#cap-x');
  let lastFocus = null, frameLoaded = false;

  function loadFrame() {
    if (frameLoaded) return;
    frameLoaded = true;
    const f = document.createElement('iframe');
    f.src = SUBSTACK + '/embed';
    f.title = 'Subscribe by email';
    f.setAttribute('loading', 'lazy');
    backdrop.querySelector('#cap-form').appendChild(f);
  }

  let shown = false;
  function open(manual) {
    if (backdrop.classList.contains('open')) return;
    shown = true;
    lastFocus = document.activeElement;
    loadFrame();
    backdrop.classList.add('open');
    closeBtn.focus();
    track(manual ? 'geokg-capture-open-manual' : 'geokg-capture-shown');
  }
  function close(why) {
    backdrop.classList.remove('open');
    if (why === 'done') { writeStore({ until: Date.now() + DONE_DAYS * DAY }); track('geokg-capture-already'); }
    else { writeStore({ until: Date.now() + SNOOZE_DAYS * DAY }); track('geokg-capture-closed'); }
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  closeBtn.addEventListener('click', () => close('x'));
  backdrop.querySelector('#cap-later').addEventListener('click', () => close('later'));
  backdrop.querySelector('#cap-done').addEventListener('click', () => close('done'));
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close('backdrop'); });
  document.addEventListener('keydown', (e) => {
    if (!backdrop.classList.contains('open')) return;
    if (e.key === 'Escape') { e.preventDefault(); close('esc'); }
    else if (e.key === 'Tab') {                       // keep Tab inside the dialog's own buttons
      const f = card.querySelectorAll('button');
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  // ---- footer link: manual open always works ------------------------------------------------
  function addFooterLink() {
    const footer = document.querySelector('footer');
    if (!footer) return;
    const p = document.createElement('p');
    p.style.margin = '8px 0 0';
    const b = document.createElement('button');
    b.id = 'cap-open'; b.type = 'button';
    b.textContent = 'Get new maps by email';
    b.addEventListener('click', () => open(true));
    p.appendChild(b);
    footer.appendChild(p);
  }
  addFooterLink();

  // ---- trigger: 10 s after load ------------------------------------------------------------
  if (autoOff) return;
  const st = readStore();
  if (st.until && st.until > Date.now()) return;      // snoozed, or already subscribed

  const t0 = Date.now();
  let pointerDown = false;
  window.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  window.addEventListener('pointerup', () => { pointerDown = false; }, true);
  window.addEventListener('pointercancel', () => { pointerDown = false; }, true);

  const timer = setInterval(() => {
    if (shown) { clearInterval(timer); return; }
    if (pointerDown) return;                          // never pop mid-drag
    if ((Date.now() - t0) / 1000 >= SHOW_AFTER_S) {
      clearInterval(timer);
      open(false);
    }
  }, 500);

  // test hook: lets the page be exercised without waiting (harmless in production)
  window.__geokgCapture = { open: () => open(true) };
})();
