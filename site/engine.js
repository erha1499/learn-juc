/* 演示引擎：手册和实验室共用。build.py 把 engine.js、demos.js 和页面自己的脚本按顺序拼进同一个函数作用域。
   这里放所有演示都要用的东西：转义与 Java 高亮、线程标记、状态徽章、FLIP 动画、代码面板、分段控件、逐步播放器和键盘。 */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const RM = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const icon = id => '<svg class="i" aria-hidden="true"><use href="#i-' + id + '"/></svg>';

const KW = new Set('public private protected static final void int long boolean new synchronized while if else return for try catch true false null volatile this class extends throw'.split(' '));
function hiJava(src) {
  const re = /(\/\/.*$)|("(?:[^"\\]|\\.)*")|\b([A-Za-z_][A-Za-z0-9_]*)\b|\b(\d+)\b/g;
  let out = '', last = 0, m;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index));
    if (m[1]) out += '<span class="c-com">' + esc(m[1]) + '</span>';
    else if (m[2]) out += '<span class="c-str">' + esc(m[2]) + '</span>';
    else if (m[3]) out += KW.has(m[3]) ? '<span class="c-kw">' + m[3] + '</span>' : (/^[A-Z]/.test(m[3]) ? '<span class="c-ty">' + m[3] + '</span>' : m[3]);
    else if (m[4]) out += '<span class="c-num">' + m[4] + '</span>';
    last = re.lastIndex;
  }
  return out + esc(src.slice(last));
}

/* 线程用四种颜色区分，同一个名字在所有演示里颜色不变 */
const TCOL = {A: 't1', B: 't2', C: 't3', T1: 't1', T2: 't2', T3: 't3', T4: 't4', main: 't3', waiter: 't1', owner: 't2', blocked: 't3', t: 't1', C1: 't1', C2: 't3', P: 't2', W1: 't4', W2: 't4', W: 't3'};
const th = (t, key) => '<span class="th" style="--c:var(--' + (TCOL[t] || 't1') + ')"' + (key ? ' data-flip="' + key + '"' : '') + '>' + t + '</span>';
const PILL = {RUNNABLE: 'ok', BLOCKED: 'bad', WAITING: 'wait', TIMED_WAITING: 'wait', NEW: 'idle', TERMINATED: 'idle'};
const pill = st => '<span class="pill ' + (PILL[st] || 'idle') + '">' + st + '</span>';
const chg = (step, k) => (step && step.chg && step.chg.includes(k) ? ' chg' : '');

/* FLIP：重绘前记下带 data-flip 的元素位置，重绘后让它们从旧位置滑到新位置；新出现的元素淡入 */
function flip(container, update) {
  const before = {};
  if (!RM) $$('[data-flip]', container).forEach(el => { before[el.dataset.flip] = el.getBoundingClientRect(); });
  update();
  if (RM || !container.offsetParent) return;
  $$('[data-flip]', container).forEach(el => {
    if (!el.animate) return;
    const b = before[el.dataset.flip], a = el.getBoundingClientRect();
    if (!b) { el.animate([{opacity: 0, transform: 'scale(.85)'}, {opacity: 1, transform: 'none'}], {duration: 280, easing: 'cubic-bezier(.16,1,.3,1)'}); return; }
    const dx = b.left - a.left, dy = b.top - a.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{transform: 'translate(' + dx + 'px,' + dy + 'px)'}, {transform: 'none'}], {duration: 520, easing: 'cubic-bezier(.22,1,.36,1)'});
  });
}

/* 代码面板：高亮的行带上执行它的线程 */
function codePanel(p, hl) {
  const marks = {};
  (hl || []).forEach(h => {
    if (h.p !== p.id) return;
    let idx = h.i;
    if (idx == null) {
      idx = p.lines.findIndex(L => L.includes(h.f));
      if (idx < 0 && window.console) console.warn('高亮行没找到：', h.f);
    }
    if (idx >= 0) marks[idx] = h.t || 'A';
  });
  const body = p.lines.map((L, i) => {
    const m = marks[i];
    return '<div class="ln' + (m ? ' hl' : '') + '"' + (m ? ' style="--c:var(--' + TCOL[m] + ')"' : '') + '><span class="no">' + (p.nums ? esc(p.nums[i]) : i + 1) + '</span><span class="tx">' + ((p.plain ? esc(L) : hiJava(L)) || ' ') + '</span>' + (m ? '<span class="who">' + m + '</span>' : '') + '</div>';
  }).join('');
  return '<div class="code"><div class="code-h">' + esc(p.title) + '</div><div class="code-b">' + body + '</div></div>';
}
function scrollHl(col) {
  $$('.code-b', col).forEach(b => {
    const el = $('.hl', b);
    if (!el) return;
    const top = el.offsetTop;
    if (top < b.scrollTop + 8 || top > b.scrollTop + b.clientHeight - 40) b.scrollTop = Math.max(0, top - b.clientHeight / 3);
  });
}

/* Monitor 的三个区域、线程状态表：好几个演示共用 */
function zones(mon) {
  const z = (cls, k, list, sub) => '<div class="zone ' + cls + '"><div class="zk">' + k + '</div><div class="toks">' + (list.length ? list.map(t => th(t, 'tok-' + t)).join('') : '<span class="none">空</span>') + '</div><div class="zs">' + sub + '</div></div>';
  return '<div class="zones">' + z('z-owner', 'Owner', mon.owner ? [mon.owner] : [], '持有锁的线程') + z('z-entry', 'EntryList', mon.entry, '等锁 · BLOCKED') + z('z-wait', 'WaitSet', mon.wait, '调用了 wait · WAITING') + '</div>';
}
function thrTable(names, tmap, st) {
  return '<div class="tbl-wrap"><table class="thr"><thead><tr><th>线程</th><th>状态</th><th>jstack 里能看到</th></tr></thead><tbody>' + names.map(t => {
    const x = tmap[t];
    return '<tr class="' + chg(st, 'th' + t).trim() + '"><td>' + th(t) + '</td><td>' + pill(x.st) + (x.note ? '<div class="tn">' + x.note + '</div>' : '') + '</td><td><code class="js">' + esc(x.js || '—') + '</code></td></tr>';
  }).join('') + '</tbody></table></div>';
}
const TS = (st, js, note) => ({st, js: js || '', note: note || ''});

/* ===================== 控件 ===================== */
function labTop(cfg) {
  if (cfg.bare) return '';
  return '<div class="lab-top"><h3 class="lab-title">' + cfg.title + '</h3>' + (cfg.intro ? '<p class="lab-intro">' + cfg.intro + '</p>' : '') + '</div>';
}
function iconBtn(cls, id, label) {
  return '<button type="button" class="btn icon ghost ' + cls + '" title="' + label + '" aria-label="' + label + '">' + icon(id) + '</button>';
}
/* 分段控件：选中的那一格由一块底板滑过去（Arc segmented-control 的做法），按钮本身不变 */
function segHtml(label, items) {
  return '<div class="seg" role="group" aria-label="' + label + '"><span class="seg-glide" aria-hidden="true"></span>' +
    items.map(x => '<button type="button" data-' + x[0] + '="' + x[1] + '" aria-pressed="false">' + x[2] + '</button>').join('') + '</div>';
}
/* 演示所在的视图隐藏时量不出尺寸：每个分段控件挂一个 ResizeObserver，显示出来（或字体换了）时再对齐一次 */
const segRO = window.ResizeObserver ? new ResizeObserver(ents => ents.forEach(en => segSync(en.target, true))) : null;
const segSeen = new WeakSet();
function segSync(seg, instant) {
  if (segRO && !segSeen.has(seg)) { segSeen.add(seg); segRO.observe(seg); }
  const on = $('button[aria-pressed="true"]', seg), g = $('.seg-glide', seg);
  if (!g) return;
  if (!on || !seg.offsetParent) { g.style.opacity = on ? '' : '0'; return; }
  if (instant || !g.style.width) g.style.transition = 'none';
  g.style.opacity = '1';
  g.style.width = on.offsetWidth + 'px';
  g.style.height = on.offsetHeight + 'px';
  g.style.transform = 'translate(' + (on.offsetLeft - 3) + 'px,' + (on.offsetTop - 3) + 'px)';
  if (g.style.transition === 'none') { void g.offsetWidth; g.style.transition = ''; }
}
function pressSeg(root, fn) {
  $$('.seg', root).forEach(seg => {
    $$('button', seg).forEach((b, i) => b.setAttribute('aria-pressed', fn(b, i) ? 'true' : 'false'));
    segSync(seg);
  });
}
/* 旁白换了内容就轻轻浮上来 */
function say(el) {
  if (RM || !el) return;
  el.classList.remove('in');
  void el.offsetWidth;
  el.classList.add('in');
}

/* ===================== 键盘：最近操作过的演示响应 ← → 空格 ===================== */
let ACTIVE = null;
const STOPPERS = [];
function setActive(l) { if (ACTIVE === l) return; if (ACTIVE) ACTIVE.classList.remove('is-active'); ACTIVE = l; l.classList.add('is-active'); }
document.addEventListener('pointerdown', e => { const l = e.target.closest('.lab'); if (l) setActive(l); }, true);
document.addEventListener('focusin', e => { const l = e.target.closest('.lab'); if (l) setActive(l); });
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || !ACTIVE || !ACTIVE.offsetParent || !ACTIVE._key) return;
  const tg = e.target, tag = tg && tg.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (e.key === ' ' && tag === 'BUTTON') return;
  if (ACTIVE._key(e)) e.preventDefault();
});
/* 演示所在的视图被切走时，停掉正在自动播放的演示 */
const stopAll = () => STOPPERS.forEach(f => f());

/* ===================== 逐步演示 ===================== */
function stepLab(root, cfg) {
  const seg = cfg.variants ? segHtml(cfg.variantLabel, cfg.variants.map(v => ['v', v.key, v.label])) : '<span></span>';
  root.innerHTML = labTop(cfg) +
    '<div class="lab-head"><div class="ctrl">' + seg + '<div class="btns">' +
      iconBtn('b-reset', 'reset', '从头开始') +
      iconBtn('b-prev', 'prev', '上一步（←）') +
      '<button type="button" class="btn icon ghost b-play"></button>' +
      '<button type="button" class="btn primary b-next" title="下一步（→）"><span>下一步</span>' + icon('next') + '</button></div></div>' +
    '<div class="prog"><ol class="dots"></ol><span class="step-n"></span></div>' +
    '<div class="narr" aria-live="polite"><p class="narr-t"></p><p class="narr-p"></p></div></div>' +
    '<div class="bench' + (cfg.stack ? ' stack' : '') + '">' + (cfg.code ? '<div class="code-col"></div>' : '') + '<div class="stage"></div></div>';
  const q = s => $(s, root);
  const codeCol = q('.code-col'), stage = q('.stage'), K = q('.step-n'), T = q('.narr-t'), P = q('.narr-p'), dots = q('.dots'), narr = q('.narr');
  const bPrev = q('.b-prev'), bNext = q('.b-next'), bPlay = q('.b-play');
  const S = {v: cfg.variants ? cfg.variants[0].key : null, i: 0, timer: null, shown: -1};
  let steps = cfg.steps(S.v);
  function render() {
    const st = steps[S.i];
    if (codeCol) { codeCol.innerHTML = cfg.code(S.v).map(p => codePanel(p, st.hl)).join(''); scrollHl(codeCol); }
    flip(stage, () => { stage.innerHTML = cfg.stage(st.s, st, S.v); });
    K.textContent = (S.i + 1) + ' / ' + steps.length;
    if (S.shown !== S.v + ':' + S.i) { S.shown = S.v + ':' + S.i; say(narr); }
    T.textContent = st.t;
    P.innerHTML = st.d;
    dots.innerHTML = steps.map((s, i) => '<li><button type="button" data-i="' + i + '" class="' + (i === S.i ? 'cur' : i < S.i ? 'done' : '') + '" aria-label="第 ' + (i + 1) + ' 步：' + esc(s.t) + '"' + (i === S.i ? ' aria-current="step"' : '') + '></button></li>').join('');
    bPrev.disabled = S.i === 0;
    bNext.disabled = S.i === steps.length - 1;
    const end = S.i === steps.length - 1;
    const pl = S.timer ? ['pause', '暂停（空格）'] : end ? ['reset', '重播（空格）'] : ['play', '自动播放（空格）'];
    bPlay.innerHTML = icon(pl[0]);
    bPlay.title = pl[1];
    bPlay.setAttribute('aria-label', pl[1]);
    pressSeg(root, b => b.dataset.v === S.v);
  }
  const go = i => { S.i = Math.max(0, Math.min(steps.length - 1, i)); render(); };
  const stop = () => { if (S.timer) { clearInterval(S.timer); S.timer = null; } };
  function play() {
    if (S.timer) { stop(); render(); return; }
    if (S.i === steps.length - 1) S.i = 0;
    S.timer = setInterval(() => { if (S.i >= steps.length - 1) { stop(); render(); return; } go(S.i + 1); }, 3600);
    render();
  }
  bPrev.onclick = () => { stop(); go(S.i - 1); };
  bNext.onclick = () => { stop(); go(S.i + 1); };
  bPlay.onclick = play;
  q('.b-reset').onclick = () => { stop(); go(0); };
  dots.onclick = e => { const b = e.target.closest('button'); if (b) { stop(); go(+b.dataset.i); } };
  $$('.seg button', root).forEach(b => { b.onclick = () => { stop(); S.v = b.dataset.v; steps = cfg.steps(S.v); S.i = Math.min(S.i, steps.length - 1); render(); }; });
  root._key = e => {
    if (e.key === 'ArrowRight') { stop(); go(S.i + 1); return true; }
    if (e.key === 'ArrowLeft') { stop(); go(S.i - 1); return true; }
    if (e.key === ' ') { play(); return true; }
    return false;
  };
  STOPPERS.push(() => { if (S.timer) { stop(); render(); } });
  render();
}

/* 挂载：手册正文里的挂载点和实验室页面都走这里 */
function mountDemo(el, id, opt) {
  const d = DEMOS[id];
  if (!d) { el.innerHTML = '<p class="none">没有这个演示：' + esc(id) + '</p>'; return; }
  const cfg = Object.assign({}, d, opt || {});
  el.classList.add('lab');
  el.classList.toggle('bare', !!cfg.bare);
  el.dataset.lab = id;
  try { (d.run || stepLab)(el, cfg); } catch (err) { el.innerHTML = '<p class="none">这个演示加载失败：' + esc(err.message) + '</p>'; if (window.console) console.error(err); }
}
