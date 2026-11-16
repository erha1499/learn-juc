# 单元六 Semaphore、CountDownLatch 与读写锁：换一种 state 的算法

本单元的核心：ReentrantLock 把 state 当成“锁被重入了几次”，同一时刻只放一个线程进去。给 state 换个含义，tryAcquire、tryRelease 换个算法，同一套 AQS 排队机制就能做出别的同步器：state 当剩余许可证数，是 Semaphore；当倒数的计数，是 CountDownLatch；拆成两半分别记读和写，是读写锁。

**学完这个单元，你能：**

- 用 Semaphore 限制并发数，用 CountDownLatch 等多个任务完成，用 CyclicBarrier 让多个线程互相等。
- 说出每个同步器的 state 代表什么，以及共享模式和独占模式差在哪。
- 在读多写少时用读写锁，并说清读锁为什么不能升级成写锁。

单元五的锁同一时刻只放一个线程进去，这叫**独占**。但很多场景要的不是“只许一个”：数据库最多 10 个连接同时用，主线程要等 3 个子任务都完成，缓存允许很多线程同时读。这些仍然用 AQS 排队，只是允许多个线程同时“拿到”，这叫**共享**。顺序是：先用 Semaphore 看共享模式怎么工作（6.1），再看 CountDownLatch（6.2）和不基于 AQS 的 CyclicBarrier（6.3），然后是把独占和共享合在一起的读写锁（6.4、6.5），最后用一张表把各种 state 的算法放在一起（6.6）。

## 6.1 Semaphore：最多 N 个线程同时进入

Semaphore（信号量）管着一叠许可证：`acquire()` 拿一张，拿不到就排队等；`release()` 还一张。

```java
Semaphore sem = new Semaphore(3);    // 3 张许可证：最多 3 个线程同时进入
sem.acquire();
try {
    accessResource();
} finally {
    sem.release();                   // 和 unlock 一样，放在 finally 里
}
```

`examples/SemaphoreDemo.java` 让 6 个线程依次到达，每个线程拿到许可证后访问资源 1 秒。JDK 17 实测输出（时间取整到 100 毫秒）：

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

前 3 个线程同时进入，t4 到 t6 在队列里等；每离开一个，就放进来一个。任何时刻最多 3 个线程在里面。

**原理：state = 剩余许可证数**。

- `acquire()`：读出 state，算出减一后的值。不小于 0 就 CAS 写回，算拿到；CAS 失败说明有人同时在改，重读再试。减一后小于 0 就不改 state，去排队、park。
- `release()`：同样自旋 CAS 把 state 加一，然后叫醒排队的线程。

和 ReentrantLock 的区别在于：**只要 state 还够减，好几个线程都能同时拿到**。这就是 AQS 的**共享模式**。AQS 为两种模式各准备了一组方法：

| 模式 | 子类重写 | AQS 提供的入口 | 同一时刻能拿到的线程 | 代表 |
| --- | --- | --- | --- | --- |
| 独占 | `tryAcquire`、`tryRelease` | `acquire`、`release` | 一个 | ReentrantLock、写锁 |
| 共享 | `tryAcquireShared`、`tryReleaseShared` | `acquireShared`、`releaseShared` | 多个 | Semaphore、CountDownLatch、读锁 |

排队、park、unpark 的流程和单元五完全一样，区别只有两处：

- `tryAcquireShared` 返回的不是 true/false，而是一个整数：**负数**表示失败，要排队；**0** 表示拿到了，但没有剩余；**正数**表示拿到了，还有剩余。
- 共享节点拿到资源后，如果还有剩余，会**接着叫醒后面的共享节点**，而不是只管自己。6.2 节的 CountDownLatch 会用到这一点。

几个注意点：

- `new Semaphore(1)` 可以当互斥锁用，但它不可重入，也不记录谁拿着：任何线程都能 release。
- `release()` 不检查调用者有没有 acquire 过，多调几次，许可证就会比初始值还多。所以 release 要和 acquire 配对，放在 finally 里。
- 也有公平和非公平两种，区别同样是那一行 `hasQueuedPredecessors()`（5.5 节）。
- 限流时常用 `tryAcquire()`：拿不到许可证就立刻返回 false，接口直接返回“系统繁忙”，不排队。

## 6.2 CountDownLatch：一个线程等多个

CountDownLatch（倒计时门闩）构造时给一个数 N。每完成一件事调一次 `countDown()`，计数减一；`await()` 的线程一直等到计数减到 0。典型场景是主线程等 N 个子任务都完成：

```java
CountDownLatch latch = new CountDownLatch(3);
for (int i = 0; i < 3; i++) {
    new Thread(() -> {
        try { doTask(); } finally { latch.countDown(); }  // 放 finally，否则异常时主线程永远等
    }).start();
}
latch.await();   // 生产中建议用 await(timeout, unit)
System.out.println("三个任务都完成了");
```

可运行的版本见 `examples/WaitForThree.java`（11.4 节）。

**原理：state = 还要等几次 countDown**。

- `countDown()` → `tryReleaseShared`：CAS 把 state 减一，**减到 0 时返回 true**，AQS 开始叫醒排队的线程。
- `await()` → `tryAcquireShared`：`return (getState() == 0) ? 1 : -1;`。不为 0 就返回负数，去排队、park。

注意它和锁的方向是反的：await 的线程是“抢”的一方，但它不改 state，只看 state 是不是 0；改 state 的是 countDown 的线程，它们减完就走，从不阻塞。

**共享模式的“传播”在这里起作用**。假设有 3 个线程 A、B、C 在 await，它们在队列里排成一串。state 归零时：

1. 最后一次 countDown 叫醒排在最前面的 A。
2. A 醒来，tryAcquireShared 返回 1（正数，表示还有剩余），A 拿到之后**接着叫醒**后面的 B。
3. B 同理叫醒 C。

像推倒一排多米诺骨牌，一次 countDown 让所有 await 的线程都醒过来。如果是独占模式，A 拿到之后就不管后面的人了。

CountDownLatch 是**一次性**的：计数减到 0 之后不能重置，之后再 await 会直接返回。

## 6.3 CyclicBarrier：多个线程互相等

CountDownLatch 是“一个等多个”，等的人和干活的人是两拨。CyclicBarrier（循环屏障）是“多个线程互相等”：N 个线程各自干活，先到的在屏障前等，最后一个到了大家再一起继续。屏障还会自动重置，可以一轮一轮地用。

```java
CyclicBarrier barrier = new CyclicBarrier(3, () -> System.out.println("3 个都到了"));
// 每个线程每一轮：
doWork();
barrier.await();     // 没到齐就等；到齐后屏障自动重置，下一轮接着用
```

`examples/CyclicBarrierDemo.java` 让 3 个线程分两轮干活，构造时传入的第二个参数（barrierAction）在每轮到齐时执行一次。JDK 17 实测输出：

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

**原理：它没有直接继承 AQS，而是用单元五的 ReentrantLock + Condition 搭出来的**。内部有一个计数 count，初始为 N：

- 每个线程调 `await()`：先加锁，count 减一。不为 0 就在 Condition 上 await（这会释放锁，让后面的线程进来）。
- 把 count 减到 0 的那个线程：先执行 barrierAction，再 `signalAll()` 叫醒所有人，然后把 count 重置为 N，开始新的一轮。“可循环”就是这么来的。

| 对比项 | CountDownLatch | CyclicBarrier |
| --- | --- | --- |
| 谁等谁 | 一个（或多个）线程等其他 N 件事完成 | N 个线程互相等 |
| 计数的线程 | countDown 后不阻塞，减完就走 | await 后都要阻塞，等到齐 |
| 能否重用 | 不能 | 能，到齐后自动重置 |
| 底层 | AQS 共享模式 | ReentrantLock + Condition |
| 到齐时的回调 | 无 | 可以指定 barrierAction |

## 6.4 ReentrantReadWriteLock：读读不互斥

很多数据读多写少，比如本地缓存。用 ReentrantLock 保护的话，两个只读的线程也要排队，这是浪费：读不改数据，同时读不会出问题。读写锁把一把锁拆成读锁和写锁：

```java
ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
Map<String, Object> cache = new HashMap<>();

Object get(String key) {
    rw.readLock().lock();            // 读锁：多个线程可以同时持有
    try { return cache.get(key); }
    finally { rw.readLock().unlock(); }
}

void put(String key, Object value) {
    rw.writeLock().lock();           // 写锁：独占，有人在读或写就等
    try { cache.put(key, value); }
    finally { rw.writeLock().unlock(); }
}
```

规则只有三条：**读读共享，读写互斥，写写互斥**。

`examples/ReadWriteDemo.java` 让 5 个线程同时读，每次读要 500 毫秒。JDK 17 实测：

```text
ReentrantLock：      5 个读线程共耗时 2520 ms
读写锁的 readLock： 5 个读线程共耗时 506 ms
```

互斥锁下 5 个读线程一个接一个地读；换成读锁，它们同时读完。

**原理：一个 state 拆成两半用**。读写锁内部只有一个 AQS，32 位的 state 分成两半：

- **高 16 位**：读锁被持有的次数。读锁走共享模式，只要没有别的线程持有写锁，多个线程都能 CAS 把高 16 位加一。
- **低 16 位**：写锁的重入次数。写锁走独占模式，和 ReentrantLock 一样，但还要求高 16 位是 0，也就是没人在读。

**锁降级与升级**：

- **持有写锁时可以再拿读锁**，然后释放写锁，这叫**锁降级**。用途：刚写完的数据接下来还要读一阵，又不想在“释放写锁、再拿读锁”的空当里被别人改掉。
- **持有读锁时不能再拿写锁**，读锁不能升级。设想两个线程都持有读锁，又同时想升级：写锁要求没有任何读者，两个线程都在等对方先释放读锁，结果死锁。所以 ReentrantReadWriteLock 干脆不支持，持有读锁再去拿写锁，会把自己卡住。

锁降级的写法：

```java
rw.writeLock().lock();
try {
    update();
    rw.readLock().lock();            // 还拿着写锁时，先拿读锁
} finally {
    rw.writeLock().unlock();         // 释放写锁，降级成读锁
}
try {
    use();                           // 读的过程中，别人改不了刚写的数据
} finally {
    rw.readLock().unlock();
}
```

还有一个问题：一直有线程在读时，写线程可能迟迟拿不到锁，这叫写饥饿。

## 6.5 StampedLock：带乐观读的读写锁

StampedLock 把 4.1 节的乐观锁思路用在了读上：读的时候先不加锁，只拿一个版本号（stamp），读完再检查这期间有没有人写过；有人写过，才退回去加读锁重读。读多写少时比读写锁更快。代价是它不可重入、不支持 Condition，所以一般只用在性能敏感的内部工具类里，不能直接替换 ReentrantReadWriteLock。

### 深入一层（可跳过）：乐观读的写法

```java
long stamp = sl.tryOptimisticRead();   // 乐观读，不加锁
double cx = x, cy = y;                 // 读到局部变量
if (!sl.validate(stamp)) {             // 期间有人写过
    stamp = sl.readLock();             // 退化为悲观读
    try { cx = x; cy = y; } finally { sl.unlockRead(stamp); }
}
```

## 6.6 小结：同一套 AQS，不同的 state 算法

| 同步器 | state 的含义 | 模式 | 什么时候算拿到 | 释放时做什么 |
| --- | --- | --- | --- | --- |
| ReentrantLock | 重入次数，0 表示没人持有 | 独占 | state 为 0 且 CAS 成功，或持有者是自己 | 减一，到 0 时叫醒下一个 |
| Semaphore | 剩余许可证数 | 共享 | 减一后不小于 0 | 加一，叫醒排队的线程 |
| CountDownLatch | 还要等几次 countDown | 共享 | state 已经是 0 | countDown 减一，到 0 时叫醒所有 await 的线程 |
| ReentrantReadWriteLock | 高 16 位读次数，低 16 位写重入次数 | 读共享，写独占 | 读：没有别的线程持有写锁；写：没人在读，写锁没人持有或是自己持有 | 对应的那一半减一 |

排队、park、unpark 这些代码，四个同步器一行都没写，全是 AQS 的。CyclicBarrier 不在表里，它是用 ReentrantLock + Condition 搭的。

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
