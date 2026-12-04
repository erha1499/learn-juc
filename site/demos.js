/* ===================== 1.5 MonitorStateDemo 逐步执行 ===================== */
const ADDR = '<0x0000000697c1c210>';
const MD_CODE = [
  {id: 'waiter', title: '线程 waiter', lines: ['synchronized (lock) {', '    lock.wait();', '    System.out.println("waiter 被唤醒…");', '}']},
  {id: 'owner', title: '线程 owner', lines: ['synchronized (lock) {', '    sleep(3000);', '    lock.notify();', '    sleep(3000);', '}']},
  {id: 'blocked', title: '线程 blocked', lines: ['synchronized (lock) { }']}
];
function mdStage(s, st) {
  return '<div class="stack-v"><div class="box"><div class="box-h">对象 lock 的 ObjectMonitor</div>' + zones(s.mon) + '</div>' +
    '<div class="box"><div class="box-h">三个线程此刻的状态</div>' + thrTable(['waiter', 'owner', 'blocked'], s.th, st) + '</div>' +
    (s.out ? '<div class="box"><div class="box-h">对应程序输出</div><code style="font-size:12.5px">' + esc(s.out) + '</code></div>' : '') + '</div>';
}
function mdSteps() {
  const L = '- locked ' + ADDR, WTL = '- waiting to lock ' + ADDR, WON = '- waiting on ' + ADDR, RL = '- waiting to re-lock in wait() ' + ADDR;
  const N = TS('NEW', '', '还没执行到这里');
  return [
    {t: 'waiter 先拿到锁', d: 'waiter 进入同步块，成为 Owner。为了看清结构，这里直接画出了 ObjectMonitor；3.5 节会讲到，没有竞争时其实先用轻量级锁，调用 wait 的那一刻才会膨胀出 monitor。', hl: [{p: 'waiter', i: 0, t: 'waiter'}], chg: ['thwaiter'],
      s: {mon: {owner: 'waiter', entry: [], wait: []}, th: {waiter: TS('RUNNABLE', L, '持有锁'), owner: N, blocked: N}}},
    {t: 'waiter 调用 wait()：让出锁，进 WaitSet', d: 'waiter 把锁让出来，自己进入 <b>WaitSet</b>，状态变成 WAITING。Owner 空了。', hl: [{p: 'waiter', i: 1, t: 'waiter'}], chg: ['thwaiter'],
      s: {mon: {owner: null, entry: [], wait: ['waiter']}, th: {waiter: TS('WAITING', WON, '在 WaitSet 等通知'), owner: N, blocked: N}}},
    {t: 'owner 拿到锁，拿着锁睡觉', d: 'owner 成为 Owner 后调用 sleep(3000)。它的状态是 TIMED_WAITING，却仍然占着 Owner 的位置：<b>sleep 不释放锁</b>。', hl: [{p: 'owner', i: 0, t: 'owner'}, {p: 'owner', i: 1, t: 'owner'}], chg: ['thowner'],
      s: {mon: {owner: 'owner', entry: [], wait: ['waiter']}, th: {waiter: TS('WAITING', WON, '在 WaitSet 等通知'), owner: TS('TIMED_WAITING', L, '在 sleep，但仍持有锁'), blocked: N}}},
    {t: 'blocked 来抢锁：进 EntryList', d: 'blocked 抢不到锁，进入 <b>EntryList</b>，状态 BLOCKED。这一刻正是程序输出的“阶段一”。', hl: [{p: 'blocked', i: 0, t: 'blocked'}], chg: ['thblocked'],
      s: {mon: {owner: 'owner', entry: ['blocked'], wait: ['waiter']}, out: '阶段一  owner=TIMED_WAITING  blocked=BLOCKED  waiter=WAITING', th: {waiter: TS('WAITING', WON, '在 WaitSet 等通知'), owner: TS('TIMED_WAITING', L, '在 sleep，但仍持有锁'), blocked: TS('BLOCKED', WTL, '在 EntryList 等锁')}}},
    {t: 'owner 调用 notify()：waiter 被挪回 EntryList', d: 'notify 只是把 waiter 从 WaitSet 挪到 EntryList，<b>并没有把锁交给它</b>。waiter 从 WAITING 变成 BLOCKED，这就是“阶段二”。owner 接着又睡 3 秒，锁还在它手里。', hl: [{p: 'owner', i: 2, t: 'owner'}, {p: 'owner', i: 3, t: 'owner'}], chg: ['thwaiter'],
      s: {mon: {owner: 'owner', entry: ['blocked', 'waiter'], wait: []}, out: '阶段二  owner=TIMED_WAITING  blocked=BLOCKED  waiter=BLOCKED', th: {waiter: TS('BLOCKED', RL, '回到 EntryList 重新排队'), owner: TS('TIMED_WAITING', L, '在 sleep，但仍持有锁'), blocked: TS('BLOCKED', WTL, '在 EntryList 等锁')}}},
    {t: 'owner 退出同步块：锁空出来', d: 'owner 释放锁，并从 EntryList 叫醒一个线程。叫醒谁、谁先抢到，JVM 都不做保证。', hl: [{p: 'owner', i: 4, t: 'owner'}], chg: ['thowner'],
      s: {mon: {owner: null, entry: ['blocked', 'waiter'], wait: []}, th: {waiter: TS('BLOCKED', RL, '正在抢锁'), owner: TS('TERMINATED', '', '线程结束'), blocked: TS('BLOCKED', WTL, '正在抢锁')}}},
    {t: 'blocked 先抢到了锁', d: '这次是 blocked 先抢到（再运行一次也可能是 waiter）。它的同步块是空的，马上就退出了。', hl: [{p: 'blocked', i: 0, t: 'blocked'}], chg: ['thblocked'],
      s: {mon: {owner: 'blocked', entry: ['waiter'], wait: []}, th: {waiter: TS('BLOCKED', RL, '还在等锁'), owner: TS('TERMINATED', '', '线程结束'), blocked: TS('RUNNABLE', L, '持有锁')}}},
    {t: 'waiter 重新拿到锁，从 wait() 返回', d: 'waiter 抢到锁，从 wait() 的下一行继续，打印出程序输出的最后一行。', hl: [{p: 'waiter', i: 2, t: 'waiter'}], chg: ['thwaiter'],
      s: {mon: {owner: 'waiter', entry: [], wait: []}, out: 'waiter 被唤醒并重新拿到了锁', th: {waiter: TS('RUNNABLE', L, '持有锁'), owner: TS('TERMINATED', '', '线程结束'), blocked: TS('TERMINATED', '', '线程结束')}}}
  ];
}

/* ===================== 1.6 线程状态机 ===================== */
const SMN = {NEW: [115, 54, 150], RUNNABLE: [380, 54, 150], TERMINATED: [645, 54, 150], BLOCKED: [140, 236, 150], WAITING: [380, 236, 150], TIMED_WAITING: [620, 236, 170]};
const SME = {
  NR: 'M190 54 H305', RX: 'M455 54 H570',
  RB: 'M330 78 L170 212', BR: 'M195 212 L350 78',
  RW: 'M370 78 V212', WR: 'M390 212 V78',
  RT: 'M410 78 L585 212', TR: 'M610 212 L432 78',
  WB: 'M305 244 H215', TB: 'M620 260 C620 292 140 292 140 260'
};
const SM_JS = {NEW: '（还没有对应的系统线程）', RUNNABLE: 'java.lang.Thread.State: RUNNABLE', BLOCKED: 'BLOCKED (on object monitor)', TERMINATED: '（线程已结束，jstack 里看不到它）'};
function smJs(st, via) {
  if (st === 'WAITING') return via === 'park' ? 'WAITING (parking)' : 'WAITING (on object monitor)';
  if (st === 'TIMED_WAITING') return via === 'sleep' ? 'TIMED_WAITING (sleeping)' : 'TIMED_WAITING (on object monitor)';
  return SM_JS[st];
}
function smActions(st, via) {
  switch (st) {
    case 'NEW': return [['t.start()', 'RUNNABLE', null, 'NR', 'start() 让 JVM 创建一个内核线程，线程进入 RUNNABLE。RUNNABLE 同时包含操作系统里的“就绪”和“运行中”，Java 不区分这两者。']];
    case 'RUNNABLE': return [
      ['进入 synchronized，锁被别人占着', 'BLOCKED', null, 'RB', '抢 monitor 失败，进入 EntryList。<b>BLOCKED 只在等 synchronized 的锁时出现。</b>'],
      ['lock.wait()', 'WAITING', 'wait', 'RW', '释放锁，进入对象的 WaitSet，等别人 notify。'],
      ['LockSupport.park()（比如等 ReentrantLock）', 'WAITING', 'park', 'RW', '被 park 挂起。等 ReentrantLock 的线程就是这个状态，jstack 显示 WAITING (parking)，<b>不是 BLOCKED</b>。'],
      ['other.join()', 'WAITING', 'join', 'RW', '等另一个线程结束。join 的底层是 while (isAlive()) wait(0)，所以它也是在一个对象的 monitor 上等待。'],
      ['Thread.sleep(100)', 'TIMED_WAITING', 'sleep', 'RT', '带超时地睡眠。注意：如果手里拿着锁，sleep 不会释放它。'],
      ['lock.wait(100)', 'TIMED_WAITING', 'waitn', 'RT', '带超时的 wait：释放锁，进 WaitSet，最多等 100 毫秒。'],
      ['run() 执行完', 'TERMINATED', null, 'RX', 'run 正常结束或抛出了没被捕获的异常，线程终止。']];
    case 'BLOCKED': return [['持锁线程释放了锁，抢到了', 'RUNNABLE', null, 'BR', '拿到 monitor，成为 Owner，回到 RUNNABLE。']];
    case 'WAITING':
      if (via === 'park') return [['别的线程 unpark(它)', 'RUNNABLE', null, 'WR', '拿到许可证，从 park 返回。'], ['被 interrupt()', 'RUNNABLE', null, 'WR', 'park 被中断时直接返回，不抛异常，也不清除中断标志。']];
      if (via === 'join') return [['被等待的线程结束了', 'RUNNABLE', null, 'WR', '线程结束时 JVM 会对它调用 notifyAll，join 随之返回。']];
      return [['别的线程 notify()', 'BLOCKED', 'relock', 'WB', '从 WaitSet 挪到 EntryList。它要<b>重新抢锁</b>，所以先变成 BLOCKED，不是直接 RUNNABLE。'], ['被 interrupt()', 'BLOCKED', 'relock', 'WB', '被中断也要先重新拿到锁，拿到后再从 wait() 抛出 InterruptedException。']];
    case 'TIMED_WAITING':
      if (via === 'sleep') return [['100 毫秒到了', 'RUNNABLE', null, 'TR', '睡够了，自动回到 RUNNABLE。'], ['被 interrupt()', 'RUNNABLE', null, 'TR', '从 sleep 中醒来，清除中断标志，并抛出 InterruptedException。']];
      return [['超时了', 'BLOCKED', 'relock', 'TB', '超时后同样要先重新抢锁，所以变成 BLOCKED。'], ['别的线程 notify()', 'BLOCKED', 'relock', 'TB', '被挪回 EntryList，变成 BLOCKED，等着重新抢锁。']];
    case 'TERMINATED': return [['再调用一次 t.start()', 'TERMINATED', null, null, '抛出 IllegalThreadStateException：一个线程对象只能 start 一次，状态不会变。'], ['new 一个新线程重来', 'NEW', null, null, '重新开始。']];
  }
  return [];
}
function stateMachine(root, cfg) {
  const S = {st: 'NEW', via: null, edge: null, msg: '线程对象刚 new 出来，还没调用 start()。点下面的操作，看它怎么在 6 种状态之间转换。', hist: ['NEW']};
  root.innerHTML = labTop(cfg) +
    '<div class="sm-wrap"></div><div class="narr" aria-live="polite"><p class="narr-t"></p><p class="narr-p"></p></div><div class="sm-acts"></div><ol class="sm-hist" aria-label="走过的状态"></ol>';
  const svgEl = () => {
    const nodes = Object.entries(SMN).map(([k, [cx, cy, w]]) => '<g class="sm-node' + (k === S.st ? ' cur' : '') + '"><rect x="' + (cx - w / 2) + '" y="' + (cy - 24) + '" width="' + w + '" height="48" rx="10"/><text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle">' + k + '</text></g>').join('');
    const edges = Object.entries(SME).map(([k, d]) => '<path class="sm-edge' + (k === S.edge ? ' on' : '') + '" d="' + d + '" marker-end="url(#' + (k === S.edge ? 'sm-a-on' : 'sm-a') + ')"/>').join('');
    return '<svg class="sm-svg" viewBox="0 0 760 316" role="img" aria-label="线程状态转换图，当前状态 ' + S.st + '"><defs><marker id="sm-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="sm-arrow" d="M0 0L10 5L0 10z"/></marker><marker id="sm-a-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="sm-arrow-on" d="M0 0L10 5L0 10z"/></marker></defs>' + edges + nodes +
      '<text class="sm-lbl" x="247" y="44" text-anchor="middle">start()</text><text class="sm-lbl" x="512" y="44" text-anchor="middle">run 结束</text><text class="sm-lbl" x="260" y="236" text-anchor="middle">notify</text><text class="sm-lbl" x="380" y="306" text-anchor="middle">wait(n) 超时 / notify</text></svg>';
  };
  const render = () => {
    $('.sm-wrap', root).innerHTML = svgEl();
    $('.narr-t', root).innerHTML = pill(S.st) + ' <code class="sm-js">' + esc(smJs(S.st, S.via)) + '</code>';
    $('.narr-p', root).innerHTML = S.msg;
    say($('.narr', root));
    $('.sm-acts', root).innerHTML = smActions(S.st, S.via).map((a, i) => '<button type="button" class="btn' + (i === 0 ? ' primary' : '') + '" data-i="' + i + '">' + esc(a[0]) + '</button>').join('');
    $('.sm-hist', root).innerHTML = S.hist.map((h, i) => '<li' + (i === S.hist.length - 1 ? ' class="now"' : '') + '>' + esc(h) + '</li>').join('');
  };
  root.addEventListener('click', e => {
    const b = e.target.closest('.sm-acts button');
    if (!b) return;
    const a = smActions(S.st, S.via)[+b.dataset.i];
    if (a[1] === 'NEW') { S.st = 'NEW'; S.via = null; S.edge = null; S.msg = a[4]; S.hist = ['NEW']; render(); return; }
    const was = S.st;
    S.st = a[1]; S.via = a[2] || (a[1] === 'WAITING' || a[1] === 'TIMED_WAITING' ? S.via : null); S.edge = a[3]; S.msg = a[4];
    if (was !== S.st) S.hist.push(S.st); else S.hist.push('(' + S.st + ')');
    if (S.hist.length > 9) S.hist = ['…'].concat(S.hist.slice(-8));
    render();
  });
  render();
}

/* ===================== 1.8 notify vs notifyAll ===================== */
const NT_CODE = v => [{id: 'X', title: 'A、B、C 三个线程都执行这段代码（myTurn 分别是 0、1、2）', lines: [
  'synchronized (lock) {',
  '    while (state != myTurn) {',
  '        lock.wait();',
  '    }',
  '    print(myName);',
  '    state = (state + 1) % 3;',
  v === 'one' ? '    lock.notify();       // 只叫醒一个' : '    lock.notifyAll();    // 叫醒全部',
  '}']}];
function ntStage(s, st) {
  return '<div class="stack-v"><div class="grid2"><div class="box kv' + chg(st, 'state') + '"><span class="rk">state（该谁打印）</span><b class="big">' + s.state + '</b><span class="note">' + ['轮到 A', '轮到 B', '轮到 C'][s.state] + '</span></div>' +
    '<div class="box kv' + chg(st, 'out') + '"><span class="rk">已经打印</span><b class="big" style="font-size:22px">' + (s.out || '—') + '</b></div></div>' +
    '<div class="box"><div class="box-h">对象 lock 的 monitor</div>' + zones(s.mon) + '</div>' + (s.v ? '<div class="verdict ' + s.v[0] + '">' + s.v[1] + '</div>' : '') + '</div>';
}
function ntSteps(v) {
  const X = 'X';
  const head = [
    {t: '起点：轮到 A，B 和 C 在 WaitSet 里等', d: 'state = 0，只有 A 的条件成立。B 和 C 先来过，发现没轮到自己，都 wait 进了 WaitSet。现在 A 是 Owner。', hl: [{p: X, i: 1, t: 'A'}],
      s: {state: 0, out: '', mon: {owner: 'A', entry: [], wait: ['B', 'C']}}},
    {t: 'A 打印 A，把 state 改成 1', d: '现在该轮到 B 了。A 要通知等待的人。', hl: [{p: X, i: 4, t: 'A'}, {p: X, i: 5, t: 'A'}], chg: ['state', 'out'],
      s: {state: 1, out: 'A', mon: {owner: 'A', entry: [], wait: ['B', 'C']}}}
  ];
  if (v === 'one') return head.concat([
    {t: 'A 调用 notify()：JVM 挑中了 C', d: 'notify 只叫醒一个线程，叫醒哪个由 JVM 决定。这次挑中了 C，可现在该轮到的是 B。', hl: [{p: X, i: 6, t: 'A'}],
      s: {state: 1, out: 'A', mon: {owner: 'A', entry: ['C'], wait: ['B']}}},
    {t: 'A 退出，C 抢到锁', d: 'A 释放锁，EntryList 里只有 C，C 成为 Owner，回到 while 检查条件。', hl: [{p: X, i: 7, t: 'A'}, {p: X, i: 1, t: 'C'}],
      s: {state: 1, out: 'A', mon: {owner: 'C', entry: [], wait: ['B']}}},
    {t: 'C 发现没轮到自己，又睡回去', d: 'state = 1 不等于 C 的 2，C 再次 wait。它没有调用 notify，因为它根本没走到那一行。', hl: [{p: X, i: 2, t: 'C'}],
      s: {state: 1, out: 'A', mon: {owner: null, entry: [], wait: ['B', 'C']}}},
    {t: 'A 下一轮回来，也没轮到它：全员卡死', d: 'A 的循环进入下一轮，state = 1 不等于 0，A 也 wait 了。三个线程全在 WaitSet 里，没有任何线程会再调用 notify。<b>B 明明该打印了，却永远等不到通知。</b>', hl: [{p: X, i: 2, t: 'A'}],
      s: {state: 1, out: 'A', mon: {owner: null, entry: [], wait: ['B', 'C', 'A']}, v: ['bad', '程序卡死：jstack 里三个线程都是 WAITING (on object monitor)，等在同一个对象上。线程数 ≥ 3 时用 notify，就可能叫醒“错的人”。']}}
  ]);
  return head.concat([
    {t: 'A 调用 notifyAll()：B 和 C 全被挪到 EntryList', d: 'notifyAll 把 WaitSet 里的线程全部挪到 EntryList，让它们自己去抢锁、自己检查条件。', hl: [{p: X, i: 6, t: 'A'}],
      s: {state: 1, out: 'A', mon: {owner: 'A', entry: ['B', 'C'], wait: []}}},
    {t: 'A 退出，C 先抢到锁', d: '谁先抢到不确定，这次是 C。', hl: [{p: X, i: 7, t: 'A'}, {p: X, i: 1, t: 'C'}],
      s: {state: 1, out: 'A', mon: {owner: 'C', entry: ['B'], wait: []}}},
    {t: 'C 没轮到自己，又睡回去', d: 'state = 1 不等于 2，C 再次 wait，把锁让出来。这就是 while 的作用：醒来后必须重新检查条件。', hl: [{p: X, i: 2, t: 'C'}],
      s: {state: 1, out: 'A', mon: {owner: null, entry: ['B'], wait: ['C']}}},
    {t: 'B 抢到锁：这次轮到它了', d: 'state = 1 正好等于 B 的 myTurn，跳出 while。', hl: [{p: X, i: 1, t: 'B'}, {p: X, i: 4, t: 'B'}],
      s: {state: 1, out: 'A', mon: {owner: 'B', entry: [], wait: ['C']}}},
    {t: 'B 打印 B，再 notifyAll', d: 'state 变成 2，C 被挪回 EntryList，接下来就轮到它。程序会一直这样转下去。', hl: [{p: X, i: 5, t: 'B'}, {p: X, i: 6, t: 'B'}], chg: ['state', 'out'],
      s: {state: 2, out: 'A B', mon: {owner: 'B', entry: ['C'], wait: []}, v: ['ok', '不会卡死。代价是每次都把所有人叫醒，没轮到的线程白醒一次又睡回去。想只叫醒下一个线程，要用 ReentrantLock 的多个 Condition（5.6 节、11.1 节的 Condition 写法）。']}}
  ]);
}

/* ===================== 1.9 中断标志 ===================== */
const IT_CODE = v => [
  {id: 't', title: '线程 t', lines: [
    'while (!Thread.currentThread().isInterrupted()) {',
    '    try {',
    '        doWork();',
    '        Thread.sleep(100);',
    '    } catch (InterruptedException e) {',
    v === 'keep' ? '        Thread.currentThread().interrupt();  // 恢复标志' : '        // 什么都没做',
    '    }',
    '}']},
  {id: 'main', title: 'main 线程', lines: ['t.start();', 't.interrupt();   // 请求 t 停下']}
];
function itStage(s, st) {
  return '<div class="stack-v"><div class="grid2"><div class="box kv"><span class="rk">线程 t 的状态</span><span>' + pill(s.st) + '</span><span class="note">' + s.where + '</span></div>' +
    '<div class="box kv' + chg(st, 'flag') + '"><span class="rk">t 的中断标志位</span><b class="big">' + s.flag + '</b><span class="note">' + (s.flag ? '已被请求中断' : '没有中断请求') + '</span></div></div>' +
    '<div class="box"><span class="rk">while 条件</span> <code>!isInterrupted()</code> → <code>' + (s.cond == null ? '—' : s.cond ? 'true，继续循环' : 'false，退出循环') + '</code></div>' + (s.v ? '<div class="verdict ' + s.v[0] + '">' + s.v[1] + '</div>' : '') + '</div>';
}
function itSteps(v) {
  const base = [
    {t: 't 正在循环里干活，sleep 中', d: '中断标志是 0，while 条件成立。t 执行完 doWork() 后进入 sleep(100)，状态 TIMED_WAITING。', hl: [{p: 't', i: 0, t: 't'}, {p: 't', i: 3, t: 't'}],
      s: {st: 'TIMED_WAITING', where: '阻塞在 sleep(100)', flag: 0, cond: true}},
    {t: 'main 调用 t.interrupt()', d: 'interrupt 只做两件事：把 t 的中断标志置为 1；如果 t 正阻塞在 sleep、wait、join 上，就把它叫醒。它<b>不会强行停止线程</b>，是否停下由 t 自己决定。', hl: [{p: 'main', i: 1, t: 'main'}], chg: ['flag'],
      s: {st: 'TIMED_WAITING', where: '被叫醒中', flag: 1, cond: null}},
    {t: 'sleep 抛出异常，同时把标志清零', d: 't 在 sleep 内部醒来，发现中断标志是 1：<b>先把标志清成 0</b>，再抛出 InterruptedException，跳进 catch。', hl: [{p: 't', i: 3, t: 't'}, {p: 't', i: 4, t: 't'}], chg: ['flag'],
      s: {st: 'RUNNABLE', where: '进入 catch', flag: 0, cond: null}}
  ];
  if (v === 'keep') return base.concat([
    {t: 'catch 里恢复中断标志', d: '再调一次 interrupt()，把标志重新置为 1，把“有人要我停下”这件事传回给循环条件。', hl: [{p: 't', i: 5, t: 't'}], chg: ['flag'],
      s: {st: 'RUNNABLE', where: '在 catch 里', flag: 1, cond: null}},
    {t: 'while 读到中断，循环结束', d: 'isInterrupted() 返回 true，循环条件为 false，线程正常退出。', hl: [{p: 't', i: 0, t: 't'}],
      s: {st: 'TERMINATED', where: '线程结束', flag: 1, cond: false, v: ['ok', '线程按请求停下了。这就是 1.6 节推荐写法的意义。']}}
  ]);
  return base.concat([
    {t: 'catch 里什么都没做', d: '标志刚被 sleep 清成 0，catch 又没有恢复它。', hl: [{p: 't', i: 5, t: 't'}],
      s: {st: 'RUNNABLE', where: '在 catch 里', flag: 0, cond: null}},
    {t: 'while 读到 0，继续循环', d: 'isInterrupted() 返回 false，t 又进入下一轮 doWork() 和 sleep。', hl: [{p: 't', i: 0, t: 't'}, {p: 't', i: 3, t: 't'}],
      s: {st: 'TIMED_WAITING', where: '又在 sleep 了', flag: 0, cond: true, v: ['bad', '中断请求被吞掉了：main 以为已经通知 t 停下，t 却完全不知道，会一直循环下去。']}}
  ]);
}

/* ===================== 2.1 count++ 竞态（你来当调度器） ===================== */
const PROG = {
  plain: [{op: 'getfield count', k: 'read', h: '读'}, {op: 'iconst_1 + iadd', k: 'add', h: '加'}, {op: 'putfield count', k: 'write', h: '写回'}],
  sync: [{op: 'monitorenter', k: 'enter', h: '加锁'}, {op: 'getfield count', k: 'read', h: '读'}, {op: 'iconst_1 + iadd', k: 'add', h: '加'}, {op: 'putfield count', k: 'write', h: '写回'}, {op: 'monitorexit', k: 'exit', h: '解锁'}]
};
const RACE_SRC = {
  plain: {id: 'J', title: 'Counter.java · 两个线程各调一次 inc()', lines: ['class Counter {', '    int count = 0;', '    void inc() {', '        count++;', '    }', '}']},
  sync: {id: 'J', title: 'Counter.java · 两个线程各调一次 inc()', lines: ['class Counter {', '    int count = 0;', '    void inc() {', '        synchronized (this) {', '            count++;', '        }', '    }', '}']}
};
function raceLab(root, cfg) {
  root.innerHTML = labTop(cfg) +
    '<div class="lab-head"><div class="ctrl">' + segHtml('代码版本', [['v', 'plain', '普通 count++'], ['v', 'sync', '加 synchronized']]) +
    '<div class="btns">' + iconBtn('r-reset', 'reset', '重来') + '<button type="button" class="btn r-serial">先后执行</button><button type="button" class="btn primary r-lost">交错执行</button></div></div>' +
    '<div class="narr" aria-live="polite"><p class="narr-t"></p><p class="narr-p"></p></div></div>' +
    '<div class="bench"><div class="code-col"><div class="r-src"></div><div class="box"><div class="box-h">执行记录</div><ol class="log r-log"></ol></div></div><div class="stage"></div></div>';
  const stage = $('.stage', root), src = $('.r-src', root), logEl = $('.r-log', root), T = $('.narr-t', root), P = $('.narr-p', root);
  let R, auto = null;
  const stopAuto = () => { if (auto) { clearInterval(auto); auto = null; } };
  function reset(mode) {
    stopAuto();
    R = {mode: mode || (R && R.mode) || 'plain', count: 0, owner: null, th: {T1: {pc: 0, stack: null, blocked: false}, T2: {pc: 0, stack: null, blocked: false}}, log: [], n: 0,
      lastT: '还没有线程执行', lastD: '点右边线程卡片上的“执行下一条”，或者先看一遍演示。'};
    render();
  }
  const push = text => { R.n++; R.log.unshift({n: R.n, text}); };
  function step(t) {
    const me = R.th[t], prog = PROG[R.mode], other = t === 'T1' ? 'T2' : 'T1';
    if (me.pc >= prog.length) return;
    const ins = prog[me.pc];
    let d;
    if (ins.k === 'enter' && R.owner && R.owner !== t) {
      d = me.blocked ? t + ' 还在等锁，点它不会有任何进展。' : '锁正被 ' + R.owner + ' 持有，' + t + ' 进入 EntryList，状态变成 BLOCKED。' + R.owner + ' 释放锁之前，' + t + ' 一条指令也执行不了。';
      me.blocked = true;
      R.lastT = t + ' 执行 monitorenter：拿不到锁'; R.lastD = d; push(R.lastT); render(); return;
    }
    switch (ins.k) {
      case 'enter': R.owner = t; me.blocked = false; d = t + ' 拿到了锁。接下来的读、加、写三步，别的线程都插不进来。'; break;
      case 'read': me.stack = R.count; d = t + ' 从内存读到 count = ' + R.count + '，放进自己的操作数栈。'; break;
      case 'add': me.stack += 1; d = t + ' 在自己的栈上算出 ' + me.stack + '。注意：内存里的 count 还是 ' + R.count + '。'; break;
      case 'write': {
        const old = R.count; R.count = me.stack;
        d = old === me.stack ? t + ' 把 ' + me.stack + ' 写回内存，可内存里本来就是 ' + old + '。' + other + ' 的那次 +1 被覆盖了。' : t + ' 把 ' + me.stack + ' 写回内存，count 从 ' + old + ' 变成 ' + me.stack + '。';
        break;
      }
      case 'exit': R.owner = null; d = t + ' 释放了锁。'; if (R.th[other].blocked) { R.th[other].blocked = false; d += other + ' 被唤醒，可以继续执行了。'; } break;
    }
    me.pc++;
    R.lastT = t + ' 执行 ' + ins.op; R.lastD = d; push(R.lastT + '：' + d);
    render();
  }
  function tcol(t) {
    const me = R.th[t], prog = PROG[R.mode], done = me.pc >= prog.length;
    const st = done ? 'TERMINATED' : me.blocked ? 'BLOCKED' : 'RUNNABLE';
    return '<div class="box stack-v"><div class="lane-h">' + th(t) + pill(st) + '<button type="button" class="btn sm' + (done || me.blocked ? '' : ' primary') + ' r-run" data-t="' + t + '" style="margin-left:auto"' + (done ? ' disabled' : '') + '>' + (done ? '已执行完' : me.blocked ? '等锁中' : '执行下一条') + '</button></div>' +
      '<ol class="bc">' + prog.map((ins, i) => '<li class="' + (i < me.pc ? 'done' : '') + (i === me.pc ? ' cur' : '') + '"><span class="pc">' + (i === me.pc ? '▶' : '') + '</span><code>' + ins.op + '</code><span class="hint2">' + ins.h + '</span></li>').join('') + '</ol>' +
      '<div class="opstack"><span class="rk">' + t + ' 的操作数栈</span><code>' + (me.stack === null ? '空' : '[ ' + me.stack + ' ]') + '</code></div></div>';
  }
  function render() {
    pressSeg(root, b => b.dataset.v === R.mode);
    src.innerHTML = codePanel(RACE_SRC[R.mode], [{p: 'J', f: 'count++', t: 'T1'}]).replace('>T1<', '>T1 · T2<');
    if (T.textContent !== R.lastT) say(T.parentNode);
    T.textContent = R.lastT; P.textContent = R.lastD;
    const prog = PROG[R.mode], fin = R.th.T1.pc >= prog.length && R.th.T2.pc >= prog.length;
    let verdict = '';
    if (fin) verdict = R.count === 2 ? '<div class="verdict ok">两次 count++，结果 count = 2，正确。' + (R.mode === 'sync' ? '锁让“读、加、写”变成了一个整体，另一个线程只能等在外面。' : '这次两个线程恰好没有交错，但跑对一次不代表代码正确。') + '</div>'
      : '<div class="verdict bad">两次 count++，结果却是 <b>count = ' + R.count + '</b>。后写回的线程用的是它更早读到的旧值，把另一个线程的 +1 覆盖了。这就是 2.0 节卖票程序余票对不上的原因。</div>';
    flip(stage, () => {
      stage.innerHTML = '<div class="stack-v"><div class="box lane-h"><span class="rk">内存里的共享变量</span><b class="big">count = ' + R.count + '</b>' + (R.mode === 'sync' ? '<span style="margin-left:auto" class="lane-h"><span class="rk">this 的锁</span>' + (R.owner ? th(R.owner) : pill('NEW').replace('NEW', '空闲')) + '</span>' : '') + '</div>' +
        '<div class="grid2">' + tcol('T1') + tcol('T2') + '</div>' + verdict + '</div>';
    });
    logEl.innerHTML = R.log.length ? R.log.slice(0, 14).map(x => '<li><span class="tm">' + x.n + '</span><span>' + esc(x.text) + '</span></li>').join('') : '<li><span class="tm">—</span><span class="none">还没有执行任何指令</span></li>';
  }
  stage.addEventListener('click', e => { const b = e.target.closest('.r-run'); if (b && !auto) step(b.dataset.t); });
  $$('.seg button', root).forEach(b => { b.onclick = () => reset(b.dataset.v); });
  const runSeq = seq => { reset(R.mode); let i = 0; auto = setInterval(() => { if (i >= seq.length) { stopAuto(); render(); return; } step(seq[i++]); }, RM ? 400 : 1300); };
  $('.r-lost', root).onclick = () => runSeq(R.mode === 'plain' ? ['T1', 'T2', 'T1', 'T2', 'T1', 'T2'] : ['T1', 'T2', 'T1', 'T1', 'T1', 'T1', 'T2', 'T2', 'T2', 'T2', 'T2']);
  $('.r-serial', root).onclick = () => runSeq(R.mode === 'plain' ? ['T1', 'T1', 'T1', 'T2', 'T2', 'T2'] : ['T1', 'T1', 'T1', 'T1', 'T1', 'T2', 'T2', 'T2', 'T2', 'T2']);
  $('.r-reset', root).onclick = () => reset(R.mode);
  STOPPERS.push(stopAuto);
  reset('plain');
}

/* ===================== 2.1 最小结果是 2 ===================== */
function m2Stage(s, st) {
  const lane = (t, x) => '<div class="box lane"><div class="lane-h">' + th(t) + '<span class="note">' + x.what + '</span><span class="reg" style="margin-left:auto">寄存器：' + (x.reg == null ? '—' : x.reg) + '</span></div><div class="bar"><i style="width:' + (x.done * 2) + '%"></i></div><span class="note">已完成 ' + x.done + ' / 50 次</span></div>';
  return '<div class="stack-v"><div class="box lane-h' + chg(st, 'x') + '"><span class="rk">内存里的 x</span><b class="big">' + s.x + '</b></div>' + lane('A', s.A) + lane('B', s.B) + (s.v ? '<div class="verdict bad">' + s.v + '</div>' : '') + '</div>';
}
const M2_STEPS = [
  {t: 'A 读到 x = 0，然后被切走', d: 'A 把 0 读进寄存器，还没来得及加和写回，时间片就用完了。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'A'}],
    s: {x: 0, A: {reg: 0, done: 0, what: '读完就被切走'}, B: {reg: null, done: 0, what: '还没开始'}}},
  {t: 'B 一口气执行完 49 次', d: 'A 不在 CPU 上，B 独占时间片，完整地执行了 49 次 x++，x = 49。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'B'}],
    s: {x: 49, A: {reg: 0, done: 0, what: '仍然挂起，寄存器里是旧值 0'}, B: {reg: null, done: 49, what: '完成 49 次'}}},
  {t: 'A 回来，把 0 + 1 写回', d: 'A 继续它被打断的那一次：用寄存器里的 0 算出 1，写回内存。<b>B 的 49 次全部被覆盖</b>，x 变成 1。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'A'}],
    s: {x: 1, A: {reg: 1, done: 1, what: '完成 1 次'}, B: {reg: null, done: 49, what: '完成 49 次'}}},
  {t: 'B 第 50 次读到 x = 1，然后被切走', d: 'B 开始最后一次，把 1 读进寄存器，又被切走了。', hl: [{p: 'X', i: 1, t: 'B'}],
    s: {x: 1, A: {reg: null, done: 1, what: '完成 1 次'}, B: {reg: 1, done: 49, what: '读完就被切走'}}},
  {t: 'A 执行完剩下的 49 次', d: 'A 独占 CPU，从 1 一路加到 50。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'A'}],
    s: {x: 50, A: {reg: null, done: 50, what: '全部完成'}, B: {reg: 1, done: 49, what: '仍然挂起，寄存器里是旧值 1'}}},
  {t: 'B 回来，写回 1 + 1 = 2', d: 'B 用寄存器里的 1 算出 2，写回内存。A 的 49 次也被覆盖了。', chg: ['x'], hl: [{p: 'X', i: 1, t: 'B'}],
    s: {x: 2, A: {reg: null, done: 50, what: '全部完成'}, B: {reg: 2, done: 50, what: '全部完成'}, v: '两个线程各加了 50 次，最终 x = 2。关键是两次“读到旧值、挂起很久、再写回覆盖别人”。'}}
];

/* ===================== 2.2 可见性 ===================== */
const MESI_S = {M: '已修改', E: '独占', S: '共享', I: '失效'};
const MESI_L = {M: 'M 已修改：只有这个核有最新值，和内存不一致', E: 'E 独占：只有这个核有，和内存一致', S: 'S 共享：多个核都有，和内存一致', I: 'I 失效：这一行不能再用，要重新读'};
const C = (sb, st, v, iq) => ({sb, cache: {st, v}, iq});
function visStage(s, st) {
  const core = (n, c, thr) => '<div class="core-c"><div class="core-h">核 ' + n + ' ' + th(thr) + '<span class="note">运行线程 ' + thr + '</span></div>' +
    '<div class="rowv"><span class="rk">写缓冲 Store Buffer</span><div class="slots' + chg(st, 'sb' + n) + '">' + (c.sb.length ? c.sb.map(x => '<span class="chip">' + esc(x) + '</span>').join('') : '<span class="none">空</span>') + '</div></div>' +
    '<div class="rowv"><span class="rk">L1 缓存行</span><div class="cline' + chg(st, 'cache' + n) + '"><span class="mesi m-' + c.cache.st + '" title="' + MESI_L[c.cache.st] + '">' + c.cache.st + '</span><code>stop = ' + c.cache.v + '</code><span class="note">' + MESI_S[c.cache.st] + '</span></div></div>' +
    '<div class="rowv"><span class="rk">失效队列 Invalidate Queue</span><div class="slots' + chg(st, 'iq' + n) + '">' + (c.iq.length ? c.iq.map(x => '<span class="chip warn">' + esc(x) + '</span>').join('') : '<span class="none">空</span>') + '</div></div></div>';
  return '<div class="stack-v"><div class="grid2">' + core(0, s.c0, 'A') + core(1, s.c1, 'B') + '</div>' +
    '<div class="bus">' + (s.msg && s.msg.length ? s.msg.map(m => '<div class="msg">' + esc(m) + '</div>').join('') : '<div class="msg none">暂时没有消息</div>') + '</div>' +
    '<div class="memrow' + chg(st, 'mem') + '"><span class="rk">主内存</span><code>stop = ' + s.mem + '</code></div>' +
    '<div class="bview ' + s.loop + chg(st, 'bview') + '">' + th('B') + '<span>' + s.bsees + '</span></div></div>';
}
const VIS_CODE = {
  plain: [
    {id: 'A', title: '线程 A · 运行在核 0', lines: ['static boolean stop = false;', '', '// 100ms 后，A 执行：', 'stop = true;']},
    {id: 'B', title: '线程 B · 运行在核 1', lines: ['int i = 0;', 'while (!stop) {', '    i++;', '}', '', '// JIT 优化后，可能等价于：', 'boolean r = stop;', 'while (!r) { i++; }']}],
  vol: [
    {id: 'A', title: '线程 A · 运行在核 0', lines: ['static volatile boolean stop = false;', '', '// 100ms 后，A 执行：', 'stop = true;', '// JIT 在后面补一条 lock addl（StoreLoad 屏障）']},
    {id: 'B', title: '线程 B · 运行在核 1', lines: ['int i = 0;', 'while (!stop) {   // 每次都是 volatile 读', '    i++;', '}', '', '// volatile 读不能被提到循环外']}]
};
const V0 = {c0: C([], 'S', 'false', []), c1: C([], 'S', 'false', []), msg: [], mem: 'false', bsees: '读自己缓存里的 stop = false，继续循环', loop: 'run'};
function visSteps(v) {
  const first = {t: '初始状态：两个核各缓存了一份 stop', d: 'stop 的值是 false。两个核都读过它，各自的 L1 缓存里有一份，MESI 状态都是 <b>S（共享）</b>。线程 B 在核 1 上不停循环，每一圈都从自己的缓存读到 false。', hl: [{p: 'B', f: 'while (!stop)', t: 'B'}], s: V0};
  if (v === 'plain') return [first,
    {t: 'A 写 stop = true：先放进写缓冲', d: '为了不等别的核，核 0 把这次写先放进<b>写缓冲</b>，线程 A 立刻接着往下执行。这时核 0 的缓存和主内存都还是 false，B 读自己的缓存，当然还是 false。', hl: [{p: 'A', f: 'stop = true;', t: 'A'}, {p: 'B', f: 'while (!stop)', t: 'B'}], chg: ['sb0'],
      s: {c0: C(['stop = true'], 'S', 'false', []), c1: C([], 'S', 'false', []), msg: [], mem: 'false', bsees: '读自己缓存里的 stop = false，继续循环', loop: 'run'}},
    {t: '核 0 发出失效通知，核 1 先收下排队', d: '写缓冲要刷进缓存，按 MESI 的规则，必须先让核 1 的那一行失效。核 1 收到失效通知后先放进<b>失效队列</b>，马上回复“收到了”，却还没真正处理。于是核 0 的缓存行变成 M（true），核 1 的那一行仍是 S（false）：B 继续读到旧值。', hl: [{p: 'B', f: 'while (!stop)', t: 'B'}], chg: ['cache0', 'iq1', 'sb0'],
      s: {c0: C([], 'M', 'true', []), c1: C([], 'S', 'false', ['失效 stop']), msg: ['核 0 → 核 1：Invalidate(stop)', '核 1 → 核 0：Ack（只是收下，还没处理）'], mem: 'false', bsees: '读自己缓存里的 stop = false，继续循环', loop: 'run'}},
    {t: '核 1 稍后处理失效队列，B 才读到 true', d: '某个时刻，核 1 处理了失效队列，自己的缓存行变成 I。B 再读时缓存不命中，从核 0 取到最新值 true（两边变回 S，主内存也写回 true），循环结束。问题在于“某个时刻”没有任何保证。', hl: [{p: 'B', f: 'while (!stop)', t: 'B'}], chg: ['cache1', 'iq1', 'mem', 'bview'],
      s: {c0: C([], 'S', 'true', []), c1: C([], 'S', 'true', []), msg: ['核 1 → 核 0：Read(stop)', '核 0 → 核 1：stop = true'], mem: 'true', bsees: '缓存失效后重新读到 stop = true，退出循环', loop: 'exit'}},
    {t: '另一种结局：JIT 把读提到了循环外', d: '这就是 2.0 节 ForeverLoop 在 JDK 17 上真的卡住的原因。循环跑了很多圈后，JIT 发现循环体里没人改 stop，就按第 7、8 行的写法编译：只在进循环前读一次，放进寄存器。之后 B 根本不再读缓存，<b>循环永远停不下来</b>。', hl: [{p: 'B', f: 'boolean r = stop;', t: 'B'}, {p: 'B', f: 'while (!r)', t: 'B'}], chg: ['bview'],
      s: {c0: C([], 'S', 'true', []), c1: C([], 'S', 'true', []), msg: [], mem: 'true', bsees: '寄存器里的 r 一直是 false，根本不再读 stop，永远循环', loop: 'forever'}}];
  return [first,
    {t: 'volatile 写：写完立刻刷出写缓冲', d: 'volatile 写后面，JIT 会补一条 <code>lock addl</code> 指令，也就是 StoreLoad 屏障。它要求写缓冲里的内容刷进缓存、其他核确认收到失效通知后，A 才能继续往下走。', hl: [{p: 'A', f: 'stop = true;', t: 'A'}, {p: 'A', f: 'lock addl', t: 'A'}], chg: ['cache0', 'iq1'],
      s: {c0: C([], 'M', 'true', []), c1: C([], 'S', 'false', ['失效 stop']), msg: ['核 0 → 核 1：Invalidate(stop)', '核 1 → 核 0：Ack', '屏障：等写缓冲清空后，A 才继续执行'], mem: 'false', bsees: '下一次读 stop 之前，要先过读屏障', loop: 'run'}},
    {t: 'volatile 读：先处理完失效队列再读', d: 'B 每次读 volatile 变量前，都要先处理完失效队列（读屏障）。核 1 的缓存行因此变成 I，这次读就会去核 0 取最新值 true。B 读到 true，循环结束。', hl: [{p: 'B', f: 'while (!stop)', t: 'B'}], chg: ['cache1', 'iq1', 'mem', 'bview'],
      s: {c0: C([], 'S', 'true', []), c1: C([], 'S', 'true', []), msg: ['核 1：先清空失效队列，缓存行置为 I', '核 1 → 核 0：Read(stop)', '核 0 → 核 1：stop = true'], mem: 'true', bsees: '读到 stop = true，退出循环', loop: 'exit'}},
    {t: 'JIT 也不能把 volatile 读提到循环外', d: 'volatile 同时约束编译器：每一圈都必须真的读一次 stop，不能缓存在寄存器里。x86 硬件本身较强，读端屏障几乎没有开销；在 ARM 等平台上，读端屏障才真正要做事。', hl: [{p: 'B', f: 'volatile 读不能', t: 'B'}],
      s: {c0: C([], 'S', 'true', []), c1: C([], 'S', 'true', []), msg: [], mem: 'true', bsees: '每一圈都真的读 stop：读到 true，退出循环', loop: 'exit'}}];
}

/* ===================== 2.4 happens-before 推导 ===================== */
function hbStage(s) {
  const box = (id, x, y, main, sub) => '<g class="hb-box' + (s.on.includes(id) ? ' on' : '') + '"><rect x="' + x + '" y="' + y + '" width="240" height="52" rx="10"/><text x="' + (x + 14) + '" y="' + (y + 23) + '">' + main + '</text><text class="sub" x="' + (x + 14) + '" y="' + (y + 42) + '">' + sub + '</text></g>';
  const e = s.edges;
  const has = k => e.includes(k);
  return '<svg class="hb-svg" viewBox="0 0 660 300" role="img" aria-label="happens-before 推导图"><defs><marker id="hb-ok" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="hb-m-ok" d="M0 0L10 5L0 10z"/></marker><marker id="hb-der" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path class="hb-m-der" d="M0 0L10 5L0 10z"/></marker></defs>' +
    '<text class="hb-col" x="40" y="20">线程 A</text><text class="hb-col" x="360" y="20">线程 B</text>' +
    box('1', 40, 30, '① data = 42', '普通写') + box('2', 40, 130, '② ready = true', s.vol ? 'volatile 写' : '普通写') + box('3', 360, 130, '③ if (ready)', s.vol ? 'volatile 读，读到 true' : '普通读，读到 true') + box('4', 360, 230, '④ print(data)', s.res || '打印 data') +
    (has('12') ? '<path class="hb-e ok" d="M160 82 V128" marker-end="url(#hb-ok)"/><text class="hb-l ok" x="170" y="110">程序顺序规则</text>' : '') +
    (has('23') ? '<path class="hb-e ok" d="M280 156 H358" marker-end="url(#hb-ok)"/><text class="hb-l ok" x="284" y="148">volatile 规则</text>' : '') +
    (has('x23') ? '<path class="hb-e no" d="M280 156 H358"/><text class="hb-l no" x="290" y="148">没有规则</text><text class="hb-l no" x="312" y="178" font-size="16">✕</text>' : '') +
    (has('34') ? '<path class="hb-e ok" d="M480 182 V228" marker-end="url(#hb-ok)"/><text class="hb-l ok" x="490" y="210">程序顺序规则</text>' : '') +
    (has('14') ? '<path class="hb-e der" d="M280 44 H630 V256 H602" marker-end="url(#hb-der)"/><text class="hb-l der" x="330" y="36">传递性：① happens-before ④</text>' : '') +
    '</svg>' + (s.v ? '<div class="verdict ' + s.v[0] + '" style="margin-top:8px">' + s.v[1] + '</div>' : '');
}
const HB_CODE = v => [
  {id: 'D', title: '共享变量', lines: ['int data = 0;', v === 'vol' ? 'volatile boolean ready = false;' : 'boolean ready = false;   // 没加 volatile']},
  {id: 'A', title: '线程 A', lines: ['data = 42;        // ①', 'ready = true;     // ②']},
  {id: 'B', title: '线程 B', lines: ['if (ready) {      // ③', '    print(data);  // ④', '}']}
];
function hbSteps(v) {
  if (v === 'vol') return [
    {t: '① happens-before ②：程序顺序规则', d: '同一个线程里，前面的操作 happens-before 后面的操作。', hl: [{p: 'A', i: 0, t: 'A'}, {p: 'A', i: 1, t: 'A'}], s: {vol: true, on: ['1', '2'], edges: ['12']}},
    {t: '② happens-before ③：volatile 规则', d: '对 volatile 变量的写，happens-before 之后对它的读。B 在 ③ 读到了 true，说明 ③ 发生在 ② 之后。', hl: [{p: 'A', i: 1, t: 'A'}, {p: 'B', i: 0, t: 'B'}], s: {vol: true, on: ['2', '3'], edges: ['12', '23']}},
    {t: '③ happens-before ④：程序顺序规则', d: '在线程 B 里，③ 在 ④ 前面。', hl: [{p: 'B', i: 0, t: 'B'}, {p: 'B', i: 1, t: 'B'}], s: {vol: true, on: ['3', '4'], edges: ['12', '23', '34']}},
    {t: '传递性：① happens-before ④，所以 ④ 一定打印 42', d: 'A happens-before B、B happens-before C，就有 A happens-before C。把三条边连起来，① 的写入对 ④ 一定可见。这就是 volatile 的“顺风车”：data 本身不是 volatile，也被 ready 带着保证了可见性。', hl: [{p: 'A', i: 0, t: 'A'}, {p: 'B', i: 1, t: 'B'}], s: {vol: true, on: ['1', '4'], edges: ['12', '23', '34', '14'], res: '一定打印 42', v: ['ok', '结论成立：只要 ③ 读到了 true，④ 就一定看到 42。']}}
  ];
  return [
    {t: '① happens-before ②：程序顺序规则仍然成立', d: '同一个线程里，前面的操作 happens-before 后面的操作。但这条规则只对线程 A 自己有意义：别的线程看到的顺序，可以和它不一样。', hl: [{p: 'A', i: 0, t: 'A'}, {p: 'A', i: 1, t: 'A'}], s: {vol: false, on: ['1', '2'], edges: ['12']}},
    {t: '② 和 ③ 之间没有任何规则', d: 'ready 是普通变量，没有任何一条 happens-before 规则把“A 写 ready”和“B 读 ready”连起来。B 读到 true，只说明碰巧看到了这次写，不代表能看到它之前的写。', hl: [{p: 'D', i: 1, t: 'B'}], s: {vol: false, on: ['2', '3'], edges: ['12', 'x23']}},
    {t: '③ happens-before ④ 也救不回来', d: '线程 B 里 ③ 在 ④ 前面，但链条在 ② 和 ③ 之间断了。', hl: [{p: 'B', i: 0, t: 'B'}, {p: 'B', i: 1, t: 'B'}], s: {vol: false, on: ['3', '4'], edges: ['12', 'x23', '34']}},
    {t: '推不出 ① happens-before ④：④ 可能打印 0', d: '① 和 ② 没有依赖，可能被重排成先写 ready、后写 data；或者 data 的写入还停在 A 所在核的写缓冲里。两种情况下，B 都可能读到 ready = true、data = 0。', hl: [{p: 'B', i: 1, t: 'B'}], s: {vol: false, on: ['4'], edges: ['12', 'x23', '34'], res: '可能打印 0', v: ['bad', '结论不成立：没有 volatile，就没有 ②→③ 这条边，① 对 ④ 不保证可见。']}}
  ];
}

/* ===================== 2.7 DCL ===================== */
const DCL_CODE = v => [
  {id: 'G', title: 'getInstance()', lines: [
    v === 'vol' ? 'private static volatile Singleton instance;' : 'private static Singleton instance;   // 没加 volatile',
    'public static Singleton getInstance() {',
    '    if (instance == null) {              // 第一次检查（锁外）',
    '        synchronized (Singleton.class) {',
    '            if (instance == null) {      // 第二次检查',
    '                instance = new Singleton();',
    '            }',
    '        }',
    '    }',
    '    return instance;',
    '}']},
  {id: 'N', title: 'new Singleton() 实际是三步', lines: ['memory = allocate();      // ① 分配内存，字段都是默认值', 'ctorInstance(memory);     // ② 执行构造方法，加载 config', 'instance = memory;        // ③ 把引用赋给 instance']}
];
function dclStage(s) {
  const obj = s.obj ? '<div class="box' + (s.obj.init ? '' : '') + '"><div class="box-h">堆上的 Singleton 对象</div><div>config = <code>' + (s.obj.init ? '已加载' : 'null') + '</code> ' + (s.obj.init ? pill('RUNNABLE').replace('RUNNABLE', '构造完成') : '<span class="pill bad">只分配了内存</span>') + '</div></div>' : '<div class="box"><div class="box-h">堆上的 Singleton 对象</div><span class="none">还没有创建</span></div>';
  return '<div class="stack-v"><div class="grid2">' + obj + '<div class="box"><div class="box-h">静态字段 instance</div><code>' + (s.inst ? '→ 指向左边的对象' : 'null') + '</code></div></div>' +
    '<div class="grid2"><div class="box lane"><div class="lane-h">' + th('A') + '</div><span class="note">' + s.a + '</span></div><div class="box lane"><div class="lane-h">' + th('B') + '</div><span class="note">' + s.b + '</span></div></div>' + (s.v ? '<div class="verdict ' + s.v[0] + '">' + s.v[1] + '</div>' : '') + '</div>';
}
function dclSteps(v) {
  const s1 = {t: 'A：两次检查都是 null，准备 new', d: 'A 第一次检查发现 instance 是 null，进入 synchronized；第二次检查仍是 null，开始创建对象。', hl: [{p: 'G', i: 2, t: 'A'}, {p: 'G', i: 3, t: 'A'}, {p: 'G', i: 4, t: 'A'}], s: {obj: null, inst: false, a: '持有锁，准备 new', b: '还没调用'}};
  const s2 = {t: 'A 执行 ①：分配内存', d: '对象有了内存，但构造方法还没执行，config 还是默认值 null。', hl: [{p: 'G', i: 5, t: 'A'}, {p: 'N', i: 0, t: 'A'}], s: {obj: {init: false}, inst: false, a: '执行 ①', b: '还没调用'}};
  if (v === 'plain') return [s1, s2,
    {t: 'A 先执行了 ③：② 被重排到后面', d: '② 和 ③ 之间没有数据依赖，编译器和 CPU 可以把 ③ 提前。对 A 自己来说结果一样（as-if-serial），对别的线程就不一样了：<b>instance 已经不是 null，对象却还没初始化</b>。', hl: [{p: 'N', i: 2, t: 'A'}], s: {obj: {init: false}, inst: true, a: '执行了 ③，② 还没做', b: '还没调用'}},
    {t: 'B 调用 getInstance：锁外第一次检查就返回了', d: 'B 看到 instance 不是 null，根本没进 synchronized，直接把它拿走了。synchronized 管不到锁外的这次读。', hl: [{p: 'G', i: 2, t: 'B'}, {p: 'G', i: 9, t: 'B'}], s: {obj: {init: false}, inst: true, a: '执行了 ③，② 还没做', b: '拿到了 instance'}},
    {t: 'B 用到了没初始化完的对象', d: 'B 去读 config，读到的是 null。A 这时才执行 ②，已经晚了。', hl: [{p: 'N', i: 1, t: 'A'}], s: {obj: {init: false}, inst: true, a: '这时才执行 ②', b: '读到 config = null，出错', v: ['bad', '单例拿到了，却是“半个对象”。这类问题极难复现，只在特定的重排和时序下出现。']}}
  ];
  return [s1, s2,
    {t: 'A 执行 ②：构造方法跑完', d: 'volatile 写前面有 StoreStore 屏障：② 的所有写入必须先完成，不能被排到 ③ 后面。', hl: [{p: 'N', i: 1, t: 'A'}], s: {obj: {init: true}, inst: false, a: '执行 ②', b: '还没调用'}},
    {t: 'A 执行 ③：volatile 写 instance', d: '此刻对象已经完整，instance 才指向它。', hl: [{p: 'N', i: 2, t: 'A'}, {p: 'G', i: 5, t: 'A'}], s: {obj: {init: true}, inst: true, a: '执行 ③', b: '还没调用'}},
    {t: 'B 第一次检查看到非 null，拿到的一定是完整对象', d: '根据 volatile 规则，A 对 instance 的写 happens-before B 对它的读；再加上程序顺序规则，② 里的写入对 B 都可见。', hl: [{p: 'G', i: 2, t: 'B'}, {p: 'G', i: 9, t: 'B'}], s: {obj: {init: true}, inst: true, a: '已退出', b: '读到 config 已加载', v: ['ok', '加上 volatile，B 要么看到 null（去锁里等），要么看到一个完整的对象。']}}
  ];
}

/* ===================== 3.2 字节码与异常表 ===================== */
const BC_LINES = ['monitorenter', 'aload_0', 'dup', 'getfield      count', 'iconst_1', 'iadd', 'putfield      count', 'aload_1', 'monitorexit', 'goto          27', 'astore_2', 'aload_1', 'monitorexit', 'aload_2', 'athrow', 'return', '', 'Exception table:', '  from  to  target  type', '     7  19      22   any', '    22  25      22   any'];
const BC_NUMS = ['6:', '7:', '8:', '9:', '12:', '13:', '14:', '17:', '18:', '19:', '22:', '23:', '24:', '25:', '26:', '27:', '', '', '', '', ''];
const BC_CODE = () => [{id: 'J', title: 'javap -c 的输出（block() 方法，节选）', lines: BC_LINES, nums: BC_NUMS, plain: true}];
function bcStage(s) {
  return '<div class="stack-v"><div class="grid2"><div class="box kv"><span class="rk">lock 的持有情况</span><span>' + (s.lock ? th('main') + ' 持有中' : '<span class="pill idle">空闲</span>') + '</span></div>' +
    '<div class="box kv"><span class="rk">异常</span><span>' + (s.ex ? '<span class="pill bad">' + s.ex + '</span>' : '<span class="none">没有</span>') + '</span></div></div>' + (s.v ? '<div class="verdict ' + s.v[0] + '">' + s.v[1] + '</div>' : '') + '</div>';
}
function bcSteps(v) {
  const J = 'J', t = 'main';
  const s1 = {t: 'monitorenter：加锁', d: '第 5 条已经把锁对象存进了局部变量 1，第 6 条用它加锁。', hl: [{p: J, i: 0, t}], s: {lock: true, ex: null}};
  if (v === 'ok') return [s1,
    {t: '执行 count++', d: '第 7~14 条就是 count++ 的读、加、写。', hl: [1, 2, 3, 4, 5, 6].map(i => ({p: J, i, t})), s: {lock: true, ex: null}},
    {t: '正常出口：monitorexit 释放锁', d: '用局部变量 1 里保存的同一个锁对象解锁。', hl: [{p: J, i: 7, t}, {p: J, i: 8, t}], s: {lock: false, ex: null}},
    {t: 'goto 27，方法返回', d: '正常路径跳过了 22~26 的异常处理代码。', hl: [{p: J, i: 9, t}, {p: J, i: 15, t}], s: {lock: false, ex: null, v: ['ok', '正常路径：加锁一次，解锁一次。']}}
  ];
  return [s1,
    {t: '同步块里抛出了异常', d: '假设第 9 条执行时抛出了异常（比如同步块里换成调用一个会抛 RuntimeException 的方法）。后面的指令都不会执行了。', hl: [{p: J, i: 3, t}], s: {lock: true, ex: 'RuntimeException'}},
    {t: '查异常表：跳到第 22 条', d: '异常表第一行说：第 7~19 条之间抛出任何类型（any）的异常，都跳到第 22 条。', hl: [{p: J, i: 19, t}, {p: J, i: 10, t}], s: {lock: true, ex: 'RuntimeException，暂存到局部变量 2'}},
    {t: '先 monitorexit 释放锁', d: '异常处理代码第一件事就是解锁。', hl: [{p: J, i: 11, t}, {p: J, i: 12, t}], s: {lock: false, ex: 'RuntimeException，暂存到局部变量 2'}},
    {t: '再 athrow 把异常抛出去', d: '锁已经释放，异常继续向调用者传播。第二行异常表（22~25）覆盖的是这段处理代码本身，是 javac 加的保险。', hl: [{p: J, i: 13, t}, {p: J, i: 14, t}], s: {lock: false, ex: 'RuntimeException，抛给调用者', v: ['ok', '这就是“synchronized 抛异常也会释放锁”的底层保证：编译器替你写好了 finally。']}}
  ];
}

/* ===================== 3.3 Mark Word 比特查看器 ===================== */
const SEGDEF = {
  unlocked: [[63, 39, '未使用', 'u'], [38, 8, 'hashCode', 'h'], [7, 7, '未使用', 'u'], [6, 3, 'GC 年龄', 'a'], [2, 2, '偏向位', 'b'], [1, 0, '锁标志', 'l']],
  biased: [[63, 10, '线程指针', 't'], [9, 8, 'epoch', 'e'], [7, 7, '未使用', 'u'], [6, 3, 'GC 年龄', 'a'], [2, 2, '偏向位', 'b'], [1, 0, '锁标志', 'l']],
  thin: [[63, 2, 'Lock Record 指针', 'p'], [1, 0, '锁标志', 'l']],
  heavy: [[63, 2, 'ObjectMonitor 指针', 'p'], [1, 0, '锁标志', 'l']]
};
const SW = {u: 'var(--line)', h: 'color-mix(in srgb, var(--t3) 40%, transparent)', a: 'color-mix(in srgb, var(--t4) 40%, transparent)', b: 'color-mix(in srgb, var(--t2) 40%, transparent)', l: 'var(--acc)', t: 'color-mix(in srgb, var(--t1) 35%, transparent)', p: 'color-mix(in srgb, var(--t1) 35%, transparent)', e: 'color-mix(in srgb, var(--t2) 25%, transparent)'};
function bitGrid(hex, kind) {
  const n = BigInt(hex), segs = SEGDEF[kind];
  const segOf = b => segs.find(s => b <= s[0] && b >= s[1]);
  const row = (hi, lo) => { let c = ''; for (let b = hi; b >= lo; b--) { const s = segOf(b); c += '<span class="bit k-' + s[3] + '" title="第 ' + b + ' 位 · ' + s[2] + '">' + ((n >> BigInt(b)) & 1n) + '</span>'; } return '<div class="bitrow">' + c + '</div>'; };
  const legend = segs.map(s => {
    const w = s[0] - s[1] + 1, val = (n >> BigInt(s[1])) & ((1n << BigInt(w)) - 1n);
    let disp;
    if (s[3] === 'p' || s[3] === 't') disp = '0x' + (val << BigInt(s[1])).toString(16) + (val === 0n ? '（还没偏向任何线程）' : '（地址）');
    else if (s[3] === 'h') disp = '0x' + val.toString(16);
    else disp = val.toString(2).padStart(w, '0');
    return '<li><span class="sw" style="background:' + SW[s[3]] + '"></span><b>' + s[2] + '</b><span class="note mono">第 ' + s[0] + (w > 1 ? '~' + s[1] : '') + ' 位</span><code>' + disp + '</code></li>';
  }).join('');
  return '<div class="bits"><div class="bitaxis"><span>第 63 位</span><span>第 32 位</span></div>' + row(63, 32) + '<div class="bitaxis"><span>第 31 位</span><span>第 0 位</span></div>' + row(31, 0) + '</div><ul class="seglegend">' + legend + '</ul>';
}
const MW_STATES = [
  {k: 'unlocked', label: '无锁 001', hex: '0x0000005c647e0501', src: 'MarkWordDemo 第 2 行：调用 hashCode() 之后', note: '中间那段 hashCode 的值是 0x5c647e05，正好等于 hashCode() 的返回值。'},
  {k: 'biased', label: '偏向锁 101', hex: '0x000000014300e005', src: '用 -XX:+UseBiasedLocking 打开偏向锁后，加锁中实测', note: '高位存的是持有线程的指针（常说的“线程 ID”），低三位 101。'},
  {k: 'thin', label: '轻量级锁 00', hex: '0x000000016bddaad0', src: 'MarkWordDemo 第 3 行：单线程加锁中', note: '除了最低两位，其余都是指向持锁线程栈上 Lock Record 的地址；原来的 hashCode 被搬进了 Lock Record。'},
  {k: 'heavy', label: '重量级锁 10', hex: '0x000000012693e942', src: 'MarkWordDemo 第 5 行：另一个线程来抢锁', note: '其余位是 ObjectMonitor 的地址（最低两位补 0 后是 0x12693e940）。'}
];
function markWordLab(root, cfg) {
  let cur = 0;
  root.innerHTML = labTop(cfg) +
    '<div class="ctrl">' + segHtml('锁状态', MW_STATES.map((m, i) => ['i', i, m.label])) + '</div><div class="mw-body"></div>';
  const render = () => {
    const m = MW_STATES[cur];
    $('.mw-body', root).innerHTML = '<div class="box"><div class="mw-head"><span class="rk">Mark Word</span><code>' + m.hex + '</code><span class="note">' + m.src + '</span></div>' + bitGrid(m.hex, m.k) + '<p class="narr-p" style="margin-top:8px">' + m.note + '</p></div>';
    pressSeg(root, (b, i) => i === cur);
  };
  $$('.seg button', root).forEach((b, i) => { b.onclick = () => { cur = i; render(); }; });
  root._key = e => {
    if (e.key === 'ArrowRight') { cur = Math.min(MW_STATES.length - 1, cur + 1); render(); return true; }
    if (e.key === 'ArrowLeft') { cur = Math.max(0, cur - 1); render(); return true; }
    return false;
  };
  render();
}

/* ===================== 3.4 synchronized 的一生 ===================== */
const MK = {
  fresh: {kind: 'unlocked', hex: '0x0000000000000001', hash: '0', label: '无锁 · 001'},
  hashed: {kind: 'unlocked', hex: '0x0000005c647e0501', hash: '0x5c647e05', label: '无锁 · 001'},
  thin: {kind: 'thin', hex: '0x000000016bddaad0', label: '轻量级锁 · 00'},
  heavy: {kind: 'heavy', hex: '0x000000012693e942', label: '重量级锁 · 10'}
};
function markStrip(m) {
  let segs;
  if (m.kind === 'unlocked') segs = [[25, '未使用', '0'], [31, 'hashCode', m.hash], [1, '未用', '0'], [4, 'GC 年龄', '0000'], [1, '偏向', '0'], [2, '锁标志', '01', 1]];
  else if (m.kind === 'thin') segs = [[62, '指向 A 栈上 Lock Record 的指针', '0x16bddaad0'], [2, '锁标志', '00', 1]];
  else segs = [[62, '指向 ObjectMonitor 的指针', '0x12693e940'], [2, '锁标志', '10', 1]];
  return '<div class="strip-wrap"><div class="strip">' + segs.map(x => '<div class="seg-b' + (x[3] ? ' key' : '') + '" style="flex:' + x[0] + ' 1 0" title="' + x[1] + '，' + x[0] + ' 位"><span class="sv">' + x[2] + '</span><span class="sl">' + x[1] + ' · ' + x[0] + '</span></div>').join('') + '</div></div>';
}
function lcStage(s, st) {
  const m = s.mark;
  const obj = '<div class="mw-head"><span class="rk">Mark Word</span><code class="' + chg(st, 'mark').trim() + '">' + m.hex + '</code><span class="tag">' + m.label + '</span></div>' + markStrip(m) +
    (m.kind === 'thin' ? '<div class="lane-h" style="margin-top:8px"><span class="note">持锁线程</span>' + th('A', 'tok-A') + '<span class="note">没有 monitor，Mark Word 直接指向 A 栈上的 Lock Record</span></div>' : '');
  const stack = s.lr ? '<div class="box' + chg(st, 'lr') + '"><div class="box-h">' + th('A') + ' 的栈帧里</div><code style="font-size:12.5px">Lock Record @ 0x16bddaad0，保管着原 Mark Word 0x0000005c647e0501</code></div>' : '';
  const mon = s.mon ? '<div class="box' + chg(st, 'mon') + '"><div class="box-h">ObjectMonitor @ 0x12693e940 <span class="note">JVM 另外分配的 C++ 对象，_header 里保管着原 Mark Word</span></div>' + zones(s.mon) + '</div>'
    : '<div class="box"><div class="box-h">ObjectMonitor</div><span class="none">' + (s.monNote || '还不存在。没有竞争、也没人调用 wait 时，根本用不到它。') + '</span></div>';
  return '<div class="stack-v"><div class="box' + chg(st, 'obj') + '"><div class="box-h">堆上的对象 lock</div>' + obj + '</div>' + stack + mon + '<div class="box"><div class="box-h">两个线程此刻的状态</div>' + thrTable(['A', 'B'], s.th, st) + '</div></div>';
}
const LC_CODE = () => [
  {id: 'main', title: 'main 线程', lines: ['Object lock = new Object();', 'lock.hashCode();']},
  {id: 'A', title: '线程 A', lines: ['synchronized (lock) {', '    while (!ready) {', '        lock.wait();', '    }', '    use();', '}']},
  {id: 'B', title: '线程 B', lines: ['synchronized (lock) {', '    ready = true;', '    lock.notify();', '}']}
];
function lcSteps() {
  const L = '- locked ' + ADDR, WTL = '- waiting to lock ' + ADDR, WON = '- waiting on ' + ADDR, RL = '- waiting to re-lock in wait() ' + ADDR;
  const N = TS('NEW', '', '还没开始执行'), X = TS('TERMINATED', '', '线程结束');
  return [
    {t: '创建对象：Mark Word 末三位是 001', d: 'new 出来的对象放在堆上，Mark Word 末三位是 <b>001</b>（无锁），hashCode 的 31 位还全是 0。这时没有 ObjectMonitor：绝大多数对象一辈子都用不到它。', hl: [{p: 'main', i: 0, t: 'main'}], chg: ['obj'], s: {mark: MK.fresh, lr: false, mon: null, th: {A: N, B: N}}},
    {t: '调用 hashCode()：哈希值写进对象头', d: '第一次调用 hashCode() 时，JVM 算出 <code>0x5c647e05</code>，写进 Mark Word 的第 8~38 位。', hl: [{p: 'main', i: 1, t: 'main'}], chg: ['mark'], s: {mark: MK.hashed, lr: false, mon: null, th: {A: N, B: N}}},
    {t: 'A 加锁，没有竞争：轻量级锁', d: 'A 在自己的栈帧里建一个 <b>Lock Record</b>，把原来的 Mark Word（含 hashCode）复制进去，再用一次 CAS 把 Mark Word 换成指向它的指针，末两位变成 <b>00</b>。没有 monitor，也没有进内核。', hl: [{p: 'A', i: 0, t: 'A'}], chg: ['mark', 'lr', 'thA'], s: {mark: MK.thin, lr: true, mon: null, th: {A: TS('RUNNABLE', L, '持有锁'), B: N}}},
    {t: 'B 也来加锁：锁膨胀成重量级', d: 'B 的 CAS 失败，说明出现了竞争。JVM 分配一个 <b>ObjectMonitor</b>，把原 Mark Word 搬进它的 _header，再让对象头指向它，末两位变成 <b>10</b>。A 成为 Owner；B 自旋几轮还拿不到，就进入 EntryList 并 park。', hl: [{p: 'B', i: 0, t: 'B'}], chg: ['mark', 'mon', 'thB'], s: {mark: MK.heavy, lr: false, mon: {owner: 'A', entry: ['B'], wait: []}, th: {A: TS('RUNNABLE', L, '持有锁'), B: TS('BLOCKED', WTL, '在 EntryList 等锁')}}},
    {t: 'A 调用 wait()：让出锁，进 WaitSet', d: 'ready 还是 false，A 调用 lock.wait()，把锁让出来，进入 <b>WaitSet</b>。Owner 空了，JVM 叫醒 B 去抢锁。', hl: [{p: 'A', i: 1, t: 'A'}, {p: 'A', i: 2, t: 'A'}], chg: ['thA', 'thB'], s: {mark: MK.heavy, lr: false, mon: {owner: null, entry: ['B'], wait: ['A']}, th: {A: TS('WAITING', WON, '在 WaitSet 等通知'), B: TS('BLOCKED', WTL, '已被唤醒，正在抢锁')}}},
    {t: 'B 拿到锁，把 ready 改成 true', d: 'B 成为 Owner，执行 ready = true。A 还在 WaitSet 里睡着。', hl: [{p: 'B', i: 1, t: 'B'}], chg: ['thB'], s: {mark: MK.heavy, lr: false, mon: {owner: 'B', entry: [], wait: ['A']}, th: {A: TS('WAITING', WON, '在 WaitSet 等通知'), B: TS('RUNNABLE', L, '持有锁')}}},
    {t: 'B 调用 notify()：A 被挪回 EntryList', d: 'notify 只是把 A 挪到 EntryList，<b>并没有把锁交给它</b>。B 仍是 Owner，A 从 WAITING 变成 BLOCKED。', hl: [{p: 'B', i: 2, t: 'B'}], chg: ['thA'], s: {mark: MK.heavy, lr: false, mon: {owner: 'B', entry: ['A'], wait: []}, th: {A: TS('BLOCKED', RL, '回到 EntryList 重新排队'), B: TS('RUNNABLE', L, '持有锁')}}},
    {t: 'B 退出同步块：释放锁，叫醒 A', d: 'monitorexit 把 Owner 清空，再从 EntryList 叫醒 A。B 的线程结束。', hl: [{p: 'B', i: 3, t: 'B'}], chg: ['thB'], s: {mark: MK.heavy, lr: false, mon: {owner: null, entry: ['A'], wait: []}, th: {A: TS('BLOCKED', RL, '已被唤醒，正在抢锁'), B: X}}},
    {t: 'A 重新拿到锁，从 wait() 返回', d: 'A 成为 Owner，回到 while 再检查一次 ready：这次是 true，跳出循环执行 use()。', hl: [{p: 'A', i: 1, t: 'A'}, {p: 'A', i: 4, t: 'A'}], chg: ['thA'], s: {mark: MK.heavy, lr: false, mon: {owner: 'A', entry: [], wait: []}, th: {A: TS('RUNNABLE', L, '持有锁'), B: X}}},
    {t: 'A 退出：monitor 空了，对象头还指向它', d: '三个区域都空了，但对象头仍然指向这个 ObjectMonitor：<b>正在使用的重量级锁不会退回轻量级锁</b>。', hl: [{p: 'A', i: 5, t: 'A'}], chg: ['thA'], s: {mark: MK.heavy, lr: false, mon: {owner: null, entry: [], wait: []}, th: {A: X, B: X}}},
    {t: '稍后：JVM 回收空闲的 monitor', d: 'JDK 15 起，后台线程会异步回收不再使用的 monitor：把 _header 里保管的原 Mark Word 写回对象头，对象回到无锁状态，hashCode 也还在。', hl: [], chg: ['mark'], s: {mark: MK.hashed, lr: false, mon: null, monNote: '已被回收：原 Mark Word 写回了对象头。下次再有竞争，会重新膨胀。', th: {A: X, B: X}}}
  ];
}

/* ===================== 3.5 锁升级 ===================== */
const RUNGS = [['无锁', '001'], ['偏向锁', '101 · 比较线程指针'], ['轻量级锁', '00 · 一次 CAS'], ['重量级锁', '10 · 抢不到就 park']];
const UP_CODE = () => [
  {id: 'main', title: 'main 线程', lines: ['Object lock = new Object();']},
  {id: 'T1', title: '线程 T1', lines: ['synchronized (lock) { … }   // 第一次', 'synchronized (lock) { … }   // 第二次']},
  {id: 'T2', title: '线程 T2', lines: ['synchronized (lock) {', '    work();                 // 持锁一段时间', '}']},
  {id: 'T3', title: '线程 T3', lines: ['synchronized (lock) { … }']}
];
function upStage(s, st) {
  const ladder = '<div class="ladder">' + RUNGS.map((r, i) => '<div class="rung' + (i === s.lv ? ' on' : i < s.lv ? ' past' : '') + '"><b>' + r[0] + '</b><span>' + r[1] + '</span></div>').join('') + '</div>';
  const thr = '<div class="grid2" style="grid-template-columns:repeat(3,minmax(0,1fr))">' + ['T1', 'T2', 'T3'].map(t => '<div class="box lane' + chg(st, 'th' + t) + '"><div class="lane-h">' + th(t) + pill(s.th[t][0]) + '</div><span class="note">' + (s.th[t][1] || '') + '</span></div>').join('') + '</div>';
  return '<div class="stack-v">' + ladder + '<div class="box' + chg(st, 'mark') + '"><div class="mw-head"><span class="rk">Mark Word</span><code>' + s.hex + '</code></div>' + bitGrid(s.hex, s.kind) + '</div>' +
    '<div class="box"><span class="rk">这次加锁的代价</span><div>' + s.cost + '</div></div>' + (s.mon ? '<div class="box"><div class="box-h">ObjectMonitor</div>' + zones(s.mon) + '</div>' : '') + thr + '</div>';
}
function upSteps() {
  const N = ['NEW', '还没执行到'], X = ['TERMINATED', '已结束'];
  return [
    {t: 'new 出对象：匿名偏向', d: '假设偏向锁是开启的（JDK 8 默认开启；JDK 15 起默认关闭）。新对象的 Mark Word 末三位是 <b>101</b>，线程指针全是 0，叫“匿名偏向”：可以偏向，但还没偏向任何线程。', hl: [{p: 'main', i: 0, t: 'main'}], chg: ['mark'],
      s: {lv: 1, hex: '0x0000000000000005', kind: 'biased', cost: '还没有加锁', th: {T1: N, T2: N, T3: N}}},
    {t: 'T1 第一次加锁：CAS 写入线程指针', d: 'T1 用<b>一次 CAS</b> 把自己的线程指针写进 Mark Word，对象从此偏向 T1。', hl: [{p: 'T1', i: 0, t: 'T1'}], chg: ['mark', 'thT1'],
      s: {lv: 1, hex: '0x000000014300e005', kind: 'biased', cost: '一次 CAS', th: {T1: ['RUNNABLE', '持有锁'], T2: N, T3: N}}},
    {t: 'T1 退出同步块：什么都不改', d: '偏向锁退出时<b>不撤销</b>，线程指针留在对象头里，等着 T1 下次再来。', hl: [{p: 'T1', i: 0, t: 'T1'}],
      s: {lv: 1, hex: '0x000000014300e005', kind: 'biased', cost: '释放时什么都不做', th: {T1: ['RUNNABLE', '已退出同步块'], T2: N, T3: N}}},
    {t: 'T1 再次加锁：只比较一下', d: 'Mark Word 里的线程指针就是自己，直接进入。<b>连 CAS 都不用</b>：这就是偏向锁省掉的开销。', hl: [{p: 'T1', i: 1, t: 'T1'}], chg: ['thT1'],
      s: {lv: 1, hex: '0x000000014300e005', kind: 'biased', cost: '比较一下线程指针，没有任何原子操作', th: {T1: ['RUNNABLE', '持有锁（第二次）'], T2: N, T3: N}}},
    {t: 'T2 来加锁：先撤销偏向', d: 'T1 已经结束，T2 来加锁，发现对象偏向的是别人，就要<b>撤销偏向</b>：等全局安全点（所有线程暂停，STW），检查 T1 是否还在同步块里。T1 不在，于是对象回到无锁状态。', hl: [{p: 'T2', i: 0, t: 'T2'}], chg: ['mark', 'thT2'],
      s: {lv: 0, hex: '0x0000000000000001', kind: 'unlocked', cost: '等全局安全点（STW）撤销偏向，这一步很贵', th: {T1: X, T2: ['RUNNABLE', '正在加锁'], T3: N}}},
    {t: 'T2 用 CAS 加上轻量级锁', d: 'T2 在自己的栈帧里建 Lock Record，用一次 CAS 把 Mark Word 换成指向它的指针，末两位 <b>00</b>。', hl: [{p: 'T2', i: 0, t: 'T2'}, {p: 'T2', i: 1, t: 'T2'}], chg: ['mark'],
      s: {lv: 2, hex: '0x000000016bddaad0', kind: 'thin', cost: '一次 CAS（地址取自 3.4 节实测，仅作示意）', th: {T1: X, T2: ['RUNNABLE', '持有锁'], T3: N}}},
    {t: 'T2 还没放锁，T3 来抢：膨胀为重量级', d: 'T3 的 CAS 失败，出现了真正的竞争。锁膨胀成重量级，末两位 <b>10</b>，Mark Word 指向 ObjectMonitor。T3 自适应自旋几轮仍拿不到，就 park 挂起。', hl: [{p: 'T3', i: 0, t: 'T3'}], chg: ['mark', 'thT3'],
      s: {lv: 3, hex: '0x000000012693e942', kind: 'heavy', cost: 'T3 自旋失败后 park：进内核挂起，微秒级', mon: {owner: 'T2', entry: ['T3'], wait: []}, th: {T1: X, T2: ['RUNNABLE', '持有锁'], T3: ['BLOCKED', '在 EntryList 等锁']}}},
    {t: 'T2 释放锁，唤醒 T3', d: 'T2 退出时从 EntryList 叫醒 T3（unpark，同样要进内核）。之后这把锁一直是重量级，直到空闲后被 JVM 回收（3.2 节）。', hl: [{p: 'T2', i: 2, t: 'T2'}], chg: ['thT2', 'thT3'],
      s: {lv: 3, hex: '0x000000012693e942', kind: 'heavy', cost: 'unpark 唤醒 T3：进内核', mon: {owner: 'T3', entry: [], wait: []}, th: {T1: X, T2: X, T3: ['RUNNABLE', '持有锁']}}}
  ];
}

/* ===================== 通用：队列节点、线程卡片、区域 ===================== */
const verdictHtml = s => (s.v ? '<div class="verdict ' + s.v[0] + '">' + s.v[1] + '</div>' : '');
function qNodes(list, st, empty) {
  if (!list.length) return '<div class="none qempty">' + (empty || '空') + '</div>';
  return list.map((n, i) => (i ? '<span class="link" aria-hidden="true">→</span>' : '') +
    '<div class="node' + chg(st, 'n-' + n.id) + '" data-flip="n-' + n.id + '"><div class="ntags">' + (n.tags || []).map(t => '<span class="tag">' + t + '</span>').join('') + '</div>' +
    '<div class="nrow"><span class="rk">thread</span>' + (n.thread ? th(n.thread) : '<code>null</code>') + '</div>' +
    (n.ws != null ? '<div class="nrow"><span class="rk">waitStatus</span><code>' + n.ws + '</code></div>' : '') +
    (n.note ? '<div class="wsn">' + n.note + '</div>' : '') + '</div>').join('');
}
function tCards(names, map, st) {
  return '<div class="tcards">' + names.map(t => {
    const x = map[t];
    return '<div class="tcard' + chg(st, 'th' + t) + '">' + th(t, 'tc-' + t) + pill(x.st) + '<div class="tn">' + (x.n || '') + '</div></div>';
  }).join('') + '</div>';
}
const TX = (st, n) => ({st, n});
function zone(k, list, sub, cls, key) {
  return '<div class="zone ' + (cls || '') + '"><div class="zk">' + k + '</div><div class="toks">' + (list.length ? list.map(t => th(t, (key || 'z') + '-' + t)).join('') : '<span class="none">空</span>') + '</div>' + (sub ? '<div class="zs">' + sub + '</div>' : '') + '</div>';
}

/* ===================== 4.2 CAS 自旋 ===================== */
const CAS_CODE = [{id: 'U', title: 'Unsafe.getAndAddInt（AtomicInteger 的自增就是调它）', lines: [
  'public final int getAndAddInt(Object o, long offset, int delta) {',
  '    int v;',
  '    do {',
  '        v = getIntVolatile(o, offset);                     // 读最新值',
  '    } while (!compareAndSwapInt(o, offset, v, v + delta)); // 失败就重试',
  '    return v;',
  '}']}];
function casStage(s, st) {
  const card = t => {
    const x = s[t];
    return '<div class="box kv' + chg(st, t) + '"><div class="lane-h">' + th(t) + (x.r ? '<span class="chip' + (x.r === '失败' ? ' warn' : '') + '">CAS ' + x.r + '</span>' : '') + '</div>' +
      '<span class="note">读到的 v</span><b class="reg">' + (x.v == null ? '—' : x.v) + '</b><span class="note">想写入 v + 1</span><b class="reg">' + (x.v == null ? '—' : x.v + 1) + '</b></div>';
  };
  return '<div class="stack-v"><div class="box kv' + chg(st, 'mem') + '"><span class="rk">内存里的 value（volatile）</span><b class="big">' + s.mem + '</b></div>' +
    '<div class="grid2">' + card('T1') + card('T2') + '</div>' + verdictHtml(s) + '</div>';
}
const CAS_STEPS = [
  {t: '两个线程同时调用 getAndIncrement', d: 'value 现在是 5。T1、T2 几乎同时自增，正确结果应该是 7。', hl: [{p: 'U', i: 0, t: 'T1'}],
    s: {mem: 5, T1: {}, T2: {}}},
  {t: 'T1 读到 v = 5', d: 'getIntVolatile 是 volatile 读，保证读到的是内存里的最新值。', hl: [{p: 'U', i: 3, t: 'T1'}], chg: ['T1'],
    s: {mem: 5, T1: {v: 5}, T2: {}}},
  {t: 'T2 也读到 v = 5', d: 'T1 还没写回，T2 读到的同样是 5。到这里为止，和 count++ 丢失更新的开头一模一样。', hl: [{p: 'U', i: 3, t: 'T2'}], chg: ['T2'],
    s: {mem: 5, T1: {v: 5}, T2: {v: 5}}},
  {t: 'T1 执行 CAS(5 → 6)：成功', d: 'CPU 用一条 cmpxchg 指令完成“比较 + 交换”：内存里是 5，等于 T1 的预期值 5，于是写成 6。', hl: [{p: 'U', i: 4, t: 'T1'}], chg: ['mem', 'T1'],
    s: {mem: 6, T1: {v: 5, r: '成功'}, T2: {v: 5}}},
  {t: 'T2 执行 CAS(5 → 6)：失败', d: '内存里已经是 6，不等于 T2 的预期值 5，<b>CAS 什么都不改，返回 false</b>。count++ 在这一步会直接把 6 写回去，盖掉 T1 的结果；CAS 发现自己读到的值已经过时，拒绝写入。', hl: [{p: 'U', i: 4, t: 'T2'}], chg: ['T2'],
    s: {mem: 6, T1: {v: 5, r: '成功'}, T2: {v: 5, r: '失败'}}},
  {t: 'T2 回到循环开头，重新读到 6', d: 'while 条件为真，T2 再读一次最新值。它没有睡下，也没有进内核，只是多转了一圈。', hl: [{p: 'U', i: 3, t: 'T2'}], chg: ['T2'],
    s: {mem: 6, T1: {v: 5, r: '成功'}, T2: {v: 6}}},
  {t: 'T2 执行 CAS(6 → 7)：成功', d: '这次预期值 6 和内存一致，写成 7。', hl: [{p: 'U', i: 4, t: 'T2'}, {p: 'U', i: 5, t: 'T2'}], chg: ['mem', 'T2'],
    s: {mem: 7, T1: {v: 5, r: '成功'}, T2: {v: 6, r: '成功'}, v: ['ok', '两次自增都生效了，全程没有加锁，也没有线程睡下。代价是失败的线程要重试：竞争越激烈，空转的圈数越多。']}}
];

/* ===================== 4.3 ABA ===================== */
const ABA_CODE = v => [{id: 'P', title: v === 'stamp' ? '无锁栈的 pop · AtomicStampedReference' : '无锁栈的 pop · AtomicReference', lines: v === 'stamp' ? [
  'Node pop() {',
  '    int[] stamp = new int[1];',
  '    Node old, next;',
  '    do {',
  '        old = top.get(stamp);         // ① 读栈顶和版本号',
  '        next = old.next;              // ② 记下它的下一个',
  '    } while (!top.compareAndSet(old, next, stamp[0], stamp[0] + 1));',
  '    return old;                       // ③ 引用和版本号都对才改',
  '}'] : [
  'Node pop() {',
  '    Node old, next;',
  '    do {',
  '        old = top.get();              // ① 读栈顶',
  '        next = old.next;              // ② 记下它的下一个',
  '    } while (!top.compareAndSet(old, next));  // ③ 栈顶还是 old 才改成 next',
  '    return old;',
  '}']}];
function abaStage(s, st, v) {
  const node = n => '<span class="snode' + (s.bad === n ? ' bad' : '') + '" data-flip="sn-' + n + '">' + n + '</span>';
  const chain = s.stack.length ? s.stack.map((n, i) => (i ? '<span class="link" aria-hidden="true">→</span>' : '') + node(n)).join('') : '<span class="none">空</span>';
  const vars = '<div class="box' + chg(st, 'T1') + '"><div class="box-h">' + th('T1') + ' 的局部变量</div><div class="kvrow"><span class="rk">old</span><code>' + (s.old || '—') + '</code><span class="rk">next</span><code>' + (s.next || '—') + '</code>' +
    (v === 'stamp' ? '<span class="rk">stamp</span><code>' + (s.ms == null ? '—' : s.ms) + '</code>' : '') + '</div></div>';
  const held = '<div class="box' + chg(st, 'T2') + '"><div class="box-h">' + th('T2') + ' 弹出后拿在手里的节点</div><div class="schain">' + (s.held.length ? s.held.map(n => '<span class="snode" data-flip="h-' + n + '">' + n + '</span>').join('') : '<span class="none">无</span>') + '</div></div>';
  return '<div class="stack-v"><div class="box' + chg(st, 'top') + '"><div class="box-h">栈（栈顶 top 在最左）' + (v === 'stamp' ? '　版本号 <code>' + s.stamp + '</code>' : '') + '</div><div class="schain">' + chain + '</div></div>' +
    '<div class="grid2">' + vars + held + '</div>' + verdictHtml(s) + '</div>';
}
function abaSteps(v) {
  const stamp = v === 'stamp';
  const R1 = stamp ? 'old = top.get(stamp);' : 'old = top.get();';
  const base = [
    {t: '起点：栈是 A → B → C', d: 'T1 要弹出栈顶。CAS 的条件是“栈顶还是我读到的那个节点”。', hl: [],
      s: {stack: ['A', 'B', 'C'], held: [], stamp: 0}},
    {t: 'T1 读到 old = A，next = B，然后被切走', d: 'T1 记下了“栈顶是 A，弹出后栈顶应该变成 B”' + (stamp ? '，以及版本号 0' : '') + '。还没来得及 CAS，时间片用完了。', hl: [{p: 'P', f: R1, t: 'T1'}, {p: 'P', f: 'next = old.next;', t: 'T1'}], chg: ['T1'],
      s: {stack: ['A', 'B', 'C'], held: [], stamp: 0, old: 'A', next: 'B', ms: 0}},
    {t: 'T2 弹出 A', d: 'T2 一口气做了好几件事。第一件：弹出 A，栈顶变成 B。', hl: [], chg: ['top', 'T2'],
      s: {stack: ['B', 'C'], held: ['A'], stamp: 1, old: 'A', next: 'B', ms: 0}},
    {t: 'T2 弹出 B', d: '栈顶变成 C。B 现在在 T2 手里，正被它使用。', hl: [], chg: ['top', 'T2'],
      s: {stack: ['C'], held: ['A', 'B'], stamp: 2, old: 'A', next: 'B', ms: 0}},
    {t: 'T2 把 A 压回去', d: 'A.next 改成 C，栈顶又是 A 了。<b>从 T1 的角度看，栈顶还是 A，好像什么都没发生</b>，但 A 下面已经不是 B 了。', hl: [], chg: ['top', 'T2'],
      s: {stack: ['A', 'C'], held: ['B'], stamp: 3, old: 'A', next: 'B', ms: 0}}
  ];
  if (!stamp) return base.concat([
    {t: 'T1 回来执行 CAS(top: A → B)：成功', d: '栈顶确实是 A，CAS 成功，栈顶被改成 T1 当初记下的 next，也就是 B。', hl: [{p: 'P', f: 'compareAndSet(old, next)', t: 'T1'}], chg: ['top'],
      s: {stack: ['B', 'C'], held: ['B'], stamp: 4, old: 'A', next: 'B', bad: 'B',
        v: ['bad', '栈顶指向了 T2 手里的 B：B 会被再弹出一次，两个线程拿到同一个节点。CAS 只比较“是不是 A”，看不出 A 中间离开又回来过。']}}
  ]);
  return base.concat([
    {t: 'T1 回来执行 CAS：失败', d: '栈顶确实是 A，但版本号已经是 3，不等于 T1 读到的 0。T2 每改一次栈顶，版本号就加一，<b>“离开又回来”的痕迹被版本号记下来了</b>。', hl: [{p: 'P', f: 'compareAndSet(old, next, stamp[0]', t: 'T1'}], chg: ['T1'],
      s: {stack: ['A', 'C'], held: ['B'], stamp: 3, old: 'A', next: 'B', ms: 0}},
    {t: 'T1 重读：old = A，next = C，stamp = 3', d: '回到循环开头，读到的是最新的栈顶、最新的 next 和最新的版本号。', hl: [{p: 'P', f: R1, t: 'T1'}, {p: 'P', f: 'next = old.next;', t: 'T1'}], chg: ['T1'],
      s: {stack: ['A', 'C'], held: ['B'], stamp: 3, old: 'A', next: 'C', ms: 3}},
    {t: 'T1 再次 CAS：成功', d: '引用和版本号都对上了，栈顶改成 C，版本号变成 4。', hl: [{p: 'P', f: 'compareAndSet(old, next, stamp[0]', t: 'T1'}, {p: 'P', f: 'return old;', t: 'T1'}], chg: ['top'],
      s: {stack: ['C'], held: ['B'], stamp: 4, old: 'A', next: 'C', ms: 3, v: ['ok', 'T1 弹出了 A，栈里剩下 C，B 只在 T2 手里。这就是 AtomicStampedReference 解决 ABA 的方式：比较引用的同时比较版本号。']}}
  ]);
}

/* ===================== 5.4 AQS 排队（与可视化实验室同一份步骤） ===================== */
const AQS_SYNC = {
  nonfair: {id: 'S', title: 'ReentrantLock.NonfairSync（JDK 8，有删减）', lines: [
    'final void lock() {',
    '    if (compareAndSetState(0, 1))       // 先插队试一次',
    '        setExclusiveOwnerThread(current);',
    '    else',
    '        acquire(1);',
    '}',
    'protected final boolean tryAcquire(int acquires) {',
    '    int c = getState();',
    '    if (c == 0) {',
    '        if (compareAndSetState(0, acquires)) {',
    '            setExclusiveOwnerThread(current);',
    '            return true;',
    '        }',
    '    } else if (current == getExclusiveOwnerThread()) {',
    '        setState(c + acquires);          // 重入',
    '        return true;',
    '    }',
    '    return false;',
    '}']},
  fair: {id: 'S', title: 'ReentrantLock.FairSync（JDK 8，有删减）', lines: [
    'final void lock() {',
    '    acquire(1);                          // 不插队',
    '}',
    'protected final boolean tryAcquire(int acquires) {',
    '    int c = getState();',
    '    if (c == 0) {',
    '        if (!hasQueuedPredecessors() &&  // 前面有人就不抢',
    '            compareAndSetState(0, acquires)) {',
    '            setExclusiveOwnerThread(current);',
    '            return true;',
    '        }',
    '    } else if (current == getExclusiveOwnerThread()) {',
    '        setState(c + acquires);          // 重入',
    '        return true;',
    '    }',
    '    return false;',
    '}']}
};
const AQS_Q = {id: 'Q', title: 'AbstractQueuedSynchronizer（公平、非公平共用）', lines: [
  'public final void acquire(int arg) {',
  '    if (!tryAcquire(arg) &&',
  '        acquireQueued(addWaiter(Node.EXCLUSIVE), arg))',
  '        selfInterrupt();',
  '}',
  'final boolean acquireQueued(Node node, int arg) {',
  '    for (;;) {',
  '        final Node p = node.predecessor();',
  '        if (p == head && tryAcquire(arg)) {',
  '            setHead(node);                // 自己成为新的 head',
  '            p.next = null;',
  '            return interrupted;',
  '        }',
  '        if (shouldParkAfterFailedAcquire(p, node) &&  // 前驱标成 SIGNAL',
  '            parkAndCheckInterrupt())                   // LockSupport.park',
  '            interrupted = true;',
  '    }',
  '}',
  'public final boolean release(int arg) {',
  '    if (tryRelease(arg)) {               // state 减到 0 才返回 true',
  '        Node h = head;',
  '        if (h != null && h.waitStatus != 0)',
  '            unparkSuccessor(h);',
  '        return true;',
  '    }',
  '    return false;',
  '}']};
const WSN = {'0': '初始值', '-1': 'SIGNAL：释放时叫醒后继'};
const aqN = (id, thread, ws) => ({id, thread, ws});
function aqsStage(s, st) {
  const q = s.q.map((n, i) => Object.assign({}, n, {tags: [].concat(i === 0 ? ['head'] : [], i === s.q.length - 1 ? ['tail'] : []), note: WSN[n.ws]}));
  return '<div class="stack-v"><div class="grid2">' +
    '<div class="box kv' + chg(st, 'state') + '"><span class="rk">state（volatile int）</span><b class="big">' + s.state + '</b><span class="note">' + (s.state === 0 ? '0：没有线程持有锁' : '被持有，重入 ' + s.state + ' 层') + '</span></div>' +
    '<div class="box kv' + chg(st, 'owner') + '"><span class="rk">exclusiveOwnerThread</span><b class="reg">' + (s.owner ? th(s.owner) : '<code>null</code>') + '</b><span class="note">' + (s.owner ? '当前持有锁的线程' : '没有持有者') + '</span></div></div>' +
    '<div class="box"><div class="box-h">同步队列（双向链表）</div><div class="queue">' + qNodes(q, st, 'head = tail = null：队列还没初始化') + '</div></div>' +
    tCards(['T1', 'T2', 'T3', 'T4'], s.th, st) + '</div>';
}
function aqsSteps(v) {
  const fair = v === 'fair';
  const off = TX('NEW', '还没调用 lock()');
  const TH4 = (a, b, c, d) => ({T1: a, T2: b, T3: c, T4: d});
  const s1hl = fair ? [{p: 'S', f: 'acquire(1);', t: 'T1'}, {p: 'Q', f: 'if (!tryAcquire(arg) &&', t: 'T1'}, {p: 'S', f: 'if (!hasQueuedPredecessors() &&', t: 'T1'}, {p: 'S', f: 'compareAndSetState(0, acquires)) {', t: 'T1'}] : [{p: 'S', f: 'if (compareAndSetState(0, 1))', t: 'T1'}, {p: 'S', f: 'setExclusiveOwnerThread(current);', t: 'T1'}];
  const s3hl = fair ? [{p: 'S', f: 'acquire(1);', t: 'T2'}, {p: 'Q', f: 'if (!tryAcquire(arg) &&', t: 'T2'}, {p: 'S', f: 'return false;', t: 'T2'}] : [{p: 'S', f: 'if (compareAndSetState(0, 1))', t: 'T2'}, {p: 'Q', f: 'if (!tryAcquire(arg) &&', t: 'T2'}, {p: 'S', f: 'return false;', t: 'T2'}];
  const base = [
    {t: 'T1 加锁：一次 CAS 就成功', d: fair ? '公平锁的 lock() 直接调用 acquire(1)。tryAcquire 先用 hasQueuedPredecessors() 看前面有没有人：队列还没初始化，当然没人，于是 CAS 把 state 从 0 改成 1，持有者设成 T1。' : '非公平锁的 lock() 一上来就用 CAS 把 state 从 0 改成 1。成功了，就把 exclusiveOwnerThread 设成 T1。整个过程没碰队列，队列甚至还没初始化。', hl: s1hl, chg: ['state', 'owner', 'thT1'],
      s: {state: 1, owner: 'T1', q: [], th: TH4(TX('RUNNABLE', '持有锁'), off, off, off)}},
    {t: 'T1 再次加锁：重入只是 state + 1', d: 'state 不是 0，但持有者就是 T1 自己，所以 tryAcquire 直接把 state 加到 2。只有持有者自己能走到这一行，不存在竞争，所以不需要 CAS。', hl: [{p: 'S', f: 'setState(c + acquires);', t: 'T1'}], chg: ['state'],
      s: {state: 2, owner: 'T1', q: [], th: TH4(TX('RUNNABLE', '持有锁（重入 2 层）'), off, off, off)}},
    {t: 'T2 加锁失败，准备排队', d: (fair ? 'T2 调用 acquire(1)。' : 'T2 的 CAS 失败了（state = 2），进入 acquire(1)。') + 'tryAcquire 再试一次：state 不为 0，持有者也不是 T2，返回 false。接下来 T2 要去排队了。', hl: s3hl, chg: ['thT2'],
      s: {state: 2, owner: 'T1', q: [], th: TH4(TX('RUNNABLE', '持有锁（重入 2 层）'), TX('RUNNABLE', 'tryAcquire 失败'), off, off)}},
    {t: 'T2 入队：先建一个虚拟 head', d: '队列为空时，addWaiter 先用 CAS 放一个不代表任何线程的<b>虚拟节点</b>当 head，它替正在持有锁的 T1 占着位置。然后把 T2 的节点 CAS 到队尾。', hl: [{p: 'Q', f: 'acquireQueued(addWaiter(Node.EXCLUSIVE), arg))', t: 'T2'}], chg: ['n-h0', 'n-n2'],
      s: {state: 2, owner: 'T1', q: [aqN('h0', null, 0), aqN('n2', 'T2', 0)], th: TH4(TX('RUNNABLE', '持有锁（重入 2 层）'), TX('RUNNABLE', '已入队'), off, off)}},
    {t: 'T2 把前驱标成 SIGNAL，然后 park', d: 'T2 发现前驱就是 head，于是再 tryAcquire 一次，仍然失败。它把<b>前驱</b>的 waitStatus 改成 SIGNAL（-1），意思是“你释放锁时记得叫醒我”，然后调用 LockSupport.park() 睡下，状态 WAITING。', hl: [{p: 'Q', f: 'if (p == head && tryAcquire(arg)) {', t: 'T2'}, {p: 'Q', f: 'if (shouldParkAfterFailedAcquire', t: 'T2'}, {p: 'Q', f: 'parkAndCheckInterrupt())', t: 'T2'}], chg: ['n-h0', 'thT2'],
      s: {state: 2, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', 0)], th: TH4(TX('RUNNABLE', '持有锁（重入 2 层）'), TX('WAITING', 'park 中'), off, off)}},
    {t: 'T3 也来了：排在 T2 后面', d: 'T3 同样抢锁失败，入队到 T2 后面，把 T2 节点的 waitStatus 改成 SIGNAL，然后 park。每个节点只盯着自己的前驱。', hl: [{p: 'Q', f: 'acquireQueued(addWaiter(Node.EXCLUSIVE), arg))', t: 'T3'}, {p: 'Q', f: 'if (shouldParkAfterFailedAcquire', t: 'T3'}, {p: 'Q', f: 'parkAndCheckInterrupt())', t: 'T3'}], chg: ['n-n2', 'n-n3', 'thT3'],
      s: {state: 2, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], th: TH4(TX('RUNNABLE', '持有锁（重入 2 层）'), TX('WAITING', 'park 中'), TX('WAITING', 'park 中'), off)}},
    {t: 'T1 解锁一次：state 2 → 1', d: 'tryRelease 把 state 减 1，结果还不是 0，说明 T1 还持有一层重入。锁没有真正释放，也不会唤醒任何人。', hl: [{p: 'Q', f: 'if (tryRelease(arg)) {', t: 'T1'}], chg: ['state'],
      s: {state: 1, owner: 'T1', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], th: TH4(TX('RUNNABLE', '持有锁（还剩 1 层）'), TX('WAITING', 'park 中'), TX('WAITING', 'park 中'), off)}},
    {t: 'T1 再解锁：真正释放，唤醒 T2', d: 'state 减到 0，持有者清空。release 看到 head 的 waitStatus 不是 0，就调用 unparkSuccessor：把 head 的状态清零，并 unpark 它的后继 T2。<b>T2 醒了，但还没拿到锁</b>，它得回到循环里自己去抢。', hl: [{p: 'Q', f: 'if (tryRelease(arg)) {', t: 'T1'}, {p: 'Q', f: 'if (h != null && h.waitStatus != 0)', t: 'T1'}, {p: 'Q', f: 'unparkSuccessor(h);', t: 'T1'}], chg: ['state', 'owner', 'n-h0', 'thT2'],
      s: {state: 0, owner: null, q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], th: TH4(TX('RUNNABLE', '已释放锁'), TX('RUNNABLE', '被 unpark，准备重新抢锁'), TX('WAITING', 'park 中'), off)}}
  ];
  if (!fair) return base.concat([
    {t: '非公平：新来的 T4 插队成功', d: '就在 T2 从被唤醒到真正跑起来的这段时间里，T4 调用了 lock()。非公平锁不看队列，CAS 0 → 1 直接成功，T4 成了持有者。<b>T4 不用排队、不用挂起</b>，这就是非公平锁吞吐量更高的原因。', hl: [{p: 'S', f: 'if (compareAndSetState(0, 1))', t: 'T4'}, {p: 'S', f: 'setExclusiveOwnerThread(current);', t: 'T4'}], chg: ['state', 'owner', 'thT4'],
      s: {state: 1, owner: 'T4', q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], th: TH4(TX('RUNNABLE', '已释放锁'), TX('RUNNABLE', '正在重新抢锁'), TX('WAITING', 'park 中'), TX('RUNNABLE', '插队拿到锁'))}},
    {t: 'T2 白醒一次，重新 park', d: 'T2 回到 acquireQueued 的循环：前驱是 head，tryAcquire 却失败了（state = 1）。它重新把前驱标成 SIGNAL，再次 park。插队的代价落在了排队的线程身上，极端情况下它们会<b>饥饿</b>。', hl: [{p: 'Q', f: 'if (p == head && tryAcquire(arg)) {', t: 'T2'}, {p: 'Q', f: 'if (shouldParkAfterFailedAcquire', t: 'T2'}, {p: 'Q', f: 'parkAndCheckInterrupt())', t: 'T2'}], chg: ['n-h0', 'thT2'],
      s: {state: 1, owner: 'T4', q: [aqN('h0', null, -1), aqN('n2', 'T2', -1), aqN('n3', 'T3', 0)], th: TH4(TX('RUNNABLE', '已释放锁'), TX('WAITING', '又 park 了'), TX('WAITING', 'park 中'), TX('RUNNABLE', '持有锁'))}}
  ]);
  return base.concat([
    {t: '公平：T4 先看队列，乖乖排队', d: '公平锁的 tryAcquire 多了一步 hasQueuedPredecessors()：队列里有比自己早来的线程，就不抢。T4 入队到 T3 后面，把 T3 节点标成 SIGNAL，然后 park。', hl: [{p: 'S', f: 'if (!hasQueuedPredecessors() &&', t: 'T4'}, {p: 'Q', f: 'acquireQueued(addWaiter(Node.EXCLUSIVE), arg))', t: 'T4'}, {p: 'Q', f: 'parkAndCheckInterrupt())', t: 'T4'}], chg: ['n-n3', 'n-n4', 'thT4'],
      s: {state: 0, owner: null, q: [aqN('h0', null, 0), aqN('n2', 'T2', -1), aqN('n3', 'T3', -1), aqN('n4', 'T4', 0)], th: TH4(TX('RUNNABLE', '已释放锁'), TX('RUNNABLE', '正在重新抢锁'), TX('WAITING', 'park 中'), TX('WAITING', '排队并 park'))}},
    {t: 'T2 拿到锁，成为新的 head', d: 'T2 醒来，前驱是 head，tryAcquire 成功（state 0 → 1，前面也没有别人）。setHead 把 T2 的节点变成新的 head，并把节点里的 thread 清空：<b>head 永远代表“当前持有锁的那个人”</b>。', hl: [{p: 'Q', f: 'if (p == head && tryAcquire(arg)) {', t: 'T2'}, {p: 'Q', f: 'setHead(node);', t: 'T2'}], chg: ['state', 'owner', 'n-n2', 'thT2'],
      s: {state: 1, owner: 'T2', q: [aqN('n2', null, -1), aqN('n3', 'T3', -1), aqN('n4', 'T4', 0)], th: TH4(TX('RUNNABLE', '已释放锁'), TX('RUNNABLE', '持有锁'), TX('WAITING', 'park 中'), TX('WAITING', 'park 中'))}}
  ]);
}

/* ===================== 5.6 Condition：两条队列 ===================== */
const COND_CODE = [
  {id: 'C', title: '消费者 C1、C2：take()', lines: ['lock.lock();', 'try {', '    while (count == 0)', '        notEmpty.await();     // 空了就等', '    x = items[takeIdx]; count--;', '    notFull.signal();', '} finally {', '    lock.unlock();', '}']},
  {id: 'P', title: '生产者 P：put()', lines: ['lock.lock();', 'try {', '    while (count == items.length)', '        notFull.await();      // 满了就等', '    items[putIdx] = x; count++;', '    notEmpty.signal();        // 只叫醒消费者', '} finally {', '    lock.unlock();', '}']}
];
function condStage(s, st) {
  const q = (title, list, key, empty) => '<div class="box' + chg(st, key) + '"><div class="box-h">' + title + '</div><div class="queue">' + qNodes(list, st, empty) + '</div></div>';
  const sync = s.sync.length ? [{id: 'hd', thread: null, tags: ['head']}].concat(s.sync.map(t => ({id: t, thread: t}))) : [];
  return '<div class="stack-v"><div class="grid2">' +
    '<div class="box kv' + chg(st, 'owner') + '"><span class="rk">持有锁的线程</span><b class="reg">' + (s.owner ? th(s.owner) : '<code>null</code>') + '</b><span class="note">state = ' + (s.owner ? 1 : 0) + '</span></div>' +
    '<div class="box kv' + chg(st, 'count') + '"><span class="rk">缓冲区里的元素 count</span><b class="big">' + s.count + '</b></div></div>' +
    q('同步队列 · 等锁', sync, 'sync', '空：没人等锁') +
    q('notEmpty 的条件队列 · 消费者在这里等', s.ne.map(t => ({id: t, thread: t})), 'ne', '空') +
    q('notFull 的条件队列 · 生产者在这里等', [], 'nf', '空：缓冲区没满，生产者不用等') +
    tCards(['C1', 'C2', 'P'], s.th, st) + verdictHtml(s) + '</div>';
}
const COND_STEPS = (() => {
  const off = TX('NEW', '还没来');
  const T3 = (a, b, c) => ({C1: a, C2: b, P: c});
  return [
    {t: 'C1 加锁，发现缓冲区是空的', d: 'C1 拿到锁，while 检查 count == 0，条件不满足，要等。', hl: [{p: 'C', i: 0, t: 'C1'}, {p: 'C', i: 2, t: 'C1'}], chg: ['owner', 'thC1'],
      s: {owner: 'C1', count: 0, sync: [], ne: [], th: T3(TX('RUNNABLE', '持有锁'), off, off)}},
    {t: 'C1 调用 notEmpty.await()', d: 'C1 的节点进入 <b>notEmpty 的条件队列</b>，然后完全释放锁（重入几次就释放几次，记下这个数），最后 park。锁空出来了。', hl: [{p: 'C', i: 3, t: 'C1'}], chg: ['owner', 'ne', 'thC1'],
      s: {owner: null, count: 0, sync: [], ne: ['C1'], th: T3(TX('WAITING', '在 notEmpty 上等'), off, off)}},
    {t: 'C2 也来了，同样 await', d: 'C2 加锁、发现还是空的、await，排在 C1 后面。', hl: [{p: 'C', i: 0, t: 'C2'}, {p: 'C', i: 3, t: 'C2'}], chg: ['ne', 'thC2'],
      s: {owner: null, count: 0, sync: [], ne: ['C1', 'C2'], th: T3(TX('WAITING', '在 notEmpty 上等'), TX('WAITING', '在 notEmpty 上等'), off)}},
    {t: 'P 加锁，放进一个元素', d: '生产者拿到锁，缓冲区没满，不用等，放进一个元素，count = 1。', hl: [{p: 'P', i: 0, t: 'P'}, {p: 'P', i: 4, t: 'P'}], chg: ['owner', 'count', 'thP'],
      s: {owner: 'P', count: 1, sync: [], ne: ['C1', 'C2'], th: T3(TX('WAITING', '在 notEmpty 上等'), TX('WAITING', '在 notEmpty 上等'), TX('RUNNABLE', '持有锁'))}},
    {t: 'P 调用 notEmpty.signal()：C1 换了一条队', d: 'signal 把条件队列的第一个节点 C1 <b>挪到同步队列的队尾</b>。它只是换了一条队，还在睡，锁也还在 P 手里。', hl: [{p: 'P', i: 5, t: 'P'}], chg: ['sync', 'ne', 'thC1'],
      s: {owner: 'P', count: 1, sync: ['C1'], ne: ['C2'], th: T3(TX('WAITING', '在同步队列里等锁'), TX('WAITING', '在 notEmpty 上等'), TX('RUNNABLE', '持有锁'))}},
    {t: 'P 解锁：叫醒同步队列里的 C1', d: 'release 和 5.4 节一样：state 改回 0，unpark head 后面的线程，也就是 C1。', hl: [{p: 'P', i: 7, t: 'P'}], chg: ['owner', 'thC1', 'thP'],
      s: {owner: null, count: 1, sync: ['C1'], ne: ['C2'], th: T3(TX('RUNNABLE', '被叫醒，去抢锁'), TX('WAITING', '在 notEmpty 上等'), TX('TERMINATED', 'put 完成'))}},
    {t: 'C1 抢到锁，从 await 返回，取走元素', d: 'C1 拿回锁（恢复之前的重入次数）才从 await 返回，回到 while 再检查一次：count = 1，取走元素。', hl: [{p: 'C', i: 2, t: 'C1'}, {p: 'C', i: 4, t: 'C1'}], chg: ['owner', 'count', 'sync', 'thC1'],
      s: {owner: 'C1', count: 0, sync: [], ne: ['C2'], th: T3(TX('RUNNABLE', '持有锁'), TX('WAITING', '在 notEmpty 上等'), TX('TERMINATED', 'put 完成')),
        v: ['ok', 'C2 还在 notEmpty 上睡着：只有一个元素，本来就只该叫醒一个消费者。生产者等的是另一条 notFull 队列，这次 signal 碰不到它。用 synchronized 时所有线程挤在同一个 WaitSet，只能 notifyAll 全叫醒。']}}
  ];
})();

/* ===================== 6.2 CountDownLatch：共享模式的传播 ===================== */
const LATCH_CODE = v => [
  {id: 'S', title: 'CountDownLatch.Sync（JDK 8，有删减）', lines: [
    'protected int tryAcquireShared(int acquires) {   // await 调它',
    '    return (getState() == 0) ? 1 : -1;',
    '}',
    'protected boolean tryReleaseShared(int releases) { // countDown 调它',
    '    for (;;) {',
    '        int c = getState();',
    '        if (c == 0) return false;',
    '        int nextc = c - 1;',
    '        if (compareAndSetState(c, nextc))',
    '            return nextc == 0;         // 减到 0 才返回 true',
    '    }',
    '}']},
  {id: 'Q', title: v === 'share' ? 'AQS：共享节点拿到资源后' : '假如共享节点拿到后不传播', lines: v === 'share' ? [
    'private void setHeadAndPropagate(Node node, int propagate) {',
    '    setHead(node);                   // 自己成为新的 head',
    '    if (propagate > 0)               // 还有剩余',
    '        doReleaseShared();           // 接着叫醒下一个',
    '}'] : [
    'private void setHeadAndPropagate(Node node, int propagate) {',
    '    setHead(node);                   // 自己成为新的 head',
    '    // 假如没有下面两行：拿到就走，不管后面的人',
    '    // if (propagate > 0) doReleaseShared();',
    '}']}
];
function latchStage(s, st) {
  const q = s.hid ? [{id: s.hid, thread: null, tags: ['head'], note: s.hid === 'h0' ? '虚拟节点' : '原来是 ' + s.hid + ' 的节点'}].concat(s.q.map(t => ({id: t, thread: t, note: '共享节点'}))) : [];
  return '<div class="stack-v"><div class="box kv' + chg(st, 'state') + '"><span class="rk">state（还要等几次 countDown）</span><b class="big">' + s.state + '</b></div>' +
    '<div class="box"><div class="box-h">同步队列 · await 的线程在这里排队</div><div class="queue">' + qNodes(q, st, '还没有人排队') + '</div></div>' +
    tCards(['A', 'B', 'C', 'W1', 'W2'], s.th, st) + verdictHtml(s) + '</div>';
}
function latchSteps(v) {
  const off = TX('NEW', '还没开始');
  const T5 = (a, b, c, w1, w2) => ({A: a, B: b, C: c, W1: w1, W2: w2});
  const WT = TX('WAITING', '在 await 里排队'), RUN = TX('RUNNABLE', '干活中'), GONE = TX('TERMINATED', 'countDown 后走了');
  const base = [
    {t: 'new CountDownLatch(2)', d: 'state = 2：要等两次 countDown。W1、W2 是干活的线程，A、B、C 要等它们都干完。', hl: [],
      s: {state: 2, q: [], th: T5(off, off, off, RUN, RUN)}},
    {t: 'A、B、C 依次 await，排队睡下', d: 'tryAcquireShared 看到 state 不是 0，返回 -1（失败），三个线程依次入队、park。和单元五的独占模式一样排队，只是节点标成了“共享”。', hl: [{p: 'S', i: 0, t: 'A'}, {p: 'S', i: 1, t: 'A'}], chg: ['thA', 'thB', 'thC'],
      s: {state: 2, hid: 'h0', q: ['A', 'B', 'C'], th: T5(WT, WT, WT, RUN, RUN)}},
    {t: 'W1 countDown：state 2 → 1', d: 'CAS 减一，结果不是 0，tryReleaseShared 返回 false，谁也不叫。W1 不会阻塞，减完就走。', hl: [{p: 'S', i: 8, t: 'W1'}, {p: 'S', i: 9, t: 'W1'}], chg: ['state', 'thW1'],
      s: {state: 1, hid: 'h0', q: ['A', 'B', 'C'], th: T5(WT, WT, WT, GONE, RUN)}},
    {t: 'W2 countDown：state 1 → 0，叫醒 A', d: '减到 0，tryReleaseShared 返回 true，AQS 唤醒 head 后面的第一个线程 A。', hl: [{p: 'S', i: 8, t: 'W2'}, {p: 'S', i: 9, t: 'W2'}], chg: ['state', 'thW2', 'thA'],
      s: {state: 0, hid: 'h0', q: ['A', 'B', 'C'], th: T5(TX('RUNNABLE', '被叫醒'), WT, WT, GONE, GONE)}},
    {t: 'A 醒来再试：返回 1，通过', d: 'state 是 0，tryAcquireShared 返回 <b>1</b>（正数：拿到了，而且还有剩余）。A 的节点成为新的 head，A 从 await 返回。', hl: [{p: 'S', i: 1, t: 'A'}, {p: 'Q', i: 1, t: 'A'}], chg: ['n-A', 'thA'],
      s: {state: 0, hid: 'A', q: ['B', 'C'], th: T5(TX('RUNNABLE', '通过 await'), WT, WT, GONE, GONE)}}
  ];
  if (v === 'excl') return base.concat([
    {t: '假如不传播：A 拿到就走了', d: 'A 没有接着叫醒 B。B、C 还在 park，可 state 早就是 0 了。', hl: [{p: 'Q', i: 2, t: 'A'}],
      s: {state: 0, hid: 'A', q: ['B', 'C'], th: T5(TX('TERMINATED', '继续往下执行'), WT, WT, GONE, GONE),
        v: ['bad', 'B、C 要等别人再 release 才会醒，可 CountDownLatch 再也不会有人 release 了：它们会永远等下去。所以共享模式必须把唤醒一个接一个传下去。']}}
  ]);
  return base.concat([
    {t: 'A 接着叫醒 B', d: 'setHeadAndPropagate 看到返回值 1 > 0，调用 doReleaseShared 叫醒下一个共享节点 B。', hl: [{p: 'Q', i: 2, t: 'A'}, {p: 'Q', i: 3, t: 'A'}], chg: ['thB'],
      s: {state: 0, hid: 'A', q: ['B', 'C'], th: T5(TX('TERMINATED', '继续往下执行'), TX('RUNNABLE', '被 A 叫醒'), WT, GONE, GONE)}},
    {t: 'B 通过，再叫醒 C', d: 'B 的 tryAcquireShared 同样返回 1，B 成为新的 head，接着叫醒 C。', hl: [{p: 'S', i: 1, t: 'B'}, {p: 'Q', i: 3, t: 'B'}], chg: ['n-B', 'thB', 'thC'],
      s: {state: 0, hid: 'B', q: ['C'], th: T5(TX('TERMINATED', '继续往下执行'), TX('TERMINATED', '继续往下执行'), TX('RUNNABLE', '被 B 叫醒'), GONE, GONE)}},
    {t: 'C 通过，队列空了', d: '一次 countDown 归零，三个等待者像多米诺骨牌一样依次醒来。', hl: [{p: 'S', i: 1, t: 'C'}], chg: ['n-C', 'thC'],
      s: {state: 0, hid: 'C', q: [], th: T5(TX('TERMINATED', '继续往下执行'), TX('TERMINATED', '继续往下执行'), TX('TERMINATED', '继续往下执行'), GONE, GONE),
        v: ['ok', '每个共享节点拿到资源后，只要返回值大于 0，就负责叫醒下一个。这就是 6.1 节说的“传播”。']}}
  ]);
}

/* ===================== 7.3 线程池模拟器 ===================== */
function poolLab(root, cfg) {
  root.innerHTML = labTop(cfg) +
    '<div class="lab-head"><div class="ctrl"><div class="btns"><button type="button" class="btn primary p-one">提交 1 个</button><button type="button" class="btn p-burst">提交 6 个</button><button type="button" class="btn p-run" title="运行（空格）"></button>' + iconBtn('p-reset', 'reset', '重置') + '</div>' +
    segHtml('速度', [['sp', 1, '1×'], ['sp', 2, '2×'], ['sp', 4, '4×']]) + '</div>' +
    '<div class="narr" aria-live="polite"><div class="narr-k p-k"></div><p class="narr-t p-t"></p><p class="narr-p p-d"></p></div></div>' +
    '<div class="params">' +
      '<label><span>corePoolSize</span><input class="p-core" type="number" min="0" max="4" value="2"></label>' +
      '<label><span>maximumPoolSize</span><input class="p-max" type="number" min="1" max="6" value="4"></label>' +
      '<label><span>队列容量</span><input class="p-cap" type="number" min="1" max="8" value="3"></label>' +
      '<label><span>keepAliveTime（秒）</span><input class="p-keep" type="number" min="1" max="10" value="3"></label>' +
      '<label><span>任务耗时（秒）</span><input class="p-dur" type="number" min="1" max="10" value="4"></label>' +
      '<label><span>拒绝策略</span><select class="p-pol"><option value="abort">AbortPolicy</option><option value="caller">CallerRunsPolicy</option><option value="discard">DiscardPolicy</option><option value="oldest">DiscardOldestPolicy</option></select></label>' +
    '</div>' +
    '<div class="bench"><div class="code-col"><div class="box"><div class="box-h p-pathh"></div><ol class="flow p-flow"></ol></div><div class="box"><div class="box-h">事件记录（最新在上）</div><ol class="log p-log"></ol></div></div><div class="stage"></div></div>';
  const q = s => $(s, root);
  const stage = q('.stage'), flowEl = q('.p-flow'), logEl = q('.p-log'), pathH = q('.p-pathh');
  const bOne = q('.p-one'), bBurst = q('.p-burst'), bRun = q('.p-run');
  const POLN = {abort: 'AbortPolicy', caller: 'CallerRunsPolicy', discard: 'DiscardPolicy', oldest: 'DiscardOldestPolicy'};
  let PRM, POOL, timer = null, speed = 1;
  function readParams() {
    const g = (c, lo, hi) => { const el = q(c); let v = parseInt(el.value, 10); if (isNaN(v)) v = lo; v = Math.max(lo, Math.min(hi, v)); el.value = v; return v; };
    const core = g('.p-core', 0, 4);
    let max = g('.p-max', 1, 6);
    if (max < core) { max = Math.max(1, core); q('.p-max').value = max; }
    PRM = {core, max, cap: g('.p-cap', 1, 8), keep: g('.p-keep', 1, 10), dur: g('.p-dur', 1, 10)};
  }
  const pol = () => q('.p-pol').value;
  function log(text) { POOL.log.unshift({tm: POOL.t.toFixed(1) + 's', text}); if (POOL.log.length > 40) POOL.log.pop(); }
  function addWorker(task) { const w = {id: POOL.nextW++, task, wait: null, idle: 0}; POOL.workers.push(w); return w; }
  function execute(task) {
    const n = POOL.workers.length, qb = POOL.queue.length;
    let step, d, w;
    if (n < PRM.core) { w = addWorker(task); step = 1; d = '线程数 ' + n + ' < corePoolSize ' + PRM.core + '，新建线程 W' + w.id + ' 直接执行 #' + task.id + '。就算已有线程空闲，也照样新建。'; }
    else if (qb < PRM.cap) {
      POOL.queue.push(task); step = 2; d = '核心线程已经够数，#' + task.id + ' 放进队列（' + POOL.queue.length + '/' + PRM.cap + '）。';
      if (n === 0) { w = addWorker(null); d += '线程数是 0，于是补一个线程 W' + w.id + ' 来处理队列。'; }
      else if (POOL.workers.some(x => !x.task)) d += '有空闲线程正阻塞在队列上，它会马上把任务取走。';
    } else if (n < PRM.max) { w = addWorker(task); step = 3; d = '队列满了（' + qb + '/' + PRM.cap + '），线程数 ' + n + ' < maximumPoolSize ' + PRM.max + '，新建非核心线程 W' + w.id + ' 执行这个<b>新任务</b>，队列里的任务继续排着。'; }
    else {
      step = 4;
      const p = pol();
      if (p === 'abort') { POOL.rejected.push({id: task.id, how: '抛异常'}); d = '线程数已到 max ' + PRM.max + '，队列也满了。AbortPolicy：抛出 RejectedExecutionException，提交方要自己处理。'; }
      else if (p === 'discard') { POOL.rejected.push({id: task.id, how: '静默丢弃'}); d = '线程和队列都满了。DiscardPolicy：直接丢掉 #' + task.id + '，没有任何提示。'; }
      else if (p === 'oldest') { const old = POOL.queue.shift(); POOL.rejected.push({id: old.id, how: '被挤掉'}); POOL.queue.push(task); d = '线程和队列都满了。DiscardOldestPolicy：丢掉队列里最老的 #' + old.id + '，再把 #' + task.id + ' 放进队列。'; }
      else { POOL.caller = task; d = '线程和队列都满了。CallerRunsPolicy：由提交任务的线程自己执行 #' + task.id + '。它执行完之前没法再提交新任务，提交速度被迫降下来，这就是“反压”。'; }
    }
    POOL.path = {id: task.id, step, n, q: qb};
    POOL.lastT = '任务 #' + task.id + ' 走到了第 ' + '①②③④'.charAt(step - 1) + ' 步';
    POOL.lastD = d;
    log('提交 #' + task.id + '：' + d.replace(/<[^>]+>/g, ''));
  }
  function submit() { if (POOL.caller) return; execute({id: POOL.nextId++, left: PRM.dur, dur: PRM.dur}); }
  function tick(dt) {
    POOL.t += dt;
    if (POOL.caller) { POOL.caller.left -= dt; if (POOL.caller.left <= 0) { POOL.done++; log('提交线程执行完 #' + POOL.caller.id + '，可以继续提交了。'); POOL.caller = null; } }
    POOL.workers.forEach(w => {
      if (w.task) { w.task.left -= dt; if (w.task.left <= 0) { POOL.done++; log('W' + w.id + ' 完成 #' + w.task.id + '，回到循环调用 getTask() 取下一个。'); w.task = null; w.wait = null; } }
    });
    POOL.workers.forEach(w => {
      if (!w.task && POOL.queue.length) { w.task = POOL.queue.shift(); w.wait = null; log('W' + w.id + ' 从队列取出 #' + w.task.id + '。'); }
    });
    POOL.workers.slice().forEach(w => {
      if (w.task) return;
      if (!w.wait) { w.wait = POOL.workers.length > PRM.core ? 'poll' : 'take'; w.idle = 0; }
      if (w.wait !== 'poll') return;
      w.idle += dt;
      if (w.idle < PRM.keep) return;
      if (POOL.workers.length > PRM.core) {
        POOL.workers.splice(POOL.workers.indexOf(w), 1);
        const msg = 'W' + w.id + ' 空闲超过 keepAliveTime ' + PRM.keep + 's，poll 超时返回 null，runWorker 的循环结束，线程退出。现在剩 ' + POOL.workers.length + ' 个线程。';
        log(msg);
        POOL.lastT = 'W' + w.id + ' 空闲超时，退出了';
        POOL.lastD = msg + (w.id <= PRM.core ? '注意，W' + w.id + ' 是最早创建的那批线程之一：代码里核心线程和非核心线程没有标记，谁先超时谁退出，剩下的线程数降到 corePoolSize 就不再退了。' : '剩下的线程数一旦降到 corePoolSize，空闲线程就改用 take() 一直等，不再超时。');
      } else w.wait = 'take';
    });
  }
  const runLabel = () => { bRun.innerHTML = timer ? icon('pause') + '<span>暂停</span>' : icon('play') + '<span>运行</span>'; };
  function stopRun() { if (timer) { clearInterval(timer); timer = null; } runLabel(); }
  function reset() {
    stopRun(); readParams();
    POOL = {t: 0, nextId: 1, nextW: 1, workers: [], queue: [], rejected: [], done: 0, caller: null, path: null, log: [], lastT: '', lastD: ''};
    const pre = PRM.core + PRM.cap;
    for (let i = 0; i < pre; i++) execute({id: POOL.nextId++, left: PRM.dur, dur: PRM.dur});
    POOL.lastT = '已预先提交 ' + pre + ' 个任务';
    POOL.lastD = '前 ' + PRM.core + ' 个任务各新建了一个核心线程，后 ' + PRM.cap + ' 个进了队列，现在队列已满。再提交一个任务会走到哪一步？';
    log('预提交 ' + pre + ' 个任务：核心线程 ' + PRM.core + ' 个已建好，队列 ' + PRM.cap + '/' + PRM.cap + '。');
    render();
  }
  function toggleRun() {
    if (timer) { stopRun(); render(); return; }
    timer = setInterval(() => { tick(0.1 * speed); render(); }, 100);
    runLabel();
  }
  function flowHtml() {
    const p = POOL.path;
    const cls = k => (!p ? '' : k < p.step ? 'no' : k === p.step ? 'yes' : 'skip');
    const val = k => {
      if (!p || k > p.step) return '';
      if (k === 1) return '线程数 ' + p.n + ' < ' + PRM.core + ' ？' + (p.step === 1 ? '是' : '否');
      if (k === 2) return '队列 ' + p.q + '/' + PRM.cap + ' ' + (p.step === 2 ? '有空位' : '已满');
      if (k === 3) return '线程数 ' + p.n + ' < ' + PRM.max + ' ？' + (p.step === 3 ? '是' : '否');
      return '执行 ' + POLN[pol()];
    };
    return [
      ['线程数 < corePoolSize ？', '是 → 新建核心线程，直接执行这个任务'],
      ['队列还没满？', '是 → 放进队列，等空闲线程来取'],
      ['线程数 < maximumPoolSize ？', '是 → 新建非核心线程，直接执行这个任务'],
      ['线程和队列都满了', '→ 执行拒绝策略']
    ].map((x, i) => '<li class="' + cls(i + 1) + '"><span class="q">' + '①②③④'.charAt(i) + ' ' + esc(x[0]) + '</span><span class="a">' + esc(x[1]) + '</span>' + (val(i + 1) ? '<span class="v">' + esc(val(i + 1)) + '</span>' : '') + '</li>').join('');
  }
  function render() {
    q('.p-k').textContent = '模拟时间 ' + POOL.t.toFixed(1) + ' 秒' + (timer ? '' : ' · 已暂停');
    if (q('.p-t').textContent !== POOL.lastT) say(q('.p-t').parentNode);
    q('.p-t').textContent = POOL.lastT;
    q('.p-d').innerHTML = POOL.lastD;
    pathH.textContent = POOL.path ? '任务 #' + POOL.path.id + ' 在 execute() 里的判断路径' : 'execute() 的判断路径';
    flowEl.innerHTML = flowHtml();
    bOne.disabled = bBurst.disabled = !!POOL.caller;
    pressSeg(root, b => +b.dataset.sp === speed);
    const lastId = POOL.path ? POOL.path.id : -1;
    const task = (t, isNew) => '<span class="task' + (isNew ? ' new' : '') + '" data-flip="task' + t.id + '">#' + t.id + '</span>';
    const workers = POOL.workers.length ? POOL.workers.map(w => {
      let st, body;
      if (w.task) { st = 'RUNNABLE'; body = '<div class="st">执行 ' + task(w.task, w.task.id === lastId) + '　还剩 ' + Math.max(0, w.task.left).toFixed(1) + 's</div><div class="bar"><i style="width:' + Math.round(100 * (1 - Math.max(0, w.task.left) / w.task.dur)) + '%"></i></div>'; }
      else if (w.wait === 'poll') { st = 'TIMED_WAITING'; body = '<div class="st">空闲：poll(keepAlive) 等任务，' + Math.max(0, PRM.keep - w.idle).toFixed(1) + 's 后超时退出</div>'; }
      else { st = 'WAITING'; body = '<div class="st">空闲：阻塞在 workQueue.take()，不会超时</div>'; }
      return '<div class="wk" data-flip="w' + w.id + '"><div class="wk-h"><b>W' + w.id + '</b>' + pill(st) + '</div>' + body + '</div>';
    }).join('') : '<div class="none">线程池里还没有线程</div>';
    let slots = '';
    for (let i = 0; i < PRM.cap; i++) { const t = POOL.queue[i]; slots += '<span class="slot">' + (t ? task(t, t.id === lastId) : '') + '</span>'; }
    flip(stage, () => {
      stage.innerHTML = '<div class="stack-v">' +
        '<div class="stats"><div class="stat"><span class="rk">线程数</span><b>' + POOL.workers.length + ' / ' + PRM.max + '</b></div><div class="stat"><span class="rk">队列</span><b>' + POOL.queue.length + ' / ' + PRM.cap + '</b></div><div class="stat"><span class="rk">已完成</span><b>' + POOL.done + '</b></div><div class="stat"><span class="rk">被拒绝</span><b>' + POOL.rejected.length + '</b></div></div>' +
        '<div class="box"><div class="box-h">工作线程（核心 ' + PRM.core + ' 个，最多 ' + PRM.max + ' 个）</div><div class="workers">' + workers + '</div></div>' +
        '<div class="box"><div class="box-h">阻塞队列（先进先出，队头在左）</div><div class="slotsq">' + slots + '</div></div>' +
        '<div class="box"><div class="box-h">提交任务的线程（main）</div><div class="caller">' + (POOL.caller ? pill('RUNNABLE') + '<span>正在自己执行 ' + task(POOL.caller, true) + '（CallerRunsPolicy），还剩 ' + Math.max(0, POOL.caller.left).toFixed(1) + 's</span>' : '<span class="none">空闲，可以提交任务</span>') + '</div></div>' +
        '<div class="box"><div class="box-h">被拒绝 / 被丢弃的任务</div><div class="rej">' + (POOL.rejected.length ? POOL.rejected.map(r => '<span class="task" title="' + r.how + '">#' + r.id + ' · ' + r.how + '</span>').join('') : '<span class="none">暂无</span>') + '</div></div>' +
        '</div>';
    });
    logEl.innerHTML = POOL.log.slice(0, 14).map(x => '<li><span class="tm">' + x.tm + '</span><span>' + esc(x.text) + '</span></li>').join('');
  }
  bOne.onclick = () => { submit(); render(); };
  bBurst.onclick = () => { for (let i = 0; i < 6; i++) submit(); render(); };
  bRun.onclick = toggleRun;
  q('.p-reset').onclick = reset;
  ['.p-core', '.p-max', '.p-cap', '.p-keep', '.p-dur'].forEach(c => q(c).addEventListener('change', reset));
  q('.p-pol').addEventListener('change', render);
  $$('.seg button', root).forEach(b => { b.onclick = () => { speed = +b.dataset.sp; render(); }; });
  root._key = e => {
    if (e.key === ' ') { toggleRun(); render(); return true; }
    return false;
  };
  STOPPERS.push(() => { if (timer) { stopRun(); render(); } });
  reset();
}

/* ===================== 8.3 CompletableFuture：谁在等 ===================== */
const CF_CODE = {
  future: [{id: 'M', title: 'main 线程 · Future', lines: [
    'Future<User> uf = pool.submit(() -> userService.get(id));',
    'Future<List<Order>> of = pool.submit(() -> orderService.list(id));',
    'User user = uf.get();                // 阻塞等用户',
    'List<Order> orders = of.get();       // 阻塞等订单',
    'Page page = new Page(user, orders);  // main 自己合并',
    'doOtherWork();                       // 0.6 秒的其他工作']}],
  cf: [{id: 'M', title: 'main 线程 · CompletableFuture', lines: [
    'CompletableFuture<User> uf = supplyAsync(() -> userService.get(id), pool);',
    'CompletableFuture<List<Order>> of = supplyAsync(() -> orderService.list(id), pool);',
    'CompletableFuture<Page> pf = uf.thenCombine(of, Page::new);  // 只登记，不等',
    'doOtherWork();                       // 0.6 秒的其他工作',
    'Page page = pf.join();               // 真要用结果时才等']}]
};
const CF_SEG = {
  future: {main: [[0, 1.4, 'get() 阻塞', 'wait'], [1.4, 1.5, '合并', 'cb'], [1.5, 2.1, 'doOtherWork', 'run']],
    'pool-1': [[0, 1.0, '用户服务', 'run']], 'pool-2': [[0, 1.4, '订单服务', 'run']]},
  cf: {main: [[0, 0.6, 'doOtherWork', 'run'], [0.6, 1.5, 'join() 等', 'wait']],
    'pool-1': [[0, 1.0, '用户服务', 'run']], 'pool-2': [[0, 1.4, '订单服务', 'run'], [1.4, 1.5, '合并', 'cb']]}
};
function cfStage(s, st, v) {
  const T = 2.2, pc = x => (x / T * 100).toFixed(2) + '%';
  const lane = name => {
    const segs = CF_SEG[v][name].filter(g => g[0] < s.now).map(g => {
      const end = Math.min(g[1], s.now);
      return '<span class="tl-seg ' + g[3] + '" style="left:' + pc(g[0]) + ';width:' + pc(end - g[0]) + '" title="' + g[2] + '">' + (end - g[0] >= 0.35 ? g[2] : '') + '</span>';
    }).join('');
    return '<div class="tl-row"><div class="tl-name"><b>' + name + '</b>' + pill(s.th[name]) + '</div><div class="tl-track">' + segs + '<i class="tl-now" style="left:' + pc(s.now) + '"></i></div></div>';
  };
  const ticks = [0, 0.5, 1, 1.5, 2].map(x => '<span style="left:' + pc(x) + '">' + x + 's</span>').join('');
  return '<div class="stack-v"><div class="box"><div class="box-h">时间线 · 现在 t = ' + s.now.toFixed(1) + ' 秒</div><div class="tl">' + lane('main') + lane('pool-1') + lane('pool-2') +
    '<div class="tl-row"><div></div><div class="tl-axis">' + ticks + '</div></div></div>' +
    '<div class="tl-key"><span><i class="tl-sw run"></i>执行</span><span><i class="tl-sw wait"></i>阻塞等待</span><span><i class="tl-sw cb"></i>合并结果</span></div></div>' +
    '<div class="box kv' + chg(st, 'res') + '"><span class="rk">页面结果</span><span>' + s.res + '</span></div>' + verdictHtml(s) + '</div>';
}
function cfSteps(v) {
  const R = 'RUNNABLE', W = 'WAITING', E = 'TERMINATED';
  const th3 = (m, a, b) => ({main: m, 'pool-1': a, 'pool-2': b});
  if (v === 'future') return [
    {t: 't = 0：两个任务提交到线程池', d: '用户服务要 1.0 秒，订单服务要 1.4 秒，两个线程池线程同时开始。', hl: [{p: 'M', i: 0, t: 'main'}, {p: 'M', i: 1, t: 'main'}],
      s: {now: 0, th: th3(R, R, R), res: '还没有'}},
    {t: 'main 调用 uf.get()：卡住了', d: '用户服务还没返回，get() 阻塞，main 进入 WAITING。这段时间它什么都干不了。', hl: [{p: 'M', i: 2, t: 'main'}], chg: ['res'],
      s: {now: 0.5, th: th3(W, R, R), res: '还没有，main 在干等'}},
    {t: 't = 1.0：用户返回，接着等订单', d: 'uf.get() 返回了，main 马上又卡在 of.get() 上。', hl: [{p: 'M', i: 3, t: 'main'}],
      s: {now: 1.0, th: th3(W, E, R), res: '还没有，main 在干等'}},
    {t: 't = 1.4：订单返回，main 醒来合并', d: '两个结果都拿到了，main 在自己的线程里拼出页面。', hl: [{p: 'M', i: 4, t: 'main'}], chg: ['res'],
      s: {now: 1.5, th: th3(R, E, E), res: 'Page(user, orders)'}},
    {t: 't = 2.1：main 做完其他工作', d: 'doOtherWork 只能排在最后做。', hl: [{p: 'M', i: 5, t: 'main'}],
      s: {now: 2.1, th: th3(E, E, E), res: 'Page(user, orders)',
        v: ['bad', '总耗时 2.1 秒，main 有 1.4 秒在干等。两个调用是并行的，可 main 被 get() 拴住了，没法同时做别的事。']}}
  ];
  return [
    {t: 't = 0：两个任务提交到线程池', d: '和左边的 Future 写法一样，两个服务同时开始。', hl: [{p: 'M', i: 0, t: 'main'}, {p: 'M', i: 1, t: 'main'}],
      s: {now: 0, th: th3(R, R, R), res: '还没有'}},
    {t: 'thenCombine 只登记，立刻返回', d: '“两个都完成后合并”这个动作被登记到 uf 和 of 上，main 不等，直接去做别的事。', hl: [{p: 'M', i: 2, t: 'main'}, {p: 'M', i: 3, t: 'main'}],
      s: {now: 0.3, th: th3(R, R, R), res: '还没有，但合并动作已经登记好了'}},
    {t: 't = 0.6：main 做完别的事，调用 join', d: '结果还没出来，main 这才开始等。它是真的没事可做了才等的。', hl: [{p: 'M', i: 4, t: 'main'}],
      s: {now: 0.6, th: th3(W, R, R), res: '还没有'}},
    {t: 't = 1.0：用户返回', d: 'uf 完成时检查登记在它上面的动作：of 还没完成，合并先不执行。', hl: [],
      s: {now: 1.0, th: th3(W, E, R), res: '还没有'}},
    {t: 't = 1.4：订单返回，pool-2 顺手合并', d: 'of 完成时发现两个都齐了，<b>由刚完成任务的 pool-2 线程直接执行合并</b>（不带 Async 的回调，由完成上一步的线程执行）。', hl: [], chg: ['res'],
      s: {now: 1.45, th: th3(W, E, R), res: '正在合并'}},
    {t: 't = 1.5：合并完成，join 返回', d: 'pf 有了结果，main 从 join 返回。', hl: [{p: 'M', i: 4, t: 'main'}], chg: ['res'],
      s: {now: 1.5, th: th3(E, E, E), res: 'Page(user, orders)',
        v: ['ok', '总耗时 1.5 秒。区别不在“并行”，而在 main 不用一直守着：结果出来后要做什么，提前登记好，由线程池里的线程接着做。']}}
  ];
}

/* ===================== 9.3 ThreadLocal 引用链与 GC ===================== */
const TL_CODE = {
  leak: [{id: 'H', title: '线程池里的线程 W 执行一个请求', lines: [
    'void handle(Request req) {',
    '    ThreadLocal<User> tl = new ThreadLocal<>();',
    '    tl.set(loadUser(req));        // 存进 W 的 ThreadLocalMap',
    '    process();',
    '}                                 // 方法返回，局部变量 tl 没了',
    '// …… 某次 GC',
    '// W 回到线程池，接着执行下一个请求']}],
  remove: [{id: 'H', title: '线程池里的线程 W 执行一个请求', lines: [
    'void handle(Request req) {',
    '    ThreadLocal<User> tl = new ThreadLocal<>();',
    '    tl.set(loadUser(req));        // 存进 W 的 ThreadLocalMap',
    '    try {',
    '        process();',
    '    } finally {',
    '        tl.remove();              // 用完就删',
    '    }',
    '}                                 // 方法返回，局部变量 tl 没了',
    '// …… 某次 GC']}]
};
function tlStage(s) {
  const box = (x, y, w, h, title, sub, cls) => '<g class="rf-box ' + (cls || '') + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="9"/><text x="' + (x + w / 2) + '" y="' + (y + h / 2 - (sub ? 4 : -4)) + '" text-anchor="middle">' + title + '</text>' + (sub ? '<text class="sub" x="' + (x + w / 2) + '" y="' + (y + h / 2 + 14) + '" text-anchor="middle">' + sub + '</text>' : '') + '</g>';
  const edge = (d, cls, label, lx, ly) => '<path class="rf-e ' + cls + '" d="' + d + '" marker-end="url(#rf-a)"/>' + (label ? '<text class="rf-l" x="' + lx + '" y="' + ly + '" text-anchor="middle">' + label + '</text>' : '');
  const tlCls = s.tl ? '' : 'gone', valCls = s.val === 'gone' ? 'gone' : s.val === 'leak' ? 'leak' : '';
  let svg = '<svg class="rf-svg" viewBox="0 0 680 290" role="img" aria-label="ThreadLocal 引用链"><defs><marker id="rf-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="rf-m" d="M0 0L10 5L0 10z"/></marker></defs>';
  svg += box(20, 24, 170, 54, '栈帧：局部变量 tl', s.stack ? '方法还没返回' : '方法已返回', s.stack ? '' : 'gone');
  svg += box(440, 24, 220, 54, 'ThreadLocal 对象', s.tl ? '' : '已被 GC 回收', tlCls);
  svg += box(20, 196, 130, 54, '线程池线程 W', '不会结束');
  svg += box(175, 196, 130, 54, 'ThreadLocalMap', 'W.threadLocals');
  if (s.entry) {
    svg += '<g class="rf-box ' + (s.val === 'leak' ? 'leak' : '') + '"><rect x="335" y="176" width="150" height="94" rx="9"/><text x="410" y="196" text-anchor="middle">Entry</text>' +
      '<text class="sub" x="350" y="224">key  = ' + (s.tl ? 'ThreadLocal' : 'null') + '</text><text class="sub" x="350" y="254">value = User</text></g>';
  } else {
    svg += '<g class="rf-box gone"><rect x="335" y="176" width="150" height="94" rx="9"/><text x="410" y="228" text-anchor="middle">Entry 已删除</text></g>';
  }
  svg += box(510, 196, 150, 54, 'User 对象', s.val === 'gone' ? '已被 GC 回收' : s.val === 'leak' ? '回收不了' : 'value', valCls);
  if (s.stack) svg += edge('M190 51 H436', 'strong', '强引用', 312, 43);
  if (s.entry && s.tl) svg += edge('M485 214 C 520 190, 548 130, 550 82', 'weak', '弱引用', 592, 150);
  svg += edge('M150 223 H171', 'strong');
  if (s.entry) svg += edge('M305 223 H331', 'strong');
  if (s.entry) svg += edge('M485 248 H506', 'strong');
  svg += '</svg>';
  return '<div class="stack-v"><div class="box">' + svg + '<div class="rf-key"><span><i class="rf-sw"></i>强引用</span><span><i class="rf-sw weak"></i>弱引用</span></div></div>' + verdictHtml(s) + '</div>';
}
function tlSteps(v) {
  const first = {t: 'tl.set(user)：值存进了线程 W 身上', d: 'W 的 ThreadLocalMap 里多了一个 Entry：key 是 ThreadLocal 对象（弱引用），value 是 User（强引用）。ThreadLocal 对象同时被栈上的局部变量 tl 强引用着。', hl: [{p: 'H', i: 1, t: 'W'}, {p: 'H', i: 2, t: 'W'}],
    s: {stack: true, tl: true, entry: true, val: 'alive'}};
  if (v === 'leak') return [first,
    {t: '方法返回：栈上的 tl 没了', d: '现在 ThreadLocal 对象只剩 Entry.key 这一条<b>弱引用</b>。', hl: [{p: 'H', i: 4, t: 'W'}],
      s: {stack: false, tl: true, entry: true, val: 'alive'}},
    {t: 'GC：ThreadLocal 对象被回收，key 变成 null', d: '只剩弱引用的对象，下一次 GC 就会被回收。但 User 对象还被 W → Map → Entry 这条强引用链拴着，回收不了。', hl: [{p: 'H', i: 5, t: 'W'}],
      s: {stack: false, tl: false, entry: true, val: 'leak'}},
    {t: 'W 回到线程池，Entry 一直挂在它身上', d: 'W 不会结束，Map 一直在。这个 Entry 的 key 是 null，没有任何代码能再 get 到它，GC 也回收不了它的 value。', hl: [{p: 'H', i: 6, t: 'W'}],
      s: {stack: false, tl: false, entry: true, val: 'leak',
        v: ['bad', '泄漏的是 value。W 以后调用 get、set、remove 时，可能顺手清理掉 key 为 null 的条目，但不保证会发生。ThreadLocal 若是 static 的，key 永远不会被回收，连这点清理也指望不上。']}}
  ];
  return [first,
    {t: 'finally 里 tl.remove()', d: 'Entry 从 W 的 Map 里删掉，User 对象不再被 W 引用。', hl: [{p: 'H', i: 6, t: 'W'}],
      s: {stack: true, tl: true, entry: false, val: 'alive'}},
    {t: '方法返回：栈上的 tl 没了', d: 'ThreadLocal 对象和 User 对象都没有引用指着了。', hl: [{p: 'H', i: 8, t: 'W'}],
      s: {stack: false, tl: true, entry: false, val: 'alive'}},
    {t: 'GC：两个对象都被回收', d: 'W 回到线程池，身上的 Map 干干净净。', hl: [{p: 'H', i: 9, t: 'W'}],
      s: {stack: false, tl: false, entry: false, val: 'gone',
        v: ['ok', '不泄漏，也不会把这个请求的用户信息带给 W 执行的下一个请求。不管 ThreadLocal 是不是 static，用完 remove 都管用。']}}
  ];
}

/* ===================== 10.4 死锁：环形等待 ===================== */
const DL_A = '<0x0000000697c1aca8>', DL_B = '<0x0000000697c1acb8>';
const DL_CODE = v => [
  {id: 'T1', title: '线程 T1', lines: ['synchronized (a) {', '    sleep(100);', '    synchronized (b) {', '        // 用 a 和 b', '    }', '}']},
  {id: 'T2', title: '线程 T2', lines: v === 'cross' ? ['synchronized (b) {', '    sleep(100);', '    synchronized (a) {', '        // 用 a 和 b', '    }', '}'] : ['synchronized (a) {', '    sleep(100);', '    synchronized (b) {', '        // 用 a 和 b', '    }', '}']}
];
const DL_JSTACK = 'Found one Java-level deadlock:\n"T1":\n  waiting to lock monitor ... (object 0x0000000697c1acb8, a java.lang.Object),\n  which is held by "T2"\n"T2":\n  waiting to lock monitor ... (object 0x0000000697c1aca8, a java.lang.Object),\n  which is held by "T1"';
function dlStage(s, st) {
  const lock = (k, addr) => {
    const x = s.locks[k];
    return '<div class="zone ' + (x.owner ? 'z-owner' : '') + chg(st, 'lk' + k) + '"><div class="zk">锁 ' + k + ' <span class="note">' + esc(addr) + '</span></div><div class="toks"><span class="rk">持有</span>' + (x.owner ? th(x.owner, 'own-' + k + x.owner) : '<span class="none">无</span>') + '</div><div class="toks"><span class="rk">排队</span>' + (x.wait.length ? x.wait.map(t => th(t, 'w-' + k + t)).join('') : '<span class="none">无</span>') + '</div></div>';
  };
  return '<div class="stack-v"><div class="grid2">' + lock('a', DL_A) + lock('b', DL_B) + '</div>' +
    '<div class="box"><div class="box-h">两个线程此刻的状态</div>' + thrTable(['T1', 'T2'], s.th, st) + '</div>' +
    '<div class="box' + chg(st, 'graph') + '"><div class="box-h">等待关系</div><div class="wfg">' + s.graph + '</div></div>' +
    (s.js ? '<pre class="js-pre">' + esc(s.js) + '</pre>' : '') + verdictHtml(s) + '</div>';
}
function dlSteps(v) {
  const L = x => '- locked ' + (x === 'a' ? DL_A : DL_B), WL = x => '- waiting to lock ' + (x === 'a' ? DL_A : DL_B);
  const N = TS('NEW', '', '还没开始');
  if (v === 'cross') return [
    {t: 'T1 拿到 a', d: 'T1 进入第一个同步块，然后 sleep(100)。sleep 不释放锁。', hl: [{p: 'T1', i: 0, t: 'T1'}, {p: 'T1', i: 1, t: 'T1'}], chg: ['lka', 'thT1'],
      s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: null, wait: []}}, th: {T1: TS('TIMED_WAITING', L('a'), '拿着 a 在 sleep'), T2: N}, graph: '还没有人在等'}},
    {t: 'T2 拿到 b', d: 'T2 的加锁顺序和 T1 相反：先拿 b。', hl: [{p: 'T2', i: 0, t: 'T2'}, {p: 'T2', i: 1, t: 'T2'}], chg: ['lkb', 'thT2'],
      s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: 'T2', wait: []}}, th: {T1: TS('TIMED_WAITING', L('a'), '拿着 a 在 sleep'), T2: TS('TIMED_WAITING', L('b'), '拿着 b 在 sleep')}, graph: '还没有人在等'}},
    {t: 'T1 醒来去拿 b：被 T2 占着', d: 'T1 进入 b 的 EntryList，状态 BLOCKED。注意它<b>手里还拿着 a</b>：这就是“占有并等待”。', hl: [{p: 'T1', i: 2, t: 'T1'}], chg: ['lkb', 'thT1', 'graph'],
      s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: 'T2', wait: ['T1']}}, th: {T1: TS('BLOCKED', WL('b'), '拿着 a，等 b'), T2: TS('TIMED_WAITING', L('b'), '拿着 b 在 sleep')}, graph: th('T1') + ' 等 b → b 在 ' + th('T2') + ' 手里'}},
    {t: 'T2 醒来去拿 a：被 T1 占着，成环', d: 'T2 也 BLOCKED。T1 等 T2 放 b，T2 等 T1 放 a，谁都不会先放手：<b>循环等待</b>形成，两个线程永远卡住。', hl: [{p: 'T2', i: 2, t: 'T2'}], chg: ['lka', 'thT2', 'graph'],
      s: {locks: {a: {owner: 'T1', wait: ['T2']}, b: {owner: 'T2', wait: ['T1']}}, th: {T1: TS('BLOCKED', WL('b'), '拿着 a，等 b'), T2: TS('BLOCKED', WL('a'), '拿着 b，等 a')},
        graph: th('T1') + ' 等 b → b 在 ' + th('T2') + ' 手里 → ' + th('T2') + ' 等 a → a 在 ' + th('T1') + ' 手里 → 回到起点', js: DL_JSTACK,
        v: ['bad', '上面是 JDK 17 上真实的 jstack 输出（节选）：它直接指出了这个环。互斥、占有并等待、不可剥夺、循环等待，四个条件全部满足。']}}
  ];
  return [
    {t: 'T1 拿到 a', d: '两个线程约定好：都先拿 a，再拿 b。', hl: [{p: 'T1', i: 0, t: 'T1'}, {p: 'T1', i: 1, t: 'T1'}], chg: ['lka', 'thT1'],
      s: {locks: {a: {owner: 'T1', wait: []}, b: {owner: null, wait: []}}, th: {T1: TS('TIMED_WAITING', L('a'), '拿着 a 在 sleep'), T2: N}, graph: '还没有人在等'}},
    {t: 'T2 也先拿 a：拿不到，排队', d: 'T2 BLOCKED 在 a 上，但它<b>手里什么锁都没有</b>，不会挡住任何人。', hl: [{p: 'T2', i: 0, t: 'T2'}], chg: ['lka', 'thT2', 'graph'],
      s: {locks: {a: {owner: 'T1', wait: ['T2']}, b: {owner: null, wait: []}}, th: {T1: TS('TIMED_WAITING', L('a'), '拿着 a 在 sleep'), T2: TS('BLOCKED', WL('a'), '两手空空，等 a')}, graph: th('T2') + ' 等 a → a 在 ' + th('T1') + ' 手里 → ' + th('T1') + ' 不等任何人'}},
    {t: 'T1 拿到 b，用完后依次释放', d: 'b 没人占，T1 直接拿到，用完后先放 b 再放 a，线程结束。', hl: [{p: 'T1', i: 2, t: 'T1'}, {p: 'T1', i: 5, t: 'T1'}], chg: ['lka', 'lkb', 'thT1'],
      s: {locks: {a: {owner: null, wait: ['T2']}, b: {owner: null, wait: []}}, th: {T1: TS('TERMINATED', '', '完成'), T2: TS('BLOCKED', WL('a'), '马上能拿到 a')}, graph: th('T2') + ' 等 a → a 空出来了'}},
    {t: 'T2 拿到 a，再拿到 b，完成', d: 'T2 依次拿到两把锁，顺利完成。', hl: [{p: 'T2', i: 0, t: 'T2'}, {p: 'T2', i: 2, t: 'T2'}], chg: ['lka', 'lkb', 'thT2', 'graph'],
      s: {locks: {a: {owner: 'T2', wait: []}, b: {owner: 'T2', wait: []}}, th: {T1: TS('TERMINATED', '', '完成'), T2: TS('RUNNABLE', L('b'), '拿着 a 和 b')}, graph: '没有人在等',
        v: ['ok', '所有线程按同一个顺序加锁，等待关系只会指向“顺序更靠前的锁”，不可能绕回来成环。转账时“先锁 ID 小的账户”就是这个做法。']}}
  ];
}

/* ===================== 11.1 循环打印 ABC：notifyAll 与 Condition ===================== */
const ABC_CODE = {
  all: [{id: 'X', title: 'A、B、C 三个线程都执行（myTurn 分别是 0、1、2）', lines: [
    'synchronized (LOCK) {',
    '    while (state != myTurn)',
    '        LOCK.wait();',
    '    print(ch);',
    '    state = (state + 1) % 3;',
    '    LOCK.notifyAll();          // 把所有人都叫醒',
    '}']}],
  cond: [{id: 'X', title: 'A、B、C 三个线程都执行（id 分别是 0、1、2）', lines: [
    'lock.lock();',
    'try {',
    '    while (state != id)',
    '        conds[id].await();      // 在自己的条件队列上等',
    '    print(ch);',
    '    state = (id + 1) % 3;',
    '    conds[state].signal();      // 只叫醒下一个',
    '} finally { lock.unlock(); }']}]
};
function abcStage(s, st, v) {
  const top = '<div class="grid2"><div class="box kv' + chg(st, 'state') + '"><span class="rk">state（该谁打印）</span><b class="big">' + s.state + '</b><span class="note">' + ['轮到 A', '轮到 B', '轮到 C'][s.state] + '</span></div>' +
    '<div class="box kv' + chg(st, 'out') + '"><span class="rk">已经打印 · 白醒次数</span><b class="big" style="font-size:22px">' + (s.out || '—') + '</b><span class="note">白醒 ' + s.waste + ' 次</span></div></div>';
  let mid;
  if (v === 'all') mid = '<div class="box"><div class="box-h">对象 LOCK 的 monitor</div>' + zones(s.mon) + '</div>';
  else mid = '<div class="box"><div class="box-h">一把 ReentrantLock，三个 Condition</div><div class="zones4">' +
    zone('持有锁', s.owner ? [s.owner] : [], '', 'z-owner', 'own') + zone('同步队列', s.sync, '等锁', 'z-entry', 'sq') +
    zone('conds[0]', s.c[0], 'A 在这等', 'z-wait', 'c0') + zone('conds[1]', s.c[1], 'B 在这等', 'z-wait', 'c1') + zone('conds[2]', s.c[2], 'C 在这等', 'z-wait', 'c2') + '</div></div>';
  return '<div class="stack-v">' + top + mid + verdictHtml(s) + '</div>';
}
function abcSteps(v) {
  if (v === 'all') return [
    {t: '起点：轮到 A，B 和 C 在 WaitSet 里', d: 'state = 0。B、C 先来过，没轮到自己，都 wait 了。A 是 Owner。', hl: [{p: 'X', i: 1, t: 'A'}],
      s: {state: 0, out: '', waste: 0, mon: {owner: 'A', entry: [], wait: ['B', 'C']}}},
    {t: 'A 打印，state = 1，notifyAll', d: 'notifyAll 把 WaitSet 里的 B 和 C <b>全部</b>挪到 EntryList。其实只有 B 该醒。', hl: [{p: 'X', i: 3, t: 'A'}, {p: 'X', i: 4, t: 'A'}, {p: 'X', i: 5, t: 'A'}], chg: ['state', 'out'],
      s: {state: 1, out: 'A', waste: 0, mon: {owner: 'A', entry: ['B', 'C'], wait: []}}},
    {t: 'C 先抢到锁：没轮到，又睡回去', d: 'A 退出同步块，进入下一轮又来排队。C 先抢到锁，state = 1 不是它，wait 回 WaitSet。<b>这次唤醒白费了。</b>', hl: [{p: 'X', i: 1, t: 'C'}, {p: 'X', i: 2, t: 'C'}], chg: ['out'],
      s: {state: 1, out: 'A', waste: 1, mon: {owner: null, entry: ['B', 'A'], wait: ['C']}}},
    {t: 'B 抢到锁，打印，state = 2，notifyAll', d: 'B 打印后又把所有人叫醒：C 该醒，A 不该醒。', hl: [{p: 'X', i: 3, t: 'B'}, {p: 'X', i: 4, t: 'B'}, {p: 'X', i: 5, t: 'B'}], chg: ['state', 'out'],
      s: {state: 2, out: 'A B', waste: 1, mon: {owner: 'B', entry: ['A', 'C'], wait: []}}},
    {t: 'A 先抢到锁：没轮到，又睡回去', d: 'A 是刚才排队时就在 EntryList 里的，它检查条件后 wait。被 notifyAll 叫起来的人里，又有一个白跑一趟。', hl: [{p: 'X', i: 1, t: 'A'}, {p: 'X', i: 2, t: 'A'}], chg: ['out'],
      s: {state: 2, out: 'A B', waste: 2, mon: {owner: null, entry: ['C'], wait: ['A']}}},
    {t: 'C 抢到锁，打印', d: '终于轮到 C。程序是对的，只是每打印一个字母，都有线程被白白叫醒、抢锁、检查条件、再睡回去。', hl: [{p: 'X', i: 3, t: 'C'}], chg: ['out'],
      s: {state: 0, out: 'A B C', waste: 2, mon: {owner: 'C', entry: [], wait: ['A']},
        v: ['bad', '打印 3 个字母，白醒 2 次。线程越多，每次 notifyAll 叫醒的“错的人”越多，每个白醒的线程都要抢一次锁、进出一次内核。']}}
  ];
  return [
    {t: '起点：轮到 A，B、C 各在自己的条件队列上', d: 'state = 0。B 等在 conds[1] 上，C 等在 conds[2] 上，A 持有锁。', hl: [{p: 'X', i: 2, t: 'A'}],
      s: {state: 0, out: '', waste: 0, owner: 'A', sync: [], c: [[], ['B'], ['C']]}},
    {t: 'A 打印，state = 1，conds[1].signal()', d: 'signal 只把 conds[1] 上的 B 挪到同步队列。C 完全不受影响。', hl: [{p: 'X', i: 4, t: 'A'}, {p: 'X', i: 5, t: 'A'}, {p: 'X', i: 6, t: 'A'}], chg: ['state', 'out'],
      s: {state: 1, out: 'A', waste: 0, owner: 'A', sync: ['B'], c: [[], [], ['C']]}},
    {t: 'A 解锁，下一轮在 conds[0] 上等', d: 'A 解锁时叫醒同步队列里的 B。A 进入下一轮，检查发现没轮到自己，在 conds[0] 上 await。A 不是被叫醒的，只是自己检查了一次。', hl: [{p: 'X', i: 7, t: 'A'}, {p: 'X', i: 3, t: 'A'}],
      s: {state: 1, out: 'A', waste: 0, owner: 'B', sync: [], c: [['A'], [], ['C']]}},
    {t: 'B 打印，state = 2，conds[2].signal()', d: '只叫醒 C。', hl: [{p: 'X', i: 4, t: 'B'}, {p: 'X', i: 5, t: 'B'}, {p: 'X', i: 6, t: 'B'}], chg: ['state', 'out'],
      s: {state: 2, out: 'A B', waste: 0, owner: 'B', sync: ['C'], c: [['A'], [], []]}},
    {t: 'C 打印，state = 0，conds[0].signal()', d: 'B 解锁后到 conds[1] 上等，C 拿到锁打印，然后只叫醒 A。', hl: [{p: 'X', i: 4, t: 'C'}, {p: 'X', i: 6, t: 'C'}], chg: ['state', 'out'],
      s: {state: 0, out: 'A B C', waste: 0, owner: 'C', sync: ['A'], c: [[], ['B'], []],
        v: ['ok', '打印 3 个字母，白醒 0 次：每次 signal 只叫醒下一个该打印的线程。这就是“一把锁配多个 Condition”的价值（5.6 节）。']}}
  ];
}

/* ===================== 注册表 =====================
   逐步演示只写配置（code / steps / stage），交给 stepLab；自己管交互的演示用 run 指定挂载函数。
   键名就是正文里挂载点的 data-lab，也是实验室页面的地址（lab/index.html#键名）。 */
const DEMOS = {
  monitordemo: {title: '跟着 MonitorStateDemo 走一遍', intro: '和下面的 MonitorStateDemo 是同一个场景：三个线程分别待在 Owner、EntryList、WaitSet。每一步都标出了此刻的线程状态和 jstack 里会看到的那一行。', code: () => MD_CODE, steps: mdSteps, stage: mdStage},
  statemachine: {title: '线程的 6 种状态是怎么转换的', intro: '每次只能点当前状态下真实存在的操作。留意两个容易错的地方：被 notify 的线程先变成 BLOCKED；等 ReentrantLock 的线程是 WAITING。', run: stateMachine},
  notifydemo: {title: '三个线程轮流打印：notify 为什么会卡死', intro: '同一个场景，切换 notify 和 notifyAll 对比。这也是单元十一“循环打印 ABC”最容易写错的地方。', variants: [{key: 'one', label: 'notify()'}, {key: 'all', label: 'notifyAll()'}], variantLabel: '唤醒方式', code: NT_CODE, steps: ntSteps, stage: ntStage},
  interruptdemo: {title: '中断标志是怎么被“吞掉”的', intro: '盯住中断标志位这一个比特。切换 catch 里的写法，看线程能不能停下来。', variants: [{key: 'keep', label: 'catch 里恢复标志'}, {key: 'drop', label: 'catch 里什么都不做'}], variantLabel: 'catch 写法', code: IT_CODE, steps: itSteps, stage: itStage},
  race: {title: 'count++ 为什么会丢', intro: '两个线程各执行一次 count++，正确结果是 2。点哪个线程，哪个线程就执行一条字节码。试试先让两个线程都“读”一次，再各自写回。', run: raceLab},
  min2: {title: '各加 50 次，最小为什么是 2', intro: '把上面那段构造过程一步步放慢。', code: () => [{id: 'X', title: '两个线程都执行', lines: ['for (int i = 0; i < 50; i++) {', '    x++;   // 读 x → 加 1 → 写回 x', '}']}], steps: () => M2_STEPS, stage: m2Stage},
  visibility: {title: '一个核写的值，另一个核为什么看不到', intro: '线程 A 把 stop 改成 true，线程 B 在另一个核上循环读 stop。切换“普通变量 / volatile”，对比写缓冲、缓存行和失效队列的变化。', variants: [{key: 'plain', label: '普通变量'}, {key: 'vol', label: 'volatile'}], variantLabel: '变量类型', code: v => VIS_CODE[v], steps: visSteps, stage: visStage},
  hb: {title: '用 happens-before 推出 ④ 一定打印 42', intro: '一条边一条边地连。切换到“普通变量”，看链条从哪里断开。', variants: [{key: 'vol', label: 'ready 是 volatile'}, {key: 'plain', label: 'ready 是普通变量'}], variantLabel: 'ready 的类型', code: HB_CODE, steps: hbSteps, stage: hbStage},
  dcl: {title: '没有 volatile 的 DCL 怎么拿到“半个对象”', intro: '两个线程同时调用 getInstance()。切换有无 volatile，对比 ② ③ 的执行顺序。', variants: [{key: 'plain', label: '没有 volatile'}, {key: 'vol', label: '加上 volatile'}], variantLabel: 'instance 的声明', code: DCL_CODE, steps: dclSteps, stage: dclStage},
  bytecode: {title: '沿着字节码走一遍：正常出口和异常出口', intro: '同一段字节码，切换“正常执行 / 抛出异常”，看两条路径怎么都走到 monitorexit。', variants: [{key: 'ok', label: '正常执行'}, {key: 'ex', label: '抛出异常'}], variantLabel: '执行路径', code: BC_CODE, steps: bcSteps, stage: bcStage},
  markword: {title: '把 Mark Word 的 64 位摊开看', intro: '下面每个十六进制值都是 MarkWordDemo 在 JDK 17 上打印出来的真实值。切换锁状态，看同样的 64 位在不同状态下怎么被重新解读。', run: markWordLab},
  lifecycle: {title: 'synchronized 的一生', intro: '把本单元串起来：一个对象从创建到被两个线程争抢，Mark Word 怎么变，ObjectMonitor 什么时候出现，线程怎么在三个区域之间移动。', code: LC_CODE, steps: lcSteps, stage: lcStage},
  upgrade: {title: '锁升级：每一级省掉了什么', intro: '偏向锁打开时，一个对象先后被 T1、T2、T3 加锁。看 Mark Word 的比特怎么变，以及每次加锁付出的代价。', code: UP_CODE, steps: upSteps, stage: upStage},
  cas: {title: '两个线程同时自增：CAS 失败了就重来', intro: '盯住内存里的 value 和两个线程各自读到的值。和 2.2 节的 count++ 对比：同样是两个线程读到同一个旧值，CAS 在写回那一步拦住了过时的写入。', code: () => CAS_CODE, steps: () => CAS_STEPS, stage: casStage},
  aba: {title: 'ABA：栈顶还是 A，栈却已经变了', intro: '一个用 CAS 实现的无锁栈。T1 读完栈顶后被切走，T2 趁机弹出两个、再压回一个。切换上面的引用类型，对比有无版本号。', variants: [{key: 'plain', label: 'AtomicReference'}, {key: 'stamp', label: 'AtomicStampedReference'}], variantLabel: '栈顶引用', code: ABA_CODE, steps: abaSteps, stage: abaStage},
  aqs: {title: '四个线程抢一把 ReentrantLock', intro: '比上面的表多了两件事：T1 重入一次，以及 T1 释放后新来的 T4。前 8 步公平锁和非公平锁完全一样，从第 9 步开始切换“非公平 / 公平”，看 T4 会不会插队。', variants: [{key: 'nonfair', label: '非公平（默认）'}, {key: 'fair', label: '公平'}], variantLabel: '锁类型', code: v => [AQS_SYNC[v], AQS_Q], steps: aqsSteps, stage: aqsStage},
  cond: {title: '一把锁、两条队列：await 和 signal 在挪什么', intro: '两个消费者 C1、C2 先来，缓冲区是空的；然后生产者 P 放进一个元素。盯住节点在“条件队列”和“同步队列”之间怎么移动。', code: () => COND_CODE, steps: () => COND_STEPS, stage: condStage},
  latch: {title: 'CountDownLatch 归零：唤醒一个接一个传下去', intro: 'A、B、C 三个线程 await，W1、W2 各 countDown 一次。切换到“假如不传播”，看少了 setHeadAndPropagate 会怎样。', variants: [{key: 'share', label: '共享模式（实际）'}, {key: 'excl', label: '假如不传播'}], variantLabel: '唤醒方式', code: LATCH_CODE, steps: latchSteps, stage: latchStage},
  pool: {title: '线程池模拟器：任务会走到哪一步', intro: '每个任务要执行一段时间。先预提交了一批任务，把核心线程和队列都占满了。这时再提交一个任务会走到哪一步？点“提交 1 个”，再点“运行”，看线程怎么消化队列、空闲后怎么超时退出。改参数会重置模拟。', run: poolLab},
  cf: {title: '同样是并行调用，main 线程在干什么', intro: '用户服务 1.0 秒，订单服务 1.4 秒，main 还有 0.6 秒的其他工作。切换两种写法，看总耗时和 main 的等待时间。', variants: [{key: 'future', label: 'Future + get()'}, {key: 'cf', label: 'CompletableFuture'}], variantLabel: '写法', code: v => CF_CODE[v], steps: cfSteps, stage: cfStage},
  tlref: {title: '顺着引用链看：泄漏的是 key 还是 value', intro: '线程池里的线程 W 处理一个请求。实线是强引用，虚线是弱引用。切换“用完 remove”，对比 GC 之后剩下什么。', variants: [{key: 'leak', label: '忘了 remove'}, {key: 'remove', label: 'finally 里 remove'}], variantLabel: '写法', code: v => TL_CODE[v], steps: tlSteps, stage: tlStage},
  deadlock: {title: '两把锁、两个线程：环是怎么形成的', intro: '切换加锁顺序：两个线程各按自己的顺序加锁，还是都按 a → b 的固定顺序。每一步都标出了 jstack 里会看到的那一行。', variants: [{key: 'cross', label: '顺序相反'}, {key: 'order', label: '固定顺序'}], variantLabel: '加锁顺序', code: DL_CODE, steps: dlSteps, stage: dlStage},
  abc: {title: 'notifyAll 和 Condition：每次叫醒了谁', intro: '同一道题的写法一和写法二。右上角数着“白醒”的次数：被叫醒后发现没轮到自己、又睡回去的次数。', variants: [{key: 'all', label: 'synchronized + notifyAll'}, {key: 'cond', label: '三个 Condition'}], variantLabel: '写法', code: v => ABC_CODE[v], steps: abcSteps, stage: abcStage}
};
