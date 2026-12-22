/* 正文中的 41 个单实验分步演示。每张图只画核心元素，用图标与布局替代多余小字。 */

/* ===================== 通用小组件 ===================== */
const verdictHtml = s => (s.v ? '<div class="verdict ' + s.v[0] + '">' + icon(s.v[0] === 'bad' ? 'x' : 'check') + '<span>' + s.v[1] + '</span></div>' : '');
const lockChip = (owner, label) => '<span class="stat">' + ico(owner ? 'lock' : 'unlock', owner ? '持有锁' : '空闲') +
  (label ? '<code>' + esc(label) + '</code>' : '') + (owner ? th(owner) : '<span class="pill idle">空闲</span>') + '</span>';
function qNodes(list, st, empty) {
  if (!list.length) return empty ? '<span class="none">' + empty + '</span>' : '';
  return list.map((n, i) => '<span class="q-seg">' + (i ? '<span class="link" aria-hidden="true">→</span>' : '') +
    '<div class="node' + chg(st, 'n-' + n.id) + '" data-flip="n-' + n.id + '">' +
    (n.tags || []).map(t => '<span class="tag">' + t + '</span>').join('') +
    (n.thread ? th(n.thread) : '<code>null</code>') +
    (n.ws === -1 ? '<span class="wsn" title="waitStatus = -1">SIGNAL</span>' : '') + '</div></span>').join('');
}
function tBar(names, map, st) {
  return '<div class="tbar">' + names.map(t => {
    const x = map[t];
    return '<div class="titem' + chg(st, 'th' + t) + '">' + th(t, 'tc-' + t) + pill(x.st) + (x.n ? '<span class="note">' + esc(x.n) + '</span>' : '') + '</div>';
  }).join('') + '</div>';
}
const TX = (st, n) => ({st, n: n || ''});
function zone(k, list, cls, key, ic) {
  return '<div class="zone ' + (cls || '') + '"><div class="zk">' + (ic ? icon(ic) : '') + k + '</div><div class="toks">' + list.map(t => th(t, (key || 'z') + '-' + t)).join('') + '</div></div>';
}

/* ===================== 1.5 线程六种状态（3 张专用精简 SVG，只画本路径相关状态） ===================== */
function makeSmStage(uid, vb, nodesDef, edgesDef, labelsSvg) {
  return function (s) {
    const doneN = new Set(s.doneN || []), doneE = new Set(s.doneE || []);
    const nodes = Object.entries(nodesDef).map(([k, [cx, cy, w, sub]]) => {
      const h = sub ? 44 : 38;
      const cls = k === s.st ? ' cur' : doneN.has(k) ? ' done' : '';
      return '<g class="sm-node' + cls + '"><rect x="' + (cx - w / 2) + '" y="' + (cy - h / 2) + '" width="' + w + '" height="' + h + '" rx="9"/>' +
        '<text x="' + cx + '" y="' + (sub ? cy - 3 : cy + 5) + '" text-anchor="middle">' + k + '</text>' +
        (sub ? '<text class="sub" x="' + cx + '" y="' + (cy + 13) + '" text-anchor="middle">' + sub + '</text>' : '') + '</g>';
    }).join('');
    const edges = Object.entries(edgesDef).map(([k, d]) => {
      const isOn = k === s.edge, isDone = doneE.has(k);
      return '<path class="sm-edge' + (isOn ? ' on' : isDone ? ' done' : '') + '" d="' + d + '" marker-end="url(#' + (isOn ? 'sma-on-' : 'sma-') + uid + ')"/>';
    }).join('');
    const svg = '<svg class="sm-svg" viewBox="' + vb + '" role="img" aria-label="线程状态转换，当前 ' + s.st + '"><defs>' +
      '<marker id="sma-' + uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="sm-arrow" d="M0 0L10 5L0 10z"/></marker>' +
      '<marker id="sma-on-' + uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="sm-arrow-on" d="M0 0L10 5L0 10z"/></marker>' +
      '</defs>' + edges + nodes + labelsSvg + '</svg>';
    return '<div class="stack-v"><div class="box">' + svg + '</div>' + verdictHtml(s) + '</div>';
  };
}

const smLockStage = makeSmStage('lock', '0 0 460 186',
  {NEW: [62, 38, 92], RUNNABLE: [222, 38, 116], TERMINATED: [390, 38, 118], BLOCKED: [222, 146, 148, 'on object monitor']},
  {NR: 'M108 38 H162', RX: 'M280 38 H329', RB: 'M204 57 V122', BR: 'M240 122 V57'},
  '<text class="sm-lbl" x="135" y="29" text-anchor="middle">start()</text>' +
  '<text class="sm-lbl" x="305" y="29" text-anchor="middle">结束</text>' +
  '<text class="sm-lbl" x="196" y="94" text-anchor="end">抢锁失败</text>' +
  '<text class="sm-lbl" x="248" y="94" text-anchor="start">抢到锁</text>');
const SM_LOCK_CODE = [{id: 't', lines: [
  'Thread t = new Thread(() -> {',
  '  synchronized (lock) {',
  '    doWork();',
  '  }',
  '});',
  't.start();'
]}];
const SM_LOCK_STEPS = [
  {t: 'new 出线程对象：NEW', d: '还没调用 <code>start()</code>，尚未创建对应的操作系统线程。', hl: [{p: 't', i: 0, t: 't'}],
    s: {st: 'NEW'}},
  {t: '调用 start()：进入 RUNNABLE', d: 'RUNNABLE 包含“就绪”和“运行中”，Java 不区分这两者。', hl: [{p: 't', i: 5, t: 't'}],
    s: {st: 'RUNNABLE', edge: 'NR', doneN: ['NEW']}},
  {t: 'synchronized 抢不到锁：进入 BLOCKED', d: '锁被别的线程占着，t 在锁外等待。<b>BLOCKED 只在等 synchronized 锁时出现。</b>', hl: [{p: 't', i: 1, t: 't'}],
    s: {st: 'BLOCKED', edge: 'RB', doneN: ['NEW', 'RUNNABLE'], doneE: ['NR']}},
  {t: '拿到锁：回到 RUNNABLE', d: '原持有者释放锁后，t 抢到锁继续执行同步块。', hl: [{p: 't', i: 2, t: 't'}],
    s: {st: 'RUNNABLE', edge: 'BR', doneN: ['NEW', 'BLOCKED'], doneE: ['NR', 'RB']}},
  {t: 'run() 执行完：TERMINATED', d: '生命周期终止，同一个线程对象不能再次 <code>start()</code>。', hl: [{p: 't', i: 4, t: 't'}],
    s: {st: 'TERMINATED', edge: 'RX', doneN: ['NEW', 'RUNNABLE', 'BLOCKED'], doneE: ['NR', 'RB', 'BR'],
      v: ['ok', '只有抢 synchronized 锁失败才会进入 BLOCKED。']}}
];

const smParkStage = makeSmStage('park', '0 0 420 186',
  {RUNNABLE: [210, 38, 120], WAITING: [98, 144, 140, 'parking'], TIMED_WAITING: [318, 144, 156, 'sleeping']},
  {RW: 'M176 57 L106 120', WR: 'M124 120 L194 57', RT: 'M244 57 L314 120', TR: 'M296 120 L226 57'},
  '<text class="sm-lbl" x="128" y="84" text-anchor="end">park()</text>' +
  '<text class="sm-lbl" x="166" y="102" text-anchor="start">unpark</text>' +
  '<text class="sm-lbl" x="292" y="84" text-anchor="start">sleep</text>' +
  '<text class="sm-lbl" x="254" y="102" text-anchor="end">到期</text>');
const SM_PARK_CODE = [{id: 't', lines: [
  'LockSupport.park();   // ReentrantLock',
  '// unpark(t) 后直接恢复',
  'Thread.sleep(100);    // 不释放锁',
  '// 100ms 到期后直接恢复'
]}];
const SM_PARK_STEPS = [
  {t: '起点：线程正常运行中', d: '<code>park()</code> 与 <code>sleep()</code> 都直接进出等待态，完全不经过 BLOCKED。', hl: [],
    s: {st: 'RUNNABLE'}},
  {t: '调用 park()：进入 WAITING', d: '等 <code>ReentrantLock</code> 底层用的就是 <code>park()</code>，jstack 显示 <b>WAITING (parking)</b>，不是 BLOCKED。', hl: [{p: 't', i: 0, t: 't'}],
    s: {st: 'WAITING', edge: 'RW', doneN: ['RUNNABLE']}},
  {t: '被 unpark()：直接回到 RUNNABLE', d: '拿到许可证后直接恢复可运行态。', hl: [{p: 't', i: 1, t: 't'}],
    s: {st: 'RUNNABLE', edge: 'WR', doneN: ['WAITING'], doneE: ['RW']}},
  {t: '调用 sleep(100)：进入 TIMED_WAITING', d: '带超时睡眠（不释放手里已有的锁），到期直接回到 RUNNABLE。', hl: [{p: 't', i: 2, t: 't'}],
    s: {st: 'TIMED_WAITING', edge: 'RT', doneN: ['RUNNABLE', 'WAITING'], doneE: ['RW', 'WR'],
      v: ['ok', '等 synchronized 是 BLOCKED；等 ReentrantLock 是 WAITING；sleep 是 TIMED_WAITING。']}}
];

const smWaitStage = makeSmStage('wait', '0 0 420 186',
  {RUNNABLE: [210, 38, 120], BLOCKED: [98, 144, 140, '重新抢锁'], WAITING: [322, 144, 140, 'wait() 释锁']},
  {RW: 'M246 57 L308 120', WB: 'M252 144 H170', BR: 'M112 120 L174 57'},
  '<text class="sm-lbl" x="292" y="84" text-anchor="start">wait()</text>' +
  '<text class="sm-lbl" x="211" y="136" text-anchor="middle">notify()</text>' +
  '<text class="sm-lbl" x="128" y="84" text-anchor="end">抢回锁</text>');
const SM_WAIT_CODE = [{id: 't', lines: [
  'synchronized (lock) {',
  '  lock.wait();    // ① 释锁等通知',
  '  // ② notify 后重新抢锁',
  '  use();          // ③ 抢回锁继续',
  '}'
]}];
const SM_WAIT_STEPS = [
  {t: '已持有锁，准备调用 wait()', d: '线程 t 在 <code>synchronized</code> 块内运行，条件暂不满足。', hl: [{p: 't', i: 0, t: 't'}],
    s: {st: 'RUNNABLE'}},
  {t: '调用 wait()：释放锁，进入 WAITING', d: '交出锁并主动等通知，jstack 显示 <code>WAITING (on object monitor)</code>。', hl: [{p: 't', i: 1, t: 't'}],
    s: {st: 'WAITING', edge: 'RW', doneN: ['RUNNABLE']}},
  {t: '收到 notify()：先变 BLOCKED 重新抢锁', d: '<b>不会直接回 RUNNABLE。</b>通知方尚未释放锁，t 必须先去锁门口重新竞争。', hl: [{p: 't', i: 2, t: 't'}],
    s: {st: 'BLOCKED', edge: 'WB', doneN: ['RUNNABLE', 'WAITING'], doneE: ['RW']}},
  {t: '抢回锁：回到 RUNNABLE', d: '重新拿到锁后，t 才从 <code>wait()</code> 返回并继续执行。', hl: [{p: 't', i: 3, t: 't'}],
    s: {st: 'RUNNABLE', edge: 'BR', doneN: ['WAITING', 'BLOCKED'], doneE: ['RW', 'WB'],
      v: ['ok', '记住这条环路：wait() 醒来是 WAITING → BLOCKED → RUNNABLE。']}}
];

/* ===================== 1.6 中断标志（2 张图） ===================== */
function itStage(s, st) {
  return '<div class="stack-v"><div class="stat-bar">' +
    '<span class="stat">' + th('t') + pill(s.st) + '</span>' +
    '<span class="stat stat-r' + chg(st, 'flag') + '"><span class="rk">中断标志</span><b>' + s.flag + '</b></span></div>' +
    (s.cond != null ? '<div class="box lane-h"><code>!isInterrupted()</code><span class="chip ' + (s.cond ? 'warn' : 'ok') + '">' + icon(s.cond ? 'check' : 'x') + (s.cond ? 'true，继续循环' : 'false，退出循环') + '</span></div>' : '') +
    verdictHtml(s) + '</div>';
}
const IT_KEEP_CODE = [{id: 't', lines: [
  'while (!cur.isInterrupted()) {',
  '  try { Thread.sleep(100); }',
  '  catch (InterruptedException e) {',
  '    cur.interrupt(); // 恢复标志',
  '  }',
  '}',
  '// 外部：t.interrupt();'
]}];
const IT_DROP_CODE = [{id: 't', lines: [
  'while (!cur.isInterrupted()) {',
  '  try { Thread.sleep(100); }',
  '  catch (InterruptedException e) {',
  '    // 什么都没做',
  '  }',
  '}',
  '// 外部：t.interrupt();'
]}];
const IT_BASE = [
  {t: 't 正在 sleep(100)', d: '中断标志是 0，循环条件成立，t 在睡眠中。', hl: [{p: 't', i: 1, t: 't'}],
    s: {st: 'TIMED_WAITING', flag: 0, cond: true}},
  {t: '外部调用 t.interrupt()', d: '把 t 的中断标志置为 1，并叫醒正在 sleep 的 t。它不会强行杀掉线程。', hl: [{p: 't', i: 6, t: 'main'}], chg: ['flag'],
    s: {st: 'TIMED_WAITING', flag: 1}},
  {t: 'sleep 抛异常，同时把标志清零', d: '醒来发现中断标志是 1：<b>先把标志清回 0</b>，再抛异常跳进 catch。', hl: [{p: 't', i: 1, t: 't'}, {p: 't', i: 2, t: 't'}], chg: ['flag'],
    s: {st: 'RUNNABLE', flag: 0}}
];
const IT_KEEP_STEPS = IT_BASE.concat([
  {t: 'catch 里重新调 interrupt()', d: '把标志重新置回 1，把“请求停下”的信号传回外层循环。', hl: [{p: 't', i: 3, t: 't'}], chg: ['flag'],
    s: {st: 'RUNNABLE', flag: 1}},
  {t: 'while 读到 1，循环退出', d: '<code>isInterrupted()</code> 返回 true，循环条件为 false，线程正常结束。', hl: [{p: 't', i: 0, t: 't'}],
    s: {st: 'TERMINATED', flag: 1, cond: false, v: ['ok', '恢复中断标志后，循环条件立刻感知到中断，线程按请求停下。']}}
]);
const IT_DROP_STEPS = IT_BASE.concat([
  {t: 'catch 里什么都没做', d: '标志刚被 sleep 清成 0，catch 没恢复它，信号就丢在这里。', hl: [{p: 't', i: 3, t: 't'}],
    s: {st: 'RUNNABLE', flag: 0}},
  {t: 'while 读到 0，继续下一轮', d: '<code>isInterrupted()</code> 返回 false，t 又睡回 <code>sleep(100)</code>，停不下来。', hl: [{p: 't', i: 0, t: 't'}, {p: 't', i: 1, t: 't'}],
    s: {st: 'TIMED_WAITING', flag: 0, cond: true, v: ['bad', '中断请求被吞掉了：外部以为通知了停下，线程却一直循环下去。']}}
]);

/* ===================== 2.2 count++ 竞态（2 张图） ===================== */
const RACE_CODE = [{id: 'R', lines: [
  'int count = 0;',
  'int tmp = count;  // ① 读',
  'tmp = tmp + 1;    // ② 加 1',
  'count = tmp;      // ③ 写回'
]}];
const RACE_SYNC_CODE = [{id: 'R', lines: [
  'synchronized (this) {',
  '  int tmp = count;  // 读',
  '  tmp = tmp + 1;    // 加 1',
  '  count = tmp;      // 写回',
  '}'
]}];
function raceStage(s, st) {
  const card = t => {
    const x = s[t];
    return '<div class="box lane-h' + chg(st, t) + '">' + th(t) +
      (x.st ? pill(x.st) : '') +
      '<code class="reg" style="margin-left:auto">' + (x.tmp == null ? '—' : 'tmp = ' + x.tmp) + '</code></div>';
  };
  return '<div class="stack-v"><div class="stat-bar' + chg(st, 'cnt') + '">' +
    '<span class="stat"><b>count = ' + s.cnt + '</b></span>' +
    (s.lock !== undefined ? '<span class="stat-r">' + lockChip(s.lock) + '</span>' : '') + '</div>' +
    '<div class="grid2">' + card('T1') + card('T2') + '</div>' + verdictHtml(s) + '</div>';
}
const RACE_STEPS = [
  {t: 'T1 先读到 count = 0', d: 'T1 把 0 读进自己的局部栈，还没来得及加和写回。', hl: [{p: 'R', i: 1, t: 'T1'}], chg: ['T1'],
    s: {cnt: 0, T1: {tmp: 0}, T2: {}}},
  {t: 'T2 趁机也读到 count = 0', d: '内存里的 count 还是 0，T2 也读走了 0。', hl: [{p: 'R', i: 1, t: 'T2'}], chg: ['T2'],
    s: {cnt: 0, T1: {tmp: 0}, T2: {tmp: 0}}},
  {t: 'T1 算出 1 并写回内存', d: 'T1 完成加 1 与写回，内存里的 count 变成 1。', hl: [{p: 'R', i: 2, t: 'T1'}, {p: 'R', i: 3, t: 'T1'}], chg: ['cnt', 'T1'],
    s: {cnt: 1, T1: {tmp: 1}, T2: {tmp: 0}}},
  {t: 'T2 用旧值 0 算出 1', d: 'T2 并不知道内存已经变了，仍用自己栈里的旧值 0 加 1。', hl: [{p: 'R', i: 2, t: 'T2'}], chg: ['T2'],
    s: {cnt: 1, T1: {tmp: 1}, T2: {tmp: 1}}},
  {t: 'T2 写回 1，覆盖了 T1 的更新', d: '内存原本就是 1，再次写入 1，T1 的那次 +1 白做了。', hl: [{p: 'R', i: 3, t: 'T2'}], chg: ['cnt', 'T2'],
    s: {cnt: 1, T1: {tmp: 1}, T2: {tmp: 1}, v: ['bad', '两次 count++，最终 count = 1。这就是卖票程序余票对不上的根源。']}}
];
const RACE_SYNC_STEPS = [
  {t: 'T1 拿到锁，读到 count = 0', d: 'T1 进入同步块并持有锁。', hl: [{p: 'R', i: 0, t: 'T1'}, {p: 'R', i: 1, t: 'T1'}], chg: ['T1'],
    s: {cnt: 0, lock: 'T1', T1: {tmp: 0}, T2: {}}},
  {t: 'T2 也来加锁：被挡在锁外', d: '锁在 T1 手里，T2 进入 BLOCKED，连读 count 的机会都没有。', hl: [{p: 'R', i: 0, t: 'T2'}], chg: ['T2'],
    s: {cnt: 0, lock: 'T1', T1: {tmp: 0}, T2: {st: 'BLOCKED'}}},
  {t: 'T1 算完写回 1，释放锁', d: '“读、加、写”完整做完，内存变成 1，释放锁唤醒 T2。', hl: [{p: 'R', i: 3, t: 'T1'}, {p: 'R', i: 4, t: 'T1'}], chg: ['cnt', 'T1'],
    s: {cnt: 1, lock: null, T1: {tmp: 1}, T2: {}}},
  {t: 'T2 拿到锁，读到 1 并写回 2', d: 'T2 读到的是最新值 1，加 1 写回 2。', hl: [{p: 'R', i: 1, t: 'T2'}, {p: 'R', i: 3, t: 'T2'}], chg: ['cnt', 'T2'],
    s: {cnt: 2, lock: null, T1: {tmp: 1}, T2: {tmp: 2},
      v: ['ok', '锁把三步绑成一个整体，后来的线程一定读到前一个写回的结果，最终 count = 2。']}}
];

/* ===================== 2.2 最小结果是 2 ===================== */
function m2Stage(s, st) {
  const lane = (t, x) => '<div class="box lane"><div class="lane-h">' + th(t) + '<span class="note">' + x.done + ' / 50</span>' +
    (x.reg != null ? '<code class="reg" style="margin-left:auto">reg = ' + x.reg + '</code>' : '') + '</div><div class="bar"><i style="width:' + (x.done * 2) + '%"></i></div></div>';
  return '<div class="stack-v"><div class="stat-bar' + chg(st, 'x') + '"><span class="stat"><b>x = ' + s.x + '</b></span></div>' +
    lane('A', s.A) + lane('B', s.B) + verdictHtml(s) + '</div>';
}
const M2_CODE = [{id: 'X', lines: ['for (int i = 0; i < 50; i++) {', '  x++; // 读 → 加 1 → 写回', '}']}];
const M2_STEPS = [
  {t: 'A 读到 x = 0，被切走', d: 'A 把 0 读进寄存器，还没来得及加和写回就失去 CPU。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'A'}],
    s: {x: 0, A: {reg: 0, done: 0}, B: {done: 0}}},
  {t: 'B 一口气做完 49 次', d: 'A 挂起期间，B 独占 CPU 连续执行 49 次 x++，x = 49。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'B'}],
    s: {x: 49, A: {reg: 0, done: 0}, B: {done: 49}}},
  {t: 'A 回来写回 0 + 1 = 1', d: 'A 用旧值 0 算出 1 写回内存，<b>把 B 的 49 次全部覆盖</b>。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'A'}],
    s: {x: 1, A: {reg: 1, done: 1}, B: {done: 49}}},
  {t: 'B 第 50 次读到 1，被切走', d: 'B 开始最后一次，把 1 读进寄存器后又被切走。', hl: [{p: 'X', i: 1, t: 'B'}],
    s: {x: 1, A: {done: 1}, B: {reg: 1, done: 49}}},
  {t: 'A 做完剩下的 49 次', d: 'A 一路从 1 加到 50，完成自己的全部 50 次。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'A'}],
    s: {x: 50, A: {done: 50}, B: {reg: 1, done: 49}}},
  {t: 'B 回来写回 1 + 1 = 2', d: 'B 用旧值 1 算出 2 写回，A 刚才的 49 次也被盖掉。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'B'}],
    s: {x: 2, A: {done: 50}, B: {reg: 2, done: 50}, v: ['bad', '各加 50 次，最终 x = 2。核心是两次“读到旧值、挂起很久、写回覆盖”。']}}
];

/* ===================== 2.3 可见性（2 张图，隐藏空队列噪音） ===================== */
const MESI_L = {M: '已修改', E: '独占', S: '共享', I: '失效'};
function visStage(s, st) {
  const core = (n, c, thr) => '<div class="core-c"><div class="core-h">核 ' + n + ' ' + th(thr) + '</div>' +
    '<div class="cline' + chg(st, 'cache' + n) + '"><span class="mesi m-' + c.st + '" title="MESI：' + c.st + '（' + MESI_L[c.st] + '）">' + MESI_L[c.st] + '</span><code>stop = ' + c.v + '</code></div>' +
    (c.sb ? '<div class="lane-h' + chg(st, 'sb' + n) + '"><span class="rk">写缓冲</span><span class="chip">' + esc(c.sb) + '</span></div>' : '') +
    (c.iq ? '<div class="lane-h' + chg(st, 'iq' + n) + '"><span class="rk">失效队列</span><span class="chip warn">' + esc(c.iq) + '</span></div>' : '') + '</div>';
  return '<div class="stack-v"><div class="grid2">' + core(0, s.c0, 'A') + core(1, s.c1, 'B') + '</div>' +
    (s.msg ? '<div class="bus">' + s.msg.map(m => '<div>' + esc(m) + '</div>').join('') + '</div>' : '') +
    '<div class="bview ' + s.loop + chg(st, 'bview') + '"><span>主内存 <code>stop = ' + s.mem + '</code></span><span style="margin-left:auto">' + th('B') + ' ' + s.bsees + '</span></div></div>';
}
const VIS_PLAIN_CODE = [{id: 'V', lines: [
  'static boolean stop = false;',
  'stop = true;            // A 写入',
  'while (!stop) { i++; }  // B 读取',
  '// JIT 提升：r = stop; while(!r);'
]}];
const VIS_VOL_CODE = [{id: 'V', lines: [
  'static volatile boolean stop = false;',
  'stop = true;            // 写屏障',
  'while (!stop) { i++; }  // 读屏障'
]}];
const V0 = {c0: {st: 'S', v: 'false'}, c1: {st: 'S', v: 'false'}, mem: 'false', bsees: '读旧缓存 false，继续循环', loop: 'run'};
const VIS_PLAIN_STEPS = [
  {t: '起点：两核私有缓存都是 false', d: '两个核的私有缓存里都是 <code>stop = false</code>，B 在核 1 上不断循环。', hl: [{p: 'V', i: 2, t: 'B'}], s: V0},
  {t: 'A 写入 true：先停在写缓冲', d: '核 0 先把 <code>stop = true</code> 放进写缓冲立刻返回；缓存和主内存都还是 false。', hl: [{p: 'V', i: 1, t: 'A'}], chg: ['sb0'],
    s: {c0: {st: 'S', v: 'false', sb: 'stop = true'}, c1: {st: 'S', v: 'false'}, mem: 'false', bsees: '缓存还是 false，继续循环', loop: 'run'}},
  {t: '核 1 收到作废通知，先排进失效队列', d: '核 0 刷出写缓冲并发出作废通知，核 1 先收下排进失效队列还没处理，本地缓存仍是 false。', hl: [{p: 'V', i: 2, t: 'B'}], chg: ['cache0', 'iq1'],
    s: {c0: {st: 'M', v: 'true'}, c1: {st: 'S', v: 'false', iq: '作废 stop'}, msg: ['核 0 → 核 1：作废 stop 旧缓存（核 1 排队未处理）'], mem: 'false', bsees: '仍读到旧缓存 false', loop: 'run'}},
  {t: '更致命：JIT 把读提到循环外', d: '循环跑热后，JIT 发现循环内没人改 stop，直接把 false 缓存在寄存器 <code>r</code> 里，<b>永远不再读内存</b>。', hl: [{p: 'V', i: 3, t: 'B'}], chg: ['bview'],
    s: {c0: {st: 'S', v: 'true'}, c1: {st: 'S', v: 'true'}, mem: 'true', bsees: '寄存器 r 永远是 false，死循环', loop: 'forever'}}
];
const VIS_VOL_STEPS = [
  {t: '起点：两核私有缓存都是 false', d: '两核私有缓存里都是 <code>stop = false</code>，B 在核 1 上循环。', hl: [{p: 'V', i: 2, t: 'B'}], s: V0},
  {t: 'volatile 写：立刻刷出写缓冲', d: '写屏障强制立刻刷出写缓冲，并通知核 1 作废旧缓存（x86 底层通过带 <code>lock</code> 前缀的指令实现）。', hl: [{p: 'V', i: 1, t: 'A'}], chg: ['cache0', 'iq1'],
    s: {c0: {st: 'M', v: 'true'}, c1: {st: 'S', v: 'false', iq: '作废 stop'}, msg: ['写屏障：刷出写缓冲 → 通知核 1 作废旧缓存'], mem: 'false', bsees: '下次读前先过读屏障', loop: 'run'}},
  {t: 'volatile 读：先清空失效队列再重读', d: '读屏障让核 1 先处理失效队列、作废本地旧缓存，重新读取最新值 true。', hl: [{p: 'V', i: 2, t: 'B'}], chg: ['cache1', 'bview'],
    s: {c0: {st: 'S', v: 'true'}, c1: {st: 'S', v: 'true'}, msg: ['读屏障：清空失效队列 → 读取最新值 true'], mem: 'true', bsees: '读到 true，准备退出', loop: 'exit'}},
  {t: 'JIT 也禁止把读提到循环外', d: 'volatile 约束编译器每圈都真正读一次 stop，B 必然看到 true 并退出。', hl: [{p: 'V', i: 2, t: 'B'}],
    s: {c0: {st: 'S', v: 'true'}, c1: {st: 'S', v: 'true'}, mem: 'true', bsees: '读到 true，正常退出循环', loop: 'exit'}}
];

/* ===================== 2.4 happens-before（2 张纯居中 SVG，去掉重复代码框） ===================== */
function hbStage(uid) {
  return function (s) {
    const box = (id, y, main, sub) => '<g class="hb-box' + (s.on.includes(id) ? ' on' : '') + '"><rect x="52" y="' + y + '" width="176" height="48" rx="9"/><text x="66" y="' + (y + 21) + '">' + main + '</text><text class="sub" x="66" y="' + (y + 38) + '">' + sub + '</text></g>';
    const arrow = (key, y, label) => s.edges.includes(key) ? '<path class="hb-e ok" d="M84 ' + y + ' v36" marker-end="url(#hb-ok-' + uid + ')"/><text class="hb-l ok" x="100" y="' + (y + 23) + '">' + label + '</text>' : '';
    const hdr = '<div class="stat-bar"><code>' + (s.vol ? 'volatile boolean ready = false;' : 'boolean ready = false;') + '</code><span class="note stat-r">int data = 0</span></div>';
    return '<div class="stack-v">' + hdr + '<div class="box"><svg class="hb-svg" viewBox="0 0 310 316" role="img" aria-label="happens-before 推导图"><defs>' +
      '<marker id="hb-ok-' + uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="hb-m-ok" d="M0 0L10 5L0 10z"/></marker>' +
      '<marker id="hb-der-' + uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="hb-m-der" d="M0 0L10 5L0 10z"/></marker></defs>' +
      '<text class="hb-col" x="0" y="33">线程 A</text><text class="hb-col" x="0" y="209">线程 B</text>' +
      box('1', 4, '① data = 42', '普通写') + box('2', 90, '② ready = true', s.vol ? 'volatile 写' : '普通写') +
      box('3', 176, '③ if (ready)', s.vol ? 'volatile 读到 true' : '普通读到 true') + box('4', 262, '④ print(data)', s.res || '打印 data') +
      arrow('12', 52, '程序顺序规则') + arrow('23', 138, 'volatile 规则') + arrow('34', 224, '程序顺序规则') +
      (s.edges.includes('x23') ? '<path class="hb-e no" d="M84 138 v38"/><text class="hb-l no" x="100" y="161">✕ 没有顺序保证</text>' : '') +
      (s.edges.includes('14') ? '<path class="hb-e der" d="M228 28 H300 V286 H230" marker-end="url(#hb-der-' + uid + ')"/><text class="hb-l der" x="245" y="152">传递性</text><text class="hb-l der" x="242" y="172">① → ④</text>' : '') +
      '</svg></div>' + verdictHtml(s) + '</div>';
  };
}
const HB_VOL_STEPS = [
  {t: '① → ②：程序顺序规则', d: '同一线程内，前面的写 happens-before 后面的写。', s: {vol: true, on: ['1', '2'], edges: ['12']}},
  {t: '② → ③：volatile 规则', d: 'volatile 写 happens-before 之后对它的读。B 读到 true，说明 ③ 在 ② 之后。', s: {vol: true, on: ['2', '3'], edges: ['12', '23']}},
  {t: '③ → ④：程序顺序规则', d: '线程 B 里，③ 在 ④ 前面。', s: {vol: true, on: ['3', '4'], edges: ['12', '23', '34']}},
  {t: '传递性：① → ④，一定打印 42', d: '三条边连成一条链，普通的 <code>data = 42</code> 也被 <code>ready</code> 顺带保证了可见性。',
    s: {vol: true, on: ['1', '4'], edges: ['12', '23', '34', '14'], res: '一定打印 42', v: ['ok', '结论成立：只要 ③ 读到 true，④ 一定看到 42。']}}
];
const HB_PLAIN_STEPS = [
  {t: '① → ②：只对线程 A 自己成立', d: '程序顺序规则只约束单线程内部，别的线程看到的顺序可能相反。', s: {vol: false, on: ['1', '2'], edges: ['12']}},
  {t: '② 和 ③ 之间断开了', d: 'ready 不是 volatile，没有跨线程规则把 A 的写和 B 的读连起来。', s: {vol: false, on: ['2', '3'], edges: ['12', 'x23']}},
  {t: '③ → ④ 也接不回前面', d: '线程 B 内部有序，但跨线程那一段已经断了。', s: {vol: false, on: ['3', '4'], edges: ['12', 'x23', '34']}},
  {t: '推不出 ① → ④：可能打印 0', d: '① 和 ② 可能重排，或 data 还在写缓冲里，B 可能读到 ready = true 且 data = 0。',
    s: {vol: false, on: ['4'], edges: ['12', 'x23', '34'], res: '可能打印 0', v: ['bad', '缺少 ②→③ 这条跨线程边，① 对 ④ 没有任何可见性保证。']}}
];

/* ===================== 2.7 DCL 单例（2 张图，单代码框 + 3 步可视化） ===================== */
const DCL_CODE = vol => [{id: 'G', lines: [
  vol ? 'static volatile Singleton inst;' : 'static Singleton inst;',
  'if (inst == null) {       // 锁外检查',
  '  synchronized (Singleton.class) {',
  '    if (inst == null)',
  '      inst = new Singleton();',
  '  }',
  '}',
  'return inst;'
]}];
function dclStage(s) {
  const step3 = [['① 分配内存', s.p[0]], ['② 构造方法', s.p[1]], ['③ 赋值 inst', s.p[2]]].map(([lbl, cls]) =>
    '<div class="st3 ' + (cls || '') + '"><b>' + lbl + '</b></div>').join('');
  const obj = s.obj
    ? '<span class="stat"><code>config = ' + (s.obj.init ? '已加载' : 'null') + '</code>' + (s.obj.init ? '<span class="pill ok">完整</span>' : '<span class="pill bad">半成品</span>') + '</span>'
    : '<span class="note">尚未分配对象</span>';
  return '<div class="stack-v"><div class="steps3">' + step3 + '</div>' +
    '<div class="stat-bar">' + obj + '<code class="stat-r">inst ' + (s.inst ? '→ 对象' : '= null') + '</code></div>' + verdictHtml(s) + '</div>';
}
const DCL_HEAD = [
  {t: 'A 通过两次检查，准备 new', d: 'A 进入 synchronized 后确认 inst 仍是 null，开始创建对象。', hl: [{p: 'G', i: 1, t: 'A'}, {p: 'G', i: 3, t: 'A'}], s: {p: ['', '', ''], obj: null, inst: false}},
  {t: 'A 执行 ①：分配内存', d: '对象有了地址，但构造方法还没跑，config 还是默认值 null。', hl: [{p: 'G', i: 4, t: 'A'}], s: {p: ['on', '', ''], obj: {init: false}, inst: false}}
];
const DCL_PLAIN_STEPS = DCL_HEAD.concat([
  {t: '重排：A 跳过 ② 先执行了 ③', d: '② 和 ③ 没有数据依赖，被重排成先赋值引用：<b>inst 已经非空，对象却没初始化完</b>。', hl: [{p: 'G', i: 4, t: 'A'}], s: {p: ['done', '', 'bad'], obj: {init: false}, inst: true}},
  {t: 'B 在锁外第一次检查直接返回', d: 'B 看到 <code>inst != null</code>，根本没进 synchronized，直接把引用拿走了。', hl: [{p: 'G', i: 1, t: 'B'}, {p: 'G', i: 7, t: 'B'}], s: {p: ['done', '', 'bad'], obj: {init: false}, inst: true}},
  {t: 'B 读到未初始化的 config = null', d: 'A 此时才补跑 ②，但 B 已经用上了半成品对象。', hl: [{p: 'G', i: 4, t: 'A'}], s: {p: ['done', 'on', 'bad'], obj: {init: false}, inst: true, v: ['bad', 'synchronized 管不到锁外那次读，没加 volatile 可能拿到半成品对象。']}}
]);
const DCL_VOL_STEPS = DCL_HEAD.concat([
  {t: 'A 按序执行 ②：构造方法先跑完', d: 'volatile 写前的屏障禁止把 ③ 提到 ② 前面，config 一定先加载完成。', hl: [{p: 'G', i: 4, t: 'A'}], s: {p: ['done', 'on', ''], obj: {init: true}, inst: false}},
  {t: 'A 执行 ③：volatile 写 inst', d: '对象已经完整，此时才公开引用。', hl: [{p: 'G', i: 4, t: 'A'}], s: {p: ['done', 'done', 'on'], obj: {init: true}, inst: true}},
  {t: 'B 在锁外看到非空，一定是完整对象', d: 'volatile 写 happens-before 读，② 的所有初始化结果对 B 全部可见。', hl: [{p: 'G', i: 1, t: 'B'}, {p: 'G', i: 7, t: 'B'}], s: {p: ['done', 'done', 'done'], obj: {init: true}, inst: true, v: ['ok', '加上 volatile，B 要么看到 null 去等锁，要么拿到完整的对象。']}}
]);

/* ===================== 3.1 字节码与两个 monitorexit（2 张图） ===================== */
const BC_CODE = [{id: 'J', title: 'javap -c', lines: [
  'monitorenter',
  'getfield count / iadd / putfield',
  'monitorexit        // 出口 ① 正常',
  'goto 27',
  'astore_2           // 出口 ② 异常',
  'monitorexit        // 异常路径解锁',
  'aload_2 ; athrow   // 重新抛异常',
  'return',
  '--- Exception table ---',
  '7..19 → target 22 (any)'
], nums: ['6:', '7..14:', '18:', '19:', '22:', '24:', '26:', '27:', '', ''], plain: true}];
function bcStage(s) {
  return '<div class="stack-v"><div class="stat-bar">' + lockChip(s.lock ? 'main' : null) +
    (s.ex ? '<span class="exception stat-r">' + esc(s.ex) + '</span>' : '') + '</div>' + verdictHtml(s) + '</div>';
}
const BC_OK_STEPS = [
  {t: 'monitorenter：加锁', d: '进入同步块，拿到锁对象的 monitor。', hl: [{p: 'J', i: 0, t: 'main'}], s: {lock: true}},
  {t: '正常执行同步块里的代码', d: '顺利完成 count++，没有抛异常。', hl: [{p: 'J', i: 1, t: 'main'}], s: {lock: true}},
  {t: '走出口 ①：monitorexit 解锁', d: '正常退出同步块，释放锁。', hl: [{p: 'J', i: 2, t: 'main'}], s: {lock: false}},
  {t: 'goto 27 跳过异常块并返回', d: '绕过 22~26 行的异常处理代码，方法返回。', hl: [{p: 'J', i: 3, t: 'main'}, {p: 'J', i: 7, t: 'main'}], s: {lock: false, v: ['ok', '正常路径只执行第 1 个 monitorexit：加锁一次、解锁一次。']}}
];
const BC_EX_STEPS = [
  {t: 'monitorenter：加锁', d: '进入同步块，拿到锁。', hl: [{p: 'J', i: 0, t: 'main'}], s: {lock: true}},
  {t: '同步块内部抛出异常', d: '执行过程中抛出了 RuntimeException，后面语句中断。', hl: [{p: 'J', i: 1, t: 'main'}], s: {lock: true, ex: 'RuntimeException'}},
  {t: '查异常表，跳到第 22 行', d: '异常表规定 7~19 行内任何异常都转到 22 行处理。', hl: [{p: 'J', i: 9, t: 'main'}, {p: 'J', i: 4, t: 'main'}], s: {lock: true, ex: '暂存异常对象'}},
  {t: '走出口 ②：先 monitorexit 解锁', d: '异常路径第一件事就是把锁释放掉。', hl: [{p: 'J', i: 5, t: 'main'}], s: {lock: false, ex: '暂存异常对象'}},
  {t: '再 athrow 重新抛出异常', d: '锁已经释放，异常原样抛给调用者。', hl: [{p: 'J', i: 6, t: 'main'}], s: {lock: false, ex: '抛给调用者', v: ['ok', 'synchronized 抛异常也会自动解锁，相当于编译器替你写好了 finally。']}}
];

/* ===================== 3.2 Monitor 三区流转（单代码框 + 极简表） ===================== */
const MD_CODE = [{id: 'M', lines: [
  '// waiter:',
  'synchronized (lock) {',
  '  lock.wait();  use();',
  '}',
  '// owner:',
  'synchronized (lock) {',
  '  sleep(3s); lock.notify(); sleep(3s);',
  '}',
  '// blocked: synchronized (lock) {}'
]}];
function mdStage(s, st) {
  return '<div class="stack-v"><div class="box">' + zones(s.mon) + '</div>' +
    '<div class="box">' + thrTable(['waiter', 'owner', 'blocked'], s.th, st) + '</div>' + verdictHtml(s) + '</div>';
}
const MD_STEPS = (() => {
  const N = TS('NEW'), L = 'locked', WTL = 'waiting to lock', WON = 'waiting on', RL = 'waiting to re-lock';
  return [
    {t: 'waiter 拿到锁后调用 wait()：让出锁进 WaitSet', d: 'waiter 先成为 Owner，调 <code>wait()</code> 释锁进入 <b>WaitSet</b>（WAITING）。', hl: [{p: 'M', i: 2, t: 'waiter'}], chg: ['thwaiter'],
      s: {mon: {owner: null, entry: [], wait: ['waiter']}, th: {waiter: TS('WAITING', WON), owner: N, blocked: N}}},
    {t: 'owner 拿锁 sleep，blocked 抢锁进 EntryList', d: 'owner 拿着锁睡（<b>sleep 不释放锁</b>），blocked 抢不到锁进入 <b>EntryList</b>。', hl: [{p: 'M', i: 6, t: 'owner'}, {p: 'M', i: 8, t: 'blocked'}], chg: ['thowner', 'thblocked'],
      s: {mon: {owner: 'owner', entry: ['blocked'], wait: ['waiter']}, th: {waiter: TS('WAITING', WON), owner: TS('TIMED_WAITING', L), blocked: TS('BLOCKED', WTL)}}},
    {t: 'owner 调 notify()：waiter 被挪进 EntryList', d: 'notify <b>不交出锁</b>，只是把 waiter 从 WaitSet 挪到 EntryList，变成 <b>BLOCKED</b>。', hl: [{p: 'M', i: 6, t: 'owner'}], chg: ['thwaiter'],
      s: {mon: {owner: 'owner', entry: ['blocked', 'waiter'], wait: []}, th: {waiter: TS('BLOCKED', RL), owner: TS('TIMED_WAITING', L), blocked: TS('BLOCKED', WTL)}}},
    {t: 'owner 退出同步块：锁空出来', d: 'owner 释放锁，EntryList 里的 blocked 和 waiter 一起竞争，JVM 不保证谁先抢到。', hl: [{p: 'M', i: 7, t: 'owner'}], chg: ['thowner'],
      s: {mon: {owner: null, entry: ['blocked', 'waiter'], wait: []}, th: {waiter: TS('BLOCKED', RL), owner: TS('TERMINATED'), blocked: TS('BLOCKED', WTL)}}},
    {t: '这次 blocked 先抢到锁，用完立刻退出', d: 'waiter 仍需在 EntryList 等到 blocked 释放。', hl: [{p: 'M', i: 8, t: 'blocked'}], chg: ['thblocked'],
      s: {mon: {owner: 'blocked', entry: ['waiter'], wait: []}, th: {waiter: TS('BLOCKED', RL), owner: TS('TERMINATED'), blocked: TS('RUNNABLE', L)}}},
    {t: 'waiter 抢回锁，从 wait() 返回', d: '终于重新成为 Owner，继续执行 <code>wait()</code> 后的代码。', hl: [{p: 'M', i: 2, t: 'waiter'}], chg: ['thwaiter'],
      s: {mon: {owner: 'waiter', entry: [], wait: []}, th: {waiter: TS('RUNNABLE', L), owner: TS('TERMINATED'), blocked: TS('TERMINATED')},
        v: ['ok', '收到 notify 不等于立刻继续：必须等通知方放锁，再回到 EntryList 重新抢锁。']}}
  ];
})();

/* ===================== 3.3 notify vs notifyAll（2 张图） ===================== */
const NT_CODE = all => [{id: 'X', lines: [
  'synchronized (lock) {',
  '  while (state != myTurn) lock.wait();',
  '  print(myName);',
  '  state = (state + 1) % 3;',
  all ? '  lock.notifyAll();' : '  lock.notify();',
  '}'
]}];
function ntStage(s, st) {
  return '<div class="stack-v"><div class="stat-bar">' +
    '<span class="stat' + chg(st, 'state') + '"><b>state = ' + s.state + '</b><span class="note">(' + ['A', 'B', 'C'][s.state] + ')</span></span>' +
    '<span class="stat stat-r' + chg(st, 'out') + '"><span class="rk">输出</span><code>' + (s.out || '—') + '</code></span></div>' +
    '<div class="box">' + zones(s.mon) + '</div>' + verdictHtml(s) + '</div>';
}
const NT_HEAD = {t: 'A 打印完把 state 改成 1（该轮到 B）', d: 'B 和 C 之前没轮到自己，都睡在 WaitSet 里。现在 A 准备发通知。', hl: [{p: 'X', i: 2, t: 'A'}, {p: 'X', i: 3, t: 'A'}], chg: ['state', 'out'],
  s: {state: 1, out: 'A', mon: {owner: 'A', entry: [], wait: ['B', 'C']}}};
const NT_ONE_STEPS = [
  NT_HEAD,
  {t: 'A 调用 notify()：JVM 随机挑中了 C', d: 'notify 只叫醒一个，这次挑中了 C，可该打印的是 B。', hl: [{p: 'X', i: 4, t: 'A'}],
    s: {state: 1, out: 'A', mon: {owner: 'A', entry: ['C'], wait: ['B']}}},
  {t: 'A 退出，C 抢到锁检查条件', d: 'C 醒来回到 while：<code>state = 1</code> 不等于 C 的 2。', hl: [{p: 'X', i: 1, t: 'C'}],
    s: {state: 1, out: 'A', mon: {owner: 'C', entry: [], wait: ['B']}}},
  {t: 'C 没轮到自己，又睡回 WaitSet', d: 'C 没走到 notify 就重新 wait，把锁让出来。', hl: [{p: 'X', i: 1, t: 'C'}],
    s: {state: 1, out: 'A', mon: {owner: null, entry: [], wait: ['B', 'C']}}},
  {t: 'A 下一轮回来也睡下：全员卡死', d: 'state = 1 不等于 A 的 0，A 也进入 WaitSet。三个线程都在等通知，再没人调 notify。', hl: [{p: 'X', i: 1, t: 'A'}],
    s: {state: 1, out: 'A', mon: {owner: null, entry: [], wait: ['B', 'C', 'A']},
      v: ['bad', '全员 WAITING 卡死：线程数 ≥ 3 且等不同条件时，notify 可能叫醒“错的人”。']}}
];
const NT_ALL_STEPS = [
  NT_HEAD,
  {t: 'A 调用 notifyAll()：B 和 C 全部进 EntryList', d: 'WaitSet 里的所有等待者都去竞争锁，各自重新检查条件。', hl: [{p: 'X', i: 4, t: 'A'}],
    s: {state: 1, out: 'A', mon: {owner: 'A', entry: ['B', 'C'], wait: []}}},
  {t: 'A 退出，C 先抢到锁', d: '谁先抢到不确定，这次还是 C 抢先。', hl: [{p: 'X', i: 1, t: 'C'}],
    s: {state: 1, out: 'A', mon: {owner: 'C', entry: ['B'], wait: []}}},
  {t: 'C 检查发现没轮到，睡回 WaitSet', d: '这就是 <code>while</code> 的作用：醒来必须重新检查条件，不对就继续等。', hl: [{p: 'X', i: 1, t: 'C'}],
    s: {state: 1, out: 'A', mon: {owner: null, entry: ['B'], wait: ['C']}}},
  {t: 'B 抢到锁：正好轮到自己', d: '<code>state = 1</code> 匹配 B，跳出 while 打印 B。', hl: [{p: 'X', i: 2, t: 'B'}], chg: ['out'],
    s: {state: 1, out: 'A B', mon: {owner: 'B', entry: [], wait: ['C']}}},
  {t: 'B 改 state = 2 并 notifyAll()，继续接力', d: 'C 被挪回 EntryList 准备下一轮，程序不会卡死。', hl: [{p: 'X', i: 3, t: 'B'}, {p: 'X', i: 4, t: 'B'}], chg: ['state'],
    s: {state: 2, out: 'A B', mon: {owner: 'B', entry: ['C'], wait: []},
      v: ['ok', '不会卡死。代价是 C 白醒了一次；想只叫醒下一个，看 5.6 节和 11.1 节的多 Condition。']}}
];

/* ===================== 3.4 Mark Word（单栏极简分段条） ===================== */
function markStrip(m) {
  let segs;
  if (m.kind === 'unlocked') segs = [[25, '未用', '0'], [31, 'hashCode', m.hash || '0x5c647e05'], [4, 'GC', '0000'], [3, '偏向+锁位', '001', 1]];
  else if (m.kind === 'biased') segs = [[54, '线程指针', m.thr || '0x14300e000'], [2, 'epoch', '00'], [4, 'GC', '0000'], [3, '偏向+锁位', '101', 1]];
  else if (m.kind === 'thin') segs = [[62, 'Lock Record 指针', '0x16bddaad0'], [2, '锁位', '00', 1]];
  else segs = [[62, 'ObjectMonitor 指针', '0x12693e940'], [2, '锁位', '10', 1]];
  return '<div class="strip">' + segs.map(x => '<div class="seg-b' + (x[3] ? ' key' : '') + '"><span class="sv">' + x[2] + '</span><span class="sl">' + x[1] + ' · ' + x[0] + 'b</span></div>').join('') + '</div>';
}
function mwStage(s, st) {
  return '<div class="stack-v"><div class="box' + chg(st, 'mark') + '"><div class="mw-head"><code>' + s.hex + '</code></div>' + markStrip(s) + '</div>' + verdictHtml(s) + '</div>';
}
const MW_STEPS = [
  {t: '无锁：末三位 001', d: '倒数第 3 位（偏向位）是 0，末两位是 01。首次调用 <code>hashCode()</code> 后，哈希值写进中间 31 位。', chg: ['mark'],
    s: {kind: 'unlocked', hex: '0x0000005c647e0501', hash: '0x5c647e05'}},
  {t: '偏向锁：末三位 101', d: '偏向位变成 1，高位改存持有锁的线程指针（挤占了 hashCode 位置，所以算过 hashCode 的对象不能偏向）。', chg: ['mark'],
    s: {kind: 'biased', hex: '0x000000014300e005', thr: '0x14300e000'}},
  {t: '轻量级锁：末两位 00', d: '前 62 位指向持锁线程栈上的 <b>Lock Record</b>，原来的 Mark Word（含 hashCode）暂存在里面。', chg: ['mark'],
    s: {kind: 'thin', hex: '0x000000016bddaad0'}},
  {t: '重量级锁：末两位 10', d: '前 62 位指向 <b>ObjectMonitor</b>，竞争失败的线程进入 EntryList 挂起。', chg: ['mark'],
    s: {kind: 'heavy', hex: '0x000000012693e942',
      v: ['ok', '辨认口诀：先看末两位（00 轻量、10 重量、01 再看倒数第 3 位：0 无锁、1 偏向）。']}}
];

/* ===================== 3.5 锁升级（单栏清爽阶梯，去掉伪代码框与多余开销框） ===================== */
const RUNGS = [['无锁', '001'], ['偏向锁', '101 · 比指针'], ['轻量级锁', '00 · CAS'], ['重量级锁', '10 · Monitor']];
function upStage(s, st) {
  const ladder = '<div class="ladder">' + RUNGS.map((r, i) => '<div class="rung' + (i === s.lv ? ' on' : i < s.lv ? ' past' : '') + '"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>').join('') + '</div>';
  return '<div class="stack-v">' + ladder +
    '<div class="box' + chg(st, 'mark') + '"><div class="mw-head"><code>' + s.hex + '</code></div>' + markStrip(s) + '</div>' +
    (s.mon ? '<div class="box">' + zones(s.mon) + '</div>' : '') + verdictHtml(s) + '</div>';
}
const UP_STEPS = [
  {t: 'new 出对象：匿名偏向（101）', d: '开启偏向锁时（JDK 8 默认开启，JDK 15 起默认关闭），新对象线程指针为 0，随时可偏向首个线程。', chg: ['mark'],
    s: {lv: 1, kind: 'biased', hex: '0x0000000000000005', thr: '0（未偏向）'}},
  {t: 'T1 加锁并再次进入：连 CAS 都省了', d: 'T1 首次用一次 CAS 写入线程指针，退出不撤销；第 2 次再来只需比对指针，<b>零原子操作</b>。', chg: ['mark'],
    s: {lv: 1, kind: 'biased', hex: '0x000000014300e005', thr: 'T1 指针'}},
  {t: 'T2 来加锁：先等安全点撤销偏向', d: '对象偏向别人，必须等全局安全点（STW）确认 T1 已退出，先撤回无锁 001。<b>开销大，这也是偏向锁被废弃的原因。</b>', chg: ['mark'],
    s: {lv: 0, kind: 'unlocked', hex: '0x0000000000000001', hash: '0'}},
  {t: 'T2 用 CAS 加上轻量级锁（00）', d: 'T2 在自己栈上建 Lock Record，一次用户态 CAS 把对象头指向它，不进内核。', chg: ['mark'],
    s: {lv: 2, kind: 'thin', hex: '0x000000016bddaad0'}},
  {t: 'T2 还没放锁，T3 来抢：膨胀为重量级（10）', d: 'T3 的 CAS 失败，出现真竞争：分配 ObjectMonitor，T3 自旋几轮仍拿不到就进 EntryList 挂起。', chg: ['mark'],
    s: {lv: 3, kind: 'heavy', hex: '0x000000012693e942', mon: {owner: 'T2', entry: ['T3'], wait: []}}},
  {t: 'T2 释放锁，唤醒 T3', d: 'T2 退出同步块唤醒 T3，T3 成为新 Owner。使用中的重量级锁不会退回轻量级。',
    s: {lv: 3, kind: 'heavy', hex: '0x000000012693e942', mon: {owner: 'T3', entry: [], wait: []},
      v: ['ok', '无竞争省 CAS → 交替用 CAS → 真竞争才进内核：锁升级的全部目的就是能不进内核就不进。']}}
];

/* ===================== 3.5 synchronized 完整生命周期（单代码框 + 精简状态） ===================== */
const MK = {
  hashed: {kind: 'unlocked', hex: '0x0000005c647e0501', hash: '0x5c647e05', label: '无锁 001'},
  thin: {kind: 'thin', hex: '0x000000016bddaad0', label: '轻量级 00'},
  heavy: {kind: 'heavy', hex: '0x000000012693e942', label: '重量级 10'}
};
const LC_CODE = [{id: 'L', lines: [
  '// A:',
  'synchronized (lock) {',
  '  while (!ready) lock.wait();',
  '  use();',
  '}',
  '// B:',
  'synchronized (lock) {',
  '  ready = true; lock.notify();',
  '}'
]}];
function lcStage(s, st) {
  const m = s.mark;
  return '<div class="stack-v"><div class="box' + chg(st, 'mark') + '"><div class="mw-head"><code>' + m.hex + '</code><span class="tag">' + m.label + '</span></div>' + markStrip(m) + '</div>' +
    (s.lr ? '<div class="stat-bar' + chg(st, 'lr') + '">' + th('A') + '<span>栈上 Lock Record</span><span class="note stat-r">备份原 Mark Word</span></div>' : '') +
    (s.mon ? '<div class="box' + chg(st, 'mon') + '">' + zones(s.mon) + '</div>' : '') +
    tBar(['A', 'B'], s.th, st) + verdictHtml(s) + '</div>';
}
const LC_STEPS = [
  {t: '起点：无锁对象，已算过 hashCode', d: 'Mark Word 末三位 001，中间存着 hashCode，还没有 ObjectMonitor。', hl: [], chg: ['mark'],
    s: {mark: MK.hashed, th: {A: TX('NEW'), B: TX('NEW')}}},
  {t: 'A 无竞争加锁：轻量级锁（00）', d: 'A 在栈上建 Lock Record 备份原对象头，CAS 把对象头指向它，没有分配 monitor。', hl: [{p: 'L', i: 1, t: 'A'}], chg: ['mark', 'lr', 'thA'],
    s: {mark: MK.thin, lr: true, th: {A: TX('RUNNABLE'), B: TX('NEW')}}},
  {t: 'B 来抢锁：膨胀为重量级（10）', d: 'B 的 CAS 失败，JVM 分配 ObjectMonitor；A 为 Owner，B 进 EntryList。', hl: [{p: 'L', i: 6, t: 'B'}], chg: ['mark', 'mon', 'thB'],
    s: {mark: MK.heavy, mon: {owner: 'A', entry: ['B'], wait: []}, th: {A: TX('RUNNABLE'), B: TX('BLOCKED')}}},
  {t: 'A 条件未就绪，wait() 进 WaitSet', d: 'A 释锁进入 WaitSet，Owner 空出后 B 拿到锁。', hl: [{p: 'L', i: 2, t: 'A'}], chg: ['thA', 'thB'],
    s: {mark: MK.heavy, mon: {owner: 'B', entry: [], wait: ['A']}, th: {A: TX('WAITING'), B: TX('RUNNABLE')}}},
  {t: 'B 改 ready = true 并 notify()', d: 'A 被挪回 EntryList 变成 BLOCKED，等 B 退出同步块后重新抢锁。', hl: [{p: 'L', i: 7, t: 'B'}], chg: ['thA'],
    s: {mark: MK.heavy, mon: {owner: 'B', entry: ['A'], wait: []}, th: {A: TX('BLOCKED'), B: TX('RUNNABLE')}}},
  {t: 'B 退出，A 抢回锁并执行完成', d: 'monitor 三区都空了，但对象头仍指向它（使用中不降级）。', hl: [{p: 'L', i: 3, t: 'A'}, {p: 'L', i: 4, t: 'A'}], chg: ['thA', 'thB'],
    s: {mark: MK.heavy, mon: {owner: null, entry: [], wait: []}, th: {A: TX('TERMINATED'), B: TX('TERMINATED')}}},
  {t: '空闲后：JVM 异步回收 monitor', d: 'JDK 15 起后台线程回收闲置 monitor，原 Mark Word 写回对象头，回到无锁且 hashCode 仍在。', hl: [], chg: ['mark'],
    s: {mark: MK.hashed, th: {A: TX('TERMINATED'), B: TX('TERMINATED')}, v: ['ok', '一把锁完整走完：无锁 → 轻量级 → 重量级协作 → 空闲回收还原。']}}
];

/* ===================== 4.2 CAS 自旋 ===================== */
const CAS_CODE = [{id: 'U', lines: [
  'int v;',
  'do {',
  '  v = getIntVolatile(o, off);',
  '} while (!CAS(o, off, v, v + 1));'
]}];
function casStage(s, st) {
  const card = t => {
    const x = s[t];
    return '<div class="box lane-h' + chg(st, t) + '">' + th(t) +
      '<code class="reg">' + (x.v == null ? '—' : x.v + ' → ' + (x.v + 1)) + '</code>' +
      (x.r ? '<span class="chip ' + (x.r === 'ok' ? 'ok' : 'bad') + '" style="margin-left:auto">' + icon(x.r === 'ok' ? 'check' : 'x') + (x.r === 'ok' ? '成功' : '失败') + '</span>' : '') + '</div>';
  };
  return '<div class="stack-v"><div class="stat-bar' + chg(st, 'mem') + '"><span class="stat"><b>value = ' + s.mem + '</b></span><span class="note stat-r">volatile</span></div>' +
    '<div class="grid2">' + card('T1') + card('T2') + '</div>' + verdictHtml(s) + '</div>';
}
const CAS_STEPS = [
  {t: 'T1 读到 v = 5', d: '两个线程都要自增（正确结果应为 7）。T1 先读到最新值 5。', hl: [{p: 'U', i: 2, t: 'T1'}], chg: ['T1'],
    s: {mem: 5, T1: {v: 5}, T2: {}}},
  {t: 'T2 也读到 v = 5', d: 'T1 还没写回，T2 同样读到 5，开头和普通 count++ 一样。', hl: [{p: 'U', i: 2, t: 'T2'}], chg: ['T2'],
    s: {mem: 5, T1: {v: 5}, T2: {v: 5}}},
  {t: 'T1 执行 CAS(5 → 6)：成功', d: 'CPU 原子指令发现内存确实是 5，立刻改成 6。', hl: [{p: 'U', i: 3, t: 'T1'}], chg: ['mem', 'T1'],
    s: {mem: 6, T1: {v: 5, r: 'ok'}, T2: {v: 5}}},
  {t: 'T2 执行 CAS(5 → 6)：失败', d: '内存已是 6，不等于 T2 预期的 5，<b>拒绝写入</b>，避免覆盖 T1 的结果。', hl: [{p: 'U', i: 3, t: 'T2'}], chg: ['T2'],
    s: {mem: 6, T1: {v: 5, r: 'ok'}, T2: {v: 5, r: 'bad'}}},
  {t: 'T2 自旋重读，拿到最新值 6', d: '不加锁也不挂起，回到循环开头重新读一次。', hl: [{p: 'U', i: 2, t: 'T2'}], chg: ['T2'],
    s: {mem: 6, T1: {v: 5, r: 'ok'}, T2: {v: 6}}},
  {t: 'T2 执行 CAS(6 → 7)：成功', d: '预期值 6 和内存一致，成功改成 7。', hl: [{p: 'U', i: 3, t: 'T2'}], chg: ['mem', 'T2'],
    s: {mem: 7, T1: {v: 5, r: 'ok'}, T2: {v: 6, r: 'ok'}, v: ['ok', '全程无锁、不挂起，两次自增都生效；代价是竞争激烈时失败线程会空转 CPU。']}}
];

/* ===================== 4.3 ABA（2 张图） ===================== */
const ABA_PLAIN_CODE = [{id: 'P', lines: [
  'do {',
  '  old = top.get();',
  '  next = old.next;',
  '} while (!top.CAS(old, next));'
]}];
const ABA_STAMP_CODE = [{id: 'P', lines: [
  'do {',
  '  old = top.get(s); // 值+版本',
  '  next = old.next;',
  '} while (!top.CAS(old,next,s[0],s[0]+1));'
]}];
function abaStage(useStamp) {
  return function (s, st) {
    const node = n => '<span class="snode' + (s.bad === n ? ' bad' : '') + '" data-flip="sn-' + n + '">' + n + '</span>';
    const chain = s.stack.map((n, i) => '<span class="q-seg">' + (i ? '<span class="link" aria-hidden="true">→</span>' : '') + node(n) + '</span>').join('');
    const t1 = s.old ? '<div class="box lane-h' + chg(st, 'T1') + '">' + th('T1') +
      '<div class="kvrow"><code>old=' + s.old + '</code><code>next=' + s.next + '</code>' + (useStamp ? '<code>v=' + s.ms + '</code>' : '') + '</div></div>' : '';
    const t2 = s.held.length ? '<div class="box lane-h' + chg(st, 'T2') + '">' + th('T2') +
      '<div class="schain">' + s.held.map(n => '<span class="snode" data-flip="h-' + n + '">' + n + '</span>').join('') + '</div></div>' : '';
    return '<div class="stack-v"><div class="box' + chg(st, 'top') + '"><div class="schain"><span class="rk">top →</span>' + chain +
      (useStamp ? '<span class="chip" style="margin-left:auto">v' + s.stamp + '</span>' : '') + '</div></div>' +
      (t1 || t2 ? '<div class="' + (t1 && t2 ? 'grid2' : 'stack-v') + '">' + t1 + t2 + '</div>' : '') + verdictHtml(s) + '</div>';
  };
}
const ABA_PLAIN_STEPS = [
  {t: '起点：栈是 A → B → C', d: 'T1 准备弹出栈顶 A。', hl: [], s: {stack: ['A', 'B', 'C'], held: []}},
  {t: 'T1 读到 old = A，next = B，被切走', d: 'T1 记下“弹出 A 后新栈顶应是 B”，还没 CAS 就挂起。', hl: [{p: 'P', i: 1, t: 'T1'}, {p: 'P', i: 2, t: 'T1'}], chg: ['T1'],
    s: {stack: ['A', 'B', 'C'], held: [], old: 'A', next: 'B'}},
  {t: 'T2 连续弹出 A 和 B', d: 'T2 拿走了 A 和 B，栈里只剩 C。', hl: [], chg: ['top', 'T2'],
    s: {stack: ['C'], held: ['A', 'B'], old: 'A', next: 'B'}},
  {t: 'T2 又把 A 压回栈顶', d: '现在栈是 A → C，B 仍在 T2 手里。但栈顶又变回了 A。', hl: [], chg: ['top', 'T2'],
    s: {stack: ['A', 'C'], held: ['B'], old: 'A', next: 'B'}},
  {t: 'T1 回来 CAS(A → B)：居然成功了', d: '栈顶确实是 A，T1 把栈顶改成了早已不在栈里的 B！', hl: [{p: 'P', i: 3, t: 'T1'}], chg: ['top'],
    s: {stack: ['B', 'C'], held: ['B'], old: 'A', next: 'B', bad: 'B',
      v: ['bad', '栈被破坏：B 既在 T2 手里又成了栈顶。CAS 只比值是不是 A，看不出它离开又回来过。']}}
];
const ABA_STAMP_STEPS = [
  {t: '起点：栈 A → B → C，版本 v0', d: '每次修改栈顶，版本号都会加 1。', hl: [], s: {stack: ['A', 'B', 'C'], held: [], stamp: 0}},
  {t: 'T1 读到 old = A，next = B，版本 v0', d: 'T1 记下节点和版本号后被切走。', hl: [{p: 'P', i: 1, t: 'T1'}, {p: 'P', i: 2, t: 'T1'}], chg: ['T1'],
    s: {stack: ['A', 'B', 'C'], held: [], stamp: 0, old: 'A', next: 'B', ms: 0}},
  {t: 'T2 弹出 A、B 再压回 A（改了 3 次）', d: '栈顶又是 A，但版本号已经从 v0 涨到了 v3。', hl: [], chg: ['top', 'T2'],
    s: {stack: ['A', 'C'], held: ['B'], stamp: 3, old: 'A', next: 'B', ms: 0}},
  {t: 'T1 回来 CAS：版本不对，失败', d: '栈顶虽是 A，但版本 v3 ≠ v0，CAS 直接拒绝修改。', hl: [{p: 'P', i: 3, t: 'T1'}], chg: ['T1'],
    s: {stack: ['A', 'C'], held: ['B'], stamp: 3, old: 'A', next: 'B', ms: 0}},
  {t: 'T1 重读：old = A，next = C，版本 v3', d: '重新读到最新的 next 是 C 和最新版本 v3。', hl: [{p: 'P', i: 1, t: 'T1'}, {p: 'P', i: 2, t: 'T1'}], chg: ['T1'],
    s: {stack: ['A', 'C'], held: ['B'], stamp: 3, old: 'A', next: 'C', ms: 3}},
  {t: 'T1 再次 CAS：成功，栈顶变为 C', d: '引用和版本号都对上，版本号涨到 v4，B 没被误放回栈里。', hl: [{p: 'P', i: 3, t: 'T1'}], chg: ['top'],
    s: {stack: ['C'], held: ['B'], stamp: 4, old: 'A', next: 'C', ms: 3,
      v: ['ok', '同时比较“引用 + 版本号”，就能抓出偷偷改过又改回来的 ABA。']}}
];

/* ===================== 5.5 AQS 非公平 vs 公平（2 张图，单行顶部状态 + 紧凑队列节点） ===================== */
const AQS_NONFAIR_CODE = [{id: 'S', lines: [
  'lock(): if (CAS(0 → 1)) setOwner();',
  '        else acquire(1);',
  'tryAcquire: 持有者是自己 → state++',
  'acquireQueued:',
  '  虚拟 head, 入队, 前驱 SIGNAL, park',
  'release(): state 归 0 → unpark 后继'
]}];
const AQS_FAIR_CODE = [{id: 'S', lines: [
  'lock(): acquire(1); // 不插队',
  'tryAcquire:',
  '  if (state==0 && !hasQueuedPred())',
  '    CAS(0 → 1) 并设持有者',
  'acquireQueued: 抢锁成功 → setHead',
  'release(): state 归 0 → unpark 后继'
]}];
const aqN = (id, thread, ws) => ({id, thread, ws});
function aqsStage(s, st) {
  const q = s.q.map((n, i) => Object.assign({}, n, {tags: [].concat(i === 0 ? ['head'] : [], i === s.q.length - 1 ? ['tail'] : [])}));
  return '<div class="stack-v"><div class="stat-bar">' +
    '<span class="stat' + chg(st, 'state') + '"><b>state = ' + s.state + '</b></span>' +
    '<span class="stat-r' + chg(st, 'owner') + '">' + lockChip(s.owner) + '</span></div>' +
    '<div class="box"><div class="box-h">同步队列</div><div class="queue">' + qNodes(q, st, '空') + '</div></div>' +
    (s.focus ? tBar(s.focus, s.th, st) : '') + verdictHtml(s) + '</div>';
}
const AQS_NONFAIR_STEPS = [
  {t: 'T1 加锁并重入：state = 2', d: '首次 CAS 把 state 改 1；再次加锁发现持有者是自己，直接加到 2，不碰队列。', hl: [{p: 'S', i: 0, t: 'T1'}, {p: 'S', i: 2, t: 'T1'}], chg: ['state', 'owner'],
    s: {state: 2, owner: 'T1', q: []}},
  {t: 'T2 抢锁失败：建虚拟 head，入队并 park', d: '虚拟 head 替持锁者占位；T2 把前驱标成 <b>SIGNAL</b>（释锁时叫我），然后 park。', hl: [{p: 'S', i: 4, t: 'T2'}], chg: ['n-h0', 'n-n2'],
    s: {state: 2, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', 0)], focus: ['T2'], th: {T2: TX('WAITING', 'park')}}},
  {t: 'T3 也来抢锁：排在 T2 后面 park', d: 'T3 挂到队尾，把 T2 节点标成 SIGNAL 后睡下。', hl: [{p: 'S', i: 4, t: 'T3'}], chg: ['n-n2', 'n-n3'],
    s: {state: 2, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], focus: ['T2', 'T3'], th: {T2: TX('WAITING', 'park'), T3: TX('WAITING', 'park')}}},
  {t: 'T1 解锁一次：state 2 → 1（未完全释放）', d: '还剩 1 层重入，锁没放出来，不会叫醒任何人。', hl: [{p: 'S', i: 5, t: 'T1'}], chg: ['state'],
    s: {state: 1, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)]}},
  {t: 'T1 再解锁：state 归 0，唤醒 T2', d: '清空持有者，unpark 队头后继 T2。<b>T2 刚醒，还没拿到锁。</b>', hl: [{p: 'S', i: 5, t: 'T1'}], chg: ['state', 'owner', 'n-h0', 'thT2'],
    s: {state: 0, owner: null, q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], focus: ['T2'], th: {T2: TX('RUNNABLE', '刚被唤醒')}}},
  {t: '新来的 T4 直接 CAS 插队成功', d: '非公平锁不看队列，T4 趁 T2 还没抢到，CAS 0 → 1 直接拿走锁！', hl: [{p: 'S', i: 0, t: 'T4'}], chg: ['state', 'owner', 'thT4'],
    s: {state: 1, owner: 'T4', q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], focus: ['T4', 'T2'], th: {T4: TX('RUNNABLE', '插队拿锁'), T2: TX('RUNNABLE', '抢锁中')}}},
  {t: 'T2 白醒一次，重新 park', d: 'T2 抢锁失败，重新把前驱标 SIGNAL 睡回去。非公平锁吞吐高，代价是排队者可能饥饿。', hl: [{p: 'S', i: 4, t: 'T2'}], chg: ['n-h0', 'thT2'],
    s: {state: 1, owner: 'T4', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], focus: ['T2'], th: {T2: TX('WAITING', '重新 park')},
      v: ['bad', '非公平锁：T4 不用排队挂起直接抢走，T2 白醒一次。']}}
];
const AQS_FAIR_STEPS = [
  {t: '起点：T1 持有锁，T2、T3 在队列中等待', d: '公平锁的入队过程和非公平锁完全一致，关键分叉在“T1 放锁、T4 赶来”这一刻。', hl: [],
    s: {state: 1, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)]}},
  {t: 'T1 释放锁：state 归 0，唤醒 T2', d: '清空持有者并 unpark 队头后继 T2。', hl: [{p: 'S', i: 5, t: 'T1'}], chg: ['state', 'owner', 'n-h0', 'thT2'],
    s: {state: 0, owner: null, q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], focus: ['T2'], th: {T2: TX('RUNNABLE', '刚被唤醒')}}},
  {t: 'T4 赶来抢锁：先查队列有没有人', d: '公平锁入口不插队，<code>hasQueuedPredecessors()</code> 发现 T2 排在前面。', hl: [{p: 'S', i: 0, t: 'T4'}, {p: 'S', i: 2, t: 'T4'}], chg: ['thT4'],
    s: {state: 0, owner: null, q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], focus: ['T4'], th: {T4: TX('RUNNABLE', '前面有人')}}},
  {t: 'T4 放弃抢锁，排到队尾 park', d: 'T4 乖乖挂在 T3 后面并挂起，把锁留给早就排着的 T2。', hl: [{p: 'S', i: 2, t: 'T4'}], chg: ['n-n3', 'n-n4', 'thT4'],
    s: {state: 0, owner: null, q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', -1), aqN('n4', 'T4', 0)], focus: ['T4'], th: {T4: TX('WAITING', '队尾 park')}}},
  {t: 'T2 抢锁成功，成为新的 head', d: 'T2 把 state 改成 1，<code>setHead</code> 清空自己节点的 thread 成为新 head。', hl: [{p: 'S', i: 4, t: 'T2'}], chg: ['state', 'owner', 'n-n2'],
    s: {state: 1, owner: 'T2', q: [aqN('n2', null, -1), aqN('n3', 'T3', -1), aqN('n4', 'T4', 0)],
      v: ['ok', '公平锁只多了一个 hasQueuedPredecessors() 判断，杜绝插队、保证先来先得。']}}
];

/* ===================== 5.6 Condition：两条队列 ===================== */
const COND_CODE = [
  {id: 'C', title: '消费者 C1 / C2', lines: ['lock.lock();', 'while (count == 0) notEmpty.await();', 'takeItem(); count--;', 'lock.unlock();']},
  {id: 'P', title: '生产者 P', lines: ['lock.lock();', 'putItem(); count++;', 'notEmpty.signal();', 'lock.unlock();']}
];
function condStage(s, st) {
  const q = (title, list, key, empty) => '<div class="box' + chg(st, key) + '"><div class="box-h">' + title + '</div><div class="queue">' + qNodes(list, st, empty) + '</div></div>';
  const sync = s.sync.length ? [{id: 'hd', thread: null, tags: ['head']}].concat(s.sync.map(t => ({id: t, thread: t}))) : [];
  return '<div class="stack-v"><div class="stat-bar">' +
    '<span class="' + chg(st, 'owner').trim() + '">' + lockChip(s.owner) + '</span>' +
    '<span class="stat stat-r' + chg(st, 'count') + '"><b>count = ' + s.count + '</b></span></div>' +
    q('同步队列（等锁）', sync, 'sync', '空') +
    q('notEmpty 条件队列（等数据）', s.ne.map(t => ({id: t, thread: t})), 'ne', '空') + verdictHtml(s) + '</div>';
}
const COND_STEPS = [
  {t: 'C1 拿锁发现 count == 0', d: '缓冲区是空的，C1 准备进入等待。', hl: [{p: 'C', i: 0, t: 'C1'}, {p: 'C', i: 1, t: 'C1'}], chg: ['owner'],
    s: {owner: 'C1', count: 0, sync: [], ne: []}},
  {t: 'C1、C2 先后 await：释锁进条件队列', d: '调用 <code>notEmpty.await()</code> 后完全释放锁并 park，C1 和 C2 排进 <b>notEmpty 条件队列</b>。', hl: [{p: 'C', i: 1, t: 'C1'}], chg: ['owner', 'ne'],
    s: {owner: null, count: 0, sync: [], ne: ['C1', 'C2']}},
  {t: 'P 拿到锁，放入 1 个元素', d: '缓冲区 count 变成 1。', hl: [{p: 'P', i: 0, t: 'P'}, {p: 'P', i: 1, t: 'P'}], chg: ['owner', 'count'],
    s: {owner: 'P', count: 1, sync: [], ne: ['C1', 'C2']}},
  {t: 'P 调 notEmpty.signal()：C1 换了一条队', d: 'signal 把条件队列头节点 C1 <b>挪到同步队列队尾</b>。此时锁还在 P 手里，C1 仍在等待。', hl: [{p: 'P', i: 2, t: 'P'}], chg: ['sync', 'ne'],
    s: {owner: 'P', count: 1, sync: ['C1'], ne: ['C2']}},
  {t: 'P 解锁：唤醒同步队列里的 C1', d: 'P 释放锁并 unpark 同步队列队头后的 C1。', hl: [{p: 'P', i: 3, t: 'P'}], chg: ['owner'],
    s: {owner: null, count: 1, sync: ['C1'], ne: ['C2']}},
  {t: 'C1 抢回锁，从 await 返回取走元素', d: 'C1 拿回锁并消费元素；C2 仍安静睡在 notEmpty 里，没被白白惊动。', hl: [{p: 'C', i: 2, t: 'C1'}], chg: ['owner', 'count', 'sync'],
    s: {owner: 'C1', count: 0, sync: [], ne: ['C2'], v: ['ok', 'signal 只是把节点从条件队列移到同步队列；重新拿到锁后 await 才返回。']}}
];

/* ===================== 6.2 CountDownLatch（2 张图，顶部合入状态条） ===================== */
const LATCH_CODE = prop => [{id: 'Q', lines: [
  'tryAcquireShared: state == 0 ? 1 : -1',
  'tryReleaseShared: state 归 0 唤醒队头',
  'setHeadAndPropagate(node, r):',
  '  setHead(node);',
  prop ? '  if (r > 0) doReleaseShared();' : '  // 不调用 doReleaseShared()'
]}];
function latchStage(s, st) {
  const q = s.hid ? [{id: s.hid, thread: null, tags: ['head']}].concat(s.q.map(t => ({id: t, thread: t}))) : [];
  return '<div class="stack-v"><div class="stat-bar">' +
    '<span class="stat' + chg(st, 'state') + '"><b>state = ' + s.state + '</b></span>' +
    '<span class="stat-r lane-h">' + th('W1') + pill(s.w1) + th('W2') + pill(s.w2) + '</span></div>' +
    '<div class="box"><div class="box-h">同步队列</div><div class="queue">' + qNodes(q, st, '空') + '</div></div>' +
    (s.passed && s.passed.length ? '<div class="stat-bar"><span class="rk">已通过</span>' + s.passed.map(t => th(t)).join('') + '</div>' : '') +
    verdictHtml(s) + '</div>';
}
const LATCH_SHARE_STEPS = [
  {t: 'A、B、C 在 state = 2 时排队 await', d: 'tryAcquireShared 返回 -1，三个等待线程依次入队 park；W1、W2 正在干活。', hl: [{p: 'Q', i: 0, t: 'A'}],
    s: {state: 2, hid: 'h0', q: ['A', 'B', 'C'], w1: 'RUNNABLE', w2: 'RUNNABLE', passed: []}},
  {t: 'W1 countDown：state 2 → 1', d: '还没归零，谁也不唤醒，W1 减完就走。', hl: [{p: 'Q', i: 1, t: 'W1'}], chg: ['state'],
    s: {state: 1, hid: 'h0', q: ['A', 'B', 'C'], w1: 'TERMINATED', w2: 'RUNNABLE', passed: []}},
  {t: 'W2 countDown：state 归 0，叫醒队头 A', d: '归零后 AQS 只先唤醒 head 后面的第一个等待者 A。', hl: [{p: 'Q', i: 1, t: 'W2'}], chg: ['state', 'n-A'],
    s: {state: 0, hid: 'h0', q: ['A', 'B', 'C'], w1: 'TERMINATED', w2: 'TERMINATED', passed: []}},
  {t: 'A 通过并传播，接着叫醒 B', d: 'A 看到返回 1 > 0，成为新 head 后立刻调 <code>doReleaseShared</code> 叫醒 B。', hl: [{p: 'Q', i: 3, t: 'A'}, {p: 'Q', i: 4, t: 'A'}], chg: ['n-A', 'n-B'],
    s: {state: 0, hid: 'A', q: ['B', 'C'], w1: 'TERMINATED', w2: 'TERMINATED', passed: ['A']}},
  {t: 'B 通过，再接着叫醒 C', d: 'B 同样成为新 head 并继续向后传播。', hl: [{p: 'Q', i: 4, t: 'B'}], chg: ['n-B', 'n-C'],
    s: {state: 0, hid: 'B', q: ['C'], w1: 'TERMINATED', w2: 'TERMINATED', passed: ['A', 'B']}},
  {t: 'C 通过，队列清空', d: '一次归零像多米诺骨牌一样，让所有等待者陆续醒来。', hl: [{p: 'Q', i: 0, t: 'C'}], chg: ['n-C'],
    s: {state: 0, hid: 'C', q: [], w1: 'TERMINATED', w2: 'TERMINATED', passed: ['A', 'B', 'C'],
      v: ['ok', '共享模式的核心：每个通过的节点若发现还有剩余许可，就负责叫醒下一个。']}}
];
const LATCH_NOPROP_STEPS = [
  {t: '起点：W1 已减到 state = 1，A、B、C 在排队', d: '接下来看如果共享节点拿到资源后<b>不向后传播</b>会怎样。', hl: [],
    s: {state: 1, hid: 'h0', q: ['A', 'B', 'C'], w1: 'TERMINATED', w2: 'RUNNABLE', passed: []}},
  {t: 'W2 countDown：state 归 0，只叫醒队头 A', d: '<code>releaseShared</code> 只负责唤醒 head 后的第一个节点 A。', hl: [{p: 'Q', i: 1, t: 'W2'}], chg: ['state', 'n-A'],
    s: {state: 0, hid: 'h0', q: ['A', 'B', 'C'], w1: 'TERMINATED', w2: 'TERMINATED', passed: []}},
  {t: 'A 通过后直接离开，不管后面的 B 和 C', d: 'A 设为新 head 后，没有调用 <code>doReleaseShared</code>。', hl: [{p: 'Q', i: 3, t: 'A'}, {p: 'Q', i: 4, t: 'A'}], chg: ['n-A'],
    s: {state: 0, hid: 'A', q: ['B', 'C'], w1: 'TERMINATED', w2: 'TERMINATED', passed: ['A']}},
  {t: 'B 和 C 永远卡死在队列里', d: 'state 早就归 0 了，再也不会有线程调用 countDown，没人来唤醒它们。', hl: [{p: 'Q', i: 4, t: 'A'}],
    s: {state: 0, hid: 'A', q: ['B', 'C'], w1: 'TERMINATED', w2: 'TERMINATED', passed: ['A'],
      v: ['bad', '这就是共享模式必须做“唤醒传播”的原因：一次释放要能接力放行整条队列。']}}
];

/* ===================== 7.3 / 7.4 / 7.6 线程池（3 张极简分步图） ===================== */
function poolFlowHtml(hit, vals, policy) {
  const rows = [
    ['线程数 < core(2)？', '新建核心线程'],
    ['队列未满(容量 3)？', '进入阻塞队列'],
    ['线程数 < max(4)？', '新建非核心线程'],
    ['线程与队列全满', policy || 'AbortPolicy 抛异常']
  ];
  return '<ol class="flow">' + rows.map((r, idx) => {
    const k = idx + 1;
    const cls = !hit ? '' : k < hit ? 'no' : k === hit ? 'yes' : 'skip';
    const v = vals && vals[idx];
    const badge = v ? '<span class="v">' + esc(v) + icon(cls === 'yes' ? 'check' : 'x') + '</span>' : '';
    return '<li class="' + cls + '"><div class="q"><span>' + '①②③④'.charAt(idx) + ' ' + r[0] + '</span>' + badge + '</div>' +
      (cls === 'yes' ? '<span class="a">→ ' + r[1] + '</span>' : '') + '</li>';
  }).join('') + '</ol>';
}
function poolRightHtml(s, st) {
  const wk = w => '<div class="wk' + (w.gone ? ' gone' : '') + '" data-flip="pw-' + w.id + '"><div class="wk-h"><b>' + w.id + '</b>' + (w.st ? pill(w.st) : '') + '</div><div class="st">' + w.body + '</div></div>';
  let slots = '';
  for (let i = 0; i < 3; i++) {
    const t = s.q[i];
    slots += '<span class="slot">' + (t ? '<span class="task' + (s.hl && s.hl.includes(t) ? ' new' : '') + '" data-flip="pt-' + t + '">' + t + '</span>' : '') + '</span>';
  }
  const activeW = s.w.filter(x => !x.gone).length;
  return '<div class="stack-v">' +
    '<div class="box' + chg(st, 'w') + '"><div class="box-h">工作线程<span class="cnt">' + activeW + ' / 4</span></div><div class="workers">' + s.w.map(wk).join('') + '</div></div>' +
    '<div class="box' + chg(st, 'q') + '"><div class="box-h">阻塞队列<span class="cnt">' + s.q.length + ' / 3</span></div><div class="slotsq">' + slots + '</div></div>' +
    (s.caller ? '<div class="box' + chg(st, 'caller') + '"><div class="caller">' + th('main') + '<span>' + s.caller + '</span></div></div>' : '') +
    (s.rej && s.rej.length ? '<div class="box' + chg(st, 'rej') + '"><div class="rej">' + s.rej.map(x => '<span class="task">' + icon('x') + ' ' + x + '</span>').join('') + '</div></div>' : '') +
    verdictHtml(s) + '</div>';
}
function poolSubmitStage(s, st) {
  return '<div class="pool-grid"><div class="box"><div class="box-h"><code>execute(' + s.cur + ')</code></div>' + poolFlowHtml(s.hit, s.vals, s.policy) + '</div>' + poolRightHtml(s, st) + '</div>';
}
const POOL_SUBMIT_STEPS = [
  {t: '提交 #1、#2：建核心线程直接跑', d: '当前线程数 < core(2)，先建核心线程 W1、W2 直接执行任务。', chg: ['w'],
    s: {cur: '#1, #2', hit: 1, vals: ['0→2 < 2'], hl: ['#1', '#2'],
      w: [{id: 'W1', body: '执行 #1'}, {id: 'W2', body: '执行 #2'}], q: []}},
  {t: '提交 #3、#4、#5：核心满了，先进队列', d: '注意：<b>不是马上扩非核心线程</b>，而是先放进容量为 3 的阻塞队列排队。', chg: ['q'],
    s: {cur: '#3 ~ #5', hit: 2, vals: ['2 < 2', '0→3 / 3'], hl: ['#3', '#4', '#5'],
      w: [{id: 'W1', body: '执行 #1'}, {id: 'W2', body: '执行 #2'}], q: ['#3', '#4', '#5']}},
  {t: '提交 #6、#7：队列满，扩非核心线程跑新任务', d: '队列 3/3 已满且线程数 < max(4)，新建 W3、W4 <b>直接执行 #6、#7</b>，队列里的 #3~#5 继续排队。', chg: ['w'],
    s: {cur: '#6, #7', hit: 3, vals: ['2 < 2', '3 / 3', '2→4 < 4'], hl: ['#6', '#7'],
      w: [{id: 'W1', body: '执行 #1'}, {id: 'W2', body: '执行 #2'}, {id: 'W3', body: '执行 #6'}, {id: 'W4', body: '执行 #7'}],
      q: ['#3', '#4', '#5']}},
  {t: '提交 #8：线程和队列全满，触发拒绝策略', d: '4 个线程都在忙，3 格队列也满，默认 <code>AbortPolicy</code> 直接抛 <code>RejectedExecutionException</code>。', chg: ['rej'],
    s: {cur: '#8', hit: 4, vals: ['4 < 2', '3 / 3', '4 < 4'], hl: ['#8'],
      w: [{id: 'W1', body: '执行 #1'}, {id: 'W2', body: '执行 #2'}, {id: 'W3', body: '执行 #6'}, {id: 'W4', body: '执行 #7'}],
      q: ['#3', '#4', '#5'], rej: ['#8 抛异常'],
      v: ['ok', '记住顺序：核心线程 → 阻塞队列 → 非核心线程 → 拒绝策略。配无界队列时，第 3 步永远到不了。']}}
];

const POOL_CALLER_STEPS = [
  {t: '起点：线程与队列已全满，main 提交 #8', d: '核心 2 + 非核心 2 都在运行，队列 3/3 已满，此时拒绝策略设为 <code>CallerRunsPolicy</code>。',
    s: {cur: '#8', hit: 4, policy: 'CallerRunsPolicy', vals: ['4 < 2', '3 / 3', '4 < 4'],
      w: [{id: 'W1', body: '执行 #1'}, {id: 'W2', body: '执行 #2'}, {id: 'W3', body: '执行 #6'}, {id: 'W4', body: '执行 #7'}],
      q: ['#3', '#4', '#5'], caller: '调用 execute(#8)'}},
  {t: '触发 CallerRunsPolicy：main 自己执行 #8', d: '既不抛异常也不丢任务，直接把 #8 退回给提交方 <b>main 线程</b>自己跑。', chg: ['caller'],
    s: {cur: '#8', hit: 4, policy: 'CallerRunsPolicy', vals: ['4 < 2', '3 / 3', '4 < 4'],
      w: [{id: 'W1', body: '执行 #1'}, {id: 'W2', body: '执行 #2'}, {id: 'W3', body: '执行 #6'}, {id: 'W4', body: '执行 #7'}],
      q: ['#3', '#4', '#5'], caller: '亲自执行 #8（暂停提交）'}},
  {t: '反压生效：main 停下提交，池中线程消化队列', d: 'main 忙着跑 #8 时没法继续提交新任务；W1、W2 跑完后从队列取走 #3、#4，队列腾出空位。', chg: ['w', 'q'],
    s: {cur: '#8', hit: 4, policy: 'CallerRunsPolicy',
      w: [{id: 'W1', body: '取走 #3'}, {id: 'W2', body: '取走 #4'}, {id: 'W3', body: '执行 #6'}, {id: 'W4', body: '执行 #7'}],
      q: ['#5'], caller: '仍在执行 #8'}},
  {t: 'main 跑完 #8，恢复提交', d: '队列已有空位，系统不丢任务地扛过了突发峰值。', chg: ['caller'],
    s: {cur: '#9', hit: 2, policy: 'CallerRunsPolicy', vals: ['4 < 2', '1 / 3'],
      w: [{id: 'W1', body: '执行 #3'}, {id: 'W2', body: '执行 #4'}, {id: 'W3', body: '执行 #6'}, {id: 'W4', body: '执行 #7'}],
      q: ['#5'], caller: '恢复提交新任务',
      v: ['ok', '这就是“反压”：强迫提交方慢下来。注意若提交方是接口主线程，慢任务会拖慢接口响应。']}}
];

const POOL_REUSE_CODE = [{id: 'R', lines: [
  'while (task != null ||',
  '       (task = getTask()) != null) {',
  '  task.run(); // 直接 run，复用线程',
  '}',
  '// 线程 > core → poll(keepAlive)',
  '// 线程 ≤ core → take() 一直等'
]}];
const POOL_REUSE_STEPS = [
  {t: '复用：W1 跑完 #1，回循环取队列里的 #3', d: '工作线程不会跑完就销毁，而是调 <code>getTask()</code> 从队列取下一个直接 <code>run()</code>。', hl: [{p: 'R', i: 1, t: 'W1'}, {p: 'R', i: 2, t: 'W1'}], chg: ['w', 'q'],
    s: {w: [{id: 'W1', st: 'RUNNABLE', body: '取出 #3'}, {id: 'W2', st: 'RUNNABLE', body: '执行 #2'}, {id: 'W3', st: 'RUNNABLE', body: '执行 #6'}, {id: 'W4', st: 'RUNNABLE', body: '执行 #7'}],
      q: ['#4', '#5']}},
  {t: '队列空了：4 个线程 > core(2)，全部限时等', d: '代码里不标记谁是“核心线程”，只要当前总线程数 > 2，空闲线程都走 <code>poll(keepAliveTime)</code>。', hl: [{p: 'R', i: 4, t: 'W3'}], chg: ['w'],
    s: {w: [{id: 'W1', st: 'TIMED_WAITING', body: 'poll(3s)'}, {id: 'W2', st: 'TIMED_WAITING', body: 'poll(3s)'}, {id: 'W3', st: 'TIMED_WAITING', body: 'poll(3s)'}, {id: 'W4', st: 'TIMED_WAITING', body: 'poll(3s)'}],
      q: []}},
  {t: '超时回收：W3、W4 等满 3s 没任务，退出循环', d: '<code>poll()</code> 超时返回 null，<code>getTask()</code> 返回 null，跳出 while 循环销毁线程。', hl: [{p: 'R', i: 1, t: 'W3'}, {p: 'R', i: 4, t: 'W3'}], chg: ['w'],
    s: {w: [{id: 'W1', st: 'TIMED_WAITING', body: 'poll(3s)'}, {id: 'W2', st: 'TIMED_WAITING', body: 'poll(3s)'}, {id: 'W3', st: 'TERMINATED', body: '超时退出', gone: true}, {id: 'W4', st: 'TERMINATED', body: '超时退出', gone: true}],
      q: []}},
  {t: '降到 core(2)：剩下两个改用 take() 常驻', d: '线程数等于 corePoolSize，改调 <code>take()</code> 进入 <b>WAITING</b> 一直待命，不再回收。', hl: [{p: 'R', i: 5, t: 'W1'}], chg: ['w'],
    s: {w: [{id: 'W1', st: 'WAITING', body: 'take()'}, {id: 'W2', st: 'WAITING', body: 'take()'}], q: [],
      v: ['ok', '线程复用靠 while 循环取队列；空闲核心线程停在 take() 上，状态是 WAITING。']}}
];

/* ===================== 8.2 Future vs CompletableFuture（2 张图，时钟图标替代文字） ===================== */
const CF_FUTURE_CODE = [{id: 'M', lines: [
  'uf = pool.submit(user);    // 1.0s',
  'of = pool.submit(order);   // 1.4s',
  'user   = uf.get();         // 阻塞',
  'orders = of.get();         // 阻塞',
  'page   = merge(user, orders);',
  'doOtherWork();             // 0.6s'
]}];
const CF_ASYNC_CODE = [{id: 'M', lines: [
  'uf = supplyAsync(user, pool);',
  'of = supplyAsync(order, pool);',
  'pf = uf.thenCombine(of, merge);',
  'doOtherWork();             // 0.6s',
  'page = pf.join();          // 最后等'
]}];
const CF_SEG = {
  future: {main: [[0, 1.4, 'get() 阻塞', 'wait'], [1.4, 1.5, '合并', 'merge'], [1.5, 2.1, '其他工作', 'run']],
    'pool-1': [[0, 1.0, '用户服务', 'run']], 'pool-2': [[0, 1.4, '订单服务', 'run']]},
  cf: {main: [[0, 0.6, '其他工作', 'run'], [0.6, 1.5, 'join() 等待', 'wait']],
    'pool-1': [[0, 1.0, '用户服务', 'run']], 'pool-2': [[0, 1.4, '订单服务', 'run'], [1.4, 1.5, '合并', 'merge']]}
};
function cfStage(mode) {
  return function (s, st) {
    const T = 2.2, pc = x => (x / T * 100).toFixed(2) + '%';
    const lane = name => {
      const segs = CF_SEG[mode][name].filter(g => g[0] < s.now).map(g => {
        const end = Math.min(g[1], s.now);
        return '<span class="tl-seg ' + g[3] + '" style="left:' + pc(g[0]) + ';width:' + pc(end - g[0]) + '" title="' + g[2] + '">' + (end - g[0] >= 0.35 ? g[2] : '') + '</span>';
      }).join('');
      return '<div class="tl-row"><div class="tl-name"><b>' + name + '</b>' + pill(s.th[name]) + '</div><div class="tl-track">' + segs + '<i class="tl-now" style="left:' + pc(s.now) + '"></i></div></div>';
    };
    const ticks = [0, 0.5, 1, 1.5, 2].map(x => '<span style="left:' + pc(x) + '">' + x + 's</span>').join('');
    return '<div class="stack-v"><div class="box"><div class="box-h">' + ico('clock', '时刻') + '<code>' + s.now.toFixed(1) + 's</code>' +
      (s.res ? '<span class="chip ok" style="margin-left:auto">' + esc(s.res) + '</span>' : '') + '</div>' +
      '<div class="tl">' + lane('main') + lane('pool-1') + lane('pool-2') +
      '<div class="tl-row"><div></div><div class="tl-axis">' + ticks + '</div></div></div></div>' + verdictHtml(s) + '</div>';
  };
}
const CF_TH3 = (m, a, b) => ({main: m, 'pool-1': a, 'pool-2': b});
const CF_FUTURE_STEPS = [
  {t: 't = 0：提交两个并行查询', d: '用户服务（1.0s）和订单服务（1.4s）在线程池同时开始。', hl: [{p: 'M', i: 0, t: 'main'}, {p: 'M', i: 1, t: 'main'}],
    s: {now: 0, th: CF_TH3('RUNNABLE', 'RUNNABLE', 'RUNNABLE')}},
  {t: 'main 调 uf.get()：开始干等', d: '用户服务还没完，main 直接阻塞成 WAITING。', hl: [{p: 'M', i: 2, t: 'main'}],
    s: {now: 0.5, th: CF_TH3('WAITING', 'RUNNABLE', 'RUNNABLE')}},
  {t: 't = 1.0：用户返回，又卡在 of.get()', d: '订单服务还要 0.4s，main 继续干等。', hl: [{p: 'M', i: 3, t: 'main'}],
    s: {now: 1.0, th: CF_TH3('WAITING', 'TERMINATED', 'RUNNABLE')}},
  {t: 't = 1.5：main 亲自合并结果', d: '1.4s 两个结果齐了，main 花 0.1s 拼出页面。', hl: [{p: 'M', i: 4, t: 'main'}],
    s: {now: 1.5, th: CF_TH3('RUNNABLE', 'TERMINATED', 'TERMINATED'), res: 'Page 已合并'}},
  {t: 't = 2.1：main 才做完其他工作', d: '0.6s 的独立工作被拖到最后，总耗时 2.1s。', hl: [{p: 'M', i: 5, t: 'main'}],
    s: {now: 2.1, th: CF_TH3('TERMINATED', 'TERMINATED', 'TERMINATED'), res: 'Page 已合并',
      v: ['bad', '总耗时 2.1 秒：main 白等了 1.4 秒，没能把独立工作和查询并行起来。']}}
];
const CF_ASYNC_STEPS = [
  {t: 't = 0：提交两个并行查询', d: '两个服务同样在线程池同时开跑。', hl: [{p: 'M', i: 0, t: 'main'}, {p: 'M', i: 1, t: 'main'}],
    s: {now: 0, th: CF_TH3('RUNNABLE', 'RUNNABLE', 'RUNNABLE')}},
  {t: 'thenCombine 只登记回调，main 先干别的事', d: '不阻塞，main 趁两个查询在跑的同时先做 0.6s 其他工作。', hl: [{p: 'M', i: 2, t: 'main'}, {p: 'M', i: 3, t: 'main'}],
    s: {now: 0.4, th: CF_TH3('RUNNABLE', 'RUNNABLE', 'RUNNABLE')}},
  {t: 't = 0.6：做完别的事才调 join() 等结果', d: '手头没事可做时才进入等待。', hl: [{p: 'M', i: 4, t: 'main'}],
    s: {now: 0.6, th: CF_TH3('WAITING', 'RUNNABLE', 'RUNNABLE')}},
  {t: 't = 1.4：订单返回，pool-2 顺手完成合并', d: '两个都齐了，刚跑完订单的 <b>pool-2</b> 自动接力执行合并回调。', hl: [{p: 'M', i: 2, t: 'pool-2'}],
    s: {now: 1.45, th: CF_TH3('WAITING', 'TERMINATED', 'RUNNABLE'), res: '合并中'}},
  {t: 't = 1.5：合并完成，join() 返回', d: '总共只花 1.5 秒，比立即 get() 省下整整 0.6 秒。', hl: [{p: 'M', i: 4, t: 'main'}],
    s: {now: 1.5, th: CF_TH3('TERMINATED', 'TERMINATED', 'TERMINATED'), res: 'Page 已合并',
      v: ['ok', '总耗时 1.5 秒：main 并行做完了独立工作，合并也由完成查询的线程自动接力。']}}
];

/* ===================== 9.3 ThreadLocal 引用链（2 张图，去冗余代码标题） ===================== */
const TL_LEAK_CODE = [{id: 'H', lines: [
  'void handle(Request req) {',
  '  var tl = new ThreadLocal<User>();',
  '  tl.set(loadUser(req));',
  '} // 方法结束，局部 tl 消失',
  '// …… 发生 GC',
  '// 线程 W 回到线程池复用'
]}];
const TL_REM_CODE = [{id: 'H', lines: [
  'void handle(Request req) {',
  '  var tl = new ThreadLocal<User>();',
  '  tl.set(loadUser(req));',
  '  try { process(); }',
  '  finally { tl.remove(); }',
  '}',
  '// …… 发生 GC'
]}];
function tlStage(uid) {
  return function (s) {
    const box = (x, y, w, h, title, sub, cls) => '<g class="rf-box ' + (cls || '') + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="9"/><text x="' + (x + w / 2) + '" y="' + (y + h / 2 - (sub ? 4 : -4)) + '" text-anchor="middle">' + title + '</text>' + (sub ? '<text class="sub" x="' + (x + w / 2) + '" y="' + (y + h / 2 + 14) + '" text-anchor="middle">' + sub + '</text>' : '') + '</g>';
    const edge = (d, cls) => '<path class="rf-e ' + cls + '" d="' + d + '" marker-end="url(#rf-a-' + uid + ')"/>';
    const tlCls = s.tl ? '' : 'gone', valCls = s.val === 'gone' ? 'gone' : s.val === 'leak' ? 'leak' : '';
    let svg = '<svg class="rf-svg" viewBox="0 0 300 274" role="img" aria-label="ThreadLocal 引用链"><defs><marker id="rf-a-' + uid + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="rf-m" d="M0 0L10 5L0 10z"/></marker></defs>';
    svg += box(2, 4, 96, 50, '局部变量 tl', '', s.stack ? '' : 'gone');
    svg += box(128, 4, 148, 50, 'ThreadLocal 对象', '', tlCls);
    svg += box(2, 96, 96, 50, '线程 W', '');
    svg += box(128, 96, 148, 50, 'ThreadLocalMap', 'W.threadLocals');
    if (s.entry) {
      svg += '<g class="rf-box ' + (s.val === 'leak' ? 'leak' : '') + '"><rect x="128" y="188" width="148" height="82" rx="9"/><text x="202" y="210" text-anchor="middle">Entry</text>' +
        '<text class="sub" x="140" y="232">key = ' + (s.tl ? 'ThreadLocal' : 'null') + '</text><text class="sub" x="140" y="254">value = User</text></g>';
    } else {
      svg += box(128, 188, 148, 82, 'Entry', '已移除', 'gone');
    }
    svg += box(2, 220, 96, 50, 'User 对象', '', valCls);
    if (s.stack) svg += edge('M98 29 H126', 'strong');
    if (s.entry && s.tl) svg += edge('M276 228 H296 V29 H278', 'weak');
    svg += edge('M98 121 H126', 'strong');
    if (s.entry) svg += edge('M202 146 V186', 'strong') + edge('M128 249 H100', 'strong');
    svg += '</svg>';
    return '<div class="stack-v"><div class="box">' + svg + '<div class="rf-key"><span><i class="rf-sw"></i>强引用</span><span><i class="rf-sw weak"></i>弱引用</span></div></div>' + verdictHtml(s) + '</div>';
  };
}
const TL_LEAK_STEPS = [
  {t: 'tl.set(user)：存进线程 W 的 Map', d: 'Entry 的 key 用<b>弱引用</b>指着 ThreadLocal，value 用<b>强引用</b>指着 User。', hl: [{p: 'H', i: 1, t: 'W'}, {p: 'H', i: 2, t: 'W'}],
    s: {stack: true, tl: true, entry: true, val: 'alive'}},
  {t: '方法返回：栈上局部变量 tl 消失', d: 'ThreadLocal 对象现在只剩下 Entry.key 这一条弱引用。', hl: [{p: 'H', i: 3, t: 'W'}],
    s: {stack: false, tl: true, entry: true, val: 'alive'}},
  {t: '发生 GC：弱引用指向的 key 被回收', d: 'key 变成 null，但 <code>W → Map → Entry → User</code> 这条<b>强引用链</b>完好无损。', hl: [{p: 'H', i: 4, t: 'W'}],
    s: {stack: false, tl: false, entry: true, val: 'leak'}},
  {t: 'W 回到线程池：User 对象一直泄漏', d: '线程池里的 W 不会销毁，只要不触发清理，这块 value 内存就一直占着。', hl: [{p: 'H', i: 5, t: 'W'}],
    s: {stack: false, tl: false, entry: true, val: 'leak', v: ['bad', '泄漏的是 value：强引用链从活着的线程 W 一路连到 User。']}}
];
const TL_REM_STEPS = [
  {t: 'tl.set(user)：存进线程 W 的 Map', d: '此时 W 的 Map 里有一条指向 User 的强引用。', hl: [{p: 'H', i: 1, t: 'W'}, {p: 'H', i: 2, t: 'W'}],
    s: {stack: true, tl: true, entry: true, val: 'alive'}},
  {t: 'finally 里调用 tl.remove()', d: '立刻从 Map 中删掉整个 Entry，切断线程到 User 的强引用。', hl: [{p: 'H', i: 4, t: 'W'}],
    s: {stack: true, tl: true, entry: false, val: 'alive'}},
  {t: '方法返回：局部变量 tl 消失', d: 'ThreadLocal 和 User 都没有任何强引用指着了。', hl: [{p: 'H', i: 5, t: 'W'}],
    s: {stack: false, tl: true, entry: false, val: 'alive'}},
  {t: 'GC 回收两个对象，Map 干干净净', d: '既不泄漏内存，也不会把脏数据串给 W 的下一个请求。', hl: [{p: 'H', i: 6, t: 'W'}],
    s: {stack: false, tl: false, entry: false, val: 'gone', v: ['ok', '无论 ThreadLocal 是否 static，在 finally 里 remove() 都能彻底断链。']}}
];

/* ===================== 10.5 死锁（2 张图，用锁图标 + 隐藏空等待盒） ===================== */
const DL_CODE = cross => [
  {id: 'T1', title: 'T1', lines: ['synchronized (a) {', '  sleep(100);', '  synchronized (b) { … }', '}']},
  {id: 'T2', title: 'T2', lines: cross ? ['synchronized (b) {', '  sleep(100);', '  synchronized (a) { … }', '}'] : ['synchronized (a) {', '  sleep(100);', '  synchronized (b) { … }', '}']}
];
const DL_JSTACK = 'Found one Java-level deadlock:\n"T1": waiting to lock b, held by "T2"\n"T2": waiting to lock a, held by "T1"';
function dlStage(s, st) {
  const lock = k => {
    const x = s.locks[k];
    return '<div class="zone ' + (x.owner ? 'z-owner' : '') + chg(st, 'lk' + k) + '"><div class="zk">' + icon(x.owner ? 'lock' : 'unlock') + k + '</div>' +
      '<div class="toks">' + (x.owner ? th(x.owner, 'own-' + k + x.owner) : '<span class="pill idle">空闲</span>') + '</div>' +
      (x.wait.length ? '<div class="toks"><span class="rk">等</span>' + x.wait.map(t => th(t, 'w-' + k + t)).join('') + '</div>' : '') + '</div>';
  };
  return '<div class="stack-v"><div class="grid2">' + lock('a') + lock('b') + '</div>' +
    (s.graph ? '<div class="box' + chg(st, 'graph') + '"><div class="wfg">' + s.graph + '</div></div>' : '') +
    (s.js ? '<pre class="js-pre">' + esc(s.js) + '</pre>' : '') + verdictHtml(s) + '</div>';
}
const DL_CROSS_STEPS = [
  {t: 'T1 拿到锁 a 并 sleep', d: 'T1 拿着 a 不放，进入短暂睡眠。', hl: [{p: 'T1', i: 0, t: 'T1'}, {p: 'T1', i: 1, t: 'T1'}], chg: ['lka'],
    s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: null, wait: []}}}},
  {t: 'T2 按相反顺序拿到锁 b', d: 'T2 先拿了 b，此时两把锁各被一个线程拿着。', hl: [{p: 'T2', i: 0, t: 'T2'}, {p: 'T2', i: 1, t: 'T2'}], chg: ['lkb'],
    s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: 'T2', wait: []}}}},
  {t: 'T1 去拿 b：被 T2 占着，带着 a 等待', d: 'T1 阻塞在 b 外面，手里却仍拿着 a（占有并等待）。', hl: [{p: 'T1', i: 2, t: 'T1'}], chg: ['lkb', 'graph'],
    s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: 'T2', wait: ['T1']}}, graph: th('T1') + ' 等 b → b 在 ' + th('T2') + ' 手里'}},
  {t: 'T2 去拿 a：被 T1 占着，形成死锁环', d: '双方互相拿着对方要的锁、谁也不先放，永远卡死。', hl: [{p: 'T2', i: 2, t: 'T2'}], chg: ['lka', 'graph'],
    s: {locks: {a: {owner: 'T1', wait: ['T2']}, b: {owner: 'T2', wait: ['T1']}},
      graph: th('T1') + ' 等 b → ' + th('T2') + ' 等 a → 回到 ' + th('T1'), js: DL_JSTACK,
      v: ['bad', '循环等待形成，jstack 会直接打印 Found one Java-level deadlock。']}}
];
const DL_ORDER_STEPS = [
  {t: 'T1 按约定先拿到锁 a', d: '两个线程统一约定：都先拿 a，再拿 b。', hl: [{p: 'T1', i: 0, t: 'T1'}, {p: 'T1', i: 1, t: 'T1'}], chg: ['lka'],
    s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: null, wait: []}}}},
  {t: 'T2 也先拿 a：两手空空地排队', d: 'T2 阻塞在 a 外，但手里没拿任何锁，不会挡住 T1。', hl: [{p: 'T2', i: 0, t: 'T2'}], chg: ['lka', 'graph'],
    s: {locks: {a: {owner: 'T1', wait: ['T2']}, b: {owner: null, wait: []}}, graph: th('T2') + ' 等 a → a 在 ' + th('T1') + ' 手里（T1 不等任何人）'}},
  {t: 'T1 顺利拿到 b，用完依次释放', d: 'b 没人占，T1 跑完释放 b 和 a，a 空出来了。', hl: [{p: 'T1', i: 2, t: 'T1'}, {p: 'T1', i: 3, t: 'T1'}], chg: ['lka', 'lkb'],
    s: {locks: {a: {owner: null, wait: ['T2']}, b: {owner: null, wait: []}}, graph: th('T2') + ' 等 a → a 已空闲'}},
  {t: 'T2 依次拿到 a 和 b，顺利完成', d: '全程没有成环，两个线程都正常结束。', hl: [{p: 'T2', i: 0, t: 'T2'}, {p: 'T2', i: 2, t: 'T2'}], chg: ['lka', 'lkb'],
    s: {locks: {a: {owner: 'T2', wait: []}, b: {owner: 'T2', wait: []}},
      v: ['ok', '按统一顺序加锁（如转账先锁 ID 小的账户），彻底破坏循环等待条件。']}}
];

/* ===================== 11.1 循环打印 ABC（2 张图，顶部合入单条状态栏） ===================== */
const ABC_ALL_CODE = [{id: 'X', lines: [
  'synchronized (LOCK) {',
  '  while (state != myTurn) LOCK.wait();',
  '  print(ch);',
  '  state = (state + 1) % 3;',
  '  LOCK.notifyAll();',
  '}'
]}];
const ABC_COND_CODE = [{id: 'X', lines: [
  'lock.lock();',
  'while (state != id) conds[id].await();',
  'print(ch);',
  'state = (id + 1) % 3;',
  'conds[state].signal();',
  'lock.unlock();'
]}];
function abcStage(isCond) {
  return function (s, st) {
    const top = '<div class="stat-bar">' +
      '<span class="stat' + chg(st, 'state') + '"><b>state = ' + s.state + '</b><span class="note">(' + ['A', 'B', 'C'][s.state] + ')</span></span>' +
      '<span class="stat' + chg(st, 'out') + '"><code>' + (s.out || '—') + '</code></span>' +
      '<span class="chip ' + (s.waste ? 'warn' : 'ok') + ' stat-r">白醒 ' + s.waste + ' 次</span></div>';
    const mid = isCond
      ? '<div class="box"><div class="zones4">' +
        zone('锁', s.owner ? [s.owner] : [], 'z-owner', 'own', 'lock') + zone('同步队列', s.sync, 'z-entry', 'sq') +
        zone('conds[0]', s.c[0], 'z-wait', 'c0') + zone('conds[1]', s.c[1], 'z-wait', 'c1') + zone('conds[2]', s.c[2], 'z-wait', 'c2') + '</div></div>'
      : '<div class="box">' + zones(s.mon) + '</div>';
    return '<div class="stack-v">' + top + mid + verdictHtml(s) + '</div>';
  };
}
const ABC_ALL_STEPS = [
  {t: 'A 打印，notifyAll 把 B 和 C 全叫醒', d: '其实只有 B 该醒，但 notifyAll 把 WaitSet 里所有人全挪到 EntryList。', hl: [{p: 'X', i: 2, t: 'A'}, {p: 'X', i: 4, t: 'A'}], chg: ['state', 'out'],
    s: {state: 1, out: 'A', waste: 0, mon: {owner: 'A', entry: ['B', 'C'], wait: []}}},
  {t: 'C 抢先拿到锁：没轮到，白醒 1 次', d: 'C 发现 state = 1 不是自己，只能又睡回 WaitSet。', hl: [{p: 'X', i: 1, t: 'C'}], chg: ['out'],
    s: {state: 1, out: 'A', waste: 1, mon: {owner: null, entry: ['B', 'A'], wait: ['C']}}},
  {t: 'B 抢到锁打印，又 notifyAll 叫醒所有人', d: 'B 把 state 改成 2，又把 A 和 C 全挪到 EntryList。', hl: [{p: 'X', i: 2, t: 'B'}, {p: 'X', i: 4, t: 'B'}], chg: ['state', 'out'],
    s: {state: 2, out: 'A B', waste: 1, mon: {owner: 'B', entry: ['A', 'C'], wait: []}}},
  {t: 'A 抢先拿到锁：没轮到，白醒 2 次', d: 'A 检查条件不对，又得睡回去。', hl: [{p: 'X', i: 1, t: 'A'}], chg: ['out'],
    s: {state: 2, out: 'A B', waste: 2, mon: {owner: null, entry: ['C'], wait: ['A']}}},
  {t: 'C 终于打印，一轮白醒 2 次', d: '逻辑正确，但每次 notifyAll 都有无关线程白跑一趟。', hl: [{p: 'X', i: 2, t: 'C'}], chg: ['out'],
    s: {state: 0, out: 'A B C', waste: 2, mon: {owner: 'C', entry: [], wait: ['A']},
      v: ['bad', '打印 3 个字母白醒 2 次；线程越多，无效唤醒和锁竞争越严重。']}}
];
const ABC_COND_STEPS = [
  {t: '起点：B、C 各自等在专属条件队列上', d: 'B 在 <code>conds[1]</code>，C 在 <code>conds[2]</code>，互不混在一起。', hl: [{p: 'X', i: 1, t: 'A'}],
    s: {state: 0, out: '', waste: 0, owner: 'A', sync: [], c: [[], ['B'], ['C']]}},
  {t: 'A 打印，conds[1].signal() 只叫醒 B', d: '只把 B 挪到同步队列，C 继续安静睡着。', hl: [{p: 'X', i: 2, t: 'A'}, {p: 'X', i: 4, t: 'A'}], chg: ['state', 'out'],
    s: {state: 1, out: 'A', waste: 0, owner: 'A', sync: ['B'], c: [[], [], ['C']]}},
  {t: 'A 解锁去 conds[0]，B 直接拿锁', d: '同步队列里只有 B，没有无关线程争抢。', hl: [{p: 'X', i: 5, t: 'A'}],
    s: {state: 1, out: 'A', waste: 0, owner: 'B', sync: [], c: [['A'], [], ['C']]}},
  {t: 'B 打印，conds[2].signal() 只叫醒 C', d: '精准通知 C，A 纹丝不动。', hl: [{p: 'X', i: 2, t: 'B'}, {p: 'X', i: 4, t: 'B'}], chg: ['state', 'out'],
    s: {state: 2, out: 'A B', waste: 0, owner: 'B', sync: ['C'], c: [['A'], [], []]}},
  {t: 'C 打印，conds[0].signal() 叫醒 A', d: '一轮走完，每次唤醒都正好是下一个该干活的线程。', hl: [{p: 'X', i: 2, t: 'C'}, {p: 'X', i: 4, t: 'C'}], chg: ['state', 'out'],
    s: {state: 0, out: 'A B C', waste: 0, owner: 'C', sync: ['A'], c: [[], ['B'], []],
      v: ['ok', '打印 3 个字母，白醒 0 次：这就是一把锁配多个 Condition 的价值。']}}
];

/* ===================== 注册表（41 个单实验演示） ===================== */
const DEMOS = {
  statemachine: {code: SM_LOCK_CODE, steps: SM_LOCK_STEPS, stage: smLockStage},
  'statemachine-park': {code: SM_PARK_CODE, steps: SM_PARK_STEPS, stage: smParkStage},
  'statemachine-wait': {code: SM_WAIT_CODE, steps: SM_WAIT_STEPS, stage: smWaitStage},
  interruptdemo: {code: IT_KEEP_CODE, steps: IT_KEEP_STEPS, stage: itStage},
  'interruptdemo-drop': {code: IT_DROP_CODE, steps: IT_DROP_STEPS, stage: itStage},
  race: {code: RACE_CODE, steps: RACE_STEPS, stage: raceStage},
  'race-sync': {code: RACE_SYNC_CODE, steps: RACE_SYNC_STEPS, stage: raceStage},
  min2: {code: M2_CODE, steps: M2_STEPS, stage: m2Stage},
  visibility: {code: VIS_PLAIN_CODE, steps: VIS_PLAIN_STEPS, stage: visStage},
  'visibility-vol': {code: VIS_VOL_CODE, steps: VIS_VOL_STEPS, stage: visStage},
  hb: {steps: HB_VOL_STEPS, stage: hbStage('vol')},
  'hb-plain': {steps: HB_PLAIN_STEPS, stage: hbStage('plain')},
  dcl: {code: DCL_CODE(false), steps: DCL_PLAIN_STEPS, stage: dclStage},
  'dcl-vol': {code: DCL_CODE(true), steps: DCL_VOL_STEPS, stage: dclStage},
  bytecode: {code: BC_CODE, steps: BC_OK_STEPS, stage: bcStage},
  'bytecode-ex': {code: BC_CODE, steps: BC_EX_STEPS, stage: bcStage},
  monitordemo: {code: MD_CODE, steps: MD_STEPS, stage: mdStage},
  notifydemo: {code: NT_CODE(false), steps: NT_ONE_STEPS, stage: ntStage},
  'notifydemo-all': {code: NT_CODE(true), steps: NT_ALL_STEPS, stage: ntStage},
  markword: {steps: MW_STEPS, stage: mwStage},
  upgrade: {steps: UP_STEPS, stage: upStage},
  lifecycle: {code: LC_CODE, steps: LC_STEPS, stage: lcStage},
  cas: {code: CAS_CODE, steps: CAS_STEPS, stage: casStage},
  aba: {code: ABA_PLAIN_CODE, steps: ABA_PLAIN_STEPS, stage: abaStage(false)},
  'aba-stamp': {code: ABA_STAMP_CODE, steps: ABA_STAMP_STEPS, stage: abaStage(true)},
  aqs: {code: AQS_NONFAIR_CODE, steps: AQS_NONFAIR_STEPS, stage: aqsStage},
  'aqs-fair': {code: AQS_FAIR_CODE, steps: AQS_FAIR_STEPS, stage: aqsStage},
  cond: {code: COND_CODE, steps: COND_STEPS, stage: condStage},
  latch: {code: LATCH_CODE(true), steps: LATCH_SHARE_STEPS, stage: latchStage},
  'latch-noprop': {code: LATCH_CODE(false), steps: LATCH_NOPROP_STEPS, stage: latchStage},
  pool: {steps: POOL_SUBMIT_STEPS, stage: poolSubmitStage},
  'pool-caller': {steps: POOL_CALLER_STEPS, stage: poolSubmitStage},
  'pool-reuse': {code: POOL_REUSE_CODE, steps: POOL_REUSE_STEPS, stage: poolRightHtml},
  cf: {code: CF_FUTURE_CODE, steps: CF_FUTURE_STEPS, stage: cfStage('future')},
  'cf-async': {code: CF_ASYNC_CODE, steps: CF_ASYNC_STEPS, stage: cfStage('cf')},
  tlref: {code: TL_LEAK_CODE, steps: TL_LEAK_STEPS, stage: tlStage('leak')},
  'tlref-remove': {code: TL_REM_CODE, steps: TL_REM_STEPS, stage: tlStage('rem')},
  deadlock: {code: DL_CODE(true), steps: DL_CROSS_STEPS, stage: dlStage},
  'deadlock-order': {code: DL_CODE(false), steps: DL_ORDER_STEPS, stage: dlStage},
  abc: {code: ABC_ALL_CODE, steps: ABC_ALL_STEPS, stage: abcStage(false)},
  'abc-cond': {code: ABC_COND_CODE, steps: ABC_COND_STEPS, stage: abcStage(true)}
};
