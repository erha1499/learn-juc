"""在仓库根目录运行 python3 site/build.py，生成自包含的 docs/index.html。

正文、总览和演示位置都来自 content/。旧地址只生成跳转，不复制教程或演示。
"""
from collections import Counter
import html
import json
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from handbook import load  # noqa: E402

LINES = load().splitlines()
REPO = 'https://github.com/erha1499/learn-juc'
PAGES = 'https://erha1499.github.io/learn-juc/'
CPM, DEMO_SECONDS = 300, 45

# 侧栏 11 个单元的四段主题分组（全部展开可见，仅作视觉分层）
UNIT_GROUPS = [
    ('基础', [1, 2]),
    ('锁与同步', [3, 4, 5, 6]),
    ('异步与容器', [7, 8, 9, 10]),
    ('实战', [11]),
]

# 高频速查表精确小节映射（不改动 content/12-cheatsheet.md 原文，构建期做精确跳转校验）
CHEATSHEET_MAP = {
    '线程池参数和执行流程': ['u7-2', 'u7-3'],
    '进程和线程的区别，协程呢': ['u1-1', 'u1-2'],
    'ThreadLocal 原理': ['u9-2'],
    'ConcurrentHashMap 怎么保证安全': ['u10-2'],
    'volatile 的作用和原理': ['u2-4', 'u2-5', 'u2-6'],
    'HashMap 为什么线程不安全': ['u10-1'],
    '死锁条件与预防': ['u10-4'],
    '乐观锁和悲观锁': ['u4-6'],
    'synchronized 底层原理': ['u3-1', 'u3-2'],
    '线程安全的单例 / DCL 为什么要 volatile': ['u2-7'],
    '线程池的拒绝策略': ['u7-4'],
    'CAS 是什么，有什么问题': ['u4-2', 'u4-3'],
    'synchronized 和 ReentrantLock 区别': ['u5-7'],
    'ThreadLocal 内存泄漏': ['u9-3'],
    '锁升级过程': ['u3-5'],
    '怎么保证线程安全': ['u2-8', 'u4-4', 'u5-7', 'u9-2'],
    '什么是可重入，synchronized 怎么实现': ['u3-2'],
    'AQS 是什么': ['u5-3', 'u5-4'],
    '公平锁和非公平锁实现区别': ['u5-5'],
    '线程池大小怎么设': ['u7-8'],
    '线程安全的集合有哪些': ['u10-3'],
    '创建线程有几种方式': ['u1-4'],
    '线程有哪些状态': ['u1-5'],
    '什么是 JMM': ['u2-3'],
    'Java 里有哪些锁': ['u3-5', 'u4-6', 'u5-5', 'u6-5'],
    '任务异常后线程销毁还是复用': ['u7-7'],
    'Future 和 CompletableFuture': ['u8-1', 'u8-2'],
    '并发三大特性': ['u2-2'],
    '读写锁 state 怎么用': ['u6-4'],
    '父子线程传递 ThreadLocal': ['u9-4'],
    'AtomicLong 和 LongAdder': ['u4-5'],
    'Java 线程和 OS 线程一样吗': ['u1-2'],
    'Monitor 有哪几个区域': ['u3-2'],
    '抢不到 synchronized 锁的线程会怎样': ['u3-2'],
    'ABA 怎么解决': ['u4-3'],
    'Semaphore / CountDownLatch 原理': ['u6-1', 'u6-2'],
    '为什么不用 Executors': ['u7-5'],
    'CompletableFuture 为什么要自定义线程池': ['u8-5'],
    '如何停止线程': ['u1-6'],
    '线程池怎么复用线程': ['u7-6'],
    'start 和 run 的区别': ['u1-4'],
    'sleep 和 wait 的区别': ['u3-3'],
    'AQS 为什么用双向队列': ['u5-4'],
    'BLOCKED 和 WAITING 的区别': ['u1-5'],
    '偏向锁为什么被废弃': ['u3-5'],
    'CountDownLatch 和 CyclicBarrier': ['u6-2', 'u6-3'],
    'shutdown 和 shutdownNow': ['u7-7'],
}

CITED_EXAMPLES = set()


def read(name):
    return (SITE / name).read_text(encoding='utf-8')


def section(start_prefix, end_prefix):
    s = next(i for i, l in enumerate(LINES) if l.startswith(start_prefix))
    e = next(i for i, l in enumerate(LINES) if l.startswith(end_prefix))
    return LINES[s:e]


def icon(name, cls=''):
    return '<svg class="i%s" aria-hidden="true"><use href="#i-%s"/></svg>' % (' ' + cls if cls else '', name)


CHEV = icon('down', 'chev')

# ---------- 行内转换 ----------
ESC_RE = re.compile(r'\\([\\`*_{}\[\]()#+\-.!~|<>])')
LINK_RE = re.compile(r'(?<!\\)\[([^\]]+?)\]\((https?://[^)\s]+)\)')
EXAMPLE_CODE_RE = re.compile(r'^examples/[\w.-]+\.java$')
SRC_LINE_RE = re.compile(r'^代码：(`examples/[\w.-]+\.java`(?:、`examples/[\w.-]+\.java`)*)$')
_NUM = r'[约~≈±+\-−]?\s?\d[\d,]*(?:\.\d+)?%?(?: ?(?:ms|ns|μs|s|秒|次|个|篇|倍|轮|条|位|字节|MB|KB|k))?'
NUMCELL = re.compile(rf'^{_NUM}(?: ?[/～~] ?{_NUM})*(?:（{_NUM}）)?$')


def example_url(path):
    if not (ROOT / path).is_file():
        raise SystemExit('正文引用的示例文件不存在：' + path)
    CITED_EXAMPLES.add(path)
    return f'{REPO}/blob/main/{path}'


def inline(s):
    s = s.replace('&#91;', '[')
    keep = []

    def stash(h):
        keep.append(h)
        return '\x00%d\x00' % (len(keep) - 1)

    def code_span(m):
        raw = m.group(1)
        esc_code = html.escape(raw, quote=False)
        if EXAMPLE_CODE_RE.fullmatch(raw):
            url = html.escape(example_url(raw))
            return stash(f'<a class="src-inline" href="{url}" target="_blank" rel="noopener"><code>{esc_code}</code></a>')
        return stash(f'<code>{esc_code}</code>')

    def link(m):
        label, url = m.groups()
        local = url.startswith(PAGES + '#')
        href = html.escape(url[len(PAGES):] if local else url)
        attrs = '' if local else ' target="_blank" rel="noopener"'
        text = html.escape(ESC_RE.sub(r'\1', label), quote=False)
        return stash(f'<a href="{href}"{attrs}>{text}</a>')

    s = re.sub(r'`([^`]+)`', code_span, s)
    s = LINK_RE.sub(link, s)
    s = ESC_RE.sub(r'\1', s)
    s = html.escape(s, quote=False)
    s = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', s)
    s = re.sub(r'\x00(\d+)\x00', lambda m: keep[int(m.group(1))], s)
    s = re.sub(r'\x00(\d+)\x00', lambda m: keep[int(m.group(1))], s)
    return s


def plain(s):
    return re.sub(r'<[^>]+>', '', inline(s))


# ---------- 块级解析 ----------
DEMO = re.compile(r'\[演示 · ([^\]]+)\]\(' + re.escape(PAGES) + r'#demo-([a-z0-9_-]+)\)')
FLOW = re.compile(r'> - \*\*(.+?)\*\* (.+)')


def parse_demo(lines, i, match):
    title, key = match.groups()
    b = {'t': 'mount', 'key': key, 'title': title, 'rows': []}
    j = i + 1
    while j < len(lines) and not lines[j].strip():
        j += 1
    if j < len(lines) and lines[j].startswith('!['):
        img = re.fullmatch(r'!\[.+\]\((img/[\w-]+\.png)\)', lines[j])
        if not img or not (ROOT / 'content' / img[1]).is_file():
            raise SystemExit(f'演示 {key} 的配图无效：{lines[j]}')
        j += 1
        while j < len(lines) and not lines[j].strip():
            j += 1
    while j < len(lines) and lines[j].startswith('> - '):
        row = FLOW.fullmatch(lines[j])
        if not row or ' → ' not in row[2]:
            raise SystemExit(f'演示 {key} 的流程格式有误：{lines[j]}')
        b['rows'].append((row[1], row[2].split(' → ')))
        j += 1
    return b, j


def parse(lines):
    blocks, i, n = [], 0, len(lines)
    while i < n:
        L = lines[i]
        if not L.strip():
            i += 1
            continue
        if L.startswith('[演示 · '):
            match = DEMO.fullmatch(L)
            if not match:
                raise SystemExit('演示链接格式有误：' + L)
            demo, i = parse_demo(lines, i, match)
            blocks.append(demo)
            continue
        if L.startswith('```'):
            lang = L[3:].strip()
            j = i + 1
            body = []
            while not lines[j].startswith('```'):
                body.append(lines[j])
                j += 1
            blocks.append({'t': 'code', 'lang': lang, 'text': '\n'.join(body)})
            i = j + 1
            continue
        m = re.match(r'^(#{2,4}) (.*)$', L)
        if m:
            blocks.append({'t': 'h', 'lv': len(m.group(1)), 'text': m.group(2)})
            i += 1
            continue
        if L.startswith('|') and i + 1 < n and re.match(r'^\|\s*-', lines[i + 1]):
            rows = []
            j = i
            while j < n and lines[j].startswith('|'):
                if not re.match(r'^\|\s*-', lines[j]):
                    rows.append([c.strip() for c in lines[j].strip().strip('|').split('|')])
                j += 1
            table = {'t': 'table', 'rows': rows}
            if (rows[0][0] == '步骤' and blocks and blocks[-1]['t'] == 'mount'
                    and not blocks[-1]['rows'] and 'table' not in blocks[-1]):
                blocks[-1]['table'] = table
            else:
                blocks.append(table)
            i = j
            continue
        if L.startswith('> '):
            blocks.append({'t': 'quote', 'text': L[2:]})
            i += 1
            continue
        if re.match(r'^(- |\d+\. )', L):
            items = []
            ordered = bool(re.match(r'^\d+\. ', L))
            check = L.startswith('- [ ] ')
            j = i
            while j < n and (re.match(r'^(- |\d+\. )', lines[j]) or re.match(r'^ {2,4}- ', lines[j])):
                cur = lines[j]
                if re.match(r'^ {2,4}- ', cur):
                    items[-1]['sub'].append(cur.strip()[2:])
                else:
                    txt = re.sub(r'^(- \[ \] |- |\d+\. )', '', cur)
                    items.append({'text': txt, 'sub': []})
                j += 1
            blocks.append({'t': 'list', 'ordered': ordered, 'check': check, 'items': items})
            i = j
            continue
        if L.startswith('!['):
            blocks.append({'t': 'embed', 'text': L})
            i += 1
            continue
        blocks.append({'t': 'p', 'text': L})
        i += 1
    return blocks


def block_chars(b):
    t = b['t']
    if t == 'p':
        if SRC_LINE_RE.fullmatch(b['text']):
            return 0
        return len(re.sub(r'[\s`*#\[\]()\-]', '', b['text']))
    if t == 'quote':
        return len(re.sub(r'[\s`*]', '', b['text']))
    if t == 'list':
        total = 0
        for it in b['items']:
            total += len(re.sub(r'[\s`*]', '', it['text']))
            for sub in it['sub']:
                total += len(re.sub(r'[\s`*]', '', sub))
        return total
    if t == 'table':
        return sum(len(re.sub(r'[\s`*]', '', c)) for r in b['rows'] for c in r)
    if t == 'code':
        return len(re.sub(r'\s+', '', b['text'])) // 2
    return 0


# ---------- 渲染 ----------
def render_list(b):
    tag = 'ol' if b['ordered'] else 'ul'
    out = ['<%s>' % tag]
    for it in b['items']:
        sub = ''
        if it['sub']:
            sub = '<ul>' + ''.join('<li>%s</li>' % inline(s) for s in it['sub']) + '</ul>'
        out.append('<li>%s%s</li>' % (inline(it['text']), sub))
    out.append('</%s>' % tag)
    return ''.join(out)


def is_num_col(rows, col_idx):
    vals = [r[col_idx].strip() for r in rows if col_idx < len(r) and r[col_idx].strip() not in ('', '-', '—')]
    return bool(vals) and all(NUMCELL.fullmatch(plain(v)) for v in vals)


def render_table(b, align_nums=True):
    head, *body = b['rows']
    num_cols = {idx for idx in range(len(head)) if align_nums and is_num_col(body, idx)}
    ths = []
    for idx, c in enumerate(head):
        cls = []
        if idx in num_cols:
            cls.append('num')
        if len(plain(c)) <= 4:
            cls.append('nw')
        cattr = ' class="%s"' % ' '.join(cls) if cls else ''
        ths.append('<th%s>%s</th>' % (cattr, inline(c)))
    rows = []
    for r in body:
        tds = []
        for idx, c in enumerate(r):
            cattr = ' class="num"' if idx in num_cols else ''
            tds.append('<td%s>%s</td>' % (cattr, inline(c)))
        rows.append('<tr>' + ''.join(tds) + '</tr>')
    return '<div class="tbl"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>' % (''.join(ths), ''.join(rows))


def render_code(b):
    lang = b['lang'] or 'text'
    return '<div class="cb"><pre data-lang="%s"><code>%s</code></pre></div>' % (lang, html.escape(b['text'], quote=False))


def render_para(text):
    m = SRC_LINE_RE.fullmatch(text)
    if m:
        paths = re.findall(r'`(examples/[\w.-]+\.java)`', m.group(1))
        links = ' · '.join(
            f'<a href="{html.escape(example_url(p))}" target="_blank" rel="noopener">{html.escape(p)}</a>'
            for p in paths
        )
        return f'<p class="src-ref">{icon("code")}{links}</p>'
    return '<p>%s</p>' % inline(text)


def render_block(b, align_nums=True):
    t = b['t']
    if t == 'p':
        return render_para(b['text'])
    if t == 'list':
        return render_list(b)
    if t == 'table':
        return render_table(b, align_nums=align_nums)
    if t == 'code':
        return render_code(b)
    if t == 'quote':
        return '<blockquote><p>%s</p></blockquote>' % inline(b['text'])
    if t == 'mount':
        return render_demo(b)
    if t == 'embed':
        raise SystemExit('未处理的嵌入图：' + b['text'])
    raise SystemExit('未知块：' + t)


# ---------- “深入一层”折叠块 ----------
DEEP_CLOSE = '</div></details>'


def deep_open_html(text):
    m = re.match(r'^深入一层(?:（可跳过）)?[：:]\s*(.+)$', text)
    if not m:
        raise SystemExit('四级标题只用于“深入一层（可跳过）：标题”：' + text)
    return ('<details class="deep"><summary><span class="badge" title="第一遍可以跳过">深入一层</span><span class="deep-t">%s</span>%s'
            '</summary><div class="deep-b">' % (inline(m.group(1)), CHEV))


# ---------- 正文演示 ----------
def render_demo(b):
    key, raw_title = b['key'], b['title']
    summary = ''
    if b['rows']:
        paths = []
        for label, steps in b['rows']:
            items = ''.join('<li>%s</li>' % inline(step) for step in steps)
            paths.append('<div class="path"><strong>%s</strong><ol>%s</ol></div>' % (inline(label), items))
        summary = ''.join(paths)
    elif 'table' in b:
        summary = render_table(b['table'])
    overview = '<div class="overview">%s</div>' % summary if summary else ''
    # 末尾至少粘连 2 个字与链接图标，避免窄屏单独掉 1 个孤字
    keep_n = 2 if len(raw_title) >= 3 else len(raw_title)
    tail = (f'{html.escape(raw_title[:-keep_n])}<span class="lab-tail">{html.escape(raw_title[-keep_n:])}{icon("link")}</span>'
            if raw_title else icon('link'))
    return (f'<figure class="lab lab-mount" id="demo-{key}" data-lab="{key}">'
            f'<figcaption class="lab-top"><a class="lab-title" href="#demo-{key}" data-tip="复制演示链接">'
            f'{tail}</a></figcaption>{overview}</figure>')


def check_demos(units):
    registry = read('demos.js').split('const DEMOS = {', 1)[1].split('\n};', 1)[0]
    entries = re.findall(r"^  (?:'([a-z0-9_-]+)'|([a-z0-9_-]+)): \{(.*)", registry, re.M)
    demos = [b for u in units for b in u['demos']]
    registered = Counter((a or b) for a, b, _ in entries)
    placed = Counter(b['key'] for b in demos)
    if not placed or registered != placed or any(n != 1 for n in placed.values()):
        raise SystemExit(f'演示注册与正文必须一一对应。注册 {registered}，正文 {placed}')
    for b in demos:
        if not (b['rows'] or 'table' in b):
            raise SystemExit('分步演示缺少纯文本回退总览：' + b['key'])
    return len(demos)


# ---------- 单元 ----------
ANSWERS = json.loads((ROOT / 'content' / 'answers.json').read_text(encoding='utf-8'))
CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一']
MISSING = []
USED_QUESTIONS = set()


def unit_no(cn):
    return '附' if cn == '附录' else str(CN.index(cn) + 1)


def parse_prereqs(cell):
    cell = cell.strip()
    if not cell or cell == '无':
        return []
    out = []
    for part in cell.split('、'):
        if part not in CN:
            raise SystemExit('无法解析依赖前置：' + cell)
        out.append(CN.index(part) + 1)
    return out


def extract_home_index(home_lines):
    """提前读取导读「单元顺序」表的问题与依赖前置，供单元页眉与导读共用。"""
    in_units = False
    for b in parse(home_lines[1:]):
        if b['t'] == 'h':
            in_units = b['text'] == '单元顺序'
        elif in_units and b['t'] == 'table':
            return [(row[1], parse_prereqs(row[2])) for row in b['rows'][1:]]
    raise SystemExit('导读中未找到「单元顺序」表格')


def split_no(text):
    m = re.match(r'^(\d+\.\d+) (.+)$', text)
    return (m.group(1), m.group(2)) if m else ('', text)


def h2(text):
    no, rest = split_no(text)
    return '<h2>%s%s</h2>' % ('<span class="no">%s</span>' % no if no else '', inline(rest))


def quiz_item(qid, text):
    if text in USED_QUESTIONS:
        raise SystemExit(f'自测题重复：{text}')
    USED_QUESTIONS.add(text)
    ans = ANSWERS.get(text)
    if ans is None:
        MISSING.append(text)
        ans = ''
    return ('<li class="qz" data-qid="%s"><details class="qz-d"><summary><span class="qz-no">%s</span><span>%s</span>%s</summary>'
            '<div class="qz-a"><div>%s</div><label class="qz-ok" title="记在这台设备的浏览器里"><input type="checkbox" class="qz-cb">'
            '<span class="ck"></span>我会了</label></div></details></li>' % (qid, icon('check'), inline(text), CHEV, ans))


def render_cheatsheet_table(b, units_by_num, sec_titles):
    head, *body = b['rows']
    present_units = set()
    seen_q = set()
    rows_html = []

    for idx, r in enumerate(body, 1):
        q_raw, a_raw, freq_raw, unit_raw = r[0], r[1], r[2], r[3]
        q_plain = plain(q_raw)
        seen_q.add(q_plain)
        targets = CHEATSHEET_MAP.get(q_plain)
        if not targets:
            raise SystemExit('速查表题目缺少精确小节映射：' + q_plain)
        unit_nums = [CN.index(p) + 1 for p in unit_raw.split('、') if p in CN]
        present_units.update(unit_nums)
        links = []
        for tid in targets:
            if tid not in sec_titles:
                raise SystemExit(f'速查表映射目标不存在：{q_plain} -> {tid}')
            m = re.fullmatch(r'u(\d+)-(\d+)', tid)
            lbl = f'{m.group(1)}.{m.group(2)}' if m else tid[1:]
            tip = html.escape(sec_titles[tid])
            links.append(f'<a href="#{tid}" data-cs-row="cs-{idx}" title="{tip}">{lbl}</a>')
        u_attr = ','.join(str(n) for n in unit_nums)
        freq = html.escape(freq_raw)
        rows_html.append(
            f'<tr id="cs-{idx}" data-units="{u_attr}">'
            f'<td class="cs-q-cell">{inline(q_raw)}</td>'
            f'<td class="cs-a-cell">{inline(a_raw)}</td>'
            f'<td class="num cs-freq" data-n="{freq}">{freq}</td>'
            f'<td class="cs-loc">{"、".join(links)}</td>'
            f'</tr>'
        )

    stale_map = sorted(set(CHEATSHEET_MAP.keys()) - seen_q)
    if stale_map:
        raise SystemExit('CHEATSHEET_MAP 存在速查表已删除的条目：' + '、'.join(stale_map))

    unit_btns = ['<button type="button" class="on" data-u="" aria-pressed="true">全部</button>']
    for n in sorted(present_units):
        u = units_by_num[n]
        unit_btns.append(f'<button type="button" data-u="{n}" aria-pressed="false" title="{html.escape(u["label"])}">{n}</button>')

    bar = (
        '<div class="cs-bar">'
        f'<div class="cs-units" role="group" aria-label="按单元筛选">{"".join(unit_btns)}</div>'
        '<div class="cs-search">'
        f'{icon("search")}<input class="cs-input" type="search" placeholder="筛题" aria-label="筛选速查题" autocomplete="off">'
        f'<button type="button" class="cs-clear" aria-label="清空" title="清空" hidden>{icon("x")}</button>'
        '</div>'
        f'<span class="cs-cnt" aria-live="polite">{len(body)}</span>'
        '</div>'
    )
    table = (
        '<div class="tbl cs-tbl"><table><thead><tr>'
        '<th>问题</th><th>回答要点</th><th class="num nw">篇数</th><th class="num nw">出处</th>'
        '</tr></thead><tbody>' + ''.join(rows_html) + '</tbody></table></div>'
        '<p class="cs-empty" hidden>无匹配题目</p>'
    )
    return bar + table, len(body)


def render_unit(lines, num, prereqs=None):
    head = lines[0][3:]
    m = re.match(r'^(?:单元(\S+)|(附录)) (.+?)(?:：(.+))?$', head)
    cn = m.group(1) or m.group(2)
    assert cn == '附录' or CN.index(cn) + 1 == num, head
    title, sub = m.group(3), m.group(4)
    blocks = parse(lines[1:])
    uid = 'u%d' % num

    out = []
    toc, demos = [], []
    sec_costs = {}
    intro_cost = [0, 0]
    i = 0
    sec = None
    deep_open = qa_open = False
    mode = None
    quiz_ids = set()
    cs_placeholder = None

    def close_qa():
        nonlocal qa_open
        if qa_open:
            out.append('</div>')
            qa_open = False

    while i < len(blocks):
        b = blocks[i]
        if b['t'] == 'h' and b['lv'] == 4:
            if deep_open:
                out.append(DEEP_CLOSE)
            out.append(deep_open_html(b['text']))
            deep_open = True
            i += 1
            continue
        if b['t'] == 'h' and b['lv'] == 3:
            if deep_open:
                out.append(DEEP_CLOSE)
                deep_open = False
            close_qa()
            if sec:
                out.append('</section>')
            text = b['text']
            mm = re.match(r'^(\d+)\.(\d+) ', text)
            if mm:
                sid, mode = '%s-%s' % (uid, mm.group(2)), None
                sec_costs[sid] = [0, 0]
                if intro_cost[0] or intro_cost[1]:
                    sec_costs[sid][0] += intro_cost[0]
                    sec_costs[sid][1] += intro_cost[1]
                    intro_cost = [0, 0]
            elif text == '面试这样说':
                sid, mode = uid + '-interview', 'interview'
            elif text == '自测':
                sid, mode = uid + '-quiz', 'quiz'
            elif cn == '附录':
                sid, mode = '%s-s%d' % (uid, len(toc) + 1), None
            else:
                raise SystemExit('未知小节：' + text)
            heading_html = h2(text)
            if mode == 'interview':
                heading_html = '<div class="sec-hd">%s<button type="button" class="sec-toggle" data-toggle-sec="%s">展开全部</button></div>' % (heading_html, sid)
            out.append('<section id="%s"%s>%s' % (sid, ' class="%s"' % mode if mode else '', heading_html))
            sec = (sid, plain(text), mode)
            toc.append((sid, plain(text), mode))
            i += 1
            continue
        if b['t'] == 'mount':
            if not sec or deep_open or mode:
                raise SystemExit('演示应放在正文小节内：' + b['key'])
            demos.append(b)
            if sec[0] in sec_costs:
                sec_costs[sec[0]][1] += 1
        elif not deep_open and mode is None:
            chars = block_chars(b)
            if sec and sec[0] in sec_costs:
                sec_costs[sec[0]][0] += chars
            elif not sec and cn != '附录':
                intro_cost[0] += chars

        if cn == '附录' and b['t'] == 'table' and b['rows'][0][-1] == '单元':
            cs_placeholder = b
            out.append('<!--CHEATSHEET-->')
            i += 1
            continue
        if not sec:
            if i == 0 and cn != '附录':
                assert b['t'] == 'p', (head, b)
                out.append('<p class="core">%s</p>' % inline(b['text']))
            else:
                out.append(render_block(b))
            i += 1
            continue
        if mode == 'interview' and b['t'] == 'p' and b['text'].startswith('**问：'):
            q = b['text'].strip('*')[2:]
            a = blocks[i + 1]
            assert a['t'] == 'quote'
            if not qa_open:
                out.append('<div class="qa-list">')
                qa_open = True
            out.append('<details class="qa"><summary><span>%s</span>%s</summary><div class="ans">%s</div></details>' % (
                html.escape(q), CHEV, inline(a['text'])))
            i += 2
            continue
        if mode == 'interview' and b['t'] == 'quote':
            raise SystemExit(f'{uid} 有未归入问题的口述答案，请为每道题保留一份答案：{b["text"][:30]}')
        close_qa()
        if mode == 'quiz' and b['t'] == 'list' and b['check']:
            items = []
            for it in b['items']:
                # 题号沿用旧版进度键，调整教学顺序时随题目移动。
                match = re.fullmatch(r'(.+?)\s+<!-- (q[1-9]\d*) -->', it['text'])
                if not match:
                    raise SystemExit(f'{uid} 自测题末尾缺少进度编号：{it["text"]}')
                question, key = match.groups()
                qid = f'{uid}-{key}'
                if qid in quiz_ids:
                    raise SystemExit(f'自测题进度编号重复：{qid}')
                quiz_ids.add(qid)
                items.append(quiz_item(qid, question))
            out.append(
                '<div class="qz-meter">'
                '<div class="qz-track"><i></i></div>'
                f'<span class="qz-cnt">0 / {len(items)}</span>'
                f'<button type="button" class="sec-toggle" data-toggle-sec="{sid}">展开全部</button>'
                '</div>'
                '<ol class="quizlist">%s</ol>' % ''.join(items)
            )
            i += 1
            continue
        out.append(render_block(b))
        i += 1
    if deep_open:
        out.append(DEEP_CLOSE)
    close_qa()
    if sec:
        out.append('</section>')

    sec_mins = {}
    for sid, (ch, dm) in sec_costs.items():
        sec_mins[sid] = max(1, round(ch / CPM + dm * DEMO_SECONDS / 60))
    total_mins = sum(sec_mins.values())

    return {
        'id': uid, 'num': num, 'cn': cn, 'no': unit_no(cn), 'title': title, 'sub': sub,
        'body_parts': '\n'.join(out), 'toc': toc, 'sec_mins': sec_mins, 'mins': total_mins,
        'demos': demos, 'quiz_n': len(quiz_ids), 'prereqs': prereqs or [], 'cs_table': cs_placeholder,
        'label': ('附录' if cn == '附录' else '单元' + cn) + ' ' + title,
    }


def build_unit_header(u, units_by_num, cs_count=0):
    meta = []
    if u['cn'] == '附录':
        if cs_count:
            meta.append(f'<span>{cs_count} 道速查题</span>')
        meta.append('<span>覆盖单元 1–10</span>')
    else:
        meta.append(f'<span>约 {u["mins"]} 分钟</span>')
        if u['demos']:
            meta.append(f'<span>{len(u["demos"])} 个演示</span>')
        if u['quiz_n']:
            meta.append(f'<span>{u["quiz_n"]} 道自测</span>')
        if u['prereqs']:
            plinks = '、'.join(
                f'<a href="#u{n}" title="{html.escape(units_by_num[n]["label"])}">{n}</a>'
                for n in u['prereqs']
            )
            meta.append(f'<span>前置 {plinks}</span>')
    meta_html = f'<div class="unit-meta">{"".join(meta)}</div>' if meta else ''
    return '<header class="u-head"><div class="u-no%s">%s</div><h1>%s</h1>%s%s</header>\n' % (
        ' cjk' if u['cn'] == '附录' else '', u['no'], html.escape(u['title']),
        '<p class="u-sub">%s</p>' % html.escape(u['sub']) if u['sub'] else '', meta_html,
    )


def render_home(lines, units, home_index):
    first = re.sub(r'^## (导读：)?', '', lines[0])
    out = [f'<section id="home-1"><h2>{inline(first)}</h2>']
    current = 'home-1'
    for b in parse(lines[1:]):
        if b['t'] == 'h':
            is_index = b['text'] == '单元顺序'
            current = 'units' if is_index else 'home-2'
            label = '按问题选读' if is_index else b['text']
            out.append(f'</section><section id="{current}">{h2(label)}')
        elif current == 'units' and b['t'] == 'table':
            out.append('<ol class="units">')
            for u, (question, _prereqs) in zip(units, home_index):
                uid, title = u['id'], html.escape(u['title'])
                out.append(
                    f'<li data-u="{uid}"><a href="#{uid}">'
                    f'<span class="n">{u["no"]}</span>'
                    f'<span class="t"><b>{title}</b><span>{inline(question)}</span></span>'
                    f'<span class="u-meta-r">'
                    f'<span class="ur" data-u="{uid}" data-mins="{u["mins"]}">{u["mins"]} 分钟</span>'
                    f'<span class="um" data-u="{uid}"></span>'
                    f'</span></a></li>'
                )
            out.append('</ol>')
        else:
            out.append(render_block(b, align_nums=(current != 'home-1')))
    out.append('</section>')
    return '\n'.join(out)


# ---------- 正文里的“N.M 节”“见 N.M”“单元X”变成站内链接 ----------
SEC_REF = re.compile(r'(?<![\d.])((?:见|看) )?(\d{1,2})\.(\d{1,2})( 节)?(?![\d.])')
UNIT_REF = re.compile(r'单元(十一|十|[一二三四五六七八九])((?:[、到](?:十一|十|[一二三四五六七八九]))*)')
SKIP_RE = re.compile(r'(<pre\b.*?</pre>|<code>.*?</code>|<a\b.*?</a>|<h[12]\b.*?</h[12]>|<header\b.*?</header>|<[^>]+>)', re.S)


def link_refs(body, ids, valid_units):
    def one_sec(m):
        if not (m.group(1) or m.group(4)):
            return m.group(0)
        sid = 'u%s-%s' % (m.group(2), m.group(3))
        if sid not in ids:
            return m.group(0)
        pre = m.group(1) or ''
        return '%s<a href="#%s">%s.%s%s</a>' % (pre, sid, m.group(2), m.group(3), m.group(4) or '')

    def one_unit(m):
        first, rest = m.group(1), m.group(2)
        if first not in CN:
            return m.group(0)
        n1 = CN.index(first) + 1
        if n1 not in valid_units:
            return m.group(0)
        out = f'<a href="#u{n1}">单元{first}</a>'
        for sep, tok in re.findall(r'([、到])(十一|十|[一二三四五六七八九])', rest):
            if tok in CN and (CN.index(tok) + 1) in valid_units:
                out += f'{sep}<a href="#u{CN.index(tok) + 1}">{tok}</a>'
            else:
                out += sep + tok
        return out

    parts = []
    for part in SKIP_RE.split(body):
        if SKIP_RE.fullmatch(part):
            parts.append(part)
        else:
            part = SEC_REF.sub(one_sec, part)
            part = UNIT_REF.sub(one_unit, part)
            parts.append(part)
    return ''.join(parts)


# ---------- 公共部件 ----------
MARK = ('<span class="mark"><svg viewBox="0 0 32 32" aria-hidden="true">'
        '<path d="M6.5 16H11c3 0 3-5.5 6.5-5.5h7M11 16c3 0 3 5.5 6.5 5.5h7"/>'
        '<path d="m21.5 7.5 3 3-3 3M21.5 18.5l3 3-3 3"/></svg></span>')
FAVICON = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' "
           "fill='%23c6613f'/%3E%3Cpath d='M6.5 16H11c3 0 3-5.5 6.5-5.5h7M11 16c3 0 3 5.5 6.5 5.5h7"
           "M21.5 7.5l3 3-3 3M21.5 18.5l3 3-3 3' fill='none' stroke='%23faf9f5' "
           "stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
SEARCH = (
    '    <div class="search">%s<input id="q" type="search" placeholder="搜索" aria-label="搜索" data-tip="搜索" data-kbd="/" autocomplete="off" spellcheck="false">'
    '<button type="button" class="clear" aria-label="清空" data-tip="清空" hidden>%s</button></div>'
) % (icon('search'), icon('x'))


def render_nav(units):
    by_num = {u['num']: u for u in units if u['cn'] != '附录'}
    covered = [n for _, nums in UNIT_GROUPS for n in nums]
    if covered != sorted(by_num.keys()):
        raise SystemExit(f'UNIT_GROUPS 与单元编号不一致：{covered} vs {sorted(by_num.keys())}')

    groups_html = []
    for gname, nums in UNIT_GROUPS:
        rows = []
        for n in nums:
            u = by_num[n]
            uid = u['id']
            li = []
            for sid, text, mode in u['toc']:
                no, rest = split_no(text)
                if mode is None and sid in u['sec_mins']:
                    mins = u['sec_mins'][sid]
                    key = no or sid
                    li.append(
                        f'<li><a href="#{sid}" data-min="{mins}" data-key="{html.escape(key)}">'
                        f'<span class="n">{html.escape(no)}</span><span>{html.escape(rest)}</span></a>'
                        f'<button type="button" class="t" data-key="{html.escape(key)}" aria-label="标为已读" title="标为已读"></button></li>'
                    )
                else:
                    li.append(
                        f'<li class="sec-extra"><a href="#{sid}"><span class="n"></span><span>{html.escape(rest)}</span></a></li>'
                    )
            secs_html = (
                f'<div class="secs-wrap" data-view="{uid}"><div class="secs-in">'
                f'<ol class="secs" data-view="{uid}">{"".join(li)}</ol></div></div>'
            )
            rows.append(
                f'<div class="u-item" data-view="{uid}">'
                f'<div class="u-row">'
                f'<a class="u" href="#{uid}" data-view="{uid}" title="{html.escape(u["label"])}">'
                f'<span class="n">{u["no"]}</span><span class="u-name">{html.escape(u["title"])}</span></a>'
                f'<button type="button" class="u-peek" aria-label="展开小节" aria-expanded="false" title="预览小节">{icon("chevron")}</button>'
                f'<button type="button" class="t" data-u="{uid}" aria-label="整单元标为已读" title="整单元标为已读"></button>'
                f'</div>{secs_html}</div>'
            )
        groups_html.append(f'<div class="toc-grp"><div class="toc-gh">{html.escape(gname)}</div>{"".join(rows)}</div>')
    return '\n'.join(groups_html)


def pager(prev, nxt):
    def a(x, cls):
        if not x:
            return ''
        href, no, name = x
        n = '<span class="n">%s</span>' % no if no else ''
        if cls == 'prev':
            return '<a class="prev" href="%s">%s%s<span>%s</span></a>' % (href, icon('prev'), n, html.escape(name))
        return '<a class="next" href="%s">%s<span>%s</span>%s</a>' % (href, n, html.escape(name), icon('next'))
    return '<nav class="pager" aria-label="翻页">%s%s</nav>' % (a(prev, 'prev'), a(nxt, 'next'))


def page(**kw):
    out = read('page.html')
    for k, v in kw.items():
        out = out.replace('{{%s}}' % k, v)
    assert '{{' not in out, re.findall(r'\{\{\w+\}\}', out)
    return out


def read_vendor(name):
    txt = (SITE / 'vendor' / name).read_text(encoding='utf-8')
    return re.sub(r'^\s*//# sourceMappingURL=.*$', '', txt, flags=re.M).strip()


def script(vendors, app_files):
    v_blocks = ['window.Prism = { manual: true };'] + [read_vendor(v) for v in vendors]
    return '\n'.join(v_blocks) + '\n(() => {\n' + '\n'.join(read(n) for n in app_files) + '\n})();'


def check_html_anchors(doc):
    markup = re.sub(r'<script\b[^>]*>.*?</script>|<style\b[^>]*>.*?</style>', '', doc, flags=re.S)
    ids = set(re.findall(r'\bid="([^"]+)"', markup))
    hrefs = set(re.findall(r'\bhref="#([^"]+)"', markup))
    broken = sorted(h for h in hrefs if h not in ids)
    if broken:
        raise SystemExit('存在失效的站内锚点链接：' + '、'.join(broken))


VENDOR_JS = [
    'prism-core.min.js',
    'prism-clike.min.js',
    'prism-java.min.js',
    'prism-sql.min.js',
    'morphdom-umd.min.js',
    'fuse.min.js',
    'floating-ui.core.umd.min.js',
    'floating-ui.dom.umd.min.js',
    'notyf.min.js',
    'tinykeys.umd.js',
]
CSS = read_vendor('notyf.min.css') + '\n' + read('style.css') + read('demo.css')
ICONS = read('icons.svg')

# ---------- 手册 ----------
home_lines = section('## 导读', '## 单元一')
home_index = extract_home_index(home_lines)
starts = [i for i, l in enumerate(LINES) if re.match(r'^## (单元\S+|附录) ', l)]
if len(home_index) != len(starts) - 1:
    raise SystemExit('导读中的单元数与正文不一致')

units = []
for k, s in enumerate(starts):
    e = starts[k + 1] if k + 1 < len(starts) else len(LINES)
    prereqs = home_index[k][1] if k < len(home_index) else []
    units.append(render_unit(LINES[s:e], k + 1, prereqs=prereqs))

units_by_num = {u['num']: u for u in units if u['cn'] != '附录'}
valid_unit_nums = set(units_by_num.keys())
sec_ids = {sid for u in units for sid, _, _ in u['toc']}
sec_titles = {u['id']: u['label'] for u in units}
for u in units:
    for sid, stitle, _ in u['toc']:
        sec_titles[sid] = f'{u["label"]} · {stitle}'

for u in units:
    cs_count = 0
    body = u['body_parts']
    if u['cs_table'] is not None:
        cs_html, cs_count = render_cheatsheet_table(u['cs_table'], units_by_num, sec_titles)
        body = body.replace('<!--CHEATSHEET-->', cs_html, 1)
    body = build_unit_header(u, units_by_num, cs_count=cs_count) + body
    u['body'] = link_refs(body, sec_ids, valid_unit_nums)

# 校验答案完整性、空答案与遗留孤立答案
if MISSING:
    raise SystemExit('缺少自测答案（content/answers.json）：\n' + '\n'.join(MISSING))
empty_ans = [k for k, v in ANSWERS.items() if not str(v).strip()]
if empty_ans:
    raise SystemExit('存在空自测答案（content/answers.json）：\n' + '\n'.join(empty_ans))
orphan_ans = sorted(set(ANSWERS.keys()) - USED_QUESTIONS)
if orphan_ans:
    raise SystemExit('answers.json 存在正文未使用的遗留答案：\n' + '\n'.join(orphan_ans))

demo_count = check_demos(units)
home = link_refs(render_home(home_lines, units, home_index), sec_ids, valid_unit_nums)
title = LINES[0][2:]
views = [
    f'<article class="view home" id="home" data-label="导读"><header class="home-head"><h1>{html.escape(title)}</h1>'
    f'<p class="home-links"><a class="home-start" href="#u1">从头读</a> · <a href="#units">按问题选读</a> · '
    f'<a href="#{units[-1]["id"]}">面试速查</a></p></header>{home}'
    + pager(None, ('#u1', '1', units[0]['title'])) + '</article>'
]
for k, u in enumerate(units):
    prev = ('#home', '', '导读') if k == 0 else ('#' + units[k - 1]['id'], units[k - 1]['no'], units[k - 1]['title'])
    nxt = ('#' + units[k + 1]['id'], units[k + 1]['no'], units[k + 1]['title']) if k + 1 < len(units) else None
    views.append('<article class="view unit" id="%s" data-label="%s">%s%s</article>' % (
        u['id'], html.escape(u['label']), u['body'], pager(prev, nxt)))

doc = page(
    title=title, description='从 Java 并发高频面试题出发，用代码、实验和分步图解讲清原理与常见追问。',
    favicon=FAVICON, css=CSS, icons=ICONS, mark=MARK, search=SEARCH, repo=REPO,
    nav=render_nav(units), main='\n'.join(views),
    js=script(VENDOR_JS, ['engine.js', 'demos.js', 'ui.js', 'shell.js', 'app.js']),
)
check_html_anchors(doc)

out = ROOT / 'docs' / 'index.html'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(doc, encoding='utf-8')

# 旧收藏夹仍可直达对应位置。这里不加载脚本包，不生成第二套内容。
redirect = out.parent / 'lab' / 'index.html'
redirect.parent.mkdir(exist_ok=True)
redirect.write_text("""<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>{title}</title>
<script>
const key = location.hash.slice(1);
const demo = key === 'monitor' ? 'lifecycle' : key;
location.replace('../index.html' + (demo && demo !== 'home' ? '#demo-' + demo : ''));
</script>
<a href="../index.html">阅读 {title}</a>
</html>
""".format(title=html.escape(title)), encoding='utf-8')

total_mins = sum(u['mins'] for u in units if u['cn'] != '附录')
print(f'写出 docs/index.html（{demo_count} 个正文演示，{len(sec_ids)} 个小节，估读约 {total_mins} 分钟，{len(CITED_EXAMPLES)} 个示例链接）')
