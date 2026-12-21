/* 正文演示共用的图形、代码面板和播放控件。 */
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
  const z = (cls, k, list) => '<div class="zone ' + cls + '"><div class="zk">' + k + '</div><div class="toks">' + list.map(t => th(t, 'tok-' + t)).join('') + '</div></div>';
  return '<div class="zones">' + z('z-owner', 'Owner', mon.owner ? [mon.owner] : []) + z('z-entry', 'EntryList', mon.entry) + z('z-wait', 'WaitSet', mon.wait) + '</div>';
}
function thrTable(names, tmap, st) {
  return '<div class="tbl-wrap"><table class="thr"><thead><tr><th>线程</th><th>状态</th><th>jstack</th></tr></thead><tbody>' + names.map(t => {
    const x = tmap[t];
    return '<tr class="' + chg(st, 'th' + t).trim() + '"><td>' + th(t) + '</td><td>' + pill(x.st) + '</td><td><code class="js">' + esc(x.js || '—') + '</code></td></tr>';
  }).join('') + '</tbody></table></div>';
}
const TS = (st, js, note) => ({st, js: js || '', note: note || ''});

/* ===================== 控件 ===================== */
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

/* 键盘只控制正在操作的图。离开图或切走页面时暂停，保留读到的那一步。 */
let activeDemo = null;
function selectDemo(e) { activeDemo = e.target.closest('.lab'); }
document.addEventListener('pointerdown', selectDemo, true);
document.addEventListener('focusin', selectDemo);
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || !activeDemo?._key || !activeDemo.offsetParent) return;
  if (e.target.closest('input,select,textarea,summary') || (e.key === ' ' && e.target.closest('button,a'))) return;
  if (activeDemo._key(e)) e.preventDefault();
});
function leaveDemo(el) {
  if (activeDemo === el) activeDemo = null;
  el._stop?.();
}
const stopAll = () => $$('.lab').forEach(leaveDemo);
const inView = window.IntersectionObserver && new IntersectionObserver(entries => {
  for (const entry of entries) if (!entry.isIntersecting) leaveDemo(entry.target);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopAll(); });
addEventListener('pagehide', stopAll);

/* 默认读 Markdown 里的总览。按下一步或播放才展开逐步执行的代码和状态。 */
function stepLab(root, cfg) {
  const q = s => $(s, root);
  const overview = q('.overview');
  const vars = cfg.variants ? '<div class="vars">' + segHtml(cfg.variantLabel, cfg.variants.map(v => ['v', v.key, v.label])) + '</div>' : '';
  overview.insertAdjacentHTML('beforebegin',
    '<div class="lab-head">' + vars + '<div class="ctrl stepper">' +
      '<button type="button" class="btn b-all" title="返回全图">全图</button>' +
      '<button type="button" class="btn b-prev" aria-label="上一步" title="上一步（←）">' + icon('prev') + '<span>上一步</span></button>' +
      '<div class="prog"><button type="button" class="btn icon b-play"></button><ol class="dots"></ol><span class="step-count"></span></div>' +
      '<button type="button" class="btn b-next" aria-label="下一步" title="下一步（→）"><span>下一步</span>' + icon('next') + '</button></div>' +
    '<div class="narr" aria-live="polite"><p class="narr-t"></p><p class="narr-p"></p></div></div>');
  root.insertAdjacentHTML('beforeend', '<div class="bench"><div class="code-col"></div><div class="stage"></div></div>');
  const codeCol = q('.code-col'), stage = q('.stage'), bench = q('.bench'), narr = q('.narr');
  const dots = q('.dots'), count = q('.step-count');
  const bAll = q('.b-all'), bPrev = q('.b-prev'), bNext = q('.b-next'), bPlay = q('.b-play');
  let variant = cfg.variants?.[0].key, steps, i = -1, timer = null;

  function setVariant(key) {
    variant = key;
    steps = cfg.steps(key);
    dots.innerHTML = steps.map((s, j) => '<li><button type="button" data-i="' + j + '" aria-label="第 ' + (j + 1) + ' 步，' + esc(s.t) + '"></button></li>').join('');
    pressSeg(root, b => b.dataset.v === key);
  }
  function playLabel() {
    const atEnd = i === steps.length - 1;
    bPlay.innerHTML = icon(timer ? 'pause' : atEnd ? 'reset' : 'play');
    bPlay.title = timer ? '暂停' : atEnd ? '重播' : '播放';
    bPlay.setAttribute('aria-label', bPlay.title);
  }
  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
    playLabel();
  }
  function showStep(next) {
    i = Math.max(-1, Math.min(next, steps.length - 1));
    if (i === steps.length - 1) stop();
    overview.hidden = i >= 0;
    bench.hidden = narr.hidden = i < 0;
    bAll.setAttribute('aria-pressed', String(i < 0));
    bPrev.disabled = i < 0;
    bNext.disabled = i === steps.length - 1;
    count.textContent = i < 0 ? '共 ' + steps.length + ' 步' : (i + 1) + ' / ' + steps.length;
    $$('button', dots).forEach((btn, j) => {
      btn.className = j === i ? 'cur' : j < i ? 'done' : '';
      if (j === i) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });
    playLabel();
    if (i < 0) return;
    const st = steps[i], panels = cfg.code(variant);
    codeCol.classList.toggle('multi', panels.length > 1);
    codeCol.innerHTML = panels.map(p => codePanel(p, st.hl)).join('');
    scrollHl(codeCol);
    flip(stage, () => { stage.innerHTML = cfg.stage(st.s, st, variant); });
    q('.narr-t').textContent = st.t;
    q('.narr-p').innerHTML = st.d;
    say(narr);
  }
  function play() {
    if (timer) { stop(); return; }
    timer = setInterval(() => showStep(i + 1), 3600);
    if (i < 0 || i === steps.length - 1) showStep(0);
    else playLabel();
  }
  const jump = n => { stop(); showStep(n); };
  bAll.onclick = () => jump(-1);
  bPrev.onclick = () => jump(i - 1);
  bNext.onclick = () => jump(i + 1);
  bPlay.onclick = play;
  dots.onclick = e => { const b = e.target.closest('button'); if (b) jump(+b.dataset.i); };
  $$('.seg button', root).forEach(b => {
    b.onclick = () => { setVariant(b.dataset.v); jump(Math.max(i, 0)); };
  });
  root._key = e => {
    if (e.key === 'ArrowRight') { jump(i + 1); return true; }
    if (e.key === 'ArrowLeft') { jump(i - 1); return true; }
    if (e.key === ' ') { play(); return true; }
    return false;
  };
  root._stop = stop;
  setVariant(variant);
  showStep(-1);
}

function mountDemo(el) {
  const cfg = DEMOS[el.dataset.lab];
  try {
    (cfg.run || stepLab)(el, cfg);
    inView?.observe(el);
  } catch (err) {
    el.insertAdjacentHTML('beforeend', '<p class="none">无法加载演示，请刷新页面重试。</p>');
    console.error(el.id, err);
  }
}
