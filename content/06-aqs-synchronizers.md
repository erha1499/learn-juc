# 单元六 基于 AQS 的同步器：只是换了 state 的算法

本单元的核心：学完单元五后，每个同步器只需要记两件事——**state 代表什么**、**tryAcquire/tryRelease 怎么改 state**。排队和唤醒全是 AQS 做的。

**学完这个单元，你能：**

- 说清公平锁和非公平锁差在哪一步，以及非公平锁为什么更快。
- 在 synchronized 和 ReentrantLock 之间做出选择。
- 用 Semaphore 限制并发数，用 CountDownLatch 等多个任务完成。

## 6.1 ReentrantLock：公平与非公平

结构：内部类 `Sync extends AQS`，再分出 `NonfairSync`（默认）和 `FairSync`。`new ReentrantLock(true)` 是公平锁。

```java
// 非公平锁
final void lock() {
    if (compareAndSetState(0, 1))                  // 第一次插队：不管队列，直接抢
        setExclusiveOwnerThread(Thread.currentThread());
    else
        acquire(1);
}
final boolean nonfairTryAcquire(int acquires) {
    int c = getState();
    if (c == 0) {
        if (compareAndSetState(0, acquires)) {     // 第二次插队：仍不看队列
            setExclusiveOwnerThread(current);
            return true;
        }
    } else if (current == getExclusiveOwnerThread()) {
        setState(c + acquires);                    // 重入
        return true;
    }
    return false;
}

// 公平锁：唯一的区别就是多了 hasQueuedPredecessors()
if (c == 0) {
    if (!hasQueuedPredecessors() && compareAndSetState(0, acquires)) { ... }
}
```

- **公平锁怎么实现的**：抢锁前先调 `hasQueuedPredecessors()`，队列里有人比我早就乖乖排队。
- **非公平只是“入队前插两次队”**：一旦进了队列，就和公平锁一样 FIFO。
- **非公平为什么吞吐量更高**：锁释放后，队头线程从被 unpark 到真正跑起来有一段延迟（要等 OS 调度）。公平锁在这段时间里锁是空着的；非公平锁允许正在 CPU 上跑的新线程直接拿走锁，省掉了一次挂起和唤醒。代价是队列里的线程可能**饥饿**。
- synchronized 是非公平锁，且没法改成公平的。

**标准用法**（`lock()` 放在 try 外面：如果 lock 本身抛异常，不应该去 unlock 一把没拿到的锁）：

```java
lock.lock();
try {
    // 临界区
} finally {
    lock.unlock();
}
```

**可中断与超时**：

- `lockInterruptibly()`：等锁时可以被 interrupt 打断并抛异常。synchronized 和 `lock()` 是不可中断的，只能一直等。
- `tryLock()` / `tryLock(time, unit)`：拿不到立即或超时返回 false，是避免死锁的常用手段。注意：无参的 `tryLock()` 即使在公平锁上也会插队。

## 6.2 synchronized 与 ReentrantLock 怎么选

两种锁都学过了，放在一起对比：

| 对比项 | synchronized | ReentrantLock |
| --- | --- | --- |
| 实现层面 | JVM 关键字，C++ 实现 | JDK 类，基于 AQS（Java 代码） |
| 加解锁 | 自动，异常也会释放 | 手动，必须在 finally 里 unlock |
| 可重入 | 是（\_recursions） | 是（state 计数） |
| 公平性 | 只有非公平 | 默认非公平，可选公平 |
| 可中断 | 不可中断，等锁时没法响应 interrupt | `lockInterruptibly()` |
| 超时获取 | 不支持 | `tryLock(timeout)` |
| 条件队列 | 一个（wait/notify） | 多个 Condition，可精准唤醒 |
| 等待线程状态 | BLOCKED | WAITING（park） |

**怎么选**：简单互斥优先 synchronized，代码简洁、不会忘释放，且 JVM 持续优化。需要可中断、超时、公平、多条件时用 ReentrantLock。典型场景：防止死锁的 `tryLock`、生产者消费者的“非满/非空”两个 Condition。

## 6.3 ReentrantReadWriteLock：读写分离

- 规则：**读读共享，读写互斥，写写互斥**。适合读多写少，比如本地缓存。
- 一个 AQS 的 state 拆成两半用：**高 16 位记读锁次数，低 16 位记写锁重入次数**。每个线程的读重入次数存在 ThreadLocal 里。
- **持有写锁能再拿读锁吗？** 能。这就是**锁降级**：拿写锁 → 拿读锁 → 释放写锁，保证自己刚写的数据在接下来读的过程中不被别人改。
- **持有读锁能再拿写锁吗？** 不能，读锁不能升级。假设两个线程都持有读锁并同时想升级，写锁要求没有任何读者，就会互相等对方释放读锁，死锁。
- 问题：读者太多时写线程可能饥饿。

## 6.4 StampedLock：带乐观读的读写锁

读多写少时比读写锁更快：读的时候先不加锁，只拿一个版本号（stamp），读完再检查这期间有没有人写过；有人写过，才退回去加读锁重读。代价是它不可重入、不支持 Condition，所以一般只用在性能敏感的内部工具类里，不能直接替换 ReentrantReadWriteLock。

### 深入一层（可跳过）：乐观读的写法

```java
long stamp = sl.tryOptimisticRead();   // 乐观读，不加锁
double cx = x, cy = y;                 // 读到局部变量
if (!sl.validate(stamp)) {             // 期间有人写过
    stamp = sl.readLock();             // 退化为悲观读
    try { cx = x; cy = y; } finally { sl.unlockRead(stamp); }
}
```

## 6.5 Semaphore：限制同时访问的线程数

- 用途：限流、控制并发数（如最多 10 个线程同时访问数据库）。`new Semaphore(1)` 可以当互斥锁用。
- 原理：**state = 剩余许可证数**，共享模式。
  - `acquire()` → `tryAcquireShared`：自旋 CAS `state - 1`，结果 < 0 就返回负数，进队列 park。
  - `release()` → `tryReleaseShared`：自旋 CAS `state + 1`，成功后唤醒队列里的共享节点。
- 也有公平/非公平两种，区别同样是 `hasQueuedPredecessors()`。
- 注意：`release()` 不检查调用者是否 acquire 过，多调用几次会让许可证超过初始值。

```java
Semaphore sem = new Semaphore(3);    // 最多 3 个线程同时进入
sem.acquire();
try {
    accessResource();
} finally {
    sem.release();
}
```

## 6.6 CountDownLatch：一个等多个

- 用途：主线程等 N 个子任务都完成再继续。典型场景：3 个线程并发执行，第 4 个等它们全部完成。
- 原理：**state = 计数值 N**。
  - `countDown()` → `tryReleaseShared`：CAS 把 state 减 1，减到 0 时返回 true，触发唤醒。
  - `await()` → `tryAcquireShared`：`return state == 0 ? 1 : -1`，不为 0 就进队列等。
  - 归零时共享模式的传播会叫醒所有 await 的线程。
- **一次性**的：归零后不能重置。

```java
CountDownLatch latch = new CountDownLatch(3);
for (int i = 0; i < 3; i++) {
    pool.execute(() -> {
        try { doTask(); } finally { latch.countDown(); }  // 放 finally，否则异常时主线程永远等
    });
}
latch.await();   // 建议生产中用 await(timeout, unit)
System.out.println("三个任务都完成了");
```

## 6.7 CyclicBarrier：多个互相等

- 用途：N 个线程都到达屏障点后一起继续，可以重复使用（分阶段计算）。
- 原理：**不是直接继承 AQS，而是基于 ReentrantLock + Condition**。内部维护 `count`，每个线程调 `await()` 就加锁、count 减 1。不为 0 就 `trip.await()`；为 0 的那个线程先执行构造时传入的 `barrierAction`，再 `trip.signalAll()`，并重置 count、换一个新的 generation，这就是“可循环”。

| 对比项 | CountDownLatch | CyclicBarrier |
| --- | --- | --- |
| 谁等谁 | 一个（或多个）线程等其他 N 个事件 | N 个线程互相等 |
| 计数者 | countDown 的线程不阻塞，减完就走 | await 的线程都会阻塞 |
| 能否重用 | 不能 | 能，自动重置 |
| 底层 | AQS 共享模式 | ReentrantLock + Condition |
| 回调 | 无 | 可以指定 barrierAction |

## 面试这样说

**问：ReentrantLock 的实现原理？**

> ReentrantLock 是基于 AQS 的可重入互斥锁，内部有公平和非公平两种 Sync，默认非公平。加锁时用 CAS 把 state 从 0 改成 1，成功就把 exclusiveOwnerThread 设成自己；如果持有者就是自己，state 加一，这就是重入；失败就进入 AQS 队列 park 等待。释放时 state 减到 0 才真正释放，并唤醒队列里的下一个线程。公平锁和非公平锁只差一步：公平锁抢锁前先用 hasQueuedPredecessors 看有没有人排在前面，非公平锁直接抢。非公平锁少了一次挂起和唤醒，吞吐量更高，但可能让排队的线程饥饿。

**问：synchronized 和 Lock 有什么区别？**

> 第一，层面不同：synchronized 是 JVM 关键字，Lock 是 JDK 的接口，常用实现是基于 AQS 的 ReentrantLock。第二，使用方式：synchronized 自动释放，异常也会释放；Lock 要在 finally 里手动 unlock。第三，功能：Lock 支持公平锁、可中断、超时获取和多个 Condition 精准唤醒，synchronized 都不支持。两者都是可重入的悲观锁。竞争不激烈时 synchronized 有锁升级优化，性能差不多，所以简单场景优先 synchronized，需要高级功能时用 Lock。

## 自测

- [ ] 公平锁和非公平锁在代码上只差哪一行？
- [ ] 非公平锁吞吐量高的根本原因是什么？
- [ ] 读锁为什么不能升级为写锁？
- [ ] Semaphore 和 CountDownLatch 的 state 分别是什么意思？
- [ ] CyclicBarrier 为什么能循环使用？
