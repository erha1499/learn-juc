/* 正文演示共用的图形、代码面板与纯手动分步控件（无自动播放）。 */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const RM = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const icon = (id, title) => '<svg class="i" aria-hidden="true"' + (title ? '><title>' + esc(title) + '</title' : '') + '><use href="#i-' + id + '"/></svg>';
const ico = (id, title) => '<span class="ico" title="' + esc(title || '') + '" aria-label="' + esc(title || '') + '">' + icon(id) + '</span>';

const KW = new Set('public private protected static final void int long boolean new synchronized while if else return for try catch finally true false null volatile this class extends throw var'.split(' '));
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
const TCOL = {A: 't1', B: 't2', C: 't3', T1: 't1', T2: 't2', T3: 't3', T4: 't4', main: 't3', waiter: 't1', owner: 't2', blocked: 't3', t: 't1', C1: 't1', C2: 't3', P: 't2', W1: 't4', W2: 't4', W3: 't2', W4: 't1', W: 't3', 'pool-2': 't2'};
const th = (t, key) => '<span class="th" style="--c:var(--' + (TCOL[t] || 't1') + ')"' + (key ? ' data-flip="' + key + '"' : '') + '>' + t + '</span>';
const PILL = {RUNNABLE: 'ok', BLOCKED: 'bad', WAITING: 'wait', TIMED_WAITING: 'wait', NEW: 'idle', TERMINATED: 'idle'};
const pill = st => '<span class="pill ' + (PILL[st] || 'idle') + '">' + st + '</span>';
const chg = (step, k) => (step && step.chg && step.chg.includes(k) ? ' chg' : '');

/* FLIP：重绘前记下带 data-flip 的元素位置，重绘后平滑滑到新位置 */
function flip(container, update) {
  const before = {};
  if (!RM) $$('[data-flip]', container).forEach(el => { before[el.dataset.flip] = el.getBoundingClientRect(); });
  update();
  if (RM || !container.offsetParent) return;
  $$('[data-flip]', container).forEach(el => {
    if (!el.animate) return;
    const b = before[el.dataset.flip], a = el.getBoundingClientRect();
    if (!b) { el.animate([{opacity: 0, transform: 'scale(.88)'}, {opacity: 1, transform: 'none'}], {duration: 220, easing: 'cubic-bezier(.16,1,.3,1)'}); return; }
    const dx = b.left - a.left, dy = b.top - a.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) el.animate([{transform: 'translate(' + dx + 'px,' + dy + 'px)'}, {transform: 'none'}], {duration: 420, easing: 'cubic-bezier(.22,1,.36,1)'});
  });
}

/* 代码面板：单面板不强加标题栏，只在多角色或需要标注来源时显示标题 */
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
    return '<div class="ln' + (m ? ' hl' : '') + '"' + (m ? ' style="--c:var(--' + (TCOL[m] || 't1') + ')"' : '') + '><span class="no">' + (p.nums ? esc(p.nums[i]) : i + 1) + '</span><span class="tx">' + ((p.plain ? esc(L) : hiJava(L)) || ' ') + '</span>' + (m ? '<span class="who">' + m + '</span>' : '') + '</div>';
  }).join('');
  const maxNo = p.nums ? Math.max(...p.nums.map(n => String(n).length)) : String(p.lines.length).length;
  const noStyle = maxNo > 2 ? ' style="--no-w:' + (maxNo * 0.65 + 1.1).toFixed(1) + 'em"' : '';
  return '<div class="code">' + (p.title ? '<div class="code-h">' + esc(p.title) + '</div>' : '') + '<div class="code-b"' + noStyle + '>' + body + '</div></div>';
}
function scrollHl(col) {
  $$('.code-b', col).forEach(b => {
    const el = $('.hl', b);
    if (!el) return;
    const top = el.offsetTop;
    if (top < b.scrollTop + 8 || top > b.scrollTop + b.clientHeight - 40) b.scrollTop = Math.max(0, top - b.clientHeight / 3);
  });
}

/* Monitor 三个区域、简洁线程状态行 */
function zones(mon) {
  const z = (cls, k, list) => '<div class="zone ' + cls + '"><div class="zk">' + k + '</div><div class="toks">' + list.map(t => th(t, 'tok-' + t)).join('') + '</div></div>';
  return '<div class="zones">' + z('z-owner', 'Owner', mon.owner ? [mon.owner] : []) + z('z-entry', 'EntryList', mon.entry) + z('z-wait', 'WaitSet', mon.wait) + '</div>';
}
function thrTable(names, tmap, st) {
  const hasJs = names.some(t => tmap[t].js);
  return '<div class="tbl-wrap"><table class="thr"><tbody>' + names.map(t => {
    const x = tmap[t];
    return '<tr class="' + chg(st, 'th' + t).trim() + '"><td>' + th(t) + '</td><td>' + pill(x.st) + '</td>' + (hasJs ? '<td><code class="js">' + esc(x.js || '') + '</code></td>' : '') + '</tr>';
  }).join('') + '</tbody></table></div>';
}
const TS = (st, js) => ({st, js: js || ''});

/* 旁白切换时轻微浮入 */
function say(el) {
  if (RM || !el) return;
  el.classList.remove('in');
  void el.offsetWidth;
  el.classList.add('in');
}

/* 键盘 ← / → / Home / End 只控制当前操作中的图 */
let activeDemo = null;
function setActiveDemo(next) {
  if (activeDemo === next) return;
  if (activeDemo) activeDemo.classList.remove('kbd-on');
  activeDemo = next;
  if (activeDemo) activeDemo.classList.add('kbd-on');
}
function selectDemo(e) { setActiveDemo(e.target.closest('.lab')); }
document.addEventListener('pointerdown', selectDemo, true);
document.addEventListener('focusin', selectDemo);
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || !activeDemo?._key || !activeDemo.offsetParent) return;
  if (e.target.closest('input,select,textarea,summary')) return;
  if (activeDemo._key(e)) e.preventDefault();
});

/* 纯手动分步器：打开即看第 1 步，只保留纯图标 ← / → 与步骤点，无自动播放。 */
function stepLab(root, cfg) {
  const q = s => $(s, root);
  const steps = typeof cfg.steps === 'function' ? cfg.steps() : cfg.steps;
  const panels = cfg.code ? (typeof cfg.code === 'function' ? cfg.code() : cfg.code) : [];
  const hasCode = panels.length > 0;
  if (hasCode) root.classList.add('has-code');
  q('.lab-top').insertAdjacentHTML('beforeend',
    '<div class="stepper" role="group" aria-label="步骤">' +
      '<button type="button" class="btn icon b-prev" aria-label="上一步" title="上一步（←）">' + icon('prev') + '</button>' +
      '<ol class="dots"></ol><span class="step-count"></span>' +
      '<button type="button" class="btn icon b-next" aria-label="下一步" title="下一步（→）">' + icon('next') + '</button>' +
    '</div>');
  root.insertAdjacentHTML('beforeend',
    '<div class="narr" aria-live="polite"><p class="narr-t"></p><p class="narr-p"></p></div>' +
    '<div class="bench' + (hasCode ? '' : ' solo') + '">' + (hasCode ? '<div class="code-col"></div>' : '') + '<div class="stage"></div></div>');
  const codeCol = hasCode ? q('.code-col') : null;
  const stage = q('.stage'), narr = q('.narr'), dots = q('.dots'), count = q('.step-count');
  const bPrev = q('.b-prev'), bNext = q('.b-next');
  let i = 0, ready = false;

  dots.innerHTML = steps.map((s, j) => '<li><button type="button" data-i="' + j + '" aria-label="第 ' + (j + 1) + ' 步，' + esc(s.t) + '"></button></li>').join('');

  function showStep(next) {
    i = Math.max(0, Math.min(next, steps.length - 1));
    bPrev.disabled = i === 0;
    bNext.disabled = i === steps.length - 1;
    bNext.classList.toggle('primary', i < steps.length - 1);
    count.textContent = (i + 1) + '/' + steps.length;
    $$('button', dots).forEach((btn, j) => {
      btn.className = j === i ? 'cur' : j < i ? 'done' : '';
      if (j === i) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });
    const st = steps[i];
    if (codeCol) {
      codeCol.classList.toggle('multi', panels.length > 1);
      codeCol.innerHTML = panels.map(p => codePanel(p, st.hl)).join('');
      scrollHl(codeCol);
    }
    if (ready) flip(stage, () => { stage.innerHTML = cfg.stage(st.s, st); });
    else stage.innerHTML = cfg.stage(st.s, st);
    q('.narr-t').textContent = st.t;
    q('.narr-p').innerHTML = st.d;
    if (ready) say(narr);
    ready = true;
  }
  bPrev.onclick = () => showStep(i - 1);
  bNext.onclick = () => showStep(i + 1);
  dots.onclick = e => { const b = e.target.closest('button'); if (b) showStep(+b.dataset.i); };
  root._steps = steps;
  root._goto = showStep;
  root._key = e => {
    if (e.key === 'ArrowRight') { showStep(i + 1); return true; }
    if (e.key === 'ArrowLeft') { showStep(i - 1); return true; }
    if (e.key === 'Home') { showStep(0); return true; }
    if (e.key === 'End') { showStep(steps.length - 1); return true; }
    return false;
  };
  showStep(0);
}

function mountDemo(el) {
  const cfg = DEMOS[el.dataset.lab];
  try {
    if (!cfg) throw new Error('未注册演示：' + el.dataset.lab);
    stepLab(el, cfg);
  } catch (err) {
    el.insertAdjacentHTML('beforeend', '<p class="none">无法加载演示，请刷新页面重试。</p>');
    console.error(el.id, err);
  }
}
