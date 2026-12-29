'use strict';
const $ = id => document.getElementById(id);
const SYMBOLS = ['●', '▲', '■', '◆', '★'];
const TEXT = {
  ko: {
    name: '블록 채우기', other: 'English', undo: '되돌리기', reset: '처음부터', hint: '힌트', soundOn: '소리 켜짐', soundOff: '소리 꺼짐',
    again: '다시 하기', list: '레벨 목록', next: '다음 레벨', toList: '레벨 목록으로',
    worlds: [
      ['첫걸음', '블록을 끌어서 빈칸을 모두 채우세요'],
      ['빙글빙글', '아래 블록을 톡 누르면 돌아가요'],
      ['색깔 자리', '점선 칸에는 같은 색 블록만 놓을 수 있어요'],
      ['가짜 블록', '필요 없는 블록이 섞여 있어요'],
      ['마스터', '회전, 색깔 자리, 가짜 블록이 모두 나와요'],
    ],
    level: l => `레벨 ${l}`, fakes: n => ` (가짜 ${n}개)`, stars: (l, n) => `레벨 ${l}, 별 ${n}개`,
    color: '점선 칸에는 같은 색 블록만 놓을 수 있어요',
    won: l => `레벨 ${l} 완성!`, allDone: '50레벨 완주!', filled: '빈칸을 모두 채움',
    noHints: '힌트 없이 성공', hints: n => `힌트 ${n}번 사용`, fast: (par, t) => `${par} 안에 완성 (기록 ${t})`,
  },
  en: {
    name: 'Block Fill', other: '한국어', undo: 'Undo', reset: 'Restart', hint: 'Hint', soundOn: 'Sound on', soundOff: 'Sound off',
    again: 'Play again', list: 'All levels', next: 'Next level', toList: 'Back to levels',
    worlds: [
      ['First Steps', 'Drag the blocks to fill every empty cell'],
      ['Spin', 'Tap a block below the board to turn it'],
      ['Color Spots', 'Dashed cells only take a block of the same color'],
      ['Fakes', 'Some blocks are extras you don\'t need'],
      ['Master', 'Turning, color spots and fakes together'],
    ],
    level: l => `Level ${l}`, fakes: n => ` (${n} fake${n > 1 ? 's' : ''})`, stars: (l, n) => `Level ${l}, ${n} star${n === 1 ? '' : 's'}`,
    color: 'Dashed cells only take a block of the same color',
    won: l => `Level ${l} complete!`, allDone: 'All 50 levels complete!', filled: 'Filled every cell',
    noHints: 'No hints used', hints: n => `Used ${n} hint${n > 1 ? 's' : ''}`, fast: (par, t) => `Finished within ${par} (your time ${t})`,
  },
};
const worldOf = l => Math.floor((l - 1) / 10);

// ---------- save data (this browser only) ----------
let save = { stars: {}, best: {}, mute: false };
try { save = { ...save, ...JSON.parse(localStorage.getItem('block-fill') || '{}') }; } catch {}
const store = () => { try { localStorage.setItem('block-fill', JSON.stringify(save)); } catch {} };
if (!TEXT[save.lang]) save.lang = navigator.language?.startsWith('ko') ? 'ko' : 'en'; // first visit: follow the device
let T = TEXT[save.lang];
const unlocked = l => l <= Object.keys(save.stars).length + 3; // always a few open, so one hard level never blocks you

// ---------- sound ----------
let audio;
function beep(notes, len = .09, type = 'triangle') {
  if (save.mute) return;
  try {
    audio ||= new AudioContext(); audio.resume();
    notes.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * len;
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + len * 1.6);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len * 1.7);
    });
  } catch {}
}

// ---------- shapes ----------
function norm(cells) {
  const r0 = Math.min(...cells.map(c => c[0])), c0 = Math.min(...cells.map(c => c[1]));
  return cells.map(([r, c]) => [r - r0, c - c0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
function shape(p, rot = p.rot) {
  let cs = norm(p.cells);
  for (let i = 0; i < rot % 4; i++) cs = norm(cs.map(([r, c]) => [c, -r]));
  return cs;
}
const dims = cs => [Math.max(...cs.map(c => c[0])) + 1, Math.max(...cs.map(c => c[1])) + 1];

// ---------- game state ----------
let level = 1, L, pieces = [], history = [], hints = 0, secs = 0, running = false, done = false;
let S = 40, bx = 0, by = 0, tray = [], trayScale = .5, drag = null;
const stage = $('stage'), board = $('board');

const cellsAt = (p, pos = p.pos, rot = p.rot) => shape(p, rot).map(([r, c]) => (r + pos.r) * L.n + c + pos.c);
function occupied(except) {
  const m = new Map(L.walls.map(i => [i, null]));
  for (const p of pieces) if (p.pos && p !== except) cellsAt(p).forEach(i => m.set(i, p));
  return m;
}
// 'ok', 'blocked', or 'color' (fits, but covers a dashed cell of another colour)
function check(p, r, c, occ) {
  const cs = shape(p);
  for (const [y, x] of cs) {
    const a = y + r, b = x + c;
    if (a < 0 || b < 0 || a >= L.n || b >= L.n || occ.has(a * L.n + b)) return 'blocked';
  }
  const ids = cs.map(([y, x]) => (y + r) * L.n + x + c);
  return L.targets.some(([i, col]) => ids.includes(i) && col !== p.color) ? 'color' : 'ok';
}
const snapshot = () => pieces.map(p => ({ rot: p.rot, pos: p.pos }));
const restore = snap => snap.forEach((s, i) => Object.assign(pieces[i], s));

function start(l) {
  level = l; L = LEVELS[l - 1]; drag = null;
  document.querySelectorAll('.piece').forEach(e => e.remove());
  pieces = L.pieces.map(p => {
    const el = document.createElement('div'); el.className = 'piece c' + p.color; stage.append(el);
    return { ...p, rot: 0, pos: null, el };
  });
  history = []; hints = 0; secs = 0; running = false; done = false;
  const [name, rule] = T.worlds[worldOf(l)];
  $('title').textContent = `${T.level(l)} · ${name}`;
  $('rule').textContent = rule + (L.fakes ? T.fakes(L.fakes) : '');
  $('menu').hidden = true; $('game').hidden = false; clock(); layout();
}

// ---------- drawing ----------
function layout() {
  if ($('game').hidden || !L) return;
  const W = stage.clientWidth, H = stage.clientHeight;
  S = Math.floor(Math.min((W - 12) / L.n, H * .6 / L.n, 62));
  const size = S * L.n; bx = Math.round((W - size) / 2); by = 8;
  Object.assign(board.style, { left: bx + 'px', top: by + 'px', width: size + 'px', height: size + 'px' });
  const targets = new Map(L.targets), walls = new Set(L.walls);
  board.replaceChildren(...Array.from({ length: L.n * L.n }, (_, i) => {
    const d = document.createElement('div');
    d.className = 'slot' + (walls.has(i) ? ' wall' : '') + (targets.has(i) ? ' target c' + targets.get(i) : '');
    if (targets.has(i)) d.textContent = SYMBOLS[targets.get(i)];
    place(d, Math.floor(i / L.n), i % L.n); return d;
  }));
  // choose the number of tray columns that lets the pieces be as big as possible
  const top = by + size + 18, th = H - top, max = Math.max(...pieces.map(p => Math.max(...dims(shape(p)))));
  let best = { k: 0 };
  for (let cols = 2; cols <= 7; cols++) {
    const rows = Math.ceil(pieces.length / cols);
    const k = Math.min(.62, Math.min(W / cols, th / rows) / (max + .5) / S);
    if (k > best.k) best = { k, cols, rows };
  }
  trayScale = best.k;
  const sw = W / best.cols, sh = Math.min(th / best.rows, (max + .7) * S * trayScale);
  tray = pieces.map((_, i) => {
    const row = Math.floor(i / best.cols), inRow = Math.min(best.cols, pieces.length - row * best.cols);
    return { x: (W - inRow * sw) / 2 + (i % best.cols) * sw, y: top + row * sh, w: sw, h: sh };
  });
  pieces.forEach(draw);
}
function place(d, r, c) {
  Object.assign(d.style, { left: c * S + 1 + 'px', top: r * S + 1 + 'px', width: S - 2 + 'px', height: S - 2 + 'px', fontSize: S * .42 + 'px' });
}
function draw(p) {
  p.el.replaceChildren(...shape(p).map(([r, c]) => {
    const d = document.createElement('div'); d.className = 'cell'; place(d, r, c);
    if (L.targets.length) d.textContent = SYMBOLS[p.color];
    return d;
  }));
  move(p);
}
function move(p) {
  if (p.pos) return void (p.el.style.transform = `translate(${bx + p.pos.c * S}px,${by + p.pos.r * S}px) scale(1)`);
  const t = tray[pieces.indexOf(p)], [h, w] = dims(shape(p)), k = trayScale * S;
  p.el.style.transform = `translate(${t.x + (t.w - w * k) / 2}px,${t.y + (t.h - h * k) / 2}px) scale(${trayScale})`;
}

// ---------- dragging ----------
function pieceAt(x, y) {
  const r = Math.floor((y - by) / S), c = Math.floor((x - bx) / S);
  if (r >= 0 && c >= 0 && r < L.n && c < L.n) return occupied().get(r * L.n + c) || null;
  const i = tray.findIndex(t => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h);
  return i >= 0 && !pieces[i].pos ? pieces[i] : null;
}
const local = e => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };

stage.addEventListener('pointerdown', e => {
  if (drag || done || e.button) return;
  const [x, y] = local(e), p = pieceAt(x, y); if (!p) return;
  stage.setPointerCapture(e.pointerId);
  const [h, w] = dims(shape(p));
  drag = { p, id: e.pointerId, x0: x, y0: y, from: p.pos, before: snapshot(), moved: false, spot: null,
    ox: p.pos ? x - bx - p.pos.c * S : w * S / 2, oy: p.pos ? y - by - p.pos.r * S : h * S / 2,
    lift: e.pointerType === 'touch' ? h * S / 2 + S * .8 : 0 }; // keep the piece visible above the finger
});
stage.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const [x, y] = local(e), { p } = drag;
  if (!drag.moved) {
    if (Math.hypot(x - drag.x0, y - drag.y0) < 7) return;
    drag.moved = true; running = true; p.pos = null; p.el.classList.add('drag');
  }
  const px = x - drag.ox, py = y - drag.oy - drag.lift;
  p.el.style.transform = `translate(${px}px,${py}px) scale(1)`;
  const fc = (px - bx) / S, fr = (py - by) / S, occ = occupied(p); let near = .8;
  drag.spot = null; drag.color = check(p, Math.round(fr), Math.round(fc), occ) === 'color';
  for (const r of [Math.floor(fr), Math.ceil(fr)]) for (const c of [Math.floor(fc), Math.ceil(fc)]) {
    const d = Math.hypot(fr - r, fc - c);
    if (d < near && check(p, r, c, occ) === 'ok') { near = d; drag.spot = { r, c }; }
  }
  ghost(p, drag.spot);
});
function ghost(p, pos) {
  board.querySelectorAll('.ghost').forEach(g => g.remove());
  if (pos) shape(p).forEach(([r, c]) => {
    const d = document.createElement('div'); d.className = 'ghost c' + p.color; place(d, r + pos.r, c + pos.c); board.append(d);
  });
}
function drop(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const { p, from, before, moved, spot, color } = drag, cancelled = e.type === 'pointercancel';
  drag = null; ghost(p, null); p.el.classList.remove('drag');
  if (!moved) {
    if (cancelled) return;
    if (p.pos) { p.pos = null; running = true; history.push(before); beep([260]); }      // tap a placed piece: back to the tray
    else if (L.rotate) { p.rot = (p.rot + 1) % 4; running = true; history.push(before); beep([520], .05); }
    return draw(p);
  }
  const [x, y] = local(e), overBoard = x > bx && x < bx + S * L.n && y - 0 > by && y < by + S * L.n;
  if (cancelled) p.pos = from;
  else if (spot) { p.pos = spot; beep([330, 495], .05); }
  else { p.pos = overBoard ? from : null; if (color) toast(T.color); if (overBoard) beep([150], .08); }
  if (from?.r !== p.pos?.r || from?.c !== p.pos?.c) history.push(before);
  move(p); finish();
}
stage.addEventListener('pointerup', drop);
stage.addEventListener('pointercancel', drop);

// ---------- hint: put one piece where the stored solution has it ----------
function hint() {
  if (done || drag) return;
  const id = (p, pos, rot) => p.color + ':' + cellsAt(p, pos, rot).sort((a, b) => a - b);
  const placed = new Set(pieces.filter(p => p.pos).map(p => id(p, p.pos, p.rot)));
  const p = pieces.find(p => p.sol && !placed.has(id(p, p.sol, p.sol.rot)));
  if (!p) return;
  history.push(snapshot()); hints++; running = true;
  const want = new Set(cellsAt(p, p.sol, p.sol.rot));
  for (const q of pieces) if (q !== p && q.pos && cellsAt(q).some(i => want.has(i))) q.pos = null;
  p.rot = p.sol.rot; p.pos = { r: p.sol.r, c: p.sol.c };
  pieces.forEach(draw); beep([440, 660], .07);
  p.el.animate([{ filter: 'brightness(1.8)' }, { filter: 'none' }], 700);
  finish();
}

// ---------- winning ----------
const par = l => LEVELS[l - 1].pieces.length * (15 + worldOf(l) * 5);
const time = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const clock = () => { $('clock').textContent = time(secs); };
function finish() {
  if (done || occupied().size < L.n * L.n) return;
  done = true; running = false;
  const fast = secs <= par(level), stars = 1 + (hints === 0) + fast;
  save.stars[level] = Math.max(save.stars[level] || 0, stars);
  save.best[level] = Math.min(save.best[level] ?? Infinity, secs); store();
  beep([523, 659, 784, 1047], .11); confetti();
  $('winTitle').textContent = level === 50 ? T.allDone : T.won(level);
  $('winStars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('winList').replaceChildren(...[[true, T.filled], [hints === 0, hints ? T.hints(hints) : T.noHints],
    [fast, T.fast(time(par(level)), time(secs))]].map(([ok, text]) => {
    const li = document.createElement('li'); li.className = ok ? '' : 'no'; li.textContent = (ok ? '★ ' : '☆ ') + text; return li; }));
  $('next').textContent = level === 50 ? T.toList : T.next;
  const won = level;
  setTimeout(() => { if (done && level === won && !$('game').hidden) $('win').showModal(); }, 750);
}
function confetti() {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const b = board.getBoundingClientRect();
  for (let i = 0; i < 36; i++) {
    const d = document.createElement('div'); d.className = 'bit c' + i % 5; document.body.append(d);
    d.style.left = b.left + b.width / 2 + 'px'; d.style.top = b.top + b.height / 2 + 'px';
    const x = (Math.random() - .5) * 420, y = -80 - Math.random() * 220;
    d.animate([{ transform: 'none' }, { transform: `translate(${x}px,${y}px) rotate(200deg)`, offset: .4, easing: 'ease-in' },
      { transform: `translate(${x * 1.3}px,420px) rotate(600deg)`, opacity: 0 }], { duration: 1300 + Math.random() * 500, easing: 'ease-out' }).onfinish = () => d.remove();
  }
}

// ---------- menu and buttons ----------
function menu() {
  L = null; running = false; $('game').hidden = true; $('menu').hidden = false;
  $('total').textContent = `★ ${Object.values(save.stars).reduce((a, b) => a + b, 0)} / 150`;
  const now = LEVELS.findIndex((_, i) => !save.stars[i + 1]) + 1;
  $('worlds').replaceChildren(...T.worlds.map(([name, text], w) => {
    const s = document.createElement('section'); s.className = 'world'; s.style.setProperty('--wc', ['#ff6b5e', '#ffbe3d', '#3ecf8e', '#4aa8ff', '#b98aff'][w]);
    const h = document.createElement('h2'), p = document.createElement('p'), g = document.createElement('div');
    h.textContent = name; p.textContent = text; g.className = 'levels';
    for (let l = w * 10 + 1; l <= w * 10 + 10; l++) {
      const b = document.createElement('button'), st = document.createElement('small');
      b.append(String(l), st); st.textContent = '★'.repeat(save.stars[l] || 0);
      b.disabled = !unlocked(l); if (l === now) b.className = 'now';
      b.setAttribute('aria-label', T.stars(l, save.stars[l] || 0));
      b.onclick = () => start(l); g.append(b);
    }
    s.append(h, p, g); return s;
  }));
}
let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 1900);
}
const muteLabel = () => { $('mute').textContent = save.mute ? T.soundOff : T.soundOn; };
function setLang(lang) {
  save.lang = lang; T = TEXT[lang]; store();
  document.documentElement.lang = lang; document.title = $('name').textContent = T.name;
  $('lang').textContent = T.other; $('lang').lang = lang === 'ko' ? 'en' : 'ko';
  for (const id of ['undo', 'reset', 'hint', 'again', 'list']) $(id).textContent = T[id];
  $('back').setAttribute('aria-label', T.list);
  muteLabel(); menu();
}
$('lang').onclick = () => setLang(save.lang === 'ko' ? 'en' : 'ko');
$('mute').onclick = () => { save.mute = !save.mute; store(); muteLabel(); };
$('back').onclick = menu;
$('hint').onclick = hint;
$('undo').onclick = () => { if (!done && !drag && history.length) { restore(history.pop()); pieces.forEach(draw); } };
$('reset').onclick = () => { if (!done && !drag && pieces.some(p => p.pos || p.rot)) { history.push(snapshot()); pieces.forEach(p => { p.pos = null; p.rot = 0; draw(p); }); } };
$('next').onclick = () => { $('win').close(); level < 50 ? start(level + 1) : menu(); };
$('again').onclick = () => { $('win').close(); start(level); };
$('list').onclick = () => { $('win').close(); menu(); };
$('win').addEventListener('cancel', e => e.preventDefault());
setInterval(() => { if (running && !document.hidden) { secs++; clock(); } }, 1000);
new ResizeObserver(() => { if (!drag) layout(); }).observe(stage);
setLang(save.lang);
