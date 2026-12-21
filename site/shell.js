/* 教程的深浅色、目录、单元切换与浏览历史。 */
const root = document.documentElement;
const body = document.body;
const views = $$('article.view');
const barTitle = $('.bar-title');
const SITE = document.title;
const hitTarget = new WeakMap();      // 搜索结果链接 → 要跳到的具体段落
let current = null;

try { history.scrollRestoration = 'manual'; } catch (e) { /* 老浏览器没有这个属性 */ }
const decode = h => { try { return decodeURIComponent(h); } catch (e) { return h; } };

/* 深浅色；手机浏览器的地址栏颜色跟着底色走 */
const themeColor = $('meta[name="theme-color"]');
const syncBar = () => themeColor && themeColor.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
function toggleTheme() {
  const flipTheme = () => {
    const now = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    root.dataset.theme = now === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch (e) { /* 浏览器不允许存储时忽略 */ }
    syncBar();
  };
  if (document.startViewTransition && !RM) document.startViewTransition(flipTheme);
  else flipTheme();
}
$$('.theme').forEach(b => b.addEventListener('click', toggleTheme));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncBar);
syncBar();

/* 手机抽屉 */
const toc = $('.toc'), side = $('.side'), menu = $('.menu');
const mobile = matchMedia('(max-width: 860px)');
function setNav(open) {
  body.classList.toggle('nav-open', open);
  menu.setAttribute('aria-expanded', String(open));
  side.inert = mobile.matches && !open;
  $('main').inert = $('.topbar').inert = open;
  if (open) {
    revealInNav();
    ($('.hit', side) || $('.toc .u.on') || $('.brand a')).focus({preventScroll: true});
  }
}
function closeNav() {
  if (!body.classList.contains('nav-open')) return;
  setNav(false);
  menu.focus({preventScroll: true});
}
function revealInNav() {
  const a = $('.toc .u.on');
  if (!a || !toc || toc.hidden) return;
  const r = a.getBoundingClientRect(), box = toc.getBoundingClientRect();
  if (r.top < box.top || r.bottom > box.bottom - 120) toc.scrollTop += r.top - box.top - 80;
}
setNav(false);
mobile.addEventListener('change', () => setNav(false));
menu.addEventListener('click', () => setNav(true));
$('.scrim').addEventListener('click', closeNav);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && body.classList.contains('nav-open')) closeNav(); });

/* 切换视图：停掉上一个视图里正在自动播放的演示，导航和标题跟着换 */
function switchView(art) {
  if (art === current) return false;
  stopAll();
  if (current) current.classList.remove('on');
  art.classList.add('on');
  current = art;
  const first = art === views[0];
  $$('.toc .u').forEach(a => a.classList.toggle('on', a.dataset.view === art.id));
  $$('.toc .secs').forEach(o => o.classList.toggle('on', o.dataset.view === art.id));
  document.title = first ? SITE : art.dataset.label + ' · ' + SITE;
  barTitle.textContent = first ? 'learn-juc' : art.dataset.label;
  revealInNav();
  return true;
}

function go(hash, el) {
  if (decode(location.hash) !== decode(hash)) history.pushState(null, '', hash);
  closeNav();
  show(el || target(hash));
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const el = hitTarget.get(a);
  go(a.getAttribute('href'), el);
  if (el) flash(el);
});
addEventListener('popstate', () => { closeNav(); show(target(location.hash)); });

function flash(el) {
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}
