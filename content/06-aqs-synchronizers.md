# 单元六 Semaphore、CountDownLatch 与读写锁

**先问谁要等、等什么、要等几轮。** 最多 3 个请求同时访问接口，用 `Semaphore`。主线程等 3 页导入完成，用 `CountDownLatch`。3 个线程每轮都要互相等齐，用 `CyclicBarrier`。读多写少且需要保护一组数据时，再考虑读写锁。

`ReentrantLock` 同一时刻只允许一个线程持锁，属于独占模式。AQS 还支持共享模式，只要规则允许，就能让多个线程通过。

## 6.1 Semaphore

如果想限制同一时刻最多只有 3 个线程访问某个资源，可以用 **`Semaphore`（信号量）**：它管着一叠许可证，`acquire()` 领取一张，没有剩余就排队等待；`release()` 归还一张：

```java
// 所有调用共用一个信号量，不能每次进方法都新建
private final Semaphore sem = new Semaphore(3);

void call() throws InterruptedException {
    sem.acquire();
    try {
        accessResource();
    } finally {
        sem.release();
    }
}
```

**3 张许可等于每秒最多 3 次吗？** 它限制的是同时在执行的数量。任务很快结束并归还许可，一秒内可能通过很多次。下面让 6 个线程各持有许可 1 秒，JDK 17 一次输出如下（时间取整到 100 毫秒）。

```text
    0 ms  t1 进入，剩余许可 2
    0 ms  t2 进入，剩余许可 1
    0 ms  t3 进入，剩余许可 0
 1000 ms  t2 离开
 1000 ms  t4 进入，剩余许可 0
 1000 ms  t1 离开
 1000 ms  t5 进入，剩余许可 0
 1000 ms  t3 离开
 1000 ms  t6 进入，剩余许可 0
 2000 ms  t4 离开
 2000 ms  t5 离开
 2000 ms  t6 离开
```

前 3 个线程同时进入，`t4` 到 `t6` 在队列里等待；每离开一个就放进一个，任何时刻最多 3 个线程在执行。

代码：`examples/SemaphoreDemo.java`

**原理：`state` = 剩余许可证数**。

- `acquire()`：读出 `state`，计算减 1 后的值。若不小于 0 就 CAS 写回并成功获取（CAS 失败说明有人同时修改，重读再试）；若减 1 后小于 0 则不改 `state`，入队并 `park`。
- `release()`：自旋 CAS 把 `state` 加 1，然后唤醒排队线程。

与 `ReentrantLock` 的差别在于：只要 `state` 够减，多个线程可以同时拿到资源。AQS 为独占和共享两种模式各准备了一套模板方法：

| 模式 | 子类重写 | 同一时刻放行线程数 | 代表工具 |
| --- | --- | --- | --- |
| 独占 | `tryAcquire`、`tryRelease` | 1 个 | `ReentrantLock`、写锁 |
| 共享 | `tryAcquireShared`、`tryReleaseShared` | 多个 | `Semaphore`、`CountDownLatch`、读锁 |

共享获取失败时也要排队。JDK 8 的 `tryAcquireShared` 返回负数表示失败，0 表示本次成功但资源已用尽，正数表示成功且后续线程也可能通过。共享模式可以把唤醒向后传播。

使用注意点：

- `new Semaphore(1)` 可充当互斥锁，但**不可重入**，也不记录持有者，任何线程都能调用 `release()`。
- `release()` 不检查调用方之前是否拿过许可，多调一次就会多出一张许可证；务必与 `acquire()` 成对使用并放进 `finally`。
- 同样区分公平与非公平，代码差异仍是那一行 `hasQueuedPredecessors()`（见 5.5 节）。
- 接口限流时常用 `tryAcquire()`：拿不到许可立刻返回 `false`，直接提示“系统繁忙”而不排队。

## 6.2 CountDownLatch

主线程等 3 个子任务都结束再汇总，可以用 `CountDownLatch`（倒计时门闩）。初值取决于需要收到几次完成信号。即使某页失败也要发出结束信号，是否成功要另查结果，见 7.9 节。

```java
CountDownLatch latch = new CountDownLatch(3);
for (int i = 0; i < 3; i++) {
    new Thread(() -> {
        try { doTask(); } finally { latch.countDown(); }  // 放 finally，防止异常导致一直等
    }).start();
}
latch.await();   // 线上建议用 await(timeout, unit)
System.out.println("三个任务都已结束，接下来核对结果");
```

完整可运行代码见 `examples/WaitForThree.java`（11.4 节）。

**JDK 8 用 `state` 表示还差几次 `countDown()`。**

- `countDown()` → `tryReleaseShared`：CAS 把 `state` 减 1，**减到 0 时返回 `true`**，由 AQS 唤醒排队线程。
- `await()` → `tryAcquireShared`：`return (getState() == 0) ? 1 : -1;`。只要不为 0 就返回负数，入队 `park`；归零后返回正数 `1`（而不是 `0`），因为门闩一旦打开就不限人数、永远算“还有剩余”，返回正数才会继续触发唤醒传播。

它与互斥锁的方向正好相反：`await()` 的线程是“获取”一方，只读不改 `state`；修改 `state` 的是 `countDown()` 的线程，它们减完就走，从不阻塞。

**等待者有 3 个，门闩就得设为 3 吗？** 上面是 3 个任务、1 个等待者。现在换成 W1、W2 各调一次 `countDown()`，A、B、C 都在 `await()`。初值只要 2。为什么归零后 3 个等待者都能通过？

**靠JDK 8 共享模式的“唤醒传播”：A 醒来后接着叫醒 B，B 再叫醒 C。** 具体过程如下：

1. 最后一次 `countDown()` 把 `state` 减到 0，唤醒排在最前面的 A。
2. A 醒来后调 `tryAcquireShared` 返回 `1`（正数，表示还有剩余），A 通过后**接着唤醒**后面的 B。
3. B 以同样方式唤醒 C。

像推倒一排多米诺骨牌，一次归零就能让所有等待线程陆续醒来；如果换作独占模式，A 醒来后便不会再叫醒 B 和 C。

[演示 · 共享模式传播：归零后 A 接着唤醒 B 和 C](https://erha1499.github.io/learn-juc/#demo-latch)

> - **共享传播** 计数归零唤醒 A → A 通过并唤醒 B → B 再唤醒 C

下面是帮助理解传播作用的假设。若只唤醒 A，A 通过后也不再传播，且没有其他唤醒，B、C 就会一直等下去。

[演示 · 假如只叫醒 A 且不再传播，B 和 C 会怎样？](https://erha1499.github.io/learn-juc/#demo-latch-noprop)

> - **不传播** 计数归零唤醒 A → A 直接离开 → B 和 C 永远卡在 WAITING

`CountDownLatch` 是**一次性**的：计数归零后不能重置，后续再调用 `await()` 会直接返回。

## 6.3 CyclicBarrier

**`CyclicBarrier`（循环屏障）让 N 个线程互相等待，全部到齐后一起放行并自动重置计数，可多轮复用。**

`CountDownLatch` 是“一拨线程等另一拨干完”；`CyclicBarrier` 则是 N 个线程彼此等待：先到的在屏障前停下，最后一个到达后大家一起进入下一阶段。构造时还可传入一个回调（`barrierAction`），每轮到齐时由最后到达的线程执行一次：

```java
CyclicBarrier barrier = new CyclicBarrier(3, () -> System.out.println("3 个都到了"));
// 每个线程在每一轮：
doWork();
barrier.await();     // 没到齐就等；到齐后屏障自动重置，下一轮接着用
```

3 个线程分两轮执行，每轮到齐后汇总一次，JDK 17 实测输出：

```text
t1 完成第 1 轮，等其他人
t2 完成第 1 轮，等其他人
t3 完成第 1 轮，等其他人
—— 3 个都到了，最后到的 t3 执行汇总 ——
t1 完成第 2 轮，等其他人
t2 完成第 2 轮，等其他人
t3 完成第 2 轮，等其他人
—— 3 个都到了，最后到的 t3 执行汇总 ——
```

代码：`examples/CyclicBarrierDemo.java`

**原理**：它没有直接继承 AQS，而是用单元五的 **`ReentrantLock` + `Condition`** 搭出来的。内部维护计数 `count`（初值为 N）：

- 每个线程调 `await()` 时先加锁、将 `count` 减 1；若不为 0 就在 `Condition` 上 `await()`（自动释放锁，让后续线程进来）。
- 把 `count` 减到 0 的最后一个线程先执行 `barrierAction`，再调 `signalAll()` 唤醒所有人，随后把 `count` 重置为 N 开启新一轮。

| 对比项 | CountDownLatch | CyclicBarrier |
| --- | --- | --- |
| 协作方式 | 一个（或多个）线程等其他 N 件事完成 | N 个线程互相等 |
| 计数线程是否阻塞 | `countDown()` 不阻塞，减完就走 | `await()` 阻塞到全员到齐 |
| 能否重用 | 不能 | 能，到齐后自动重置 |
| 底层实现 | AQS 共享模式 | `ReentrantLock` + `Condition` |
| 到齐回调 | 无 | 支持传入 `barrierAction` |

## 6.4 ReentrantReadWriteLock

面对本地缓存这类读多写少的数据，如果用 `ReentrantLock` 保护，连多个只读线程也得排队，白白浪费并发度。读写锁把一把锁拆成读锁和写锁：**读读共享，读写互斥，写写互斥**。

```java
ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
Map<String, Object> cache = new HashMap<>();

Object get(String key) {
    rw.readLock().lock();            // 读锁：多个线程可同时持有
    try { return cache.get(key); }
    finally { rw.readLock().unlock(); }
}

void put(String key, Object value) {
    rw.writeLock().lock();           // 写锁：独占，有人读或写都要等
    try { cache.put(key, value); }
    finally { rw.writeLock().unlock(); }
}
```

让 5 个读线程同时读取同一份数据，每次读耗时 500 毫秒，JDK 17 实测（越短越好）：

```text
ReentrantLock：      5 个读线程共耗时 2520 ms
读写锁的 readLock： 5 个读线程共耗时 506 ms
```

这里用休眠模拟读操作，观察的是读线程能否重叠执行。真实业务能快多少还取决于读写比例和临界区工作量。

代码：`examples/ReadWriteDemo.java`

**一个 AQS 只有一个 `state`，怎么同时记录读锁和写锁？** 读写锁把 32 位的 `state` 拆成两半用：

- **高 16 位**：读锁被持有的总次数（共享模式）。只要没有其他线程持有写锁，多个读线程都能 CAS 给高 16 位加 1。
- **低 16 位**：写锁的重入次数（独占模式）。除了与 `ReentrantLock` 一样的判断外，还要求高 16 位为 0（即当前没有任何读线程）。

**一名读者也不能直接升级吗？** 仅持读锁时，即使没有别的读者，自己的读锁也会挡住写锁。阻塞获取会等住自己，无参 `tryLock()` 会失败。

- **支持锁降级**：持有写锁时可以再拿读锁，再释放写锁。用途是刚写完数据后紧接着要读取：如果不降级而一直占着写锁做完耗时的 `use()`，会堵住所有其他读线程；如果先放写锁再拿读锁，空当里又可能被别的写线程篡改数据。先拿读锁再放写锁，既防住写线程篡改，又能让其他读线程并发进入。
- **要从读转写怎么办？** 先放读锁，再取写锁，拿到后重新检查条件。譬如读到缓存为空，在换锁期间别人可能已经填好了。

```java
rw.writeLock().lock();
try {
    update();
    rw.readLock().lock();            // 释放写锁前先拿读锁
} finally {
    rw.writeLock().unlock();         // 降级为读锁
}
try {
    use();                           // 期间其他写线程改不了刚写的数据
} finally {
    rw.readLock().unlock();
}
```

代价之一是**写饥饿**：如果读请求源源不断，写线程可能迟迟拿不到写锁。

### 深入一层（可跳过）：更激进的乐观读 StampedLock

JDK 8 的 `StampedLock` 把 4.6 节的乐观锁思想用到了读操作上：读的时候不加锁，只领一个版本号（stamp），读完校验期间有没有写线程改过；若被改过，再退回悲观读锁重读。读极多、写极少时吞吐量高于 `ReentrantReadWriteLock`，但代价是**不可重入、不支持 `Condition`**，一般只用于性能敏感的内部工具类，不能直接平替 `ReentrantReadWriteLock`。

```java
long stamp = sl.tryOptimisticRead();   // 乐观读，不加锁
double cx = x, cy = y;                 // 读入局部变量
if (!sl.validate(stamp)) {             // 期间有人写过
    stamp = sl.readLock();             // 退化为悲观读锁
    try { cx = x; cy = y; } finally { sl.unlockRead(stamp); }
}
```

## 6.5 AQS 同步器对比

**同样是 AQS，为什么有的把 `state` 减到 0 就放行，有的减到 0 反而不能再进？** 门闩数的是还差几次通知，信号量数的是还剩几张许可。`CyclicBarrier` 用锁和条件队列协调每一轮，见 6.3 节。

| 工具 | state 记录什么 | 谁能通过 |
| --- | --- | --- |
| 可重入锁 | 持有次数 | 当前持有者可重入，其他线程等锁空闲再竞争 |
| 信号量 | 剩余许可数 | 成功扣到许可的线程 |
| 门闩 | 还差几次通知 | 归零后所有等待者 |
| 读写锁 | 高 16 位读次数，低 16 位写次数 | 读可共享，写要独占 |

## 面试这样说

**问：Semaphore 和 CountDownLatch 的原理？**

> 两者都用 AQS 共享模式。信号量记录剩余许可，拿到许可才能进，用完归还，限制同时访问的数量。门闩记录还要收到几次信号，countDown 减数，await 等到归零。归零之后所有等待者都可以通过，计数不会自动恢复。

**问：CountDownLatch 和 CyclicBarrier 有什么区别？**

> CountDownLatch 是一个或多个等待者等 N 次信号，发信号的人不用等别人，归零后一直开放。CyclicBarrier 是参与者每轮都要到齐，最后一个到达的线程执行可选回调，成功后大家继续下一轮。比如三页导入后汇总用前者，三个线程每轮计算完要统一交换数据用后者。

**问：读写锁是怎么实现的？**

> 在 ReentrantReadWriteLock 里，state 高 16 位记读锁持有总次数，低 16 位记写锁重入次数。读者之间能并行，写要独占。写线程可以先拿读锁再释放写锁，这样别人不能趁中间修改。只持读锁时要先释放再获取写锁，并重新检查数据。

## 自测

- [ ] 用 Semaphore 让一个方法最多 5 个线程同时执行，代码怎么写？
- [ ] Semaphore 和 CountDownLatch 的 state 分别是什么意思？
- [ ] 共享模式和独占模式差在哪？CountDownLatch 归零时，为什么所有 await 的线程都会醒？
- [ ] CyclicBarrier 为什么能循环使用？它和 CountDownLatch 有什么区别？
- [ ] 读写锁的 state 怎么同时记录读和写？
- [ ] 读锁为什么不能升级成写锁？
- [ ] 两个任务各发一次完成信号，三个线程等结果，CountDownLatch 初值设多少？
