# 单元六 Semaphore、CountDownLatch 与读写锁

给 AQS 的 `state` 换一种含义和修改规则，同一套排队与唤醒骨架就能做出限流、发令枪和读写锁等多种同步工具。

单元五的 `ReentrantLock` 同一时刻只放一个线程进去，这叫**独占模式**。当场景需要限制并发数为 N、等一组子任务全部完成，或允许多个线程同时读取时，仍由 AQS 负责排队，但允许多个线程同时获取资源，这叫**共享模式**。

## 6.1 Semaphore

如果想限制同一时刻最多只有 3 个线程访问某个资源，可以用 **`Semaphore`（信号量）**：它管着一叠许可证，`acquire()` 领取一张，没有剩余就排队等待；`release()` 归还一张：

```java
Semaphore sem = new Semaphore(3);    // 3 张许可证：最多 3 个线程同时进入
sem.acquire();
try {
    accessResource();
} finally {
    sem.release();                   // 与 unlock 一样，放在 finally 里
}
```

让 6 个线程依次访问同一项资源，每个线程持有许可证 1 秒，最多允许 3 个并发。JDK 17 实测输出（时间取整到 100 毫秒）：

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

共享模式的排队、`park` 与 `unpark` 流程和单元五完全一致，只有两处区别：

- `tryAcquireShared` 返回整数而非布尔值：**负数**表示失败需要排队，**0** 表示拿到但已无剩余，**正数**表示拿到且仍有剩余。
- 共享节点获取成功后，只要返回值大于 0，就会**继续唤醒后面的共享节点**，而不是只顾自己。6.2 节的 `CountDownLatch` 正依赖这一机制。

使用注意点：

- `new Semaphore(1)` 可充当互斥锁，但**不可重入**，也不记录持有者，任何线程都能调用 `release()`。
- `release()` 不检查调用方之前是否拿过许可，多调一次就会多出一张许可证；务必与 `acquire()` 成对使用并放进 `finally`。
- 同样区分公平与非公平，代码差异仍是那一行 `hasQueuedPredecessors()`（见 5.5 节）。
- 接口限流时常用 `tryAcquire()`：拿不到许可立刻返回 `false`，直接提示“系统繁忙”而不排队。

## 6.2 CountDownLatch

主线程拆出 3 个子任务并行执行，想等它们全部完成后再继续，可以用 **`CountDownLatch`（倒计时门闩）**：构造时指定计数 N，每完成一个子任务调用一次 `countDown()` 减 1，调用 `await()` 的线程阻塞到计数归零为止：

```java
CountDownLatch latch = new CountDownLatch(3);
for (int i = 0; i < 3; i++) {
    new Thread(() -> {
        try { doTask(); } finally { latch.countDown(); }  // 放 finally，防止异常导致一直等
    }).start();
}
latch.await();   // 线上建议用 await(timeout, unit)
System.out.println("三个任务都完成了");
```

完整可运行代码见 `examples/WaitForThree.java`（11.4 节）。

**原理：`state` = 还要等几次 `countDown()`**。

- `countDown()` → `tryReleaseShared`：CAS 把 `state` 减 1，**减到 0 时返回 `true`**，由 AQS 唤醒排队线程。
- `await()` → `tryAcquireShared`：`return (getState() == 0) ? 1 : -1;`。只要不为 0 就返回负数，入队 `park`；归零后返回正数 `1`（而不是 `0`），因为门闩一旦打开就不限人数、永远算“还有剩余”，返回正数才会继续触发唤醒传播。

它与互斥锁的方向正好相反：`await()` 的线程是“获取”一方，只读不改 `state`；修改 `state` 的是 `countDown()` 的线程，它们减完就走，从不阻塞。

如果有 A、B、C 三个线程都在队列里 `await()`，计数归零时，只唤醒队头的 A 怎么让 B 和 C 也一起醒来？

**靠共享模式的“唤醒传播”：A 醒来后接着叫醒 B，B 再叫醒 C。** 具体过程如下：

1. 最后一次 `countDown()` 把 `state` 减到 0，唤醒排在最前面的 A。
2. A 醒来后调 `tryAcquireShared` 返回 `1`（正数，表示还有剩余），A 通过后**接着唤醒**后面的 B。
3. B 以同样方式唤醒 C。

像推倒一排多米诺骨牌，一次归零就能让所有等待线程陆续醒来；如果换作独占模式，A 醒来后便不会再叫醒 B 和 C。

[演示 · 共享模式传播：归零后 A 接着唤醒 B 和 C](https://erha1499.github.io/learn-juc/#demo-latch)

> - **共享传播** 计数归零唤醒 A → A 通过并唤醒 B → B 再唤醒 C

反过来假设共享节点通过后不向后传播，就会出现下面的卡死：

[演示 · 假如不传播：A 走后，B 和 C 永远等下去](https://erha1499.github.io/learn-juc/#demo-latch-noprop)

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

互斥锁下 5 个读线程串行排队，换成读锁后 5 个线程几乎同时完成。

代码：`examples/ReadWriteDemo.java`

**一个 AQS 只有一个 `state`，怎么同时记录读锁和写锁？** 读写锁把 32 位的 `state` 拆成两半用：

- **高 16 位**：读锁被持有的总次数（共享模式）。只要没有其他线程持有写锁，多个读线程都能 CAS 给高 16 位加 1。
- **低 16 位**：写锁的重入次数（独占模式）。除了与 `ReentrantLock` 一样的判断外，还要求高 16 位为 0（即当前没有任何读线程）。

持有读锁时，能直接再拿写锁“升级”吗？**不能，否则会死锁；但反过来，持有写锁时可以先拿读锁再放写锁（锁降级）。**

- **支持锁降级**：持有写锁时可以再拿读锁，再释放写锁。用途是刚写完数据后紧接着要读取：如果不降级而一直占着写锁做完耗时的 `use()`，会堵住所有其他读线程；如果先放写锁再拿读锁，空当里又可能被别的写线程篡改数据。先拿读锁再放写锁，既防住写线程篡改，又能让其他读线程并发进入。
- **禁止锁升级**：持有读锁时不能直接拿写锁。设想两个读线程同时想升级——写锁要求不能有任何读者，两方都在等对方先放读锁，必然死锁。因此 `ReentrantReadWriteLock` 干脆禁止升级，持有读锁再请求写锁会把自己卡住。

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

**除了用 `ReentrantLock + Condition` 搭出的 `CyclicBarrier`，其余几个同步器共用同一套 AQS 排队和唤醒代码，差异只在 `state` 的含义。**

| 同步器 | state 的含义 | 模式 | 什么时候算拿到 | 释放时做什么 |
| --- | --- | --- | --- | --- |
| `ReentrantLock` | 重入次数（0 为空闲） | 独占 | `state == 0` 且 CAS 成功，或持有者是自己 | 减 1，归 0 时唤醒下一个 |
| `Semaphore` | 剩余许可证数 | 共享 | 减 1 后不小于 0 | 加 1，唤醒排队线程 |
| `CountDownLatch` | 还要等几次 `countDown` | 共享 | `state` 已经为 0 | 减 1，归 0 时唤醒所有 `await` 线程 |
| `ReentrantReadWriteLock` | 高 16 位读次数，低 16 位写重入次数 | 读共享，写独占 | 读：无其他写线程；写：无读者且无其他写者 | 对应那一半减 1 |

## 面试这样说

**问：Semaphore 和 CountDownLatch 的原理？**

> 两者都基于 AQS 的共享模式，区别在 state 的含义。Semaphore 的 state 是剩余许可证数，acquire 时自旋 CAS 减一，结果小于 0 就进入 AQS 队列 park；release 时 CAS 加一并唤醒排队的线程，常用来限流。CountDownLatch 的 state 是计数，countDown 用 CAS 减一，减到 0 时唤醒所有 await 的线程；await 只判断 state 是否为 0，不为 0 就排队。共享模式下，被唤醒的线程拿到资源后还会继续唤醒后面的线程，所以计数归零时所有等待者都会醒来。CountDownLatch 是一次性的，不能重置。

**问：CountDownLatch 和 CyclicBarrier 有什么区别？**

> CountDownLatch 是一个线程等其他 N 件事完成，countDown 的线程减完就走、不会阻塞，计数归零后不能重用，底层是 AQS 的共享模式。CyclicBarrier 是 N 个线程互相等，每个线程调 await 都会阻塞，直到最后一个到达，然后执行可选的 barrierAction，并自动重置进入下一轮，底层是 ReentrantLock 加 Condition。

**问：读写锁是怎么实现的？**

> ReentrantReadWriteLock 只用一个 AQS，把 state 拆成两半：高 16 位记读锁的持有次数，低 16 位记写锁的重入次数。读锁走共享模式，只要没有别的线程持有写锁，多个线程可以同时读；写锁走独占模式，要求既没人读也没人写。持有写锁时可以再拿读锁，实现锁降级；但读锁不能升级成写锁，否则两个读线程同时升级会互相等待，造成死锁。它适合读多写少的场景，读线程太多时写线程可能饥饿。

## 自测

- [ ] 用 Semaphore 让一个方法最多 5 个线程同时执行，代码怎么写？
- [ ] Semaphore 和 CountDownLatch 的 state 分别是什么意思？
- [ ] 共享模式和独占模式差在哪？CountDownLatch 归零时，为什么所有 await 的线程都会醒？
- [ ] CyclicBarrier 为什么能循环使用？它和 CountDownLatch 有什么区别？
- [ ] 读写锁的 state 怎么同时记录读和写？
- [ ] 读锁为什么不能升级成写锁？
