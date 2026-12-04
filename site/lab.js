/* 可视化实验室：每个演示一个视图，地址就是演示的键名（#aqs、#race……）。演示第一次打开时才挂载。 */
const ALIAS = {monitor: 'lifecycle'};    // 旧版实验室的地址

function target(hash) {
  let id = decode((hash || '').replace(/^#/, ''));
  id = ALIAS[id] || id;
  const el = id && document.getElementById(id);
  return el && el.closest('article.view') ? el : views[0];
}

function show(el) {
  const art = el.closest('article.view') || views[0];
  const mount = $('.lab-mount', art);
  if (mount && !mount.classList.contains('lab')) mountDemo(mount, mount.dataset.lab, {bare: true});
  switchView(art);
  scrollTo(0, 0);
  if (decode(location.hash.slice(1)) !== art.id) history.replaceState(null, '', art === views[0] ? location.pathname : '#' + art.id);
}

show(target(location.hash));
