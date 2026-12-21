/* 交互手册：导读和每个单元各是一个视图。这里管读到哪一节、小节目录那根线、搜索、代码块、自测和挂载演示。 */
const SPY = 96;                      // 标题滚到离顶部这么近，就算读到了这一节
const results = $('.results'), q = $('#q');
let spyId = null, pin = null;

function target(hash) {
  const id = decode((hash || '').replace(/^#/, ''));
  const el = id && document.getElementById(id);
  return el && el.closest('article.view') ? el : views[0];
}

function show(el) {
  const art = el.closest('article.view') || views[0];
  switchView(art);
  for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  if (el === art) scrollTo(0, 0);
  else el.scrollIntoView();
  const sec = el.closest('section[id]');
  pin = sec ? {sec, demo: el.closest('.lab'), y: scrollY} : null;
  spyId = null;
  spy();
  rail();
}

/* 读到哪一节：高亮导航，地址栏跟着改，刷新后回到原处。
   跳到页尾的短小节时它滚不到顶部，所以跳转的目标先钉住，用户自己滚了再按位置算。 */
function spy() {
  if (!current) return;
  const secs = $$('section[id]', current);
  let k = -1;
  // 分享演示时保留精确地址，左侧仍高亮所属小节。
  const rect = pin?.demo?.getBoundingClientRect();
  if (pin && (Math.abs(scrollY - pin.y) < 4 || (rect && rect.top <= SPY && rect.bottom > SPY))) k = secs.indexOf(pin.sec);
  else {
    pin = null;
    while (k + 1 < secs.length && secs[k + 1].getBoundingClientRect().top <= SPY) k++;
    if (k >= 0 && innerHeight + scrollY >= root.scrollHeight - 2) k = secs.length - 1;   // 到底了：最后一节太短滚不到顶部
  }
  const sec = secs[k];
  const id = pin?.demo?.id || sec?.id || current.id;
  if (id === spyId) return;
  spyId = id;
  history.replaceState(null, '', '#' + id);
  $$('.secs.on a').forEach(a => a.classList.toggle('on', !!sec && a.getAttribute('href') === '#' + sec.id));
}

/* 小节目录左边那根线：标记滑到正在读的小节，线从上往下填到读到的位置（当前小节读了几成，就填它那一行的几成） */
function rail() {
  const list = $('.secs.on');
  if (!list || !current || toc.hidden) return;
  const links = $$('a', list);
  const secs = $$('section[id]', current);
  const on = $('a.on', list);
  let fill, a = on;
  if (on) {
    const s = document.getElementById(decode(on.getAttribute('href').slice(1)));
    const next = secs[secs.indexOf(s) + 1];
    const top = s.getBoundingClientRect().top;
    const end = next ? next.getBoundingClientRect().top : current.getBoundingClientRect().bottom;
    const atEnd = innerHeight + scrollY >= root.scrollHeight - 2;
    const p = atEnd ? 1 : Math.max(0, Math.min(1, (SPY - top) / Math.max(1, end - top)));
    fill = on.offsetTop + p * on.offsetHeight;
  } else {
    const first = links[0] && document.getElementById(decode(links[0].getAttribute('href').slice(1)));
    fill = !first || first.getBoundingClientRect().top > SPY ? 0 : list.scrollHeight;
    a = null;
  }
  list.style.setProperty('--fill', fill.toFixed(1) + 'px');
  if (a) {
    list.style.setProperty('--mark-y', a.offsetTop + 'px');
    list.style.setProperty('--mark-h', a.offsetHeight + 'px');
  }
  list.classList.toggle('marked', !!a);
}

let ticking = false;
addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { ticking = false; spy(); rail(); });
}, {passive: true});

/* 演示按标题和所在小节检索，跳过播放时不断变化的代码与状态。 */
let index = null;
const textOf = el => {                // 小节号是单独的 span，拼回去时补一个空格
  const no = el.tagName === 'H2' && $('.no', el);
  return (no ? no.textContent + ' ' + el.textContent.slice(no.textContent.length) : el.textContent).replace(/\s+/g, ' ').trim();
};
function buildIndex() {
  index = [];
  for (const art of views) {
    let sec = null;
    for (const el of art.querySelectorAll('h1,h2,p,li,th,td,pre,blockquote,summary,.ans,.qz-a>div,.lab')) {
      if (el.matches('.lab')) {
        const text = '演示 · ' + textOf($('.lab-title', el));
        const low = [text, textOf(sec), art.dataset.label, el.dataset.lab].join(' ').toLowerCase();
        index.push({el, art, sec, text, low, head: true, demo: true});
        continue;
      }
      if (el.closest('.lab,.units') || el.matches('ol.quizlist>li')) continue;
      if (el.tagName === 'H2') sec = el;
      const text = textOf(el);
      if (text) index.push({el, art, sec, text, low: text.toLowerCase(), head: el === sec});
    }
  }
}
function snippet(text, terms) {
  const low = text.toLowerCase();
  const at = Math.max(0, Math.min(...terms.map(t => low.indexOf(t)).filter(i => i >= 0)));
  const from = Math.max(0, at - 24), to = Math.min(text.length, at + 90);
  const part = (from ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '');
  const re = new RegExp(terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  let out = '', last = 0;
  part.replace(re, (m, i) => {
    out += esc(part.slice(last, i)) + '<mark>' + esc(m) + '</mark>';
    last = i + m.length;
    return m;
  });
  return out + esc(part.slice(last));
}
function search() {
  const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  toc.hidden = !!terms.length;
  results.hidden = !terms.length;
  if (!terms.length) { rail(); revealInNav(); return; }
  if (!index) buildIndex();
  const match = index.filter(it => terms.every(t => it.low.includes(t)));
  const hits = match.filter(it => it.head).concat(match.filter(it => !it.head)).slice(0, 100);
  results.replaceChildren(...hits.map(it => {
    const a = document.createElement('a');
    const secEl = it.sec && it.sec.parentElement;
    a.className = 'hit';
    a.href = '#' + (it.demo ? it.el.id : secEl?.id || it.art.id);
    const where = it.art.dataset.label + (it.sec && (!it.head || it.demo) ? ' · ' + textOf(it.sec) : '');
    a.innerHTML = '<div class="where">' + esc(where) + '</div><div class="snip">' + snippet(it.text, terms) + '</div>';
    hitTarget.set(a, it.el);
    return a;
  }));
  if (!hits.length) results.innerHTML = '<div class="none">无结果</div>';
  results.scrollTop = 0;
}
let timer;
q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 120); });
q.addEventListener('keydown', e => {
  if (e.key === 'Escape') { q.value = ''; search(); q.blur(); }
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();  // 关闭手机目录后，回车不应再次触发已获得焦点的菜单按钮
    clearTimeout(timer);
    search();
    $('.hit', results)?.click();
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  if (mobile.matches) setNav(true);
  q.focus();
  q.select();
});

/* 代码块：Java 上色，右上角复制 */
for (const box of $$('.cb')) {
  const pre = $('pre', box), code = $('code', pre);
  if (pre.dataset.lang === 'java') code.innerHTML = code.textContent.split('\n').map(hiJava).join('\n');
  const b = document.createElement('button');
  b.className = 'copy';
  b.type = 'button';
  b.title = '复制';
  b.setAttribute('aria-label', '复制');
  b.innerHTML = icon('copy');
  b.addEventListener('click', async () => {
    b.classList.add('swap');
    try {
      await navigator.clipboard.writeText(code.textContent);
      b.innerHTML = icon('check');
      b.classList.add('ok');
      b.setAttribute('aria-label', '已复制');
    } catch (e) {
      getSelection().selectAllChildren(pre);
    }
    setTimeout(() => {
      b.innerHTML = icon('copy');
      b.classList.remove('ok', 'swap');
      b.setAttribute('aria-label', '复制');
    }, 1500);
  });
  box.append(b);
}

/* 自测：勾上“我会了”记在这台设备的浏览器里，单元末尾和导读的单元索引都显示进度 */
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* 浏览器不允许存储时忽略 */ } }
};
function quizMeter(sec) {
  const all = $$('.qz', sec), ok = all.filter(x => x.classList.contains('done')).length, m = $('.qz-meter', sec);
  if (!m) return;
  $('i', m).style.width = (all.length ? 100 * ok / all.length : 0) + '%';
  m.title = ok + ' / ' + all.length;
  m.classList.toggle('full', !!all.length && ok === all.length);
}
function unitMarks() {
  $$('.um').forEach(m => {
    const all = $$('#' + m.dataset.u + ' .qz'), ok = all.filter(x => x.classList.contains('done')).length;
    const full = ok > 0 && ok === all.length;
    m.innerHTML = ok ? (full ? icon('check') : '') + ok + ' / ' + all.length : '';
    m.classList.toggle('full', full);
    m.title = ok ? '自测掌握 ' + ok + ' 题，共 ' + all.length + ' 题' : '';
  });
}
$$('section.quiz').forEach(sec => {
  $$('.qz', sec).forEach(li => {
    const cb = $('.qz-cb', li), key = 'juc-course-' + li.dataset.qid;
    cb.checked = store.get(key) === '1';
    li.classList.toggle('done', cb.checked);
    cb.addEventListener('change', () => {
      store.set(key, cb.checked ? '1' : '0');
      li.classList.toggle('done', cb.checked);
      quizMeter(sec);
      unitMarks();
    });
  });
  quizMeter(sec);
});
unitMarks();

/* 演示 */
$$('.lab').forEach(mountDemo);

show(target(location.hash));
