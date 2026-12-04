"""把 content/ 下的手册（导读 + 全部单元 + 附录）转成交互网页，并生成可视化实验室。

用法（在仓库根目录）：
    python3 site/build.py
生成：
    docs/index.html      交互学习手册：正文 + 嵌入的演示 + 面试题 + 自测
    docs/lab/index.html  可视化实验室：同一套演示，一个演示一页

页面源码都在 site/：
    page.html            两个页面共用的骨架，{{名字}} 是插入点
    style.css demo.css   页面和演示的样式
    engine.js            演示引擎（两个页面共用）
    demos.js             全部演示和注册表 DEMOS
    shell.js             两个页面共用的深浅色、抽屉、视图切换
    app.js lab.js        手册和实验室各自的脚本
    icons.svg            图标
"""
import html
import json
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from handbook import load  # noqa: E402

DOC = load()
REPO = 'https://github.com/erha1499/learn-juc'


def read(name):
    return (SITE / name).read_text(encoding='utf-8')


# ---------- 网页版的少量文字调整（只改“指向图”的说法） ----------
REPL = [
    ('（下方还会画一张状态转换图）', '（下面有一个可以点着走的状态机）'),
    ('线程在三个区域间怎么流转，见下图。', '线程在三个区域间怎么流转，可以在下面的演示里一步步看。'),
    ('一般不降级（下方会画一张升级图）', '一般不降级（下面可以一步步走一遍）'),
    ('网页版在关键位置嵌了可以一步一步执行的演示', '正文关键处嵌了可以一步一步执行的演示'),
    ('想一步一步看这个过程，可以打开可视化实验室的 [AQS 排队](https://erha1499.github.io/learn-juc/lab/index.html#aqs) 演示，它还能切换公平锁和非公平锁做对比。',
     '下面的演示把这个过程放慢了，还能切换公平锁和非公平锁做对比。'),
    ('`execute(task)` 的判断顺序（下方会画流程图）：', '`execute(task)` 的判断顺序（下面的模拟器可以亲手提交任务试试）：'),
]
for a, b in REPL:
    assert a in DOC, a
    DOC = DOC.replace(a, b, 1)

LINES = DOC.split('\n')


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


def inline(s):
    s = s.replace('&#91;', '[')
    keep = []

    def stash(h):
        keep.append(h)
        return '\x00%d\x00' % (len(keep) - 1)

    s = re.sub(r'`([^`]+)`', lambda m: stash('<code>' + html.escape(m.group(1), quote=False) + '</code>'), s)
    s = LINK_RE.sub(lambda m: stash('<a href="%s" target="_blank" rel="noopener">%s</a>' % (
        html.escape(m.group(2)), html.escape(ESC_RE.sub(r'\1', m.group(1)), quote=False))), s)
    s = ESC_RE.sub(r'\1', s)
    s = html.escape(s, quote=False)
    s = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', s)
    s = re.sub(r'\x00(\d+)\x00', lambda m: keep[int(m.group(1))], s)
    s = re.sub(r'\x00(\d+)\x00', lambda m: keep[int(m.group(1))], s)
    return s


def plain(s):
    return re.sub(r'<[^>]+>', '', inline(s))


# ---------- 块级解析 ----------
def parse(lines):
    blocks, i, n = [], 0, len(lines)
    while i < n:
        L = lines[i]
        if not L.strip():
            i += 1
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
            blocks.append({'t': 'table', 'rows': rows, 'raw': L})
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


def render_table(b):
    head, *body = b['rows']
    h = ''.join('<th>%s</th>' % inline(c) for c in head)
    cell = lambda c: unit_link(c[1:]) if c.startswith('\x01') else inline(c)
    rows = ''.join('<tr>' + ''.join('<td>%s</td>' % cell(c) for c in r) + '</tr>' for r in body)
    return '<div class="tbl"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>' % (h, rows)


def render_code(b):
    lang = b['lang'] or 'text'
    return '<div class="cb"><pre data-lang="%s"><code>%s</code></pre></div>' % (lang, html.escape(b['text'], quote=False))


def render_block(b):
    t = b['t']
    if t == 'p':
        return '<p>%s</p>' % inline(b['text'])
    if t == 'list':
        return render_list(b)
    if t == 'table':
        return render_table(b)
    if t == 'code':
        return render_code(b)
    if t == 'quote':
        return '<blockquote><p>%s</p></blockquote>' % inline(b['text'])
    if t == 'mount':
        return '<div class="lab-mount" data-lab="%s"></div>' % b['lab']
    if t == 'embed':
        raise SystemExit('未处理的嵌入图：' + b['text'])
    raise SystemExit('未知块：' + t)


# ---------- “深入一层”折叠块 ----------
# Markdown 里写成 `#### 深入一层（可跳过）：标题`，网页里渲染成默认收起的 <details>，范围到下一个标题为止。
DEEP_CLOSE = '</div></details>'


def deep_open_html(text):
    m = re.match(r'^深入一层(?:（可跳过）)?[：:]\s*(.+)$', text)
    if not m:
        raise SystemExit('四级标题只用于“深入一层（可跳过）：标题”：' + text)
    return ('<details class="deep"><summary><span class="badge" title="第一遍可以跳过">深入一层</span><span class="deep-t">%s</span>%s'
            '</summary><div class="deep-b">' % (inline(m.group(1)), CHEV))


# ---------- 插入演示 ----------
RULES = [  # (动作, 匹配方式, 匹配文本, 演示名)
    ('replace_embed', 'embed', 'Monitor 的三个区域', 'monitordemo'),
    ('replace_embed', 'embed', 'Java 线程 6 种状态及转换', 'statemachine'),
    ('after', 'p', '“必须用 while”', 'notifydemo'),
    ('after', 'code', 'Thread t = new Thread(() -> {', 'interruptdemo'),
    ('after', 'p', '`count++` 为什么不是原子的', 'race'),
    ('after', 'p', '**场景题：两个线程各对', 'min2'),
    ('after', 'p', 'CPU 算得比内存快得多', 'visibility'),
    ('after', 'code', '① hb ②（程序顺序）', 'hb'),
    ('after', 'p', 'synchronized 只保证锁内', 'dcl'),
    ('after', 'p', '同步代码块通常有**两个** monitorexit', 'bytecode'),
    ('after', 'table', '| 锁状态 | 其余位存什么', 'markword'),
    ('after', 'p', '一句话串起来', 'lifecycle'),
    ('replace_embed', 'embed', 'synchronized 锁升级', 'upgrade'),
    ('after', 'code', 'public final int getAndAddInt(Object o', 'cas'),
    ('after', 'code', 'AtomicStampedReference<Integer> ref', 'aba'),
    ('after', 'p', '下面的演示把这个过程放慢了', 'aqs'),
    ('after', 'p', '这和 monitor 里线程从 WaitSet 回到 EntryList', 'cond'),
    ('after', 'p', '像推倒一排多米诺骨牌', 'latch'),
    ('replace_embed', 'embed', 'ThreadPoolExecutor.execute 的判断流程', 'pool'),
    ('after', 'code', 'CompletableFuture<Page> pageF = userF', 'cf'),
    ('after', 'list', '外部对 ThreadLocal 的强引用没了', 'tlref'),
    ('after', 'code', 'Account first  = from.id < to.id', 'deadlock'),
    ('after', 'code', 'conds[state].signal();', 'abc'),
]
DROP_AFTER_EMBED = {'monitordemo': '左边是对象本身', 'statemachine': '上排是主线', 'upgrade': '每一级的左侧是对象头', 'pool': '从上往下读'}


def apply_rules(blocks):
    used = set()
    for act, kind, text, lab in RULES:
        for idx, b in enumerate(blocks):
            hit = False
            if kind == 'p' and b['t'] == 'p' and b['text'].startswith(text):
                hit = True
            elif kind == 'code' and b['t'] == 'code' and text in b['text']:
                hit = True
            elif kind == 'table' and b['t'] == 'table' and b['raw'].startswith(text):
                hit = True
            elif kind == 'embed' and b['t'] == 'embed' and text in b['text']:
                hit = True
            elif kind == 'list' and b['t'] == 'list' and b['items'][0]['text'].startswith(text):
                hit = True
            if not hit:
                continue
            if act == 'after':
                blocks.insert(idx + 1, {'t': 'mount', 'lab': lab})
            else:
                blocks[idx] = {'t': 'mount', 'lab': lab}
                nxt = blocks[idx + 1]
                assert nxt['t'] == 'p' and nxt['text'].startswith(DROP_AFTER_EMBED[lab]), (lab, nxt)
                del blocks[idx + 1]
            used.add(lab)
            break
    return used


# ---------- 单元 ----------
ANSWERS = json.loads((ROOT / 'content' / 'answers.json').read_text(encoding='utf-8'))

MOTTO = {
    '一': 'Java 线程就是内核线程，创建、切换、阻塞都有成本。',
    '二': '写进了自己的缓存，不等于别人看得见。',
    '三': '锁记在对象头里，能不进内核就不进内核。',
    '四': '先比较再交换，失败了就重来。',
    '五': 'AQS 只管排队，抢锁的规则交给子类。',
    '六': '换一种 state 的算法，就是一个新的同步器。',
    '七': '先核心，再排队，排满了加线程，线程满了就拒绝。',
    '八': '别干等结果，先登记结果出来后要做什么。',
    '九': '数据挂在线程身上，ThreadLocal 只是钥匙。',
    '十': '锁越细并发越高，加锁顺序一乱就会死锁。',
    '十一': '没轮到就等，干完改状态并叫醒别人。',
    '附录': '先用一句话答出框架，追问时再回到单元里展开。',
}
CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一']
MISSING = []


def unit_no(cn):
    """单元在页面上用阿拉伯数字编号，和小节号 3.4 一致；附录写“附”。"""
    return '附' if cn == '附录' else str(CN.index(cn) + 1)


def unit_link(cell):
    """附录速查表的“单元”一列：一、二……链接到对应单元。"""
    if cell in CN:
        return '<a href="#u%d">%s</a>' % (CN.index(cell) + 1, cell)
    return inline(cell)


def link_unit_column(b):
    if b['t'] == 'table' and b['rows'][0][-1] == '单元':
        for r in b['rows'][1:]:
            r[-1] = '\x01' + r[-1]
    return b


def split_no(text):
    """“1.1 进程与线程” → ('1.1', '进程与线程')"""
    m = re.match(r'^(\d+\.\d+) (.+)$', text)
    return (m.group(1), m.group(2)) if m else ('', text)


def h2(text):
    no, rest = split_no(text)
    return '<h2>%s%s</h2>' % ('<span class="no">%s</span>' % no if no else '', inline(rest))


def quiz_item(qid, text):
    ans = ANSWERS.get(text)
    if ans is None:
        MISSING.append(text)
        ans = ''
    return ('<li class="qz" data-qid="%s"><details class="qz-d"><summary><span class="qz-no">%s</span><span>%s</span>%s</summary>'
            '<div class="qz-a"><div>%s</div><label class="qz-ok" title="记在这台设备的浏览器里"><input type="checkbox" class="qz-cb">'
            '<span class="ck"></span>我会了</label></div></details></li>' % (qid, icon('check'), inline(text), CHEV, ans))


def render_unit(lines, num):
    head = lines[0][3:]
    m = re.match(r'^(?:单元(\S+)|(附录)) (.+?)(?:：(.+))?$', head)
    cn = m.group(1) or m.group(2)
    assert cn == '附录' or CN.index(cn) + 1 == num, head
    title, sub = m.group(3), m.group(4)
    blocks = parse(lines[1:])
    if cn == '附录':
        blocks = [link_unit_column(b) for b in blocks]
    used = apply_rules(blocks)
    uid = 'u%d' % num
    out = ['<header class="u-head"><div class="u-no%s">%s</div><h1>%s</h1>%s</header>' % (
        ' cjk' if cn == '附录' else '', unit_no(cn), html.escape(title),
        '<p class="u-sub">%s</p>' % html.escape(sub) if sub else '')]
    toc, demos = [], []
    i = 0
    sec = None            # 当前小节 (id, 标题)
    deep_open = qa_open = False
    mode = None
    quiz_n = 0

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
            elif text == '面试这样说':
                sid, mode = uid + '-interview', 'interview'
            elif text == '自测':
                sid, mode = uid + '-quiz', 'quiz'
            elif cn == '附录':
                sid, mode = '%s-s%d' % (uid, len(toc) + 1), None
            else:
                raise SystemExit('未知小节：' + text)
            out.append('<section id="%s"%s>%s' % (sid, ' class="%s"' % mode if mode else '', h2(text)))
            if mode == 'interview':
                out.append('<p class="hint">先合上答案，自己用 30 秒说一遍，再展开对照。</p>')
            sec = (sid, plain(text))
            toc.append(sec)
            i += 1
            continue
        if b['t'] == 'mount':
            demos.append((b['lab'], sec))
        if not sec:
            if b['t'] == 'p' and b['text'].startswith('本单元的核心'):
                out.append('<p class="core">%s</p>' % inline(b['text']))
            elif b['t'] == 'p' and b['text'] == '**学完这个单元，你能：**':
                goals = blocks[i + 1]
                assert goals['t'] == 'list'
                out.append('<div class="goals"><h4>学完这个单元，你能</h4><ul>%s</ul></div>' % ''.join(
                    '<li>%s</li>' % inline(it['text']) for it in goals['items']))
                i += 2
                continue
            else:
                out.append(render_block(b))
            i += 1
            continue
        if mode == 'interview' and b['t'] == 'p' and b['text'].startswith('**问：'):
            q = b['text'].strip('*')[2:]      # 去掉“问：”，折叠行本身就是问题
            a = blocks[i + 1]
            assert a['t'] == 'quote'
            if not qa_open:
                out.append('<div class="qa-list">')
                qa_open = True
            out.append('<details class="qa"><summary><span>%s</span>%s</summary><div class="ans">%s</div></details>' % (
                html.escape(q), CHEV, inline(a['text'])))
            i += 2
            continue
        close_qa()
        if mode == 'quiz' and b['t'] == 'list' and b['check']:
            items = []
            for it in b['items']:
                quiz_n += 1
                items.append(quiz_item('%s-q%d' % (uid, quiz_n), it['text']))
            out.append('<div class="qz-meter"><div class="qz-track"><i></i></div><span class="qz-count"></span></div>'
                       '<ol class="quizlist">%s</ol>' % ''.join(items))
            i += 1
            continue
        out.append(render_block(b))
        i += 1
    if deep_open:
        out.append(DEEP_CLOSE)
    close_qa()
    if sec:
        out.append('</section>')
    return {'id': uid, 'cn': cn, 'no': unit_no(cn), 'title': title, 'body': '\n'.join(out), 'toc': toc,
            'used': used, 'demos': demos, 'label': ('附录' if cn == '附录' else '单元' + cn) + ' ' + title}


def render_home(lines):
    """导读。“单元顺序”表和首页的单元索引重复，网页版不渲染这张表，只取出“依赖前置”一列放到索引上。"""
    blocks = parse(lines[1:])
    first = re.sub(r'^## (导读：)?', '', lines[0])
    out, toc, pre = [], [('home-1', first)], {}
    out.append('<section id="home-1"><h2>%s</h2>' % inline(first))
    skip = False
    for b in blocks:
        if b['t'] == 'h':
            skip = b['text'] == '单元顺序'
            if not skip:
                sid = 'home-%d' % (len(toc) + 1)
                toc.append((sid, plain(b['text'])))
                out.append('</section><section id="%s">%s' % (sid, h2(b['text'])))
        elif skip:
            if b['t'] == 'table':
                for r in b['rows'][1:]:
                    cn = re.sub(r'\[([^\]]+)\]\([^)]*\)', r'\1', r[0]).split()[0]
                    pre[cn] = '' if r[-1] == '无' else r[-1]
        else:
            out.append(render_block(b))
    out.append('</section>')
    assert set(pre) == set(CN), '导读的“单元顺序”表和单元对不上：%s' % sorted(pre)
    return '\n'.join(out), toc, pre


# ---------- 正文里的“N.M 节”“见 N.M”变成站内链接 ----------
SEC_REF = re.compile(r'(?<![\d.])((?:见|看) )?(\d{1,2})\.(\d{1,2})( 节)?(?![\d.])')
SKIP_RE = re.compile(r'(<pre\b.*?</pre>|<code>.*?</code>|<a\b.*?</a>|<h2\b.*?</h2>|<[^>]+>)', re.S)


def link_refs(body, ids):
    def one(m):
        if not (m.group(1) or m.group(4)):
            return m.group(0)
        sid = 'u%s-%s' % (m.group(2), m.group(3))
        if sid not in ids:
            return m.group(0)
        pre = m.group(1) or ''
        return '%s<a href="#%s">%s.%s%s</a>' % (pre, sid, m.group(2), m.group(3), m.group(4) or '')
    return ''.join(part if SKIP_RE.fullmatch(part) else SEC_REF.sub(one, part) for part in SKIP_RE.split(body))


# ---------- 公共部件 ----------
MARK = ('<span class="mark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M11 7c0 7 10 11 10 18"/>'
        '<path d="M21 7c0 7-10 11-10 18"/></svg></span>')
FAVICON = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' "
           "fill='%23c6613f'/%3E%3Cpath d='M11 7c0 7 10 11 10 18M21 7c0 7-10 11-10 18' fill='none' stroke='%23faf9f5' "
           "stroke-width='2.6' stroke-linecap='round'/%3E%3C/svg%3E")
SEARCH = ('    <div class="search">%s<input id="q" type="search" placeholder="搜索" aria-label="搜索" title="搜索（/）" autocomplete="off"></div>\n'
          '    <div class="results" hidden></div>') % icon('search')


def foot(links):
    return ''.join('<a href="%s"%s>%s%s</a>' % (href, ' target="_blank" rel="noopener"' if href.startswith('http') else '', icon(ic), text)
                   for href, ic, text in links)


def secs_nav(view, items):
    return '<ol class="secs" data-view="%s">%s</ol>' % (view, ''.join(
        '<li><a href="#%s"><span class="n">%s</span>%s</a></li>' % (sid, *map(html.escape, split_no(t))) for sid, t in items))


def pager(prev, nxt):
    """prev / nxt 是 (地址, 编号, 名字) 或 None"""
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


def script(*names):
    return '(() => {\n' + '\n'.join(read(n) for n in names) + '\n})();'


CSS = read('style.css') + read('demo.css')
ICONS = read('icons.svg')

# ---------- 手册 ----------
home, home_toc, PRE = render_home(section('## 导读', '## 单元一'))
starts = [i for i, l in enumerate(LINES) if re.match(r'^## (单元\S+|附录) ', l)]
units = []
for k, s in enumerate(starts):
    e = starts[k + 1] if k + 1 < len(starts) else len(LINES)
    units.append(render_unit(LINES[s:e], k + 1))
ids = {sid for u in units for sid, _ in u['toc']}
for u in units:
    u['body'] = link_refs(u['body'], ids)

if MISSING:
    raise SystemExit('缺少自测答案（content/answers.json）：\n' + '\n'.join(MISSING))
used = set().union(*(u['used'] for u in units))
need = {r[3] for r in RULES}
if used != need:
    raise SystemExit('有演示没插进去：%s' % (need - used))

LEAD = '在文字讲不清“同一时刻”的地方，嵌入了可以一步步执行的演示：高亮的代码行是这一步正在执行的代码，旁边是这一刻对象头、缓存和等待队列里发生的变化。'


def pre_no(cn):
    p = PRE.get(cn, '')
    return '、'.join(str(CN.index(x) + 1) for x in p.split('、')) if p else ''


index_rows = ''.join(
    '<li><a href="#%s"><span class="n">%s</span><span class="t"><b>%s</b><span>%s</span></span><span class="meta">%s<span class="um" data-u="%s"></span></span></a></li>' % (
        u['id'], u['no'], html.escape(u['title']), MOTTO[u['cn']],
        '<span>前置 %s</span>' % pre_no(u['cn']) if pre_no(u['cn']) else '', u['id'])
    for u in units)
views = ['<article class="view home" id="home" data-label="导读"><header class="home-head"><h1>JUC 交互学习手册</h1><p class="lead">%s</p></header>'
         '<ol class="units">%s</ol>%s</article>' % (LEAD, index_rows, home)]
for k, u in enumerate(units):
    prev = ('#home', '', '导读') if k == 0 else ('#' + units[k - 1]['id'], units[k - 1]['no'], units[k - 1]['title'])
    nxt = ('#' + units[k + 1]['id'], units[k + 1]['no'], units[k + 1]['title']) if k + 1 < len(units) else None
    views.append('<article class="view unit" id="%s" data-label="%s">%s%s</article>' % (
        u['id'], html.escape(u['label']), u['body'], pager(prev, nxt)))

nav = ['<a class="u" href="#home" data-view="home"><span class="n"></span>导读</a>', secs_nav('home', home_toc)]
for u in units:
    nav.append('<a class="u" href="#%s" data-view="%s"><span class="n">%s</span>%s</a>' % (u['id'], u['id'], u['no'], html.escape(u['title'])))
    nav.append(secs_nav(u['id'], u['toc']))

out = ROOT / 'docs' / 'index.html'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(page(
    title='JUC 交互学习手册', description='用看得见的方式学 Java 并发：正文、可以一步步执行的演示、面试题和自测。',
    favicon=FAVICON, css=CSS, icons=ICONS, home='home', mark=MARK, brand='JUC 交互学习手册', search=SEARCH,
    nav='\n'.join(nav), main='\n'.join(views),
    foot=foot([('lab/index.html', 'lab', '实验室'), (REPO + '/tree/main/content', 'text', '文字版'), (REPO, 'git', 'GitHub')]),
    js=script('engine.js', 'demos.js', 'shell.js', 'app.js')), encoding='utf-8')

# ---------- 实验室：同一套演示，按在手册里出现的顺序，一个演示一页 ----------
META = {}
for m in re.finditer(r"^  (\w+): \{title: '([^']*)', intro: '([^']*)'", read('demos.js'), re.M):
    META[m.group(1)] = (m.group(2), m.group(3))
assert set(META) == need, '注册表和插入规则对不上：%s' % (set(META) ^ need)

order = [(u, lab, sec) for u in units for lab, sec in u['demos']]
lab_views, lab_nav, groups = [], ['<a class="u" href="#home" data-view="home">全部演示</a>'], []
for k, (u, lab, sec) in enumerate(order):
    title, intro = META[lab]
    if not groups or groups[-1][0] is not u:
        groups.append((u, []))
        lab_nav.append('<div class="group">%s %s</div>' % (u['no'], html.escape(u['title'])))
    groups[-1][1].append((lab, title, sec))
    lab_nav.append('<a class="u" href="#%s" data-view="%s">%s</a>' % (lab, lab, html.escape(title)))
    prev = ('#' + order[k - 1][1], '', META[order[k - 1][1]][0]) if k else ('#home', '', '全部演示')
    nxt = ('#' + order[k + 1][1], '', META[order[k + 1][1]][0]) if k + 1 < len(order) else None
    where = '<p class="u-sub"><a href="../index.html#%s">%s%s</a></p>' % (sec[0], html.escape(sec[1]), icon('out'))
    lab_views.append('<article class="view" id="%s" data-label="%s"><header class="u-head"><h1>%s</h1>%s</header><p class="core">%s</p>'
                     '<div class="lab-mount" data-lab="%s"></div>%s</article>' % (
                         lab, html.escape(title), title, where, intro, lab, pager(prev, nxt)))
lab_index = ''.join('<h2><span class="no">%s</span>%s</h2><ul class="demo-list">%s</ul>' % (
    u['no'], html.escape(u['title']), ''.join(
        '<li><a href="#%s"><span class="t">%s</span><span class="s">%s</span></a></li>' % (lab, html.escape(t), split_no(sec[1])[0])
        for lab, t, sec in items)) for u, items in groups)
lab_home = ('<article class="view home" id="home" data-label="全部演示"><header class="home-head"><h1>可视化实验室</h1>'
            '<p class="lead">手册里的 %d 个演示，一个占一页。高亮的代码行是这一步正在执行的代码，旁边是这一刻内存、对象头和等待队列里的变化。</p></header>'
            '<div class="lab-units">%s</div><div class="notes"><p>对象头的十六进制值、jstack 输出都来自手册里的演示程序在 JDK 17（64 位 HotSpot）上的实测结果；'
            'AQS 与 ReentrantLock 的源码按 JDK 8 删减。</p><p>CPU 缓存演示画的是通用模型：x86 的硬件内存模型更强，读端屏障几乎没有开销，'
            '但 JIT 层面的限制在所有平台上都一样。</p></div></article>' % (len(order), lab_index))

out = ROOT / 'docs' / 'lab' / 'index.html'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(page(
    title='JUC 可视化实验室', description='Java 并发的 %d 个可以一步步执行的演示。' % len(order),
    favicon=FAVICON, css=CSS, icons=ICONS, home='home', mark=MARK, brand='JUC 实验室', search='',
    nav='\n'.join(lab_nav), main=lab_home + '\n' + '\n'.join(lab_views),
    foot=foot([('../index.html', 'book', '手册'), (REPO + '/tree/main/content', 'text', '文字版'), (REPO, 'git', 'GitHub')]),
    js=script('engine.js', 'demos.js', 'shell.js', 'lab.js')), encoding='utf-8')

print('写出 docs/index.html（演示 %d 个，小节 %d 个）和 docs/lab/index.html（%d 个演示）' % (
    len(used), sum(len(u['toc']) for u in units), len(order)))
