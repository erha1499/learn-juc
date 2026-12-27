/* 交互手册：读到哪一节、阅读进度与估时、Fuse.js 模糊搜索与 ⌘K 面板、速查表筛题、Prism 代码着色、自测掌握度与 tinykeys 快捷键。 */
const SPY = 96;                      // 标题滚到离顶部这么近，就算读到了这一节
const RING_C = 2 * Math.PI * 6;
const results = $('.results'), q = $('#q'), qClear = $('.search .clear'), navViews = $('.nav-views');
const progEl = $('.prog'), progBar = $('.prog-bar'), progGo = $('.prog-go'), progTxt = $('.prog-txt');
const progExp = $('.prog-exp'), progImp = $('.prog-imp'), progFile = $('.prog-file');
const homeStart = $('.home-start');
let spyId = null, pin = null, stay = null;

const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
};

function target(hash) {
  const id = decode((hash || '').replace(/^#/, ''));
  const el = id && document.getElementById(id);
  return el && el.closest('article.view') ? el : views[0];
}

function show(el, pos) {
  const art = el.closest('article.view') || views[0];
  const switched = switchView(art);
  if (switched) stay = null;
  const det = el.closest('details');
  if (det) art.classList.add('locating');
  for (let d = det; d; d = d.parentElement.closest('details')) d.open = true;

  const rowEl = el.closest('.cs-tbl tbody tr[id]');
  // 站内搜索可以命中速查表里被筛掉的题目。先显示它，再定位。
  const wasHidden = rowEl && rowEl.hidden;
  if (wasHidden && resetCsFilter) resetCsFilter();
  const canRestore = !wasHidden && pos && pos.view === art.id && pos.width === innerWidth && typeof pos.y === 'number';
  if (canRestore) {
    scrollTo(0, pos.y);
    if (rowEl) {
      const r = rowEl.getBoundingClientRect();
      if (r.bottom <= SPY || r.top >= innerHeight) rowEl.scrollIntoView({block: 'center'});
      flash(rowEl);
    }
  } else if (rowEl) {
    rowEl.scrollIntoView({block: 'center'});
    flash(rowEl);
  } else if (el === art) {
    scrollTo(0, 0);
  } else {
    el.scrollIntoView();
  }
  if (det) art.classList.remove('locating');

  const sec = el.closest('section[id]');
  const anchor = rowEl || el.closest('.lab');
  pin = sec || anchor ? {sec, anchor, y: scrollY} : null;
  spyId = null;
  syncReturnPill();
  spy();
  rail();
  syncToTop();
}

/* ---------- 阅读位置、左轨进度与无感已读追踪 ---------- */
const secLinks = $$('.toc .secs a[data-min][data-key]');
const secById = new Map(), idToKey = new Map(), validReadKeys = new Set();
const allUnitIds = [...unitItems.keys()];
for (const a of secLinks) {
  const id = decode(a.getAttribute('href').slice(1));
  const key = a.dataset.key;
  secById.set(id, a);
  idToKey.set(id, key);
  validReadKeys.add(key);
}

const ringSvg = ratio => {
  const off = (RING_C * (1 - ratio)).toFixed(1);
  return '<svg class="ring" viewBox="0 0 18 18" aria-hidden="true">' +
    '<circle class="rt" cx="9" cy="9" r="6"/>' +
    '<circle class="rf" cx="9" cy="9" r="6" style="--off:' + off + '"/></svg>';
};

let readSet = new Set();
try {
  const raw = JSON.parse(store.get('juc-read-v1') || '[]');
  if (Array.isArray(raw)) raw.forEach(k => { if (validReadKeys.has(k)) readSet.add(k); });
} catch (e) { readSet = new Set(); }

let nextResume = {href: '#u1', label: '从单元一开读'};
let progNotice = '', progTimer = null;
const fmtMin = m => (m >= 120 ? (m / 60).toFixed(1) + ' 小时' : m + ' 分钟');

function saveRead() {
  store.set('juc-read-v1', JSON.stringify([...readSet]));
  paintRead();
}

function paintProg() {
  if (!progEl) return;
  let totalMin = 0, leftMin = 0, doneUnits = 0, firstUnread = null;
  for (const uid of allUnitIds) {
    const links = $$(`.secs[data-view="${uid}"] a[data-min][data-key]`);
    let uLeft = 0;
    for (const a of links) {
      const m = +a.dataset.min;
      totalMin += m;
      if (!readSet.has(a.dataset.key)) {
        uLeft += m;
        if (!firstUnread) firstUnread = {href: a.getAttribute('href'), label: a.textContent.replace(/\s+/g, ' ').trim()};
      }
    }
    leftMin += uLeft;
    if (links.length && !uLeft) doneUnits++;
  }
  const pct = totalMin ? Math.round(((totalMin - leftMin) / totalMin) * 100) : 0;
  progBar.style.setProperty('--pct', pct + '%');
  progEl.classList.toggle('done', !leftMin && allUnitIds.length > 0);
  if (!leftMin && allUnitIds.length) {
    nextResume = {href: '#u12', label: '全书已读完 · 去高频速查表'};
  } else if (leftMin === totalMin) {
    nextResume = {href: '#u1', label: '从单元 1 开始阅读'};
  } else if (firstUnread) {
    nextResume = {href: firstUnread.href, label: '继续阅读：' + firstUnread.label};
  }
  if (progGo) progGo.setAttribute('data-tip', nextResume.label);
  if (homeStart) {
    if (readSet.size > 0 && leftMin > 0 && firstUnread) {
      homeStart.textContent = '继续阅读';
      homeStart.setAttribute('href', firstUnread.href);
      homeStart.setAttribute('data-tip', nextResume.label);
    } else {
      homeStart.textContent = '从头读';
      homeStart.setAttribute('href', '#u1');
      homeStart.removeAttribute('data-tip');
    }
  }
  if (progNotice) { progTxt.textContent = progNotice; return; }
  progTxt.textContent = !leftMin && allUnitIds.length
    ? allUnitIds.length + '/' + allUnitIds.length + ' · 已读完'
    : leftMin === totalMin
      ? '0/' + allUnitIds.length + ' · ' + fmtMin(totalMin)
      : doneUnits + '/' + allUnitIds.length + ' · 剩 ' + fmtMin(leftMin);
}

function flashProg(msg) {
  clearTimeout(progTimer);
  progNotice = msg;
  paintProg();
  progTimer = setTimeout(() => { progNotice = ''; paintProg(); }, 2200);
}

function paintRead() {
  secById.forEach((a, id) => {
    const key = idToKey.get(id), done = readSet.has(key);
    const li = a.parentElement, t = li && $('.t', li);
    a.classList.toggle('read', done);
    if (li) li.classList.toggle('read', done);
    if (t) {
      if (!t.firstElementChild) t.innerHTML = icon('check');
      const tip = done ? '标为未读' : '标为已读';
      t.setAttribute('data-tip', tip);
      t.removeAttribute('title');
      t.setAttribute('aria-label', tip);
    }
  });
  unitItems.forEach((item, uid) => {
    const t = $(':scope > .u-row > .t', item);
    const links = $$(`.secs[data-view="${uid}"] a[data-min][data-key]`);
    let done = 0;
    for (const a of links) if (readSet.has(a.dataset.key)) done++;
    const total = links.length, isDone = total > 0 && done === total, isPart = done > 0 && done < total;
    item.classList.toggle('read', isDone);
    item.classList.toggle('part', isPart);
    if (t) {
      let tip;
      if (isPart) {
        t.innerHTML = ringSvg(done / total);
        tip = `已读 ${done}/${total} 节 · 点击整单元标为已读`;
      } else {
        if (t.dataset.kind !== 'ck') t.innerHTML = icon('check');
        tip = isDone ? '整单元标为未读' : '整单元标为已读';
      }
      t.dataset.kind = isPart ? 'ring' : 'ck';
      t.setAttribute('data-tip', tip);
      t.removeAttribute('title');
      t.setAttribute('aria-label', tip);
    }
    const ur = $(`.ur[data-u="${uid}"]`);
    if (ur) {
      ur.classList.toggle('done', isDone);
      ur.classList.toggle('part', isPart);
      if (isDone) {
        ur.innerHTML = icon('check') + '已读';
        ur.setAttribute('data-tip', `本单元 ${total} 节已全部读完`);
      } else if (isPart) {
        ur.textContent = `${done}/${total} 节`;
        ur.setAttribute('data-tip', `已读 ${done} 节，共 ${total} 节`);
      } else {
        ur.textContent = ur.dataset.mins + ' 分钟';
        ur.setAttribute('data-tip', `预计阅读 ${ur.dataset.mins} 分钟`);
      }
      ur.removeAttribute('title');
    }
  });
  paintProg();
}

const stayMs = () => (stay ? stay.acc + (stay.since != null ? Date.now() - stay.since : 0) : 0);
document.addEventListener('visibilitychange', () => {
  if (!stay) return;
  if (document.hidden) {
    if (stay.since != null) { stay.acc += Date.now() - stay.since; stay.since = null; }
  } else if (stay.since == null) {
    stay.since = Date.now();
  }
});

function track(secs, sec, atEnd) {
  const k = secs.indexOf(sec), now = Date.now();
  const a = stay && secById.get(stay.id);
  const key = stay && stay.id && idToKey.get(stay.id);
  const ready = a && key && !pin && !readSet.has(key)
    && stayMs() >= Math.min(60, Math.max(10, +a.dataset.min * 15)) * 1000;
  const isLast = stay && stay.id && !secs.slice(stay.k + 1).some(s => secById.has(s.id));
  const pastTail = !isLast || atEnd || (sec && (sec.classList.contains('interview') || sec.classList.contains('quiz')));
  if (stay && stay.k === k) {
    if (ready && atEnd) { readSet.add(key); saveRead(); }
    return;
  }
  if (ready && k > stay.k && pastTail) {
    readSet.add(key);
    saveRead();
  }
  if (ready && k > stay.k && !pastTail) return;
  stay = {k, id: sec ? sec.id : null, acc: 0, since: document.hidden ? null : now};
}

function spy() {
  if (!current) return;
  const secs = $$('section[id]', current);
  let k = -1;
  const rect = pin?.anchor?.getBoundingClientRect();
  // 速查题按行定位，浏览器打开分享链接时可能会再次滚动到表头下方。
  const pinnedVisible = rect && rect.bottom > SPY
    && (pin.anchor.matches('tr') ? rect.top < innerHeight : rect.top <= SPY);
  if (pin && (Math.abs(scrollY - pin.y) < 4 || pinnedVisible)) k = secs.indexOf(pin.sec);
  else {
    pin = null;
    while (k + 1 < secs.length && secs[k + 1].getBoundingClientRect().top <= SPY) k++;
    if (k >= 0 && innerHeight + scrollY >= root.scrollHeight - 2) k = secs.length - 1;
  }
  const sec = secs[k];
  const atEnd = innerHeight + scrollY >= root.scrollHeight - 2;
  track(secs, sec, atEnd);
  const id = pin?.anchor?.id || sec?.id || current.id;
  if (id === spyId) return;
  spyId = id;
  history.replaceState(positionHere(), '', '#' + id);
  $$('.u-item.on .secs a').forEach(a => a.classList.toggle('on', !!sec && a.getAttribute('href') === '#' + sec.id));
}

function rail() {
  if (barProg && current) {
    if (current.id === 'home') barProg.style.setProperty('--rp', '0%');
    else {
      const max = Math.max(1, root.scrollHeight - innerHeight);
      barProg.style.setProperty('--rp', Math.max(0, Math.min(100, (scrollY / max) * 100)).toFixed(1) + '%');
    }
  }
  const list = $('.u-item.on:not(.folded) .secs');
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
  requestAnimationFrame(() => { ticking = false; spy(); rail(); syncToTop(); });
}, {passive: true});

/* 侧栏目录交互：原位预览小节、手动切换单节 / 整单元已读（整单元支持撤销） */
toc.addEventListener('click', e => {
  const pk = e.target.closest('.u-peek');
  if (pk) {
    const item = pk.closest('.u-item');
    if (!item) return;
    if (item.classList.contains('on')) {
      const folded = item.classList.toggle('folded');
      pk.setAttribute('aria-expanded', String(!folded));
      pk.setAttribute('data-tip', folded ? '展开小节' : '收起小节');
      if (!folded) setTimeout(rail, 240);
    } else {
      const open = item.classList.toggle('peek');
      pk.setAttribute('aria-expanded', String(open));
      pk.setAttribute('data-tip', open ? '收起小节' : '预览小节');
    }
    return;
  }
  const t = e.target.closest('.t');
  if (!t) return;
  if (t.dataset.u) {
    const prev = new Set(readSet);
    const keys = $$(`.secs[data-view="${t.dataset.u}"] a[data-min][data-key]`).map(a => a.dataset.key);
    const allDone = keys.every(k => readSet.has(k));
    keys.forEach(k => (allDone ? readSet.delete(k) : readSet.add(k)));
    saveRead();
    toast(allDone ? '整单元已标为未读' : '整单元已标为已读', {
      type: allDone ? 'info' : 'ok',
      undo: () => { readSet = prev; saveRead(); }
    });
  } else if (t.dataset.key) {
    const key = t.dataset.key;
    if (readSet.has(key)) readSet.delete(key); else readSet.add(key);
    saveRead();
  }
});

if (progGo) progGo.addEventListener('click', () => go(nextResume.href));

/* 导出 / 导入（同时备份已读小节与自测掌握度，导入支持一键撤销） */
function pulseIcon(btn, icoName) {
  btn.innerHTML = icon('check');
  btn.classList.add('ok');
  setTimeout(() => { btn.innerHTML = icon(icoName); btn.classList.remove('ok'); }, 1500);
}
const allQuizLis = $$('section.quiz .qz');
function snapshotQuiz() {
  return new Set(allQuizLis.filter(li => li.classList.contains('done')).map(li => li.dataset.qid));
}
function applyQuizSet(qSet) {
  let cnt = 0;
  allQuizLis.forEach(li => {
    const ok = qSet.has(li.dataset.qid);
    const cb = $('.qz-cb', li);
    cb.checked = ok;
    li.classList.toggle('done', ok);
    store.set('juc-course-' + li.dataset.qid, ok ? '1' : '0');
    if (ok) cnt++;
  });
  $$('section.quiz').forEach(quizMeter);
  unitMarks();
  return cnt;
}
if (progExp) {
  progExp.addEventListener('click', () => {
    const quizDone = [...snapshotQuiz()].sort();
    const data = JSON.stringify({v: 1, read: [...readSet].sort(), quiz: quizDone}, null, 2);
    const blob = new Blob([data], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'learn-juc-progress.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    pulseIcon(progExp, 'export');
    flashProg('已导出');
    toast('已导出学习进度（JSON）', {type: 'ok'});
  });
}
if (progImp && progFile) {
  progImp.addEventListener('click', () => { progFile.value = ''; progFile.click(); });
  progFile.addEventListener('change', async () => {
    const file = progFile.files && progFile.files[0];
    if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!d || (!Array.isArray(d.read) && !Array.isArray(d.quiz))) throw new Error('bad');
      const prevRead = new Set(readSet);
      const prevQuiz = snapshotQuiz();
      let rCnt = 0, qCnt = 0;
      if (Array.isArray(d.read)) {
        readSet = new Set(d.read.filter(k => validReadKeys.has(k)));
        rCnt = readSet.size;
        saveRead();
      }
      if (Array.isArray(d.quiz)) qCnt = applyQuizSet(new Set(d.quiz));
      pulseIcon(progImp, 'import');
      flashProg(`已导入 ${rCnt} 节 · ${qCnt} 题`);
      toast(`已导入 ${rCnt} 节 · ${qCnt} 题`, {
        type: 'ok',
        undo: () => { readSet = prevRead; saveRead(); applyQuizSet(prevQuiz); }
      });
    } catch (e) {
      flashProg('格式无效');
      toast('进度文件格式无效，请选择导出的 JSON 文件', {type: 'err'});
    }
  });
}

/* ---------- 搜索索引：精确多词匹配 + Fuse.js 模糊容错与缩写别名 ---------- */
const ALIAS_RULES = [
  [/ConcurrentHashMap/i, 'chm'],
  [/ReentrantLock/i, 'rl lock'],
  [/ReentrantReadWriteLock|读写锁/i, 'rwl readwrite'],
  [/ThreadLocal/i, 'tl itl ttl'],
  [/CompletableFuture/i, 'cf future'],
  [/CountDownLatch/i, 'cdl latch'],
  [/CyclicBarrier/i, 'cb barrier'],
  [/ThreadPoolExecutor|线程池/i, 'tpe pool'],
  [/synchronized/i, 'sync monitor'],
  [/双重检查|DCL|单例/i, 'dcl singleton'],
  [/happens-before/i, 'hb jmm'],
  [/CopyOnWrite/i, 'cow'],
  [/Semaphore/i, 'sem 信号量'],
  [/Atomic|CAS|ABA/i, 'cas aba atomic']
];
function aliasesFor(str) {
  const out = [];
  for (const [re, al] of ALIAS_RULES) if (re.test(str)) out.push(al);
  return out.join(' ');
}

let index = null, fuse = null, sel = -1, searched = '';
const stripTags = s => String(s).replace(/<[^>]+>/g, '');
const textOf = el => {
  if (!el) return '';
  if (el.tagName === 'H2') {
    const clone = el.cloneNode(true);
    $$('.h-link', clone).forEach(n => n.remove());
    const no = $('.no', clone);
    return (no ? no.textContent + ' ' + clone.textContent.slice(no.textContent.length) : clone.textContent).replace(/\s+/g, ' ').trim();
  }
  return el.textContent.replace(/\s+/g, ' ').trim();
};

function buildIndex() {
  index = [];
  for (const art of views) {
    let sec = null;
    for (const el of art.querySelectorAll('h1,h2,p,li,th,td,pre,blockquote,summary,.ans,.qz-a>div,.lab,.cs-tbl tbody tr[id]')) {
      if (el.matches('.cs-tbl tbody tr[id]')) {
        const qText = textOf($('.cs-q-cell', el));
        const aText = textOf($('.cs-a-cell', el));
        const freq = ($('.cs-freq', el)?.textContent || '').trim();
        const combined = qText + ' ' + aText;
        const al = aliasesFor(combined);
        index.push({
          el, art, sec, kind: 'cs', badge: '速查', title: qText, text: aText, meta: freq ? freq + ' 篇' : '',
          where: '高频速查表', aliases: al, low: (combined + ' ' + al).toLowerCase(), struct: true, href: '#' + el.id
        });
        continue;
      }
      if (el.closest('.cs-tbl tbody tr[id]')) continue;
      if (el.matches('.lab')) {
        const title = textOf($('.lab-title', el));
        const where = art.dataset.label + (sec ? ' · ' + textOf(sec) : '');
        const al = aliasesFor(title + ' ' + where + ' ' + el.dataset.lab);
        index.push({
          el, art, sec, kind: 'demo', badge: '演示', title, text: title, where, aliases: al,
          low: (title + ' ' + where + ' ' + el.dataset.lab + ' ' + al).toLowerCase(),
          struct: true, demo: true, href: '#' + el.id
        });
        if (Array.isArray(el._steps)) {
          el._steps.forEach((st, idx) => {
            const stText = (st.t + ' ' + stripTags(st.d)).replace(/\s+/g, ' ').trim();
            if (stText) {
              index.push({
                el, art, sec, kind: 'step', title: st.t, text: stText,
                where: where + ' · 步骤 ' + (idx + 1), aliases: '',
                low: stText.toLowerCase(), struct: false, demo: true, step: idx, href: '#' + el.id
              });
            }
          });
        }
        continue;
      }
      if (el.closest('.lab,.units,.cs-bar') || el.matches('ol.quizlist>li')) continue;
      if (el.tagName === 'H2') sec = el;
      const text = textOf(el);
      if (!text) continue;
      const struct = el.tagName === 'H1' || el.tagName === 'H2';
      let badge = '', title = text, href = '#' + art.id;
      if (el.tagName === 'H1') {
        badge = art.id === 'home' ? '导读' : art.id === 'u12' ? '附' : art.id.slice(1);
      } else if (el.tagName === 'H2') {
        const noEl = $('.no', el);
        if (noEl) { badge = noEl.textContent.trim(); title = text.slice(badge.length).trim(); }
        else badge = art.id === 'home' ? '导读' : art.id.slice(1);
        href = '#' + (el.closest('section[id]')?.id || art.id);
      } else {
        href = '#' + (el.closest('section[id]')?.id || art.id);
      }
      const where = art.dataset.label + (sec && el !== sec ? ' · ' + textOf(sec) : '');
      const al = struct ? aliasesFor(title + ' ' + where) : '';
      index.push({
        el, art, sec, kind: struct ? 'sec' : 'body', badge, title: struct ? title : '', text, where, aliases: al,
        low: (text + (al ? ' ' + al : '')).toLowerCase(), struct, href
      });
    }
  }
  if (typeof window.Fuse === 'function') {
    fuse = new window.Fuse(index, {
      keys: [
        {name: 'title', weight: 3.2},
        {name: 'aliases', weight: 2.6},
        {name: 'where', weight: 1.4},
        {name: 'text', weight: 1.0}
      ],
      ignoreLocation: true,
      threshold: 0.34,
      minMatchCharLength: 2,
      includeScore: true
    });
  }
}

function queryIndex(raw, limits = {struct: 24, body: 80}) {
  const clean = raw.trim();
  const terms = clean.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return {struct: [], body: [], terms: []};
  if (!index) buildIndex();

  const seen = new Set();
  const structHits = [], bodyHits = [];
  const pushHit = (it, fuzzy) => {
    if (seen.has(it)) return;
    seen.add(it);
    const bucket = it.struct ? structHits : bodyHits;
    const cap = it.struct ? limits.struct : limits.body;
    if (bucket.length < cap) bucket.push({it, fuzzy});
  };

  for (const it of index) {
    if (terms.every(t => it.low.includes(t))) pushHit(it, false);
  }
  if (fuse && clean.length >= 2 && (structHits.length < 8 || bodyHits.length < 16)) {
    const fHits = fuse.search(clean, {limit: 50});
    for (const r of fHits) {
      if (r.score <= 0.36) pushHit(r.item, true);
    }
  }
  return {struct: structHits, body: bodyHits, terms};
}

function highlight(text, terms) {
  if (!terms.length) return esc(text);
  const re = new RegExp(terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  let out = '', last = 0;
  text.replace(re, (m, i) => {
    out += esc(text.slice(last, i)) + '<mark>' + esc(m) + '</mark>';
    last = i + m.length;
    return m;
  });
  return out + esc(text.slice(last));
}

function snippet(text, terms) {
  const low = text.toLowerCase();
  const idxs = terms.map(t => low.indexOf(t)).filter(i => i >= 0);
  const at = idxs.length ? Math.min(...idxs) : 0;
  const from = Math.max(0, at - 24), to = Math.min(text.length, at + 90);
  const part = (from ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '');
  return highlight(part, terms);
}

/* ---------- 侧栏搜索 ---------- */
function moveSel(delta) {
  const items = $$('.hit', results);
  if (!items.length) return;
  sel = sel < 0 ? (delta > 0 ? 0 : items.length - 1) : (sel + delta + items.length) % items.length;
  items.forEach((a, k) => a.classList.toggle('sel', k === sel));
  items[sel].scrollIntoView({block: 'nearest'});
}

function search() {
  searched = q.value;
  const hasQ = !!searched.trim();
  if (qClear) qClear.hidden = !q.value;
  if (navViews) navViews.hidden = hasQ;
  toc.hidden = hasQ;
  results.hidden = !hasQ;
  sel = -1;
  if (!hasQ) { rail(); revealInNav(); return; }
  const {struct, body: bHits, terms} = queryIndex(searched);
  const nodes = [];
  for (const {it} of struct) {
    const a = document.createElement('a');
    a.className = 'hit hit-struct';
    a.href = it.href;
    a.innerHTML = '<span class="hn">' + esc(it.badge) + '</span><span class="ht">' + highlight(it.title, terms) + '</span>';
    hitTarget.set(a, {el: it.el});
    nodes.push(a);
  }
  if (struct.length && bHits.length) {
    const sep = document.createElement('div');
    sep.className = 'hit-sep';
    nodes.push(sep);
  }
  for (const {it} of bHits) {
    const a = document.createElement('a');
    a.className = 'hit';
    a.href = it.href;
    a.innerHTML = '<div class="where">' + esc(it.where) + '</div><div class="snip">' + snippet(it.text, terms) + '</div>';
    hitTarget.set(a, {el: it.el, step: it.step});
    nodes.push(a);
  }
  results.replaceChildren(...nodes);
  if (!nodes.length) results.innerHTML = '<div class="none">无结果</div>';
  results.scrollTop = 0;
}

let timer;
q.addEventListener('input', () => { if (qClear) qClear.hidden = !q.value; clearTimeout(timer); timer = setTimeout(search, 100); });
if (qClear) qClear.addEventListener('click', () => { q.value = ''; search(); q.focus(); });
q.addEventListener('keydown', e => {
  if (e.key === 'Escape') { q.value = ''; search(); if (!mobile.matches) q.blur(); }
  else if (e.key === 'ArrowDown' && !results.hidden) { e.preventDefault(); moveSel(1); }
  else if (e.key === 'ArrowUp' && !results.hidden) { e.preventDefault(); moveSel(-1); }
  else if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    clearTimeout(timer);
    if (q.value !== searched) search();
    if (results.hidden) return;
    ($('.hit.sel', results) || $('.hit', results))?.click();
  }
});

/* ---------- 全局 ⌘K / Ctrl+K 命令与搜索面板 ---------- */
const cmdkDlg = $('#cmdk'), cmdkIn = $('.cmdk-in', cmdkDlg), cmdkList = $('.cmdk-list', cmdkDlg);
const cmdkClear = $('.cmdk-clear', cmdkDlg), cmdkClose = $('.cmdk-close', cmdkDlg);
let cmdkIdx = 0, cmdkActions = [], cmdkTimer = null;

function getQuickCommands() {
  const cmds = [
    {badge: '续读', title: nextResume.label, sub: '', run: () => go(nextResume.href)},
    {badge: '附', title: '高频面试题速查表', sub: '47 道真题按单元与关键词筛选', run: () => go('#u12')},
    {badge: '主题', title: '切换深浅色主题', sub: '浅色 / 深色平滑过渡', run: () => toggleTheme()},
  ];
  if (!mobile.matches) {
    const col = root.dataset.nav === 'collapsed';
    cmds.push({badge: '目录', title: col ? '展开左侧目录' : '收起左侧目录', sub: '快捷键 \\', run: () => setCollapsed(!col)});
  }
  cmds.push({badge: '帮助', title: '快捷键一览', sub: '快捷键 ?', run: () => toggleKbdDlg(true)});
  return cmds;
}

function renderCmdk(raw) {
  if (!cmdkList) return;
  const val = (raw || '').trim();
  if (cmdkClear) cmdkClear.hidden = !raw;
  cmdkActions = [];
  const frag = document.createDocumentFragment();

  const addGroup = (label, items) => {
    if (!items.length) return;
    const h = document.createElement('div');
    h.className = 'cmdk-gh';
    h.textContent = label;
    frag.appendChild(h);
    for (const item of items) {
      const idx = cmdkActions.length;
      cmdkActions.push(item.run);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmdk-it' + (idx === 0 ? ' on' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
      btn.dataset.idx = idx;
      btn.innerHTML =
        '<span class="cmdk-b">' + esc(item.badge) + '</span>' +
        '<span class="cmdk-m"><span class="cmdk-t">' + item.titleHtml + '</span>' +
        (item.subHtml ? '<span class="cmdk-s">' + item.subHtml + '</span>' : '') + '</span>' +
        (item.meta ? '<span class="cmdk-r">' + esc(item.meta) + '</span>' : '');
      frag.appendChild(btn);
    }
  };

  if (!val) {
    if (recentJumps.length) {
      addGroup('最近访问', recentJumps.map(r => ({
        badge: r.badge, titleHtml: esc(r.title), subHtml: esc(r.where),
        run: () => go(r.hash)
      })));
    }
    addGroup('快捷操作', getQuickCommands().map(c => ({
      badge: c.badge, titleHtml: esc(c.title), subHtml: esc(c.sub), run: c.run
    })));
  } else {
    const {struct, body: bHits, terms} = queryIndex(val, {struct: 18, body: 24});
    const secs = struct.filter(x => x.it.kind === 'sec');
    const demos = struct.filter(x => x.it.kind === 'demo');
    const cs = struct.filter(x => x.it.kind === 'cs');
    const qLow = val.toLowerCase();
    const matchedCmds = getQuickCommands().filter(c => (c.title + ' ' + c.sub + ' ' + c.badge).toLowerCase().includes(qLow));

    addGroup('章节', secs.slice(0, 8).map(({it}) => ({
      badge: it.badge, titleHtml: highlight(it.title, terms), subHtml: esc(it.art.dataset.label),
      run: () => { go(it.href, {el: it.el}); flash(it.el); }
    })));
    addGroup('高频速查', cs.slice(0, 6).map(({it}) => ({
      badge: '速查', titleHtml: highlight(it.title, terms), subHtml: snippet(it.text, terms), meta: it.meta,
      run: () => { go(it.href, {el: it.el}); }
    })));
    addGroup('交互演示', demos.slice(0, 6).map(({it}) => ({
      badge: '演示', titleHtml: highlight(it.title, terms), subHtml: esc(it.where),
      run: () => { go(it.href, {el: it.el}); flash(it.el); }
    })));
    addGroup('正文与步骤', bHits.slice(0, 14).map(({it}) => ({
      badge: it.demo ? '步骤' : '正文', titleHtml: snippet(it.text, terms), subHtml: esc(it.where),
      run: () => { go(it.href, {el: it.el, step: it.step}); flash(it.el); }
    })));
    addGroup('操作', matchedCmds.map(c => ({
      badge: c.badge, titleHtml: highlight(c.title, terms), subHtml: esc(c.sub), run: c.run
    })));
  }

  cmdkIdx = 0;
  cmdkList.replaceChildren(frag);
  if (!cmdkActions.length) cmdkList.innerHTML = '<div class="cmdk-empty">未找到匹配内容</div>';
  cmdkList.scrollTop = 0;
}

function setCmdkSel(next) {
  const btns = $$('.cmdk-it', cmdkList);
  if (!btns.length) return;
  cmdkIdx = (next + btns.length) % btns.length;
  btns.forEach((b, k) => {
    const on = k === cmdkIdx;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  btns[cmdkIdx].scrollIntoView({block: 'nearest'});
}

function openCmdk() {
  if (!cmdkDlg) return;
  hideTip();
  hidePreview();
  if (kbdDlg && kbdDlg.open) kbdDlg.close();
  if (cmdkDlg.open) { cmdkDlg.close(); return; }
  cmdkIn.value = '';
  renderCmdk('');
  cmdkDlg.showModal();
  cmdkIn.focus();
}

if (cmdkDlg) {
  cmdkIn.addEventListener('input', () => { clearTimeout(cmdkTimer); cmdkTimer = setTimeout(() => renderCmdk(cmdkIn.value), 70); });
  cmdkClear?.addEventListener('click', () => { cmdkIn.value = ''; renderCmdk(''); cmdkIn.focus(); });
  cmdkClose?.addEventListener('click', () => cmdkDlg.close());
  cmdkDlg.addEventListener('click', e => { if (e.target === cmdkDlg) cmdkDlg.close(); });
  cmdkList.addEventListener('pointermove', e => {
    const b = e.target.closest('.cmdk-it');
    if (b && +b.dataset.idx !== cmdkIdx) setCmdkSel(+b.dataset.idx);
  });
  cmdkList.addEventListener('click', e => {
    const b = e.target.closest('.cmdk-it');
    if (!b) return;
    const fn = cmdkActions[+b.dataset.idx];
    cmdkDlg.close();
    if (fn) fn();
  });
  cmdkIn.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); cmdkDlg.close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setCmdkSel(cmdkIdx + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCmdkSel(cmdkIdx - 1); }
    else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      clearTimeout(cmdkTimer);
      const fn = cmdkActions[cmdkIdx];
      cmdkDlg.close();
      if (fn) fn();
    }
  });
}

$('.nav-cmdk')?.addEventListener('click', openCmdk);
$('.bar-search')?.addEventListener('click', openCmdk);

/* ---------- tinykeys 全局快捷键（自动适配 ⌘/Ctrl，隔离输入与组合键，不泄漏 /） ---------- */
function isEditing(e) {
  const el = document.activeElement;
  return !!(e.isComposing || (el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable)));
}
const hasOpenDialog = () => !!((cmdkDlg && cmdkDlg.open) || (kbdDlg && kbdDlg.open));

if (window.tinykeys && typeof window.tinykeys.tinykeys === 'function') {
  window.tinykeys.tinykeys(window, {
    '$mod+k': e => {
      e.preventDefault();
      openCmdk();
    },
    '/': e => {
      if (isEditing(e) || hasOpenDialog()) return;
      e.preventDefault();
      if (mobile.matches || root.dataset.nav === 'collapsed') openCmdk();
      else { q.focus(); q.select(); }
    },
    '\\': e => {
      if (isEditing(e) || hasOpenDialog() || mobile.matches) return;
      e.preventDefault();
      setCollapsed(root.dataset.nav !== 'collapsed');
    },
    '[': e => {
      if (isEditing(e) || hasOpenDialog() || !current) return;
      const link = $('.pager .prev', current);
      if (link) { e.preventDefault(); link.click(); }
    },
    ']': e => {
      if (isEditing(e) || hasOpenDialog() || !current) return;
      const link = $('.pager .next', current);
      if (link) { e.preventDefault(); link.click(); }
    },
    'Shift+?': e => {
      if (isEditing(e) || (cmdkDlg && cmdkDlg.open)) return;
      e.preventDefault();
      toggleKbdDlg();
    }
  });
}

/* ---------- 高频速查表（#u12）按单元 + Fuse.js 模糊关键词筛选 ---------- */
const csBar = $('.cs-bar');
let resetCsFilter;
if (csBar) {
  const csRows = $$('.cs-tbl tbody tr');
  const csBtns = $$('.cs-units button', csBar);
  const csInput = $('.cs-input', csBar), csClear = $('.cs-clear', csBar);
  const csCnt = $('.cs-cnt', csBar), csEmpty = $('.cs-empty');
  const csData = csRows.map(tr => {
    const qText = ($('.cs-q-cell', tr)?.textContent || '').trim();
    const aText = ($('.cs-a-cell', tr)?.textContent || '').trim();
    const al = aliasesFor(qText + ' ' + aText);
    return {tr, q: qText, a: aText, al, low: (qText + ' ' + aText + ' ' + al).toLowerCase()};
  });
  const csFuse = typeof window.Fuse === 'function' ? new window.Fuse(csData, {
    keys: [{name: 'q', weight: 3}, {name: 'al', weight: 2.5}, {name: 'a', weight: 1}],
    ignoreLocation: true, threshold: 0.35, minMatchCharLength: 2
  }) : null;
  let csUnit = '', csTimer;

  const filterCs = () => {
    const raw = csInput.value.trim();
    const terms = raw.toLowerCase().split(/\s+/).filter(Boolean);
    if (csClear) csClear.hidden = !csInput.value;
    let fuzzyRows = null;
    if (csFuse && raw.length >= 2) {
      fuzzyRows = new Set(csFuse.search(raw).map(r => r.item.tr));
    }
    let shown = 0;
    for (const d of csData) {
      const okU = !csUnit || (d.tr.dataset.units || '').split(',').includes(csUnit);
      const okQ = !terms.length || terms.every(t => d.low.includes(t)) || (fuzzyRows && fuzzyRows.has(d.tr));
      const vis = okU && okQ;
      d.tr.hidden = !vis;
      if (vis) shown++;
    }
    const filtered = !!csUnit || !!terms.length;
    csCnt.textContent = filtered ? `${shown} / ${csRows.length}` : String(csRows.length);
    if (csEmpty) csEmpty.hidden = shown > 0;
    if (pin?.anchor?.hidden) { pin = null; spy(); }
  };

  const selectUnit = u => {
    csUnit = (csUnit === u && u !== '') ? '' : u;
    csBtns.forEach(b => {
      const on = (b.dataset.u || '') === csUnit;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    filterCs();
  };
  csBtns.forEach(btn => btn.addEventListener('click', () => selectUnit(btn.dataset.u || '')));
  resetCsFilter = () => {
    clearTimeout(csTimer);
    csInput.value = '';
    selectUnit('');
  };
  csInput.addEventListener('input', () => { clearTimeout(csTimer); csTimer = setTimeout(filterCs, 70); });
  csInput.addEventListener('keydown', e => { if (e.key === 'Escape') { csInput.value = ''; filterCs(); csInput.blur(); } });
  if (csClear) csClear.addEventListener('click', () => { csInput.value = ''; filterCs(); csInput.focus(); });
}

/* ---------- 小节标题复制直达链接 ---------- */
$$('article.unit section[id] > h2, article.unit .sec-hd > h2').forEach(h => {
  const sec = h.closest('section[id]');
  if (!sec) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'h-link';
  b.setAttribute('aria-label', '复制本节链接');
  b.setAttribute('data-tip', '复制本节链接');
  b.innerHTML = icon('link');
  b.addEventListener('click', () => {
    const hash = '#' + sec.id;
    history.replaceState(positionHere(), '', hash);
    copyText(location.origin + location.pathname + hash, '已复制本节链接');
  });
  h.append(b);
});

/* ---------- 面试这样说 & 自测：全部展开 / 收起 ---------- */
$$('.sec-toggle[data-toggle-sec]').forEach(btn => {
  const sec = document.getElementById(btn.dataset.toggleSec);
  if (!sec) return;
  const list = $$('details.qa, details.qz-d', sec);
  const sync = () => {
    const allOpen = list.length > 0 && list.every(d => d.open);
    btn.textContent = allOpen ? '收起全部' : '展开全部';
    btn.setAttribute('aria-pressed', String(allOpen));
  };
  btn.addEventListener('click', () => {
    const open = !list.every(d => d.open);
    list.forEach(d => { d.open = open; });
    sync();
  });
  list.forEach(d => d.addEventListener('toggle', sync));
  sync();
});

/* ---------- 代码块：Prism.js 上色（Java / SQL）与右上角复制 ---------- */
const copyTimers = new WeakMap();
for (const box of $$('.cb')) {
  const pre = $('pre', box), code = $('code', pre);
  const lang = pre.dataset.lang;
  if (lang && window.Prism && Prism.languages[lang]) {
    code.innerHTML = hiCode(code.textContent, lang);
  }
  const b = document.createElement('button');
  b.className = 'copy';
  b.type = 'button';
  b.setAttribute('data-tip', '复制代码');
  b.setAttribute('aria-label', '复制');
  b.innerHTML = icon('copy');
  b.addEventListener('click', async () => {
    clearTimeout(copyTimers.get(b));
    b.classList.remove('swap');
    void b.offsetWidth;
    b.classList.add('swap');
    const ok = await copyText(code.textContent, '已复制代码');
    if (ok) {
      b.innerHTML = icon('check');
      b.classList.add('ok');
      b.setAttribute('aria-label', '已复制');
    } else {
      getSelection().selectAllChildren(pre);
    }
    copyTimers.set(b, setTimeout(() => {
      b.innerHTML = icon('copy');
      b.classList.remove('ok', 'swap');
      b.setAttribute('aria-label', '复制');
    }, 1500));
  });
  box.append(b);
}

/* ---------- 自测：勾上“我会了”记在本机，与已读进度独立 ---------- */
function quizMeter(sec) {
  const all = $$('.qz', sec), ok = all.filter(x => x.classList.contains('done')).length, m = $('.qz-meter', sec);
  if (!m) return;
  $('i', m).style.width = (all.length ? 100 * ok / all.length : 0) + '%';
  const cnt = $('.qz-cnt', m);
  if (cnt) cnt.textContent = ok + ' / ' + all.length;
  m.setAttribute('data-tip', ok + ' / ' + all.length);
  m.removeAttribute('title');
  m.classList.toggle('full', !!all.length && ok === all.length);
}
function unitMarks() {
  $$('.um').forEach(m => {
    const all = $$('#' + m.dataset.u + ' .qz'), ok = all.filter(x => x.classList.contains('done')).length;
    const full = ok > 0 && ok === all.length;
    m.innerHTML = ok ? (full ? icon('check') : '') + ok + ' / ' + all.length : '';
    m.classList.toggle('full', full);
    if (ok) m.setAttribute('data-tip', '自测掌握 ' + ok + ' 题，共 ' + all.length + ' 题');
    else m.removeAttribute('data-tip');
    m.removeAttribute('title');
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
      if (cb.checked) {
        const all = $$('.qz', sec);
        if (all.length && all.every(x => x.classList.contains('done'))) {
          toast('本单元自测已全部掌握', {type: 'ok'});
        }
      }
    });
  });
  quizMeter(sec);
});
unitMarks();
paintRead();

/* ---------- 挂载正文演示（需在首次搜索前完成，以便索引步骤旁白） ---------- */
$$('.lab').forEach(mountDemo);

show(target(location.hash));
