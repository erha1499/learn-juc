/* 交互手册：读到哪一节、阅读进度与估时、搜索、速查表筛选、代码块复制、自测掌握度与演示挂载。 */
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
  if (wasHidden) resetCsFilter();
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
  if (progGo) progGo.title = nextResume.label;
  if (homeStart) {
    if (readSet.size > 0 && leftMin > 0 && firstUnread) {
      homeStart.textContent = '继续阅读';
      homeStart.setAttribute('href', firstUnread.href);
      homeStart.title = nextResume.label;
    } else {
      homeStart.textContent = '从头读';
      homeStart.setAttribute('href', '#u1');
      homeStart.removeAttribute('title');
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
      t.title = done ? '标为未读' : '标为已读';
      t.setAttribute('aria-label', t.title);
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
      if (isPart) {
        t.innerHTML = ringSvg(done / total);
        t.title = `已读 ${done}/${total} 节 · 点击整单元标为已读`;
      } else {
        if (t.dataset.kind !== 'ck') t.innerHTML = icon('check');
        t.title = isDone ? '整单元标为未读' : '整单元标为已读';
      }
      t.dataset.kind = isPart ? 'ring' : 'ck';
      t.setAttribute('aria-label', t.title);
    }
    const ur = $(`.ur[data-u="${uid}"]`);
    if (ur) {
      ur.classList.toggle('done', isDone);
      ur.classList.toggle('part', isPart);
      if (isDone) {
        ur.innerHTML = icon('check') + '已读';
        ur.title = `本单元 ${total} 节已全部读完`;
      } else if (isPart) {
        ur.textContent = `${done}/${total} 节`;
        ur.title = `已读 ${done} 节，共 ${total} 节`;
      } else {
        ur.textContent = ur.dataset.mins + ' 分钟';
        ur.title = `预计阅读 ${ur.dataset.mins} 分钟`;
      }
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
  requestAnimationFrame(() => { ticking = false; spy(); rail(); });
}, {passive: true});

/* 侧栏目录交互：原位预览小节、手动切换单节 / 整单元已读 */
toc.addEventListener('click', e => {
  const pk = e.target.closest('.u-peek');
  if (pk) {
    const item = pk.closest('.u-item');
    if (!item) return;
    if (item.classList.contains('on')) {
      const folded = item.classList.toggle('folded');
      pk.setAttribute('aria-expanded', String(!folded));
      pk.title = folded ? '展开小节' : '收起小节';
      if (!folded) setTimeout(rail, 240);
    } else {
      const open = item.classList.toggle('peek');
      pk.setAttribute('aria-expanded', String(open));
      pk.title = open ? '收起小节' : '预览小节';
    }
    return;
  }
  const t = e.target.closest('.t');
  if (!t) return;
  if (t.dataset.u) {
    const keys = $$(`.secs[data-view="${t.dataset.u}"] a[data-min][data-key]`).map(a => a.dataset.key);
    const allDone = keys.every(k => readSet.has(k));
    keys.forEach(k => (allDone ? readSet.delete(k) : readSet.add(k)));
    saveRead();
  } else if (t.dataset.key) {
    const key = t.dataset.key;
    if (readSet.has(key)) readSet.delete(key); else readSet.add(key);
    saveRead();
  }
});

if (progGo) progGo.addEventListener('click', () => go(nextResume.href));

/* 导出 / 导入（同时备份已读小节与自测掌握度） */
function pulseIcon(btn, ico) {
  btn.innerHTML = icon('check');
  btn.classList.add('ok');
  setTimeout(() => { btn.innerHTML = icon(ico); btn.classList.remove('ok'); }, 1500);
}
const allQuizLis = $$('section.quiz .qz');
if (progExp) {
  progExp.addEventListener('click', () => {
    const quizDone = allQuizLis.filter(li => li.classList.contains('done')).map(li => li.dataset.qid);
    const data = JSON.stringify({v: 1, read: [...readSet].sort(), quiz: quizDone.sort()}, null, 2);
    const blob = new Blob([data], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'learn-juc-progress.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    pulseIcon(progExp, 'export');
    flashProg('已导出');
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
      let rCnt = 0, qCnt = 0;
      if (Array.isArray(d.read)) {
        readSet = new Set(d.read.filter(k => validReadKeys.has(k)));
        rCnt = readSet.size;
        saveRead();
      }
      if (Array.isArray(d.quiz)) {
        const qSet = new Set(d.quiz);
        allQuizLis.forEach(li => {
          const ok = qSet.has(li.dataset.qid);
          const cb = $('.qz-cb', li);
          cb.checked = ok;
          li.classList.toggle('done', ok);
          store.set('juc-course-' + li.dataset.qid, ok ? '1' : '0');
          if (ok) qCnt++;
        });
        $$('section.quiz').forEach(quizMeter);
        unitMarks();
      }
      pulseIcon(progImp, 'import');
      flashProg(`已导入 ${rCnt} 节 · ${qCnt} 题`);
    } catch (e) {
      flashProg('格式无效');
    }
  });
}

/* ---------- 搜索：结构直达条置顶 + 正文与演示步骤命中 + ↑/↓ 选择 ---------- */
let index = null, sel = -1, searched = '';
const stripTags = s => String(s).replace(/<[^>]+>/g, '');
const textOf = el => {
  if (!el) return '';
  const no = el.tagName === 'H2' && $('.no', el);
  return (no ? no.textContent + ' ' + el.textContent.slice(no.textContent.length) : el.textContent).replace(/\s+/g, ' ').trim();
};

function buildIndex() {
  index = [];
  for (const art of views) {
    let sec = null;
    for (const el of art.querySelectorAll('h1,h2,p,li,th,td,pre,blockquote,summary,.ans,.qz-a>div,.lab')) {
      if (el.matches('.lab')) {
        const title = textOf($('.lab-title', el));
        const low = [title, textOf(sec), art.dataset.label, el.dataset.lab].join(' ').toLowerCase();
        index.push({el, art, sec, text: title, title, badge: '演示', low, head: true, struct: true, demo: true});
        if (Array.isArray(el._steps)) {
          el._steps.forEach((st, idx) => {
            const stText = (st.t + ' ' + stripTags(st.d)).replace(/\s+/g, ' ').trim();
            if (stText) index.push({el, art, sec, text: stText, low: stText.toLowerCase(), head: false, struct: false, demo: true, step: idx});
          });
        }
        continue;
      }
      if (el.closest('.lab,.units,.cs-bar') || el.matches('ol.quizlist>li')) continue;
      if (el.tagName === 'H2') sec = el;
      const text = textOf(el);
      if (!text) continue;
      const struct = el.tagName === 'H1' || el.tagName === 'H2';
      let badge = '', title = text;
      if (el.tagName === 'H1') {
        badge = art.id === 'home' ? '导读' : art.id === 'u12' ? '附' : art.id.slice(1);
      } else if (el.tagName === 'H2') {
        const noEl = $('.no', el);
        if (noEl) { badge = noEl.textContent.trim(); title = text.slice(badge.length).trim(); }
        else badge = art.id === 'home' ? '导读' : art.id.slice(1);
      }
      index.push({el, art, sec, text, title, badge, low: text.toLowerCase(), head: el === sec, struct});
    }
  }
}

function highlight(text, terms) {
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
  const at = Math.max(0, Math.min(...terms.map(t => low.indexOf(t)).filter(i => i >= 0)));
  const from = Math.max(0, at - 24), to = Math.min(text.length, at + 90);
  const part = (from ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : '');
  return highlight(part, terms);
}

function moveSel(delta) {
  const items = $$('.hit', results);
  if (!items.length) return;
  sel = sel < 0 ? (delta > 0 ? 0 : items.length - 1) : (sel + delta + items.length) % items.length;
  items.forEach((a, k) => a.classList.toggle('sel', k === sel));
  items[sel].scrollIntoView({block: 'nearest'});
}

function search() {
  searched = q.value;
  const terms = searched.toLowerCase().split(/\s+/).filter(Boolean);
  if (qClear) qClear.hidden = !q.value;
  if (navViews) navViews.hidden = !!terms.length;
  toc.hidden = !!terms.length;
  results.hidden = !terms.length;
  sel = -1;
  if (!terms.length) { rail(); revealInNav(); return; }
  if (!index) buildIndex();
  const match = index.filter(it => terms.every(t => it.low.includes(t)));
  const structHits = match.filter(it => it.struct).slice(0, 24);
  const bodyHits = match.filter(it => !it.struct).slice(0, 80);
  const nodes = [];
  for (const it of structHits) {
    const a = document.createElement('a');
    const secEl = it.sec && it.sec.closest('section[id]');
    a.className = 'hit hit-struct';
    a.href = '#' + (it.demo ? it.el.id : it.el.tagName === 'H1' ? it.art.id : (secEl?.id || it.art.id));
    a.innerHTML = '<span class="hn">' + esc(it.badge) + '</span><span class="ht">' + highlight(it.title, terms) + '</span>';
    hitTarget.set(a, {el: it.el});
    nodes.push(a);
  }
  if (structHits.length && bodyHits.length) {
    const sep = document.createElement('div');
    sep.className = 'hit-sep';
    nodes.push(sep);
  }
  for (const it of bodyHits) {
    const a = document.createElement('a');
    const secEl = it.sec && it.sec.closest('section[id]');
    a.className = 'hit';
    const row = it.el.closest('.cs-tbl tbody tr[id]');
    a.href = '#' + (it.demo ? it.el.id : row?.id || secEl?.id || it.art.id);
    const where = it.art.dataset.label + (it.sec ? ' · ' + textOf(it.sec) : '') + (it.demo ? ' · 步骤 ' + (it.step + 1) : '');
    a.innerHTML = '<div class="where">' + esc(where) + '</div><div class="snip">' + snippet(it.text, terms) + '</div>';
    hitTarget.set(a, {el: it.el, step: it.step});
    nodes.push(a);
  }
  results.replaceChildren(...nodes);
  if (!nodes.length) results.innerHTML = '<div class="none">无结果</div>';
  results.scrollTop = 0;
}

let timer;
q.addEventListener('input', () => { if (qClear) qClear.hidden = !q.value; clearTimeout(timer); timer = setTimeout(search, 120); });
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

/* 全局快捷键：/ 搜索，\ 收起侧栏，[ / ] 翻上下单元 */
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)
      || document.activeElement.isContentEditable) return;
  if (e.key === '/') {
    e.preventDefault();
    if (mobile.matches) setNav(true);
    else if (root.dataset.nav === 'collapsed') setCollapsed(false);
    q.focus();
    q.select();
  } else if (e.key === '\\' && !mobile.matches) {
    e.preventDefault();
    setCollapsed(root.dataset.nav !== 'collapsed');
  } else if ((e.key === '[' || e.key === ']') && current) {
    const link = $(e.key === '[' ? '.pager .prev' : '.pager .next', current);
    if (link) { e.preventDefault(); link.click(); }
  }
});

/* ---------- 高频速查表（#u12）按单元与关键词即时筛选 ---------- */
const csBar = $('.cs-bar');
let resetCsFilter;
if (csBar) {
  const csRows = $$('.cs-tbl tbody tr');
  const csBtns = $$('.cs-units button', csBar);
  const csInput = $('.cs-input', csBar), csClear = $('.cs-clear', csBar);
  const csCnt = $('.cs-cnt', csBar), csEmpty = $('.cs-empty');
  let csUnit = '', csTimer;

  const filterCs = () => {
    const terms = csInput.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (csClear) csClear.hidden = !csInput.value;
    let shown = 0;
    for (const tr of csRows) {
      const okU = !csUnit || (tr.dataset.units || '').split(',').includes(csUnit);
      const okQ = !terms.length || terms.every(t => tr.textContent.toLowerCase().includes(t));
      const vis = okU && okQ;
      tr.hidden = !vis;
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
  csInput.addEventListener('input', () => { clearTimeout(csTimer); csTimer = setTimeout(filterCs, 80); });
  csInput.addEventListener('keydown', e => { if (e.key === 'Escape') { csInput.value = ''; filterCs(); csInput.blur(); } });
  if (csClear) csClear.addEventListener('click', () => { csInput.value = ''; filterCs(); csInput.focus(); });
}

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

/* ---------- 代码块：Java 上色与右上角复制 ---------- */
const copyTimers = new WeakMap();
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
    clearTimeout(copyTimers.get(b));
    b.classList.remove('swap');
    void b.offsetWidth;
    b.classList.add('swap');
    try {
      await navigator.clipboard.writeText(code.textContent);
      b.innerHTML = icon('check');
      b.classList.add('ok');
      b.setAttribute('aria-label', '已复制');
    } catch (e) {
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
paintRead();

/* ---------- 挂载正文演示（需在首次搜索前完成，以便索引步骤旁白） ---------- */
$$('.lab').forEach(mountDemo);

show(target(location.hash));
