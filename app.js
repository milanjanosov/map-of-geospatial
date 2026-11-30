// Interactive knowledge graph: canvas renderer, pan/zoom (mouse, wheel, touch pinch),
// hover tooltip, click for details, search, cluster focus. No dependencies.
(function () {
  'use strict';
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const tip = document.getElementById('tip');
  const BG = '#0a0e17';
  let D, N, nbr, col, rad, order, W = 0, H = 0, dpr = 1;
  let T = { k: 1, x: 0, y: 0 };            // screen = world * k + (x, y)
  let hover = -1, sel = -1, focusC = null, dirty = true, touched = false;

  fetch('data.json').then(r => r.json()).then(init);

  function init(data) {
    D = data; N = D.nodes.length;
    const cmap = {}; D.clusters.forEach(c => { cmap[c.id] = c; });
    col = D.nodes.map(n => (cmap[n.c] || { color: '#5c6370' }).color);
    const vmax = Math.max(...D.nodes.map(n => n.v));
    rad = D.nodes.map(n => 1.2 + 15 * Math.pow(n.v / vmax, 0.3));
    order = [...Array(N).keys()].sort((a, b) => D.nodes[a].v - D.nodes[b].v);   // small first
    nbr = Array.from({ length: N }, () => []);
    D.edges.forEach(([a, b]) => { nbr[a].push(b); nbr[b].push(a); });
    buildLegend(cmap);
    resize(); fit();
    // refit on size changes until the viewer has panned or zoomed (also covers a page that
    // first loads in a hidden or zero-size frame)
    new ResizeObserver(() => { resize(); if (!touched || W < 50) { _baseK = null; fit(); } dirty = true; }).observe(cv);
    requestAnimationFrame(loop);
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
  }
  function fit() {
    if (W < 50 || H < 50) return;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    D.nodes.forEach(n => { x0 = Math.min(x0, n.x); x1 = Math.max(x1, n.x); y0 = Math.min(y0, n.y); y1 = Math.max(y1, n.y); });
    const mob = W < 760, wide = W >= 900;
    // wide screens: the title and legend panels sit on the left, so the graph uses the space right of them
    const left = wide ? 460 : 20, right = 20, top = mob ? 90 : 24, bot = mob ? 190 : (wide ? 24 : 110);
    const k = Math.min((W - left - right) / (x1 - x0), (H - top - bot) / (y1 - y0));
    T = { k, x: left + (W - left - right) / 2 - k * (x0 + x1) / 2, y: top + (H - top - bot) / 2 - k * (y0 + y1) / 2 };
    dirty = true;
  }
  const sx = n => n.x * T.k + T.x, sy = n => n.y * T.k + T.y;
  const nodeR = i => rad[i] * Math.max(0.55, Math.pow(T.k, 0.55));

  function loop() { if (dirty) { draw(); dirty = false; } requestAnimationFrame(loop); }

  function active(i) {
    if (sel >= 0) return i === sel || nbr[sel].includes(i);
    if (hover >= 0) return i === hover || nbr[hover].includes(i);
    if (focusC !== null) return D.nodes[i].c === focusC;
    return true;
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
    const nodes = D.nodes, hl = sel >= 0 ? sel : hover;
    // backbone edges
    ctx.lineWidth = 0.6;
    for (const [a, b] of D.backbone) {
      const on = active(a) && active(b);
      ctx.strokeStyle = nodes[a].c === nodes[b].c ? col[a] : '#8a93a6';
      ctx.globalAlpha = (nodes[a].c === nodes[b].c ? 0.28 : 0.09) * (on ? 1 : 0.25);
      ctx.beginPath(); ctx.moveTo(sx(nodes[a]), sy(nodes[a])); ctx.lineTo(sx(nodes[b]), sy(nodes[b])); ctx.stroke();
    }
    // all edges of the highlighted node
    if (hl >= 0) {
      ctx.globalAlpha = 0.55; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.8;
      for (const j of nbr[hl]) {
        ctx.beginPath(); ctx.moveTo(sx(nodes[hl]), sy(nodes[hl])); ctx.lineTo(sx(nodes[j]), sy(nodes[j])); ctx.stroke();
      }
    }
    // nodes
    for (const i of order) {
      const n = nodes[i], x = sx(n), y = sy(n), r = nodeR(i);
      if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
      ctx.globalAlpha = active(i) ? 0.95 : 0.12;
      ctx.fillStyle = col[i];
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
      if (i === hl) { ctx.globalAlpha = 1; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    }
    // labels: biggest first, skip collisions; more appear as you zoom in
    ctx.globalAlpha = 1;
    const boxes = [];
    const cand = [];
    if (hl >= 0) cand.push(hl, ...nbr[hl].slice().sort((a, b) => nodes[b].v - nodes[a].v).slice(0, 25));
    for (let q = N - 1; q >= 0; q--) cand.push(order[q]);
    const budget = Math.round(32 * Math.pow(T.k / baseK(), 1.3)) + 10;
    let shown = 0;
    const seen = new Set();
    for (const i of cand) {
      if (seen.has(i)) continue; seen.add(i);
      if (shown >= budget && i !== hl) continue;
      if (!active(i) && i !== hl) continue;
      const n = nodes[i], x = sx(n), y = sy(n), r = nodeR(i);
      if (x < 0 || y < 0 || x > W || y > H) continue;
      const fs = Math.max(10.5, Math.min(18, 8 + r * 0.75));
      ctx.font = `600 ${fs}px Montserrat, sans-serif`;
      const w = ctx.measureText(n.s).width, bx = x + r + 4, by = y - fs / 2;
      const box = [bx - 2, by - 2, bx + w + 2, by + fs + 2];
      if (i !== hl && boxes.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
      boxes.push(box); shown++;
      ctx.lineWidth = 3.5; ctx.strokeStyle = BG; ctx.textBaseline = 'middle';
      ctx.strokeText(n.s, bx, y); ctx.fillStyle = i === hl ? '#ffffff' : '#dfe4ec'; ctx.fillText(n.s, bx, y);
    }
  }
  let _baseK = null;
  function baseK() { if (_baseK === null || _baseK <= 0) _baseK = T.k > 0 ? T.k : 1; return _baseK; }

  // ---------- picking
  function pick(px, py) {
    let best = -1, bd = 1e9;
    for (let i = 0; i < N; i++) {
      const n = D.nodes[i], dx = sx(n) - px, dy = sy(n) - py, d = dx * dx + dy * dy, r = nodeR(i) + 5;
      if (d < r * r && d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ---------- pointer: pan, pinch, hover, click
  const pts = new Map();
  let moved = false, last = null, pinch0 = null;
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    moved = false; last = [e.clientX, e.clientY];
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: T.k, T: { ...T }, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; }
    cv.classList.add('drag');
  });
  cv.addEventListener('pointermove', e => {
    if (pts.has(e.pointerId)) {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch0) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const k = clampK(pinch0.k * d / pinch0.d);
        const wx = (pinch0.m[0] - pinch0.T.x) / pinch0.T.k, wy = (pinch0.m[1] - pinch0.T.y) / pinch0.T.k;
        T = { k, x: m[0] - wx * k, y: m[1] - wy * k }; moved = true; dirty = true; touched = true; return;
      }
      const dx = e.clientX - last[0], dy = e.clientY - last[1];
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      T.x += dx; T.y += dy; last = [e.clientX, e.clientY]; dirty = true; touched = true;
      tip.style.display = 'none';
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const h = pick(e.clientX, e.clientY);
    if (h !== hover) { hover = h; dirty = true; }
    cv.classList.toggle('hot', h >= 0);
    if (h >= 0) {
      tip.textContent = D.nodes[h].t; tip.style.display = 'block';
      tip.style.left = Math.min(e.clientX + 14, W - tip.offsetWidth - 8) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
    } else tip.style.display = 'none';
  });
  function up(e) {
    pts.delete(e.pointerId); if (pts.size < 2) pinch0 = null;
    if (pts.size === 1) last = [...pts.values()][0];
    cv.classList.remove('drag');
    if (!moved && pts.size === 0) select(pick(e.clientX, e.clientY));
  }
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', e => { pts.delete(e.pointerId); pinch0 = null; cv.classList.remove('drag'); });
  cv.addEventListener('pointerleave', () => { if (hover >= 0) { hover = -1; dirty = true; } tip.style.display = 'none'; });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const k = clampK(T.k * Math.exp(-e.deltaY * 0.0015));
    const wx = (e.clientX - T.x) / T.k, wy = (e.clientY - T.y) / T.k;
    T = { k, x: e.clientX - wx * k, y: e.clientY - wy * k }; dirty = true; touched = true;
  }, { passive: false });
  const clampK = k => Math.max(baseK() * 0.6, Math.min(baseK() * 14, k));

  // ---------- details panel
  const info = document.getElementById('info');
  const fmt = v => v.toLocaleString('en-US');
  function select(i) {
    sel = i; dirty = true;
    if (i < 0) { info.classList.remove('show'); return; }
    const n = D.nodes[i], c = D.clusters.find(c => c.id === n.c);
    const k = document.getElementById('i-k');
    k.textContent = c ? c.name : ''; k.style.color = col[i];
    document.getElementById('i-t').textContent = n.t;
    document.getElementById('i-ty').textContent = n.ty || '-';
    document.getElementById('i-v').textContent = fmt(n.v);
    document.getElementById('i-d').textContent = fmt(n.d);
    document.getElementById('i-a').href = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(n.t.replace(/ /g, '_'));
    info.classList.add('show');
  }
  info.querySelector('.x').addEventListener('click', () => select(-1));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sel >= 0) select(-1); });

  function flyTo(i) {
    const n = D.nodes[i], k = Math.max(T.k, baseK() * 4);
    const t0 = performance.now(), A = { ...T };
    const B = { k, x: W / 2 - n.x * k, y: H / 2 - n.y * k };
    (function step(t) {
      const u = Math.min(1, (t - t0) / 600), e = u < .5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      T = { k: A.k + (B.k - A.k) * e, x: A.x + (B.x - A.x) * e, y: A.y + (B.y - A.y) * e }; dirty = true;
      if (u < 1) requestAnimationFrame(step);
    })(t0);
    select(i);
  }

  // ---------- search
  const inp = document.getElementById('search'), hits = document.getElementById('hits');
  inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    hits.textContent = '';
    if (q.length < 2) return;
    const res = D.nodes.map((n, i) => [n, i])
      .filter(([n]) => n.t.toLowerCase().includes(q) || n.s.toLowerCase().includes(q))
      .sort((a, b) => (b[0].t.toLowerCase().startsWith(q) - a[0].t.toLowerCase().startsWith(q)) || b[0].v - a[0].v)
      .slice(0, 8);
    if (!res.length) { const p = document.createElement('div'); p.style.cssText = 'font-size:12.5px;color:#8a93a5;padding:6px 8px'; p.textContent = 'Not in the graph (many 2024-26 GeoAI terms have no Wikipedia article yet).'; hits.appendChild(p); return; }
    for (const [n, i] of res) {
      const b = document.createElement('button'); b.type = 'button';
      const dot = document.createElement('i'); dot.style.background = col[i];
      b.append(dot, document.createTextNode(n.t));
      b.addEventListener('click', () => { hits.textContent = ''; inp.value = n.t; inp.blur(); flyTo(i); });
      hits.appendChild(b);
    }
  });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = hits.querySelector('button'); if (b) b.click(); } });

  // ---------- legend
  function buildLegend(cmap) {
    const lg = document.getElementById('legend');
    const order = [0, 6, 7, 2, 3, 4, 1, 5];
    for (const id of order) {
      const c = cmap[id]; if (!c) continue;
      const b = document.createElement('button'); b.type = 'button';
      const sw = document.createElement('i'); sw.style.background = c.color;
      b.append(sw, document.createTextNode(c.name));
      b.addEventListener('click', () => {
        focusC = focusC === id ? null : id; select(-1);
        lg.querySelectorAll('button').forEach((x, j) => x.classList.toggle('off', focusC !== null && order[j] !== focusC));
        dirty = true;
      });
      lg.appendChild(b);
    }
  }
})();
