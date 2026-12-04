/* 两个页面共用的骨架：深浅色、手机抽屉、一次只显示一个视图（article.view），地址栏的 #id 决定显示哪个、滚到哪。
   页面自己的脚本（app.js、lab.js）实现 target(hash) 和 show(el)，这里的点击和前进后退只负责调用它们。 */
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
const toc = $('.toc');
function closeNav() { body.classList.remove('nav-open'); }
function revealInNav() {
  const a = $('.toc .u.on');
  if (!a || !toc || toc.hidden) return;
  const r = a.getBoundingClientRect(), box = toc.getBoundingClientRect();
  if (r.top < box.top || r.bottom > box.bottom - 120) toc.scrollTop += r.top - box.top - 80;
}
$('.menu').addEventListener('click', () => {
  body.classList.toggle('nav-open');
  if (body.classList.contains('nav-open')) revealInNav();
});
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
  barTitle.textContent = first ? SITE : art.dataset.label;
  revealInNav();
  return true;
}

function go(hash, el) {
  if (decode(location.hash) !== decode(hash)) history.pushState(null, '', hash);
  show(el || target(hash));
  closeNav();
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const el = hitTarget.get(a);
  go(a.getAttribute('href'), el);
  if (el) flash(el);
});
addEventListener('popstate', () => { show(target(location.hash)); closeNav(); });

function flash(el) {
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}
