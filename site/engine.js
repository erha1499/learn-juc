/* 正文演示共用的图形、Prism 语法高亮、morphdom 原地补丁与纯手动分步控件（支持键盘与手势，无自动播放）。 */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const RM = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)').matches : false;
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const icon = (id, title) => '<svg class="i" aria-hidden="true"' + (title ? '><title>' + esc(title) + '</title' : '') + '><use href="#i-' + id + '"/></svg>';
const ico = (id, title) => '<span class="ico"' + (title ? ' data-tip="' + esc(title) + '" aria-label="' + esc(title) + '"' : '') + '>' + icon(id) + '</span>';

/* Prism.js 语法高亮（Java / SQL），并保持跨行多行注释在每行闭合 */
function hiCode(src, lang) {
  const g = window.Prism && Prism.languages && Prism.languages[lang];
  return g ? Prism.highlight(src, g, lang) : esc(src);
}
const hiJava = src => hiCode(src, 'java');

function splitHighlightedLines(html) {
  const lines = [], open = [];
  let cur = '', last = 0, m;
  const re = /(<span\b[^>]*>|<\/span>|\n)/g;
  while ((m = re.exec(html))) {
    cur += html.slice(last, m.index);
    const tok = m[1];
    if (tok === '\n') {
      cur += '</span>'.repeat(open.length);
      lines.push(cur);
      cur = open.join('');
    } else if (tok === '</span>') {
      if (open.length) open.pop();
      cur += tok;
    } else {
      open.push(tok);
      cur += tok;
    }
    last = re.lastIndex;
  }
  cur += html.slice(last) + '</span>'.repeat(open.length);
  lines.push(cur);
  return lines;
}

/* 线程用四种颜色区分，同一个名字在所有演示里颜色不变 */
const TCOL = {A: 't1', B: 't2', C: 't3', T1: 't1', T2: 't2', T3: 't3', T4: 't4', main: 't3', waiter: 't1', owner: 't2', blocked: 't3', t: 't1', C1: 't1', C2: 't3', P: 't2', W1: 't4', W2: 't4', W3: 't2', W4: 't1', W: 't3', 'pool-2': 't2'};
const th = (t, key) => '<span class="th" style="--c:var(--' + (TCOL[t] || 't1') + ')"' + (key ? ' data-flip="' + key + '"' : '') + '>' + t + '</span>';
const PILL = {RUNNABLE: 'ok', BLOCKED: 'bad', WAITING: 'wait', TIMED_WAITING: 'wait', NEW: 'idle', TERMINATED: 'idle'};
const pill = st => '<span class="pill ' + (PILL[st] || 'idle') + '">' + st + '</span>';
const chg = (step, k) => (step && step.chg && step.chg.includes(k) ? ' chg' : '');

/* morphdom 原地补丁 + FLIP：先取消未结束的旧位移动画，避免快速连按时徽章重叠 */
function morphChildren(container, html, keyFn) {
  if (typeof window.morphdom === 'function') {
    const tag = container.tagName.toLowerCase();
    window.morphdom(container, '<' + tag + '>' + html + '</' + tag + '>', {
      childrenOnly: true,
      getNodeKey: keyFn || (n => n.id || (n.dataset && n.dataset.flip) || undefined),
      onBeforeElUpdated(fromEl, toEl) {
        if (fromEl.isEqualNode(toEl)) return false;
        return true;
      }
    });
  } else {
    container.innerHTML = html;
  }
}

function flip(container, html) {
  const before = {};
  const prevChg = new Set($$('.chg', container));
  if (!RM) {
    $$('[data-flip]', container).forEach(el => {
      if (el.getAnimations) el.getAnimations().forEach(a => a.cancel());
      before[el.dataset.flip] = el.getBoundingClientRect();
    });
  }
  morphChildren(container, html);
  if (RM || !container.offsetParent) return;
  const reChg = $$('.chg', container).filter(el => prevChg.has(el));
  if (reChg.length) {
    reChg.forEach(el => el.classList.remove('chg'));
    void container.offsetWidth;
    reChg.forEach(el => el.classList.add('chg'));
  }
  $$('[data-flip]', container).forEach(el => {
    if (!el.animate) return;
    const b = before[el.dataset.flip], a = el.getBoundingClientRect();
    if (!b) {
      el.animate([{opacity: 0, transform: 'scale(.9)'}, {opacity: 1, transform: 'none'}], {duration: 220, easing: 'cubic-bezier(.16,1,.3,1)'});
      return;
    }
    const dx = b.left - a.left, dy = b.top - a.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      el.animate([{transform: 'translate(' + dx + 'px,' + dy + 'px)'}, {transform: 'none'}], {duration: 360, easing: 'cubic-bezier(.22,1,.36,1)'});
    }
  });
}

/* 代码面板：Prism 高亮按面板缓存一次，morphdom 原地更新高亮行并保持滚动位置 */
function codePanel(p, hl) {
  if (!p._hi) {
    p._hi = p.plain ? p.lines.map(esc) : splitHighlightedLines(hiCode(p.lines.join('\n'), p.lang || 'java'));
  }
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
    return '<div class="ln' + (m ? ' hl' : '') + '" data-ln="' + esc(p.id) + '-' + i + '"' + (m ? ' style="--c:var(--' + (TCOL[m] || 't1') + ')"' : '') + '><span class="no">' + (p.nums ? esc(p.nums[i]) : i + 1) + '</span><span class="tx">' + (p._hi[i] || ' ') + '</span>' + (m ? '<span class="who">' + m + '</span>' : '') + '</div>';
  }).join('');
  const maxNo = p.nums ? Math.max(...p.nums.map(n => String(n).length)) : String(p.lines.length).length;
  const noStyle = maxNo > 2 ? ' style="--no-w:' + (maxNo * 0.65 + 1.1).toFixed(1) + 'em"' : '';
  return '<div class="code" data-code-id="' + esc(p.id) + '">' + (p.title ? '<div class="code-h">' + esc(p.title) + '</div>' : '') + '<div class="code-b"' + noStyle + '>' + body + '</div></div>';
}
function scrollHl(col) {
  $$('.code-b', col).forEach(b => {
    const el = $('.hl', b);
    if (!el) return;
    const top = el.offsetTop;
    if (top < b.scrollTop + 8 || top > b.scrollTop + b.clientHeight - 40) {
      const target = Math.max(0, top - b.clientHeight / 3);
      if (b.scrollTo && !RM) b.scrollTo({top: target, behavior: 'smooth'});
      else b.scrollTop = target;
    }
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

/* 键盘 ← / → / Home / End 只控制当前视口内操作中的图 */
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
  if (e.target.closest('input,select,textarea,summary,dialog')) return;
  const r = activeDemo.getBoundingClientRect();
  if (r.bottom < 0 || r.top > innerHeight) return;
  if (activeDemo._key(e)) e.preventDefault();
});

/* 纯手动分步器：打开即看第 1 步，纯图标步进 + 悬停预览步骤点 + 移动端左右滑动，无自动播放。 */
function stepLab(root, cfg) {
  const q = s => $(s, root);
  const steps = typeof cfg.steps === 'function' ? cfg.steps() : cfg.steps;
  const panels = cfg.code ? (typeof cfg.code === 'function' ? cfg.code() : cfg.code) : [];
  const hasCode = panels.length > 0;
  if (hasCode) root.classList.add('has-code');
  q('.lab-top').insertAdjacentHTML('beforeend',
    '<div class="stepper" role="group" aria-label="步骤">' +
      '<button type="button" class="btn icon b-prev" aria-label="上一步" data-tip="上一步" data-kbd="←">' + icon('prev') + '</button>' +
      '<ol class="dots"></ol><span class="step-count"></span>' +
      '<button type="button" class="btn icon b-next" aria-label="下一步" data-tip="下一步" data-kbd="→">' + icon('next') + '</button>' +
    '</div>');
  root.insertAdjacentHTML('beforeend',
    '<div class="narr" aria-live="polite"><p class="narr-t"></p><p class="narr-p"></p></div>' +
    '<div class="bench' + (hasCode ? '' : ' solo') + '">' + (hasCode ? '<div class="code-col"></div>' : '') + '<div class="stage"></div></div>');
  const codeCol = hasCode ? q('.code-col') : null;
  const bench = q('.bench'), stage = q('.stage'), narr = q('.narr'), dots = q('.dots'), count = q('.step-count');
  const bPrev = q('.b-prev'), bNext = q('.b-next');
  let i = 0, ready = false, narrMin = 0, stageMin = 0, lastW = 0;

  dots.innerHTML = steps.map((s, j) =>
    '<li><button type="button" data-i="' + j + '" aria-label="第 ' + (j + 1) + ' 步，' + esc(s.t) +
    '" data-tip="' + (j + 1) + '/' + steps.length + ' · ' + esc(s.t) + '"></button></li>'
  ).join('');

  /* 步进时锁定最小高度防止来回跳动；视口宽度改变时下一帧重置，避免 ResizeObserver 循环告警 */
  if (window.ResizeObserver) {
    new ResizeObserver(entries => {
      const w = Math.round(entries[0].contentRect.width);
      if (lastW && Math.abs(w - lastW) > 6) {
        narrMin = stageMin = 0;
        requestAnimationFrame(() => {
          narr.style.minHeight = '';
          stage.style.minHeight = '';
        });
      }
      if (w) lastW = w;
    }).observe(root);
  }

  function showStep(next) {
    const clamped = Math.max(0, Math.min(next, steps.length - 1));
    if (ready && clamped === i) return;
    i = clamped;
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
      const codeHtml = panels.map(p => codePanel(p, st.hl)).join('');
      if (ready) morphChildren(codeCol, codeHtml, n => n.dataset && (n.dataset.codeId || n.dataset.ln) || undefined);
      else codeCol.innerHTML = codeHtml;
      scrollHl(codeCol);
    }
    const nextStageHtml = cfg.stage(st.s, st);
    if (ready) {
      const prevNarrH = narr.offsetHeight, prevStageH = stage.offsetHeight;
      if (prevNarrH > narrMin) { narrMin = prevNarrH; narr.style.minHeight = narrMin + 'px'; }
      if (prevStageH > stageMin) { stageMin = prevStageH; stage.style.minHeight = stageMin + 'px'; }
      flip(stage, nextStageHtml);
    } else {
      stage.innerHTML = nextStageHtml;
    }
    q('.narr-t').textContent = st.t;
    q('.narr-p').innerHTML = st.d;
    if (ready) {
      say(narr);
      const nh = narr.scrollHeight, sh = stage.scrollHeight;
      if (nh > narrMin) { narrMin = nh; narr.style.minHeight = narrMin + 'px'; }
      if (sh > stageMin) { stageMin = sh; stage.style.minHeight = stageMin + 'px'; }
    }
    ready = true;
  }

  /* 移动端在图画布/旁白上左右滑动切换步骤，避开横向滚动表格和代码区 */
  let sw = null;
  function onTouchStart(e) {
    if (e.touches.length !== 1) { sw = null; return; }
    const sc = e.target.closest('.tbl-wrap,.code-b');
    if (sc && sc.scrollWidth > sc.clientWidth + 4) { sw = null; return; }
    const t = e.touches[0];
    sw = {x: t.clientX, y: t.clientY, t: Date.now()};
  }
  function onTouchEnd(e) {
    if (!sw || !e.changedTouches.length) return;
    const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, dt = Date.now() - sw.t;
    sw = null;
    if (dt > 650 || Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.45) return;
    setActiveDemo(root);
    showStep(i + (dx < 0 ? 1 : -1));
  }
  [bench, narr].forEach(el => {
    el.addEventListener('touchstart', onTouchStart, {passive: true});
    el.addEventListener('touchend', onTouchEnd, {passive: true});
  });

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
