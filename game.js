'use strict';
const $ = s => document.querySelector(s);
const TRACKS = window.TRACKS, FLOW = window.FLOW, BONUS = window.BONUS, TAU = Math.PI * 2;
// 지금 쓰는 트랙(곡 또는 보너스). P = 한 박(초)
let song, P, THEMES;
function useTrack(id) { song = TRACKS[id]; song.id = id; P = 60 / song.bpm; THEMES = song.themes; } // 테마: [배경 중심, 배경 끝, 타일, 타일 옆면, 빛]
const FIRE = '#ff5a3c', ICE = '#4db8ff';
const JUDGE = { // [글자, 색, 점수]
  perfect: ['완벽', '#8ff0ad', 1], early2: ['살짝 빨라요', '#ffe27a', .75], late2: ['살짝 늦어요', '#ffe27a', .75],
  early: ['빨라요', '#ff9d5c', .4], late: ['늦어요', '#ff9d5c', .4], over: ['너무 일찍', '#ff5d5d', 0], miss: ['놓침', '#ff5d5d', 0],
};
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = q => 1 - Math.pow(1 - clamp(q), 3), lerp = (a, b, k) => a + (b - a) * k;

/* ---------- 저장 ---------- */
// cleared = 깬 스테이지. 다음 스테이지는 항상 순서상 아직 깨지 않은 첫 번째라서, 곡을 더 넣어도 이어진다
let save = { v: 3, cleared: {}, best: {}, set: { click: 1 }, nick: '', pid: '', mine: {}, at: '' }; // mine = 랭킹에 올릴 내 최고 기록
const preview = new URLSearchParams(location.search).get('go'); // ?go=10 : 10번 스테이지부터 미리 보기(저장하지 않음)
try {
  const s = JSON.parse(localStorage.getItem('orbit3') || 'null'), o = s || JSON.parse(localStorage.getItem('orbit2') || '{}');
  if (s) {
    const was = { 2: { '1-6': '1-7', '1-7': '1-8', '1-8': '1-9', '1-9': '1-10' }, 1: { '1-6': '1-7', '1-7': '1-8', '1-8': '1-9', '1-9': '1-10', '2-4': '2-9', '2-5': '2-10', '3-4': '3-9', '3-5': '3-10', '2-1': '2-2', '2-2': '2-4', '2-3': '2-7', '3-1': '3-2', '3-2': '3-4', '3-3': '3-8' } }[s.v || 1] || {}; // 스테이지를 합치고 줄이기 전 기록의 번호
    for (const f of [...FLOW, ...BONUS]) { const old = s.v === 3 ? f.id : was[f.id] || f.id; if (s.cleared?.[old]) save.cleared[f.id] = 1; if (s.best?.[f.id] && (s.v === 3 || /^1-[1-5]$/.test(f.id))) save.best[f.id] = s.best[f.id]; }
  }
  else for (let i = 1; i <= (o.done | 0); i++) if (i !== 6) save.cleared['1-' + (i > 6 ? i - 1 : i)] = 1;       // 예전 진행 이어받기
  if (s) { save.nick = s.nick || ''; save.pid = s.pid || ''; save.mine = s.mine || {}; save.at = s.at || ''; }
  if (o.set && 'click' in o.set) save.set.click = o.set.click; // 예전에 저장된 싱크 값은 화면과 판정을 밀어서 쓰지 않는다
} catch {}
if (preview) { save.cleared = {}; for (const f of FLOW) { if (f.id === preview || f.n === +preview) break; save.cleared[f.id] = 1; } }
const store = () => { if (!preview) try { localStorage.setItem('orbit3', JSON.stringify(save)); } catch {} };
const nextIdx = () => { const i = FLOW.findIndex(f => !save.cleared[f.id]); return i < 0 ? FLOW.length : i; };
// 지금 있는 단계: 아직 못 깬 첫 스테이지. 다 깬 뒤에는 마지막으로 하던 스테이지(save.at)
const cur = () => FLOW[nextIdx()] || FLOW.find(f => f.id === save.at) || FLOW[FLOW.length - 1];
const fails = {}; // 이번에 켠 동안 스테이지별 실패 횟수
const set = save.set;

/* ---------- X(트위터) 앱 안의 브라우저 ---------- */
// 화면 아래에 붙는 게시글은 페이지를 아래로 내리면 접히고 위로 올리면 다시 나온다.
// 그래서 X에서만 페이지를 길게 만들어 내려 두고, 위로는 올라가지 않게 막는다. 플레이 중에는 아예 움직이지 않는다
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), query = new URLSearchParams(location.search);
const INX = /Twitter/i.test(navigator.userAgent) || query.has('x'), root = document.documentElement;
let swiped = false, touchY = 0;
if (INX) {
  root.classList.add('x'); if (IOS || query.has('x')) root.classList.add('xios');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const fold = () => { if (scrollY < 400) scrollTo({ top: scrollY + 400, behavior: 'smooth' }); };
  addEventListener('load', () => { setTimeout(fold, 350); setTimeout(fold, 1500); }); addEventListener('touchend', () => setTimeout(fold, 60));
}
addEventListener('touchstart', e => { swiped = false; touchY = e.touches[0].clientY; }, { passive: true });

/* ---------- 오디오 ---------- */
const AC = window.AudioContext || window.webkitAudioContext;
let ctx, music, align = 0;
const bufs = new Map(), files = {};
// iOS 16 이하: 소리 없는 음원을 틀어 두면 무음 스위치가 켜져 있어도 게임 소리가 난다
let hush0 = null;
function silent() {
  const n = 4000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), w = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  hush0 = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); hush0.loop = true; hush0.setAttribute('playsinline', ''); hush0.play().catch(() => {});
}
function initAudio() { // 탭 안에서 불러야 iOS에서 소리가 열린다
  if (!ctx) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; else if (IOS) silent(); } catch {} // iOS 무음 스위치에서도 재생
    ctx = new AC({ latencyHint: 'interactive' });
    ctx.addEventListener('statechange', () => { if (ctx.state !== 'running') pause(); });  // 전화나 다른 앱이 소리를 가져가면 멈춰 둔다
  } else if (hush0?.paused) hush0.play().catch(() => {});
  if (ctx.state !== 'running') ctx.resume();
}
// 소리 파일은 필요할 때 하나씩 받는다(파일을 직접 열어도 되도록 script로)
function fetchTrack(id) {
  return files[id] ||= new Promise((ok, no) => { const e = document.createElement('script'); e.src = `data/${id}.audio.js?v=7`; e.onload = ok; e.onerror = () => { delete files[id]; e.remove(); no(Error('load')); }; document.head.append(e); });
}
async function loadTrack(id) {
  if (!bufs.has(id)) {
    const job = (async () => {
      await fetchTrack(id);
      const bin = atob(window.AUDIO[id]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const buf = await new Promise((ok, no) => ctx.decodeAudioData(u8.buffer, ok, no)); return { buf, align: findAlign(buf, TRACKS[id].ref) };
    })();
    bufs.set(id, job); job.catch(() => bufs.delete(id));
    for (const k of bufs.keys()) if (bufs.size > 2 && k !== id) bufs.delete(k);   // 메모리를 위해 두 곡만 들고 있는다
  }
  return bufs.get(id);
}
// 디코더마다 앞부분 무음 길이가 다를 수 있어, 기준 조각과 맞춰 실제 어긋남(초)을 구한다
function findAlign(buf, ref) {
  const { at, rate, data } = ref, L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L, sr = buf.sampleRate, n = sr / rate;
  const score = lag => {
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < data.length; i++) {
      const a = Math.round((at + lag) * sr + i * n), b = Math.round(a + n); let s = 0;
      for (let k = a; k < b; k++) s += L[k] + R[k];
      s /= b - a; xy += s * data[i]; xx += s * s; yy += data[i] * data[i];
    }
    return xy / Math.sqrt(xx * yy || 1);
  };
  let best = -1, lag = 0;
  for (let l = -.1; l <= .1; l += .0002) { const c = score(l); if (c > best) { best = c; lag = l; } }
  return best > .6 ? lag : 0;
}
function tick(when, freq, vol, out) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.setValueAtTime(freq * 1.6, when); o.frequency.exponentialRampToValueAtTime(freq, when + .02);
  g.gain.setValueAtTime(vol, when); g.gain.exponentialRampToValueAtTime(.001, when + .06);
  o.connect(g).connect(out); o.start(when); o.stop(when + .07);
}
// ctx.currentTime은 계단식으로 움직이므로 performance.now()에 부드럽게 맞춘다
let clockOff = null, latency = null;
function syncClock() {
  const d = ctx.currentTime - performance.now() / 1000;
  if (clockOff === null || Math.abs(d - clockOff) > .05) clockOff = d; else clockOff += (d - clockOff) * .06;
  const l = Math.min(.5, ctx.outputLatency || ctx.baseLatency || 0);
  latency = latency === null ? l : latency + (l - latency) * .04;
}
const heard = ms => ms / 1000 + clockOff - latency; // 지금 귀에 들리는 ctx 시각

/* ---------- 플레이 ---------- */
let run = null, paused = false;
const LOOSE = [.06, .1, .165], NORMAL = [.045, .08, .13]; // 완벽, 살짝, 인정(초). 1~3번 스테이지만 느슨하게, 나머지는 모두 보통
const LOCK = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-label="잠김"><path d="M6 10V8a6 6 0 0 1 12 0v2h1a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9a1 1 0 0 1 1-1zm3 0h6V8a3 3 0 0 0-6 0z"/></svg>';
const nm = st => st.label || st.id; // 화면에 보이는 번호. long = 메인처럼 구간을 나눠 완곡까지 가는 보너스
const seq = st => st.bonus ? BONUS : FLOW;
const sect = bar => { const s = song.sections.filter(s => s[0] <= bar + .01).pop(); return { th: s[1], pw: s[2] }; };
const barAt = t => (t - song.offset) / (4 * P);

function prepare(st) {
  if (st.T) { useTrack(st.track); return st.T; }
  useTrack(st.track);
  const T = st.tiles.map(([t, x, y, m], i, a) => {
    const pm = i > 1 ? a[i - 1][3] : m;
    return { t, x, y, m, sp: m === pm ? 0 : m > pm ? 1 : -1, ...sect(t === null ? st.bars[0] : barAt(t)), cp: st.checkpoints.includes(i), hit: 0 };
  });
  T.forEach((a, i) => { const n = T[i + 1]; a.out = n ? Math.atan2(n.y - a.y, n.x - a.x) : 0; });
  const xs = T.map(a => a.x), ys = T.map(a => a.y);
  T.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return st.T = T;
}
function skin(th) { const r = document.documentElement.style; r.setProperty('--tile', THEMES[th][2]); r.setProperty('--side', THEMES[th][3]); }

// 왼쪽 위의 안내. 새 곡이 시작될 때만 자켓이 함께 나온다
function banner(st, opening) {
  const q = TRACKS[st.track], hint = st.bonus && !st.long ? '말소리에 맞춰 탭하세요' : st.hint, c = $('#card');
  const html = (opening ? `<div class="album"><img src="${q.cover}" alt=""><strong>${q.title}</strong></div>` : '') + (st.bonus && !st.long ? '' : `<em${st.long && !opening ? ' class="s"' : ''}>${opening ? nm(st).split(' ').pop() : nm(st)}.</em>`) + `<b>${st.name}</b>${hint ? `<span>${hint}</span>` : ''}`;
  if (c.dataset.id !== st.id || c.className) { c.innerHTML = html; c.dataset.id = st.id; c.className = ''; }
}
const opens = st => (!st.bonus || st.long) && seq(st)[seq(st).indexOf(st) - 1]?.track !== st.track;
// 탭을 기다리는 화면. 메인 화면 없이, 할 차례인 스테이지가 바로 놓여 있다
function ready(st = cur()) {
  start.token = null; stopRun(); if (ctx?.state === 'suspended') ctx.resume(); paused = false; panel(null);
  const T = prepare(st); T.forEach(a => { a.hit = 0; }); skin(T[1].th); bgSet(T[1].th); setCount(''); $('#hud').className = 'ready'; $('#demo').hidden = true; banner(st, opens(st)); root.classList.add('free');
  $('#tip').innerHTML = `${nextIdx() ? '' : '소리를 켜고 '}화면을 탭하면 시작합니다${root.classList.contains('xios') && !ctx ? '<small>게시글이 보이면 위로 쓸어 올려 접어 주세요</small>' : ''}`;
  run = { state: 'ready', st, T, idx: 0, first: 1, cp: 0, cp0: 0, combo: 0, born: performance.now() }; cam.x = T[0].x; cam.y = T[0].y; parts.length = pops.length = rings.length = trail.length = 0;
  fetchTrack(st.track).catch(() => {});
}
let legs = null; // 마지막 체크포인트까지의 점수. 거기서 이어 하면 합쳐서 계산한다
async function start(st, cp = 0, demo = false) {
  panel(null); $('#hud').className = ''; root.classList.remove('free');
  stopRun();
  if (!demo && !st.bonus && save.at !== st.id) { save.at = st.id; store(); }
  const token = start.token = {}, T = prepare(st), first = cp || 1, fi = seq(st).indexOf(st);
  skin(T[first].th); bgSet(T[first].th); setCount('');
  $('#stage').innerHTML = st.bonus && !st.long ? `<small class="solo">${st.name}</small>` : `${nm(st).split(' ').pop()}.<small>${st.name}</small>`; $('#bar').style.left = 32 + $('#stage').offsetWidth + 'px'; $('#stage').className = demo || cp ? 'on' : ''; // 안내가 사라진 뒤 위쪽에 남는다
  if (demo || cp) $('#card').className = 'off'; else banner(st, opens(st));
  $('#demo').hidden = !demo;
  $('#bar').innerHTML = '<i></i>' + st.checkpoints.map(c => `<u class="${c <= cp ? 'on' : ''}" style="left:${c / (T.length - 1) * 100}%"></u>`).join('');
  try { initAudio(); const w = setTimeout(() => { if (start.token === token) setCount('···'); }, 400); const m = await loadTrack(st.track).finally(() => clearTimeout(w)); if (start.token !== token) return; music = m.buf; align = m.align; }
  catch { if (start.token === token) panel(`<h3>소리를 열 수 없어요</h3><p>연결을 확인하고 다시 해주세요. 계속 안 되면 최신 Safari나 Chrome에서 열어 주세요.</p><button class="go" data-a="home">돌아가기</button>`, 'full'); return; }
  const nx = seq(st)[fi + 1]; if (nx) fetchTrack(nx.track).catch(() => {});     // 다음 소리를 미리 받아둔다
  if (ctx.state !== 'running') { await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))]); if (start.token !== token) return; }
  const lead = 8 * P; T.forEach(a => { a.hit = 0; });
  const out = ctx.createGain(), mg = ctx.createGain(), cg = ctx.createGain(), src = ctx.createBufferSource();
  out.connect(ctx.destination); mg.connect(out); cg.connect(out); src.buffer = music; src.connect(mg);
  const c0 = ctx.currentTime + .12, s0 = T[first].t - lead, end = T[T.length - 1].t;
  const at = s => c0 + s - s0;                       // 곡 시각 → ctx 시각
  if (s0 + align >= 0) src.start(c0, s0 + align); else src.start(at(-align), 0);
  mg.gain.setValueAtTime(0, c0); mg.gain.linearRampToValueAtTime(.85, at(T[first].t - P));
  mg.gain.setValueAtTime(.85, at(end + .6)); mg.gain.linearRampToValueAtTime(0, at(end + 2.6)); src.stop(at(end + 2.8));
  for (let k = 0; k < 4; k++) tick(at(T[first].t - (4 - k) * 2 * P), k === 3 ? 1300 : 900, .35, cg);
  if (set.click) for (let i = first; i < T.length; i++) tick(at(T[i].t), T[i].sp ? 640 : 480, .3, cg);
  run = { st, T, idx: first - 1, first, cp, cp0: cp, c0, s0, out, cg, src, end, state: 'play', over: 0, combo: 0, comboAt: 0, auto: demo, born: performance.now(),
    win: !st.bonus && st.n <= 3 ? LOOSE : NORMAL, n: { perfect: 0, early2: 0, late2: 0, early: 0, late: 0, over: 0, miss: 0 }, card: true };
  Object.assign(run, { sum: 0, hits: 0, cont: 0 });
  if (!demo) { if (!cp) legs = null; else if (legs?.id === st.id && legs.cp === cp) Object.assign(run, { n: { ...legs.n }, sum: legs.sum, hits: legs.hits, cont: ++legs.cont }); else run.cont = null; }
  const p0 = T[first - 1]; if (!cp || Math.hypot(cam.x - p0.x, cam.y - p0.y) > 12) { cam.x = p0.x; cam.y = p0.y; }
  clockOff = null; paused = false; parts.length = pops.length = rings.length = trail.length = 0;
}
function stopRun() {
  if (!run) return;
  try { run.src.stop(); } catch {}
  run.out?.disconnect(); run = null;
}
let songTime = ms => run.s0 + heard(ms) - run.c0;
function setCount(t) { const c = $('#count'); if (c.textContent === t) return; c.textContent = t; c.className = ''; void c.offsetWidth; if (t) c.className = 'pop'; }

function judge(name) {
  const j = JUDGE[name], T = run.T; run.n[name]++;
  const a = T[Math.min(run.idx + (name === 'over' || name === 'miss' ? 1 : 0), T.length - 1)];
  if (name === 'perfect') run.combo++; else run.combo = 0;
  run.comboAt = performance.now();
  if (name !== 'perfect') pops.push({ x: a.x, y: a.y, text: j[0], c: j[1], t: performance.now() });
}
function advance(name) {
  const T = run.T, pth = T[run.idx].th, now = performance.now(); run.idx++; const a = T[run.idx]; a.hit = now; judge(name);
  const col = run.idx % 2 ? ICE : FIRE, good = name === 'perfect';
  rings.push({ x: a.x, y: a.y, c: good ? '#ffffff' : JUDGE[name][1], t: now, r: good ? 1.05 : .7, d: 340 });
  for (let i = 0; i < (good ? 6 : 2); i++) burst(a.x, a.y, col, 4.2);
  if (a.sp) { const c = a.sp > 0 ? '#ff5148' : '#49a8ff'; rings.push({ x: a.x, y: a.y, c, t: now, r: 2.6, d: 520 }); pops.push({ x: a.x, y: a.y, text: a.sp > 0 ? '빠르게' : '느리게', c, t: now, big: 1 }); }
  if (a.cp && run.state === 'play') {
    run.cp = run.idx; if (!run.auto) legs = run.cont === null ? null : { id: run.st.id, cp: run.cp, n: { ...run.n }, sum: run.sum, hits: run.hits, cont: run.cont }; rings.push({ x: a.x, y: a.y, c: '#7df0ac', t: now, r: 3, d: 700 });
    $('#bar').querySelectorAll('u')[run.st.checkpoints.indexOf(run.idx)]?.classList.add('on');
  }
  if (a.th !== pth) { // 곡의 구간이 바뀌는 순간
    wave = { from: pth, to: a.th, x: a.x, y: a.y, t: now }; skin(a.th);
    const drop = a.pw === 1 && T[run.idx - 1].pw < 1; punch = drop ? 1 : .4; if (drop) { flash = calm ? 0 : .5; shake = .55; for (let i = 0; i < 40; i++) burst(a.x, a.y, i % 2 ? FIRE : ICE, 10); }
  }
  if (run.idx === T.length - 1) clear();
}
function tap(ms) {
  if (run.state !== 'play' || paused) return;
  if (run.auto) { if (performance.now() - run.born > 500) start(run.st, run.cp0); return; }   // 시범 중 탭하면 바로 도전
  syncClock();
  const t = songTime(ms), n = run.T[run.idx + 1], d = t - n.t, [p, q, r] = run.win;
  if (run.idx === run.first - 1 && d < -2 * P) return;                // 카운트다운 중 탭은 무시
  if (d > r) return;                                                  // 다음 프레임에서 놓침 처리
  const gap = run.idx >= run.first ? n.t - run.T[run.idx].t : 1;
  if (d < -Math.min(r, gap * .62)) {
    judge('over');
    if (++run.over >= 4) die('너무 많이 쳤어요');
    return;
  }
  run.over = Math.max(0, run.over - .34);
  const a = Math.abs(d); run.sum += a; run.hits++;
  advance(a <= p ? 'perfect' : a <= q ? (d < 0 ? 'early2' : 'late2') : d < 0 ? 'early' : 'late');
}
const progress = () => Math.floor(run.idx / (run.T.length - 1) * 100);
function accuracy(n) { let s = 0, c = 0; for (const k in n) { s += n[k] * JUDGE[k][2]; c += n[k]; } return c ? s / c * 100 : 0; }

function die(why) {
  const r = run, a = r.T[r.idx], n = ctx.currentTime; r.state = 'dead'; r.deadAt = performance.now(); shake = 1; hurt = 1;
  r.cg.gain.setValueAtTime(0, n);                                     // 음악은 테이프가 늘어지듯 멈춘다
  r.src.playbackRate.setValueAtTime(1, n); r.src.playbackRate.linearRampToValueAtTime(.25, n + .8);
  r.out.gain.setValueAtTime(1, n); r.out.gain.linearRampToValueAtTime(0, n + .85);
  navigator.vibrate?.(50);
  for (let i = 0; i < 54; i++) burst(a.x, a.y, i % 2 ? FIRE : ICE, 11);
  rings.push({ x: a.x, y: a.y, c: '#ff5d5d', t: r.deadAt, r: 3.4, d: 600 });
  const pr = progress(), b = save.best[r.st.id] || {}, rec = pr > (b.pr || 0); const f = fails[r.st.id] = (fails[r.st.id] || 0) + 1;
  if (rec) { save.best[r.st.id] = { ...b, pr }; store(); }
  setCount(''); $('#card').className = 'off';
  r.result = () => {
    panel(`<h3>${why}</h3><div class="big">${pr}<small>%</small></div><p>${rec && b.pr ? '지금까지 가장 멀리 왔어요. ' : ''}화면을 탭하면 ${r.cp ? '체크포인트에서' : '바로'} 다시 시작합니다</p>
      ${f >= 3 ? '<button class="go" data-a="demo">시범 보기</button>' : ''}<div class="row">${r.cp ? '<button class="sub" data-a="restart">처음부터</button>' : ''}${r.st === cur() ? '' : '<button class="sub" data-a="home">원래 스테이지로</button>'}</div>`, 'tap'); };
  setTimeout(() => { if (run === r && $('#panel').hidden) r.result(); }, 420);
}
function clear() {
  const r = run, n = r.n, acc = accuracy(n), st = r.st, b = save.best[st.id] || {}, full = r.first === 1;
  r.state = 'clear'; r.clearAt = performance.now(); r.camFrom = null; punch = 1; flash = calm ? 0 : .6; $('#bar i').style.transform = 'none';
  if (r.auto) { r.result = () => panel(`<h3>이제 직접 해볼까요?</h3><p>화면을 탭하면 ${r.cp0 ? '체크포인트에서' : '처음부터'} 시작합니다</p><div class="row"><button class="sub" data-a="demo">한 번 더 보기</button></div>`, 'tap'); setTimeout(() => { if (run === r && $('#panel').hidden) r.result(); }, 700); return; }
  const nx = seq(st)[seq(st).indexOf(st) + 1], last = !nx, songEnd = (!st.bonus || st.long) && nx?.track !== st.track;
  save.best[st.id] = { pr: 100, acc: full ? Math.max(b.acc || 0, acc) : b.acc || 0 }; save.cleared[st.id] = 1; fails[st.id] = 0; if (!st.bonus && nx) save.at = nx.id; store();
  const a = r.T[r.idx]; for (let i = 0; i < 70; i++) burst(a.x, a.y, i % 3 ? (i % 2 ? FIRE : ICE) : '#ffd27a', 12);
  for (let k = 0; k < 3; k++) rings.push({ x: a.x, y: a.y, c: '#fff', t: r.clearAt + k * 130, r: 2.5 + k * 1.5, d: 800 });
  const ok = n.perfect, near = n.early2 + n.late2, far = n.early + n.late, bad = n.over + n.miss;
  if (r.cont !== null) keep(st.id, { acc: +acc.toFixed(2), ms: +(r.sum / r.hits * 1000).toFixed(1), cont: r.cont });
  r.result = quick => { // 곡 전체를 완주하면 랭킹이 바로 나오고, 나머지는 버튼으로 들어간다
    const song = whole(st), title = last && !st.bonus ? '모든 스테이지를 깼어요' : full && acc === 100 ? '한 박도 흔들리지 않았어요' : st.bonus && !st.long ? '잘 들었어요' : songEnd || song ? '한 곡을 다 돌았어요' : '완주했어요';
    const seg = [[ok, '#8ff0ad', '완벽'], [near, '#ffe27a', '살짝 어긋남'], [far, '#ff9d5c', '어긋남'], [bad, '#ff5d5d', '실수']];
    panel(`<h3>${title}</h3><div class="big ${song ? 'mid' : ''}"><span id="acc">0.0</span><small>%</small></div>
      <div class="meter">${seg.filter(s => s[0]).map(s => `<i style="flex:${s[0]};background:${s[1]}"></i>`).join('')}</div>
      <div class="keys">${seg.map(s => `<span><i style="background:${s[1]}"></i>${s[2]}<b>${s[0]}</b></span>`).join('')}</div>${song && RANK ? '<div id="rk"></div>' : ''}
      <button class="go" data-a="next">${last ? (st.bonus ? '원래 스테이지로' : '처음으로') : songEnd ? (st.bonus ? '다음 보너스' : '다음 곡') : '다음'}</button>
      <div class="row">${song || !RANK ? '' : '<button class="sub" data-a="rank">랭킹</button>'}<button class="sub" data-a="restart">다시 하기</button>${st.bonus && !last ? '<button class="sub" data-a="home">원래 스테이지로</button>' : ''}</div>`, song ? 'full' : 'tap'); r.shown = performance.now();
    if (song && RANK) board($('#rk'), st, 5);
    const t0 = performance.now(), el = $('#acc'); (function up() { const q = calm || quick ? 1 : ease((performance.now() - t0) / 900); if (!el.isConnected) return; el.textContent = (acc * q).toFixed(1); if (q < 1) requestAnimationFrame(up); })();
  };
  setTimeout(() => { if (run === r && $('#panel').hidden) r.result(); }, 2000);
}
function update(ms) {
  if (!run || paused || run.state !== 'play') return; syncClock();
  const t = songTime(ms);
  if (run.auto) while (run.state === 'play' && t >= run.T[run.idx + 1].t) advance('perfect');
  else while (run.state === 'play' && t > run.T[run.idx + 1].t + run.win[2]) {
    judge('miss'); die('박자를 놓쳤어요'); return;
  }
  const lead = run.T[run.first].t - t, k = Math.ceil(lead / (2 * P));
  if (lead > 0) setCount(k >= 2 && k <= 4 ? String(k - 1) : k === 1 ? '시작' : '');
  else if (run.card) { run.card = false; setCount(''); $('#card').className = 'off'; $('#stage').className = 'on'; }
  $('#bar i').style.transform = `scaleX(${run.idx / (run.T.length - 1)})`;
}

/* ---------- 그리기 ---------- */
const cv = $('#c'), g = cv.getContext('2d'), cam = { x: 0, y: 0 };
const parts = [], pops = [], rings = [], trail = [];
let W, H, U0, U, last = performance.now(), dpr = Math.min(2, devicePixelRatio || 1), slow = 0;
let shake = 0, punch = 0, flash = 0, hurt = 0, hush = 0, theme = 0, wave = null, wipe = null, frozen = 0;
function resize() {
  W = cv.clientWidth || innerWidth; H = cv.clientHeight || innerHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  U0 = clamp(Math.min(W * .15, H * .13), 44, 92); U = U0;
}
addEventListener('resize', resize); resize();
if (window.ResizeObserver) new ResizeObserver(() => { if (cv.clientWidth !== W || cv.clientHeight !== H) resize(); }).observe(cv); // 앱의 막대가 접히거나 나올 때
const X = x => W / 2 + (x - cam.x) * U, Y = y => H * .5 + (y - cam.y) * U;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(lerp(v, y[i], k)).toString(16).padStart(2, '0')).join(''); };
const circle = (x, y, r) => { g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); };
function bgSet(th) { theme = th; wave = null; }
function burst(x, y, c, v) { if (parts.length > 220) return; const a = Math.random() * TAU, s = v * (.25 + Math.random() * .75); parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, c, l: 1, k: 2 + Math.random() * 2 }); }

const stars = Array.from({ length: 40 }, () => [Math.random(), Math.random(), .12 + Math.random() * .5, Math.random() * 1.6 + .6]);
// 배경: 구간 색 + 천천히 도는 큰 궤도 + 드롭에서 켜지는 빛줄기
function scenery(th, beat, pulse, power) {
  const [c1, c2, , , glow] = THEMES[th], R = Math.hypot(W, H) * .62, cx = W / 2, cy = H * .47;
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, R * (1 + pulse * .1)); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  if (power > .5) { // 빛줄기
    g.fillStyle = glow; g.globalAlpha = .035 + pulse * .05;
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU + beat * .035; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * 1.2, a, a + .24); g.fill(); }
  }
  g.strokeStyle = glow; g.fillStyle = glow;
  const ox = cx - cam.x * U * .12 % 60, oy = cy - cam.y * U * .12 % 60;
  for (let k = 0; k < 5; k++) { // 큰 궤도와 그 위를 도는 점
    const r = Math.min(W, H) * (.3 + k * .24) * (1 + pulse * .02 * (k + 1)), a = beat * (k % 2 ? -1 : 1) * .5 / (k + 1) + k * 1.9;
    g.globalAlpha = .1 + pulse * .07; g.lineWidth = 1.5; circle(ox, oy, r); g.stroke();
    g.globalAlpha = .4; circle(ox + Math.cos(a) * r, oy + Math.sin(a) * r, 3 + k * .7); g.fill();
  }
  g.fillStyle = '#fff';
  for (const [a, b, z, s] of stars) { const x = ((a * W - cam.x * U * z * .45) % W + W) % W, y = ((b * H - cam.y * U * z * .45) % H + H) % H; g.globalAlpha = z * (.3 + pulse * .35); circle(x, y, s); g.fill(); }
  g.globalAlpha = 1;
}
function backdrop(now, beat, pulse, power) {
  if (wave) { // 새 구간의 색이 행성에서부터 퍼져 나간다
    const q = (now - wave.t) / 700;
    if (q >= 1) { theme = wave.to; wave = null; scenery(theme, beat, pulse, power); return; }
    scenery(wave.from, beat, pulse, power);
    g.save(); const r = ease(q) * Math.hypot(W, H) * 1.1; circle(X(wave.x), Y(wave.y), r); g.clip(); scenery(wave.to, beat, pulse, power); g.restore();
    g.strokeStyle = THEMES[wave.to][4]; g.globalAlpha = 1 - q; g.lineWidth = 8 * (1 - q) + 1; circle(X(wave.x), Y(wave.y), r); g.stroke(); g.globalAlpha = 1;
  } else scenery(theme, beat, pulse, power);
}

function tilePath(a, b, c, dy) {
  const f = .488, e = .32;
  g.beginPath();
  if (b) g.moveTo(X(lerp(a.x, b.x, f)), Y(lerp(a.y, b.y, f)) + dy); else g.moveTo(X(a.x - (c.x - a.x) * e), Y(a.y - (c.y - a.y) * e) + dy);
  g.lineTo(X(a.x), Y(a.y) + dy);
  if (c) g.lineTo(X(lerp(a.x, c.x, f)), Y(lerp(a.y, c.y, f)) + dy); else g.lineTo(X(a.x + (a.x - b.x) * e), Y(a.y + (a.y - b.y) * e) + dy);
}
// 타일 목록을 두 번에 나눠 그린다: 옆면(두께) → 윗면
function drawTiles(L) {
  g.lineJoin = 'round'; g.lineCap = 'butt';
  for (const { a, b, c, al, dy, side } of L) { g.globalAlpha = al; tilePath(a, b, c, dy + U * .13); g.strokeStyle = side; g.lineWidth = U * .56; g.stroke(); }
  for (const { a, b, c, al, dy, face, side } of L) {
    g.globalAlpha = al; g.lineJoin = 'round'; g.lineCap = 'butt';
    tilePath(a, b, c, dy); g.strokeStyle = side; g.lineWidth = U * .56; g.stroke(); g.strokeStyle = face; g.lineWidth = U * .49; g.stroke();
    const x = X(a.x), y = Y(a.y) + dy;
    if (a.sp) { // 배속
      const up = a.sp > 0, z = up ? 1 : -1; g.fillStyle = up ? '#e0312b' : '#1f78d1'; circle(x, y, U * .215); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = U * .055; g.lineCap = 'round';
      for (const q of [-.5, .5]) { const cx = x + q * U * .13; g.beginPath(); g.moveTo(cx - z * U * .04, y - U * .09); g.lineTo(cx + z * U * .05, y); g.lineTo(cx - z * U * .04, y + U * .09); g.stroke(); }
    }
    if (a.cp) { g.strokeStyle = '#1c9a5b'; g.lineWidth = U * .07; circle(x, y, U * .29); g.stroke(); }
    if (a.goal) { g.strokeStyle = '#22131a'; g.lineWidth = U * .06; circle(x, y, U * .17); g.stroke(); g.fillStyle = '#22131a'; circle(x, y, U * .07); g.fill(); }
  }
  g.globalAlpha = 1;
}
function planet(x, y, c, s = 1) {
  const r = U * .235 * s, gl = g.createRadialGradient(x, y, r * .6, x, y, r * 2.5);
  gl.addColorStop(0, c + '99'); gl.addColorStop(1, c + '00'); g.fillStyle = gl; circle(x, y, r * 2.5); g.fill();
  const b = g.createRadialGradient(x - r * .35, y - r * .4, r * .1, x, y, r); b.addColorStop(0, mix(c, '#ffffff', .65)); b.addColorStop(.45, c); b.addColorStop(1, mix(c, '#200a14', .35));
  g.fillStyle = b; circle(x, y, r); g.fill();
}
function addTrail(x, y, c, id, dt) { trail.push({ x, y, c, id, l: 1 }); if (Math.random() < dt * 14) parts.push({ x, y, vx: (Math.random() - .5) * .6, vy: (c === FIRE ? -1 : 1) * (.3 + Math.random() * .5), c, l: .8, k: 1.8, dot: 1 }); }
function drawTrail(dt) { // 혜성 꼬리
  g.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) { const p = trail[i], q = trail[i - 1]; if (p.id !== q.id || p.l <= 0) continue; g.globalAlpha = p.l * p.l * .6; g.strokeStyle = p.c; g.lineWidth = U * .4 * p.l; g.beginPath(); g.moveTo(X(q.x), Y(q.y)); g.lineTo(X(p.x), Y(p.y)); g.stroke(); }
  for (const p of trail) p.l -= dt * 3.2; while (trail.length && trail[0].l <= 0) trail.shift(); g.globalAlpha = 1;
}
function drawFx(now, dt) {
  for (let i = rings.length; i--;) { const r = rings[i], q = (now - r.t) / r.d; if (q >= 1) { rings.splice(i, 1); continue; } if (q < 0) continue; g.globalAlpha = (1 - q) * .8; g.strokeStyle = r.c; g.lineWidth = U * .1 * (1 - q) + 1; circle(X(r.x), Y(r.y), U * (.28 + r.r * ease(q))); g.stroke(); }
  g.lineCap = 'round';
  for (let i = parts.length; i--;) { // 불티
    const p = parts[i]; p.l -= dt * p.k; if (p.l <= 0) { parts.splice(i, 1); continue; }
    const dr = Math.exp(-dt * 4); p.vx *= dr; p.vy *= dr; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = p.l;
    if (p.dot) { g.fillStyle = p.c; circle(X(p.x), Y(p.y), U * .05 * p.l + .5); g.fill(); }
    else { g.strokeStyle = p.c; g.lineWidth = U * .07 * p.l + .5; g.beginPath(); g.moveTo(X(p.x), Y(p.y)); g.lineTo(X(p.x - p.vx * .06), Y(p.y - p.vy * .06)); g.stroke(); }
  }
  g.textAlign = 'center'; g.lineJoin = 'round';
  for (let i = pops.length; i--;) {
    const p = pops[i], q = (now - p.t) / 750; if (q >= 1) { pops.splice(i, 1); continue; }
    g.font = font(U0 * (p.big ? .42 : .34)); g.globalAlpha = 1 - q * q * q; const y = Y(p.y) - U * (.7 + .35 * ease(q));
    g.lineWidth = 6; g.strokeStyle = 'rgba(20,8,14,.75)'; g.strokeText(p.text, X(p.x), y); g.fillStyle = p.c; g.fillText(p.text, X(p.x), y);
  }
  g.globalAlpha = 1;
}
const font = px => `900 ${Math.round(px)}px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif`;

const AHEAD = 14;
function drawRun(now, dt, ms, rdt = dt) {
  const { T } = run, N = T.length - 1, i = Math.min(run.idx, N), a = T[i], nx = T[i + 1], dead = run.state === 'dead', won = run.state === 'clear';
  if (run.state === 'ready') { const c = 2 * P / a.m; frozen = nx.t - (Math.ceil(2.2 / c) + 1) * c + (now - run.born) / 1000 % c; } // 제자리에서 돌며 기다린다
  else if (!paused && !dead) frozen = songTime(ms);
  const t = frozen, beat = (t - song.offset) / P, ph = beat - Math.floor(beat), bar = barAt(t), power = a.pw;
  const snare = power > .5 && ((Math.floor(beat) % 4) + 4) % 4 === 2;                          // 드롭에서는 3박 스네어를 세게
  const pulse = run.state !== 'play' || calm || paused ? 0 : Math.pow(1 - ph, 3) * (snare ? 1 : power > .5 ? .65 : .4);
  const quiet = song.quiets.some(([s, e]) => bar > s && bar < e) && run.state === 'play';
  hush += ((quiet ? 1 : 0) - hush) * Math.min(1, dt * (quiet ? 14 : 9));
  if (won) { // 지나온 길 전체를 보여준다
    const q = calm ? 1 : clamp((now - run.clearAt - 250) / 1500), e = q < .5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2, [x0, y0, x1, y1] = T.box;
    run.camFrom ||= { x: cam.x, y: cam.y, u: U, top: $('#top').getBoundingClientRect().bottom + 16 }; // 오른쪽 위 버튼에 가리지 않게 그 아래에 그린다
    const top = run.camFrom.top, low = Math.max(H * .42, top + 90);
    const land = W > H, fit = Math.min(U0, (land ? W * .46 : W * .84) / (x1 - x0 + 1), (land ? H * .7 : low - top) / (y1 - y0 + 1));
    U = run.camFrom.u * Math.pow(fit / run.camFrom.u, e);
    cam.x = lerp(run.camFrom.x, (x0 + x1) / 2 + (land ? W * .24 / fit : 0), e); cam.y = lerp(run.camFrom.y, (y0 + y1) / 2 + (land ? 0 : (H / 2 - (top + low) / 2) / fit), e);
  } else {
    // 카메라: 앞으로 1.5초 동안 지나갈 길의 평균 위치를 비춘다
    U = U0 * (1 + (calm ? 0 : punch * .1 + pulse * .022 - hush * .06));
    let tx = 0, ty = 0, j = i;
    for (let k = 0; k < 9; k++) {
      const q = t + k * .19; while (j < T.length - 2 && T[j + 1].t <= q) j++;
      const A = T[j], B = T[j + 1] || A, t0 = A.t === null ? B.t - P : A.t, f = B === A ? 0 : clamp((q - t0) / (B.t - t0));
      tx += lerp(A.x, B.x, f) / 9; ty += lerp(A.y, B.y, f) / 9;
    }
    const ck = dead ? 0 : 1 - Math.exp(-rdt * 7); cam.x += (tx - cam.x) * ck; cam.y += (ty - cam.y) * ck;
  }
  g.save();
  if (shake > 0 && !calm) g.translate((Math.random() - .5) * 18 * shake, (Math.random() - .5) * 18 * shake);
  backdrop(now, beat, pulse, power);
  if (hush > .01) { g.globalAlpha = hush * .55; g.fillStyle = '#050207'; g.fillRect(-20, -20, W + 40, H + 40); g.globalAlpha = 1; }

  // 타일: 앞쪽은 솟아오르며 나타나고, 지나온 쪽은 가라앉으며 사라진다
  const L = [], frac = nx && a.t !== null ? clamp((t - a.t) / (nx.t - a.t)) : 0, pos = i + frac, born = (now - run.born) / 1000;
  const lo = won ? 0 : Math.max(0, i - 7), hi = won ? N : Math.min(N, i + AHEAD);
  for (let k = hi; k >= lo; k--) {
    const c = T[k], th = THEMES[c.th]; let al = 1, dy = 0, face = th[2];
    if (won) { const w = (now - run.clearAt - 500) / 1300 * N - k, lit = w > 0 ? Math.exp(-w / N * 9) : 0; al = k > i - 7 ? 1 : ease((now - run.clearAt) / 700); face = mix(th[2], '#ffffff', lit); }
    else {
      const e = ease((pos + AHEAD - k) / 3.5) * ease(born * 3.2 - Math.abs(k - i) * .16), q = clamp((pos - k - 2.6) / 3.6);
      al = e * (1 - q); dy = calm ? 0 : (1 - e) * U * .8 + q * q * U * 1.3;
      const fl = c.hit ? 1 - (now - c.hit) / 380 : 0;
      if (fl > 0) { face = mix(th[2], '#ffffff', fl); dy += calm ? 0 : Math.sin(clamp(1 - fl) * Math.PI) * U * .09; } else if (c.hit) face = mix(th[2], th[3], .35);
      if (dead && !calm) { const f = Math.max(0, (now - run.deadAt) / 1000 - .08 - Math.abs(k - i) * .045); dy += f * f * U * 26; al *= clamp(1 - f * 1.3); }
    }
    if (al > .01) { c.goal = k === N; L.push({ a: c, b: T[k - 1], c: T[k + 1], al, dy, face, side: th[3] }); }
  }
  drawTiles(L);
  if (!dead) {
    const fix = i % 2 ? ICE : FIRE, mov = i % 2 ? FIRE : ICE, w = Math.PI * a.m / P;
    const ang = nx ? a.out - w * (nx.t - t) : T[i - 1].out + Math.PI + w * (t - a.t), ox = a.x + Math.cos(ang), oy = a.y + Math.sin(ang), sc = ease(born * 2.4);
    g.strokeStyle = mov; g.globalAlpha = .28 * sc; g.lineWidth = 2; circle(X(a.x), Y(a.y), U); g.stroke(); g.globalAlpha = 1;
    if (!paused && sc > .8) addTrail(ox, oy, mov, i, dt); drawTrail(paused ? 0 : dt);
    const sq = a.hit ? clamp(1 - (now - a.hit) / 220) : 0; planet(X(a.x), Y(a.y), fix, sc * (1 + sq * .28)); planet(X(ox), Y(oy), mov, sc);
  }
  drawFx(now, paused ? 0 : dt); g.restore();
  if (run.combo >= 8 && run.state === 'play') { // 연속 완벽
    const q = clamp(1 - (now - run.comboAt) / 180), y = Math.max(96, H * .17); g.textAlign = 'center'; g.fillStyle = THEMES[a.th][2]; g.globalAlpha = .92;
    g.font = font(52 * (1 + q * .16)); g.fillText(run.combo, W / 2, y + 22); g.globalAlpha = .7; g.font = font(14); g.fillText('연속 완벽', W / 2, y + 44); g.globalAlpha = 1;
  }
}
// 원이 화면을 덮었다가 열리며 장면이 바뀐다
function sweep(c, mid) { if (wipe) return; wipe = { c, mid, t: performance.now() }; }
function drawWipe(now) {
  if (!wipe) return; const R = Math.hypot(W, H), q = (now - wipe.t) / 380;
  g.fillStyle = wipe.c;
  if (!wipe.open) { circle(W / 2, H / 2, ease(q) * R); g.fill(); if (q >= 1) { const m = wipe.mid; wipe = { c: wipe.c, open: 1, t: performance.now() }; m(); } return; }
  if (q >= 1) { wipe = null; return; }
  g.beginPath(); g.rect(0, 0, W, H); g.arc(W / 2, H / 2, q * q * R * .62, 0, TAU, true); g.fill('evenodd');
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = now - last, dt = clamp(raw / 1000, 0, .05), rdt = clamp(raw / 1000, 0, .3); last = now; // rdt: 프레임이 떨어져도 실제 시간만큼
  if (raw > 24 && raw < 200) slow++; else slow = Math.max(0, slow - .5);      // 느린 기기에서는 해상도를 낮춘다
  if (slow > 50 && dpr > 1) { dpr = Math.max(1, dpr - .5); slow = 0; resize(); }
  const ms = performance.now(); update(ms); root.classList.toggle('play', run?.state === 'play' && !paused);
  if (run) drawRun(ms, dt, ms, rdt); else { g.fillStyle = THEMES[theme][1]; g.fillRect(0, 0, W, H); }
  if (flash > .01) { g.globalAlpha = flash; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
  if (hurt > .01) { const v = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .25, W / 2, H / 2, Math.hypot(W, H) * .55); v.addColorStop(0, 'rgba(255,40,40,0)'); v.addColorStop(1, `rgba(255,40,40,${hurt * .6})`); g.fillStyle = v; g.fillRect(0, 0, W, H); }
  const f = Math.exp(-rdt * 6); flash *= f; hurt *= Math.exp(-rdt * 2.5); punch *= f; shake = Math.max(0, shake - rdt * 2.8);
  drawWipe(ms);
}

/* ---------- 화면 ---------- */
function panel(html, cls) { const p = $('#panel'); p.hidden = !html; p.className = cls || ''; if (html) { const b = p.firstElementChild; b.innerHTML = html; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; } }
const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l2.4 5 5.5.7-4 3.8 1 5.5-4.9-2.7L7.1 19l1-5.5-4-3.8L9.6 9z"/></svg>';
$('#star i').innerHTML = STAR;
function bonusMenu() {
  const ids = [...new Set(BONUS.filter(f => f.long).map(f => f.track))];
  panel(`<h3>보너스</h3>${ids.map(id => { const far = BONUS.find(f => f.track === id && !save.cleared[f.id]); // 구간은 메인처럼 순서대로 열린다
    return `<div class="trk big2"><img src="${TRACKS[id].cover}" alt=""><b>${TRACKS[id].title}</b></div><div class="chips">${BONUS.map((f, k) => f.track !== id ? '' :
      `<button data-b="${k}" ${save.cleared[f.id] || f === far ? '' : 'disabled'} class="${f === far ? 'cur' : ''}" aria-label="${nm(f)}. ${f.name}">${nm(f).split(' ').pop()}${save.cleared[f.id] || f === far ? '' : LOCK}</button>`).join('')}</div>`; }).join('')}
    <div class="bonus">${BONUS.map((f, k) => { if (f.long) return ''; const b = save.best[f.id] || {}, done = save.cleared[f.id];
    return `<button data-b="${k}" class="${done ? 'done' : ''}">${STAR}<b>${f.name}</b><small>${done ? `${(b.acc || 0).toFixed(1)}%` : b.pr ? `${b.pr}%까지` : '도전 전'}</small></button>`; }).join('')}</div><button class="sub" data-a="close">닫기</button>`, 'full');
}

/* ---------- 랭킹 ---------- */
// 랭킹 서버 주소. 정적 호스팅에서 주소가 없으면 랭킹을 숨긴다
const RANK = window.RANK_API || (/\.(github\.io|pages\.dev)$/.test(location.hostname) ? '' : '/api/rank');
const lastBar = {}; for (const f of [...FLOW, ...BONUS]) lastBar[f.track] = Math.max(lastBar[f.track] || 0, f.bars[1]);
const whole = st => (!st.bonus || st.long) && st.bars[0] === 0 && st.bars[1] === lastBar[st.track]; // 곡을 처음부터 끝까지 치는 스테이지
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const beats = (a, b) => (a.cont > 0) - (b.cont > 0) || b.acc - a.acc || a.ms - b.ms; // server.py의 key()와 같은 순서
function keep(id, rec) { if (!save.mine[id] || beats(rec, save.mine[id]) < 0) { save.mine[id] = rec; store(); } if (save.nick && RANK) rankApi().catch(() => {}); }
// 아직 안 올린 기록을 모두 올리고 stage의 순위를 받아온다. 닉네임을 정하기 전에는 보기만 한다
async function rankApi(stage) {
  if (!save.pid) { save.pid = [...crypto.getRandomValues(new Uint8Array(16))].map(v => v.toString(16).padStart(2, '0')).join(''); store(); }
  const name = preview ? '' : save.nick, sent = name ? Object.entries(save.mine).filter(([, r]) => !r.sent) : [], stop = new AbortController(), w = setTimeout(() => stop.abort(), 7000);
  try {
    const res = await fetch(RANK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: stop.signal, body: JSON.stringify({ id: save.pid, name, stage, scores: Object.fromEntries(sent) }) });
    if (!res.ok) throw new Error(res.status);
    const out = await res.json(); if (sent.length) { for (const [, r] of sent) r.sent = 1; store(); } return out;
  } finally { clearTimeout(w); }
}
const nickForm = go => `<form class="nick"><label for="nick">랭킹에 올릴 닉네임을 넣어 주세요</label><div><input id="nick" type="text" placeholder="10자까지" value="${esc(save.nick)}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"><button class="go">${go}</button></div></form>`;
function askNick(el, go, done) {
  el.innerHTML = nickForm(go);
  el.querySelector('form').onsubmit = e => {
    e.preventDefault(); const i = $('#nick'), v = [...i.value.replace(/\s+/g, ' ').trim()].slice(0, 10).join('').trim(); if (!v) { i.focus(); return; }
    i.blur(); if (!INX) scrollTo(0, 0); save.nick = v; store(); done();
  };
}
async function board(el, st, size) { // 닉네임이 없으면 먼저 묻고, 등록하면 순위를 보여준다
  if (!save.nick) return askNick(el, '등록', () => board(el, st, size));
  el.innerHTML = '<p class="wait">랭킹을 불러오고 있어요</p>'; let d;
  try { d = await rankApi(st.id); } catch {
    if (el.isConnected) { el.innerHTML = '<p class="wait">랭킹 서버에 연결하지 못했어요. 기록은 저장해 두었다가 연결되면 올립니다</p><button class="sub">다시 연결</button>'; el.querySelector('button').onclick = () => board(el, st, size); } return;
  }
  if (!el.isConnected) return;
  const row = r => `<li class="${r.me ? 'me' : ''}"><i>${r.rank}</i><b>${esc(r.name)}</b><small>${r.cont ? `이어하기 ${r.cont}회` : `오차 ${r.ms.toFixed(0)}ms`}</small><em>${r.acc.toFixed(1)}%</em></li>`, top = d.top.slice(0, size);
  el.innerHTML = (d.mine ? `<div class="rkh"><b>${d.mine.rank}위</b><span>${d.total}명 중</span></div>` : '') + (d.total ? `<ol class="rk">${top.map(row).join('')}${d.mine && d.mine.rank > size ? row(d.mine) : ''}</ol>` : '<p class="wait">아직 기록이 없어요</p>');
}
function rankPanel() {
  const st = run.st; panel(`<h3>${st.bonus && !st.long ? st.name : `${nm(st)}. ${st.name}`} 랭킹</h3><div id="rk" class="tall"></div><button class="sub" data-a="result">닫기</button>`, 'full'); board($('#rk'), st, 10);
}
function nickPanel() {
  panel('<h3>닉네임</h3><div id="rk" class="tall"></div><button class="sub" data-a="settings">닫기</button>', 'full'); askNick($('#rk'), '저장', () => { rankApi().catch(() => {}); settings(); });
}

function settings() {
  panel(`<div class="hd"><h3>설정</h3><span>@fitohec</span></div><div style="margin:10px 0 22px"><button class="opt" data-o="click" role="switch" aria-checked="${!!set.click}"><span>타격음<small>쳐야 할 순간마다 짧은 소리를 냅니다</small></span><span class="sw ${set.click ? 'on' : ''}"></span></button>
    ${RANK ? `<button class="opt" data-a="nick"><span>닉네임<small>랭킹에 보이는 이름입니다</small></span><em>${esc(save.nick) || '정하기'}</em></button>` : ''}
    <button class="opt" data-a="list"><span>지난 스테이지<small>깬 스테이지를 골라 다시 합니다</small></span><em>고르기</em></button>
    ${Object.keys(save.best).length ? '<button class="opt" data-a="reset"><span>진행 초기화<small>1-1부터 다시 시작합니다. 보너스 기록도 지워집니다</small></span><em id="rs">초기화</em></button>' : ''}</div><button class="go" data-a="close">닫기</button>`, 'full');
}
function stageList() {
  const far = nextIdx(), ids = [...new Set(FLOW.map(f => f.track))];
  panel(`<h3>지난 스테이지</h3>${ids.map(id => `<div class="trk"><img src="${TRACKS[id].cover}" alt=""><b>${TRACKS[id].title}</b></div><div class="chips">${FLOW.map((f, k) => f.track !== id ? '' :
    `<button data-s="${k}" ${save.cleared[f.id] || k === far ? '' : 'disabled'} class="${k === far ? 'cur' : ''}" aria-label="${f.id}. ${f.name}">${f.id}${save.cleared[f.id] || k === far ? '' : LOCK}</button>`).join('')}</div>`).join('')}<button class="sub" data-a="settings">닫기</button>`, 'full');
}
function pause() {
  if (!run || run.state !== 'play' || paused) return; paused = true; ctx.suspend(); setCount(''); pausePanel();
}
function pausePanel() {
  panel(`<h3>잠시 멈춤</h3><div class="big">${progress()}<small>%</small></div><div style="height:18px"></div><button class="go" data-a="resume">계속하기</button><div class="row"><button class="sub" data-a="restart">처음부터</button><button class="sub" data-a="settings">설정</button></div>`, 'full');
}
let resuming = null;
function resume() {
  if (!run || !paused) return;
  panel(null); const r = run, me = resuming = {}; let k = 3;
  const step = () => { if (me !== resuming || run !== r || !paused || !$('#panel').hidden) return; if (k) { setCount(String(k--)); setTimeout(step, 450); } else { setCount(''); ctx.resume().then(() => { if (run === r) { clockOff = null; paused = false; } }).catch(() => { if (run === r) pausePanel(); }); } }; step();
}
function go(st) { if (wipe) return; initAudio(); loadTrack(st.track).catch(() => {}); sweep(TRACKS[st.track].themes[0][1], () => start(st)); }
function home() { sweep(THEMES[theme][1], () => ready()); }
function next() { const q = seq(run.st), nx = q[q.indexOf(run.st) + 1]; if (nx) go(nx); else if (run.st.bonus) home(); else sweep(THEMES[theme][1], () => ready(FLOW[0])); }
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || wipe) return; const { a, o } = b.dataset;
  if (b.id === 'star') bonusMenu();
  else if (b.id === 'openSet' || a === 'settings') settings();
  else if (b.id === 'pause') pause();
  else if (b.dataset.b) { panel(null); go(BONUS[b.dataset.b]); }
  else if (b.dataset.s) { panel(null); go(FLOW[b.dataset.s]); }
  else if (o) { set[o] = set[o] ? 0 : 1; store(); b.querySelector('.sw').classList.toggle('on'); b.setAttribute('aria-checked', !!set[o]); }
  else if (a === 'reset') { const r = $('#rs'); if (r.dataset.sure) { save.cleared = {}; save.best = {}; save.at = ''; store(); ready(); } else { r.dataset.sure = 1; r.textContent = '한 번 더 누르면 초기화'; } }
  else if (a === 'close') { if (run && paused) pausePanel(); else if (run?.result) run.result(true); else panel(null); }
  else if (a === 'list') stageList();
  else if (a === 'nick') nickPanel();
  else if (a === 'rank') rankPanel();
  else if (a === 'result') run.result(true);
  else if (a === 'home') home();
  else if (a === 'next') next();
  else if (a === 'resume') resume(); else if (a === 'restart') start(run.st);
  else if (a === 'demo') start(run.st, run.auto ? run.cp0 : run.cp, true);
});
// 이벤트가 실제로 일어난 시각을 쓴다(화면 처리 지연 제거)
const stamp = e => { const n = performance.now(); return e.timeStamp > n - 200 && e.timeStamp <= n ? e.timeStamp : n; };
function press(e) {
  if (wipe) return; if (!run) return;
  if (run.state === 'clear') { if (!$('#panel').hidden && !$('#panel').classList.contains('tap')) return; if (run.auto ? performance.now() - run.clearAt > 700 : performance.now() - run.shown > 500) run.auto ? start(run.st, run.cp0) : next(); }
  else if (run.state === 'dead') { if (!$('#panel').hidden && !$('#panel').classList.contains('tap')) return; if (performance.now() - run.deadAt > 700) start(run.st, run.cp); } else tap(stamp(e));
}
function wake() { // 기다리는 화면에서 시작. 손을 뗄 때 불러야 iOS에서 소리가 열린다
  if (wipe || !$('#panel').hidden) return; if (run?.state === 'ready') start(run.st);
}
cv.addEventListener('pointerdown', e => { e.preventDefault(); press(e); });
cv.addEventListener('touchend', () => { if (!swiped) wake(); }); cv.addEventListener('click', wake);
addEventListener('keydown', e => {
  if (e.target.closest?.('input') || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key === 'Tab') return;
  if (e.key === 'Escape') return paused ? resume() : pause();
  if (paused || e.target.closest?.('button')) return;
  e.preventDefault(); if (run?.state === 'ready') wake(); else press(e);
});
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('touchmove', e => {
  const dy = e.touches[0].clientY - touchY, box = e.target.closest?.('.box'); if (Math.abs(dy) > 10) swiped = true;
  const roll = box && box.scrollHeight > box.clientHeight + 1; // 판 안에 더 볼 것이 있으면 그 안에서만 움직인다
  if (roll ? dy > 0 && box.scrollTop <= 0 : !(INX && dy < 0 && run?.state !== 'play')) { if (e.cancelable) e.preventDefault(); }
}, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); } });

ready(); requestAnimationFrame(frame);
if (query.has('debug')) { // ?debug : 폰에서 화면과 소리 상태를 확인할 때
  const d = document.createElement('pre'); d.style.cssText = 'position:fixed;left:8px;top:40%;z-index:9;font:11px/1.4 monospace;color:#8ff0ad;pointer-events:none;white-space:pre-wrap;width:94%'; document.body.append(d);
  setInterval(() => { d.textContent = `X ${INX} iOS ${IOS}\n화면 ${innerWidth}x${innerHeight} 캔버스 ${W}x${H} 스크롤 ${Math.round(scrollY)}\n소리 ${ctx ? `${ctx.state} ${ctx.sampleRate} 지연 ${Math.round((ctx.outputLatency || ctx.baseLatency || 0) * 1000)}ms` : '아직'} 세션 ${navigator.audioSession?.type || '없음'}\n${navigator.userAgent}`; }, 300);
}
