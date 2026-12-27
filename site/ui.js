/* 交互增强层：Notyf 轻提示（含撤销）、Floating UI 工具提示与跨节悬停预览、平滑折叠降级、回顶与快捷键面板。 */
const IS_MAC = /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl';
const FINE_PTR = window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)');

/* ---------- Notyf 轻提示（支持撤销动作） ---------- */
let notyf = null, undoFn = null, activeToast = null;
if (typeof window.Notyf === 'function') {
  notyf = new window.Notyf({
    duration: 2200,
    position: {x: 'center', y: 'bottom'},
    ripple: false,
    dismissible: false,
    types: [
      {type: 'info', background: '', className: 'juc-toast', icon: false},
      {type: 'ok', background: '', className: 'juc-toast juc-toast-ok', icon: false},
      {type: 'err', background: '', className: 'juc-toast juc-toast-err', icon: false}
    ]
  });
}

function toast(msg, opts = {}) {
  if (!notyf) return;
  const type = opts.type || 'info';
  const duration = opts.duration || (opts.undo ? 4200 : 2200);
  notyf.dismissAll();
  undoFn = typeof opts.undo === 'function' ? opts.undo : null;
  const dot = type === 'ok' ? icon('check') : type === 'err' ? icon('x') : '';
  const body = (dot ? '<span class="t-ic">' + dot + '</span>' : '') +
    '<span class="t-msg">' + esc(msg) + '</span>' +
    (undoFn ? '<button type="button" class="t-undo">撤销</button>' : '');
  activeToast = notyf.open({type, message: body, duration});
}

document.addEventListener('click', e => {
  const btn = e.target.closest('.t-undo');
  if (!btn || !undoFn) return;
  const fn = undoFn;
  undoFn = null;
  if (notyf && activeToast) notyf.dismiss(activeToast);
  fn();
  toast('已撤销', {type: 'info', duration: 1600});
});

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    if (okMsg) toast(okMsg, {type: 'ok', duration: 1700});
    return true;
  } catch (e) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok && okMsg) toast(okMsg, {type: 'ok', duration: 1700});
      return ok;
    } catch (e2) {
      return false;
    }
  }
}

/* ---------- Floating UI 工具提示（零延迟热启动组 + 仅键鼠触发，移动端不粘滞） ---------- */
const tipEl = $('#ftip');
const FUI = window.FloatingUIDOM;
const TIP_SEL = '[data-tip],button[title],.toc .t[title],.u-peek[title],.cs-units button[title],.ur[title],.um[title],.wsn[title],.badge[title],.unit-meta a[title],.qz-ok[title]';
let tipTarget = null, tipShowTimer = null, tipWarmUntil = 0;

function formatKbd(raw) {
  if (!raw) return '';
  return raw.split('+').map(part => {
    const label = part === '$mod' ? MOD_KEY : part;
    return '<kbd>' + esc(label) + '</kbd>';
  }).join('');
}

function readTip(el) {
  if (!el) return null;
  if (el.hasAttribute('title')) {
    const t = el.getAttribute('title');
    if (t) el.setAttribute('data-tip', t);
    el.removeAttribute('title');
  }
  const text = el.getAttribute('data-tip');
  return text ? {text, kbd: el.getAttribute('data-kbd') || ''} : null;
}

function hideTip() {
  clearTimeout(tipShowTimer);
  if (!tipEl || tipEl.hidden) { tipTarget = null; return; }
  tipEl.hidden = true;
  tipEl.classList.remove('on');
  tipTarget = null;
  tipWarmUntil = Date.now() + 360;
}

function showTip(el, immediate) {
  if (!tipEl || !FUI || !el || !el.isConnected) return;
  const info = readTip(el);
  if (!info) { hideTip(); return; }
  if (tipTarget === el && !tipEl.hidden) return;
  clearTimeout(tipShowTimer);
  const run = () => {
    if (!el.isConnected) return;
    tipTarget = el;
    tipEl.innerHTML = '<span>' + esc(info.text) + '</span>' + (info.kbd ? '<span class="ftip-k">' + formatKbd(info.kbd) + '</span>' : '');
    tipEl.hidden = false;
    FUI.computePosition(el, tipEl, {
      strategy: 'fixed',
      placement: el.closest('.corner-left') ? 'right' : 'top',
      middleware: [FUI.offset(8), FUI.flip({padding: 8}), FUI.shift({padding: 8})]
    }).then(({x, y}) => {
      if (tipTarget !== el) return;
      tipEl.style.left = Math.round(x) + 'px';
      tipEl.style.top = Math.round(y) + 'px';
      tipEl.classList.add('on');
    });
  };
  const delay = immediate || Date.now() < tipWarmUntil ? 0 : 180;
  if (delay) tipShowTimer = setTimeout(run, delay);
  else run();
}

if (tipEl && FUI) {
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const t = e.target.closest(TIP_SEL);
    if (t) showTip(t, false);
    else if (tipTarget) hideTip();
  });
  document.addEventListener('pointerout', e => {
    if (!tipTarget) return;
    const next = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(TIP_SEL);
    if (next !== tipTarget) hideTip();
  });
  document.addEventListener('focusin', e => {
    const t = e.target.closest(TIP_SEL);
    if (t && t.matches(':focus-visible')) showTip(t, true);
  });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('pointerdown', hideTip, true);
  addEventListener('scroll', hideTip, {passive: true, capture: true});
}

/* ---------- Floating UI 跨节引用悬停预览卡片（仅桌面精细指针） ---------- */
const prevEl = $('#fprev');
let prevLink = null, prevShowTimer = null, prevHideTimer = null;

function buildPreview(hash) {
  const id = decodeURIComponent((hash || '').replace(/^#/, ''));
  const el = id && document.getElementById(id);
  if (!el) return null;
  const art = el.closest('article.view');
  if (!art) return null;
  if (el.matches('.lab')) {
    const t = ($('.lab-title', el)?.textContent || '').trim();
    const nt = ($('.narr-t', el)?.textContent || '').trim();
    const np = ($('.narr-p', el)?.textContent || '').trim();
    return {eye: '交互演示 · ' + art.dataset.label, title: t, body: (nt ? nt + '：' : '') + np};
  }
  if (el.matches('section[id]')) {
    const h = $('h2', el);
    const title = h ? h.textContent.replace(/\s+/g, ' ').trim() : art.dataset.label;
    const p = $('p:not(.src-ref)', el) || $('li', el);
    const body = p ? p.textContent.replace(/\s+/g, ' ').trim() : '';
    return {eye: art.dataset.label, title, body};
  }
  if (el.matches('article.view')) {
    const h = $('h1', el);
    const p = $('p.core', el) || $('p', el);
    return {
      eye: el.id === 'u12' ? '附录' : el.dataset.label,
      title: h ? h.textContent.trim() : el.dataset.label,
      body: p ? p.textContent.replace(/\s+/g, ' ').trim() : ''
    };
  }
  return null;
}

function hidePreview() {
  clearTimeout(prevShowTimer);
  clearTimeout(prevHideTimer);
  prevLink = null;
  if (prevEl) { prevEl.hidden = true; prevEl.classList.remove('on'); }
}

if (prevEl && FUI) {
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch' || (FINE_PTR && !FINE_PTR.matches)) return;
    if (prevEl.contains(e.target)) { clearTimeout(prevHideTimer); return; }
    const a = e.target.closest('main a[href^="#"]');
    if (!a || a.closest('.lab-top,.pager,.units,.home-links') || a.classList.contains('h-link')) return;
    const href = a.getAttribute('href');
    if (!href || href === '#main' || href === '#units') return;
    const sec = a.closest('section[id]');
    if (sec && href === '#' + sec.id) return;
    clearTimeout(prevHideTimer);
    if (prevLink === a && !prevEl.hidden) return;
    clearTimeout(prevShowTimer);
    prevShowTimer = setTimeout(() => {
      const data = buildPreview(href);
      if (!data || !a.isConnected) return;
      hideTip();
      prevLink = a;
      const snip = data.body.length > 140 ? data.body.slice(0, 138) + '…' : data.body;
      prevEl.innerHTML =
        '<div class="fprev-eye">' + esc(data.eye) + '</div>' +
        '<div class="fprev-t">' + esc(data.title) + '</div>' +
        (snip ? '<p class="fprev-b">' + esc(snip) + '</p>' : '');
      prevEl.hidden = false;
      FUI.computePosition(a, prevEl, {
        strategy: 'fixed',
        placement: 'top-start',
        middleware: [FUI.offset(10), FUI.flip({padding: 12}), FUI.shift({padding: 12})]
      }).then(({x, y}) => {
        if (prevLink !== a) return;
        prevEl.style.left = Math.round(x) + 'px';
        prevEl.style.top = Math.round(y) + 'px';
        prevEl.classList.add('on');
      });
    }, 280);
  });
  document.addEventListener('pointerout', e => {
    if (!prevLink && !prevShowTimer) return;
    const rel = e.relatedTarget;
    if (rel && (prevEl.contains(rel) || (prevLink && prevLink.contains(rel)))) return;
    clearTimeout(prevShowTimer);
    prevHideTimer = setTimeout(hidePreview, 130);
  });
  document.addEventListener('click', hidePreview, true);
  addEventListener('scroll', hidePreview, {passive: true});
}

/* ---------- 跨浏览器平滑 <details> 展开/收起（Safari / Firefox 渐进降级） ---------- */
const hasNativeDetailsAnim = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('selector(::details-content)');
if (!hasNativeDetailsAnim && !RM) {
  const animMap = new WeakMap();
  document.addEventListener('click', e => {
    const sum = e.target.closest('details.deep > summary, details.qa > summary, details.qz-d > summary');
    if (!sum || e.target.closest('a,button,input')) return;
    const det = sum.parentElement;
    if (!det || !det.animate) return;
    e.preventDefault();
    const prev = animMap.get(det);
    if (prev) prev.cancel();
    const startH = det.offsetHeight;
    if (det.open) {
      const endH = sum.offsetHeight;
      det.style.overflow = 'hidden';
      const anim = det.animate({height: [startH + 'px', endH + 'px']}, {duration: 210, easing: 'cubic-bezier(.22,1,.36,1)'});
      animMap.set(det, anim);
      anim.onfinish = () => { det.open = false; det.style.overflow = ''; animMap.delete(det); };
      anim.oncancel = () => { det.style.overflow = ''; };
    } else {
      det.open = true;
      const endH = det.offsetHeight;
      det.style.overflow = 'hidden';
      const anim = det.animate({height: [startH + 'px', endH + 'px']}, {duration: 240, easing: 'cubic-bezier(.22,1,.36,1)'});
      animMap.set(det, anim);
      anim.onfinish = () => { det.style.overflow = ''; animMap.delete(det); };
      anim.oncancel = () => { det.style.overflow = ''; };
    }
  });
}

/* ---------- 回到顶部浮钮 ---------- */
const toTopBtn = $('.to-top');
function syncToTop() {
  if (!toTopBtn) return;
  const showBtn = scrollY > 700 && (!current || current.id !== 'home');
  toTopBtn.hidden = !showBtn;
}
if (toTopBtn) {
  toTopBtn.addEventListener('click', () => scrollTo({top: 0, behavior: RM ? 'auto' : 'smooth'}));
}

/* ---------- 快捷键弹窗（?） ---------- */
const kbdDlg = $('#kbd-dlg');
$$('.k-mod').forEach(el => { el.textContent = MOD_KEY; });
function toggleKbdDlg(force) {
  if (!kbdDlg) return;
  const open = typeof force === 'boolean' ? force : !kbdDlg.open;
  if (open) {
    hideTip();
    hidePreview();
    if (!kbdDlg.open) kbdDlg.showModal();
  } else if (kbdDlg.open) {
    kbdDlg.close();
  }
}
if (kbdDlg) {
  $('.kbd-close', kbdDlg)?.addEventListener('click', () => kbdDlg.close());
  kbdDlg.addEventListener('click', e => { if (e.target === kbdDlg) kbdDlg.close(); });
}
