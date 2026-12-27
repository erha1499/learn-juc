/* 教程的深浅色、侧栏收起与抽屉、单元切换、浏览位置记忆、最近跳转与跨节往返。 */
const root = document.documentElement;
const body = document.body;
const views = $$('article.view');
const barTitle = $('.bar-title');
const barProg = $('.bar-prog');
const SITE = document.title;
const hitTarget = new WeakMap();      // 搜索结果链接 → {el, step}
const returnPill = $('.return-pill');
let current = null;
const recentJumps = [];

try { history.scrollRestoration = 'manual'; } catch (e) { /* 老浏览器没有这个属性 */ }
const decode = h => { try { return decodeURIComponent(h); } catch (e) { return h; } };

/* 深浅色；手机浏览器的地址栏颜色跟着底色走 */
const themeColor = $('meta[name="theme-color"]');
const syncBar = () => themeColor && themeColor.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
function toggleTheme() {
  const flipTheme = () => {
    const now = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    root.dataset.theme = now === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) {}
    syncBar();
  };
  if (document.startViewTransition && !RM) document.startViewTransition(flipTheme);
  else flipTheme();
}
$$('.theme').forEach(b => b.addEventListener('click', toggleTheme));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncBar);
syncBar();

/* 桌面侧栏收起 / 展开 */
const navFoldBtn = $('.nav-fold'), navUnfoldBtn = $('.nav-unfold'), navCloseBtn = $('.nav-close');
function setCollapsed(val) {
  const focusNav = side.contains(document.activeElement) || document.activeElement === navUnfoldBtn;
  if (val) root.dataset.nav = 'collapsed';
  else delete root.dataset.nav;
  side.inert = val;
  if (focusNav) (val ? navUnfoldBtn : navFoldBtn).focus({preventScroll: true});
  try { localStorage.setItem('juc-nav-collapsed', val ? '1' : '0'); } catch (e) {}
}
if (navFoldBtn) navFoldBtn.addEventListener('click', () => setCollapsed(true));
if (navUnfoldBtn) navUnfoldBtn.addEventListener('click', () => setCollapsed(false));

/* 手机抽屉 */
const toc = $('.toc'), side = $('.side'), menu = $('.menu');
const viewLinks = $$('.nav-views .nv');
const unitItems = new Map($$('.toc .u-item').map(el => [el.dataset.view, el]));
const mobile = matchMedia('(max-width: 860px)');
function setNav(open) {
  body.classList.toggle('nav-open', open);
  menu.setAttribute('aria-expanded', String(open));
  side.inert = mobile.matches ? !open : root.dataset.nav === 'collapsed';
  $('main').inert = $('.topbar').inert = open;
  if (open) {
    revealInNav();
    ($('.hit', side) || $('.toc .u-item.on .u') || $('.brand a')).focus({preventScroll: true});
  }
}
function closeNav() {
  if (!body.classList.contains('nav-open')) return;
  setNav(false);
  menu.focus({preventScroll: true});
}
function revealInNav() {
  const row = $('.toc .u-item.on > .u-row');
  if (!row || !toc || toc.hidden) return;
  const r = row.getBoundingClientRect(), box = toc.getBoundingClientRect();
  if (r.top < box.top + 36 || r.bottom > box.bottom - 100) toc.scrollTop += r.top - box.top - 52;
}
setNav(false);
mobile.addEventListener('change', () => setNav(false));
menu.addEventListener('click', () => setNav(true));
if (navCloseBtn) navCloseBtn.addEventListener('click', closeNav);
$('.scrim').addEventListener('click', closeNav);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    hideTip();
    hidePreview();
    if (body.classList.contains('nav-open')) closeNav();
  }
});

/* 切换视图：更新导航、总览按钮和标题 */
function switchView(art) {
  if (art === current) return false;
  if (current) current.classList.remove('on');
  art.classList.add('on');
  current = art;
  const first = art === views[0];
  viewLinks.forEach(a => a.classList.toggle('on', a.dataset.view === art.id));
  unitItems.forEach((item, id) => {
    const on = id === art.id;
    item.classList.toggle('on', on);
    item.classList.remove('folded', 'peek');
    const pk = $('.u-peek', item);
    if (pk) {
      pk.setAttribute('aria-expanded', String(on));
      pk.setAttribute('data-tip', on ? '收起小节' : '预览小节');
    }
  });
  document.title = first ? SITE : art.dataset.label + ' · ' + SITE;
  barTitle.textContent = first ? 'learn-juc' : art.dataset.label;
  revealInNav();
  return true;
}

/* 记录最近跳转，供 ⌘K 空态快速回访 */
function recordRecent(hash, dest) {
  if (!hash || hash === '#home' || hash === '#main') return;
  const art = dest.closest('article.view');
  if (!art) return;
  let title = art.dataset.label, badge = art.id === 'u12' ? '附' : art.id.slice(1);
  if (dest.matches('.lab')) {
    title = ($('.lab-title', dest)?.textContent || '').trim();
    badge = '演示';
  } else if (dest.matches('section[id]')) {
    const h = $('h2', dest);
    const no = h && $('.no', h);
    if (no) { badge = no.textContent.trim(); title = h.textContent.slice(badge.length).trim(); }
    else if (h) title = art.dataset.label + ' · ' + h.textContent.trim();
  } else if (dest.matches('tr[id]')) {
    title = ($('.cs-q-cell', dest)?.textContent || '').trim();
    badge = '速查';
  }
  const idx = recentJumps.findIndex(r => r.hash === hash);
  if (idx >= 0) recentJumps.splice(idx, 1);
  recentJumps.unshift({hash, title, badge, where: art.dataset.label});
  if (recentJumps.length > 5) recentJumps.pop();
}

/* 滚动位置记忆与跨节跳读往返 */
function positionHere() {
  return current ? {view: current.id, width: innerWidth, y: scrollY, from: history.state?.from || null} : null;
}
function rememberPosition() {
  const st = positionHere();
  if (st) history.replaceState(st, '');
}
let posTimer;
addEventListener('scrollend', rememberPosition);
addEventListener('scroll', () => { clearTimeout(posTimer); posTimer = setTimeout(rememberPosition, 220); }, {passive: true});

function syncReturnPill() {
  if (!returnPill) return;
  const from = history.state?.from;
  if (from && current && from.view !== current.id) {
    returnPill.setAttribute('href', from.hash);
    returnPill.dataset.return = '1';
    $('span', returnPill).textContent = from.label;
    returnPill.hidden = false;
  } else {
    returnPill.hidden = true;
    delete returnPill.dataset.return;
  }
  body.classList.toggle('has-return', !returnPill.hidden);
}

function originLabel() {
  if (!current) return '出处';
  if (current.id === 'u12') return '速查表';
  const secOn = $('.toc .u-item.on .secs a.on .n');
  if (secOn && secOn.textContent.trim()) return secOn.textContent.trim();
  return current.dataset.label.split(' ')[0];
}

function go(hash, hit, link) {
  hideTip();
  hidePreview();
  if (hash === '#main') {
    closeNav();
    const heading = current && $('h1', current);
    if (heading) { heading.tabIndex = -1; heading.focus({preventScroll: true}); }
    scrollTo(0, 0);
    return;
  }
  const dest = (hit && hit.el) || target(hash);
  const destArt = dest.closest('article.view') || views[0];
  const isReturn = !!(link && link.hasAttribute('data-return'));
  const restore = isReturn ? history.state?.from : null;

  let nextFrom = null;
  if (!isReturn && current && link && destArt !== current) {
    const fromCheatsheet = current.id === 'u12' && !!link.closest('main');
    const fromProseRef = !fromCheatsheet && current.id !== 'home' && !!link.closest('main')
      && !link.closest('.pager,.lab-top');
    if (fromCheatsheet || fromProseRef) {
      const rowId = link.dataset.csRow || '';
      const backHash = rowId ? '#' + rowId : (location.hash || '#' + current.id);
      nextFrom = {
        view: current.id, hash: backHash, width: innerWidth, y: scrollY, rowId,
        label: '返回' + originLabel()
      };
    }
  } else if (!isReturn && destArt === current) {
    nextFrom = history.state?.from || null;
  }

  if (hit || isReturn || decode(location.hash) !== decode(hash)) {
    rememberPosition();
    history.pushState({view: destArt.id, width: innerWidth, y: restore ? restore.y : 0, from: nextFrom}, '', hash);
  }
  recordRecent(hash, dest);
  closeNav();
  show(dest, restore);
  if (hit && hit.step != null && dest._goto) dest._goto(hit.step);
}

document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const href = a.getAttribute('href');
  const hit = hitTarget.get(a);
  if (a.classList.contains('lab-title')) {
    const url = location.origin + location.pathname + href;
    copyText(url, '已复制演示链接');
    if (decode(location.hash) !== decode(href)) {
      history.replaceState(positionHere(), '', href);
    }
    const lab = a.closest('.lab');
    if (lab) setActiveDemo(lab);
    return;
  }
  go(href, hit, a);
  if (hit && hit.el) flash(hit.el);
});
addEventListener('popstate', e => { closeNav(); show(target(location.hash), e.state); });

function flash(el) {
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}
