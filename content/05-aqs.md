# 单元五 ReentrantLock 与 AQS

**为什么已经有 `synchronized`，还要用 `ReentrantLock`？** 两者都能让同一个线程重入，后者还允许给等锁设超时、响应中断、选择公平策略和按条件分别通知。代价是必须自己保证解锁。

面试追问实现时，沿着一个问题往下看。T1 占着锁，T2、T3 该在哪里等？锁释放时怎样继续？这部分通用工作由 AQS 负责。

## 5.1 ReentrantLock 用法

把单元二 4 个线程并发减余票的代码换成 `ReentrantLock`，写法如下：

```java
private final ReentrantLock lock = new ReentrantLock();

public void sell() {
    lock.lock();            // 加锁，抢不到就等
    try {
        if (tickets > 0) {
            tickets--;
        }
    } finally {
        lock.unlock();      // 必须在 finally 里解锁
    }
}
```

相比 `synchronized`，使用 `ReentrantLock` 要注意两点：

- **必须在 `finally` 里解锁**：`synchronized` 抛异常时由编译器生成的异常表自动解锁（见 3.1 节）；`ReentrantLock` 是普通 Java 对象，临界区抛异常而没走到 `unlock()`，锁就会永远不释放。
- **`lock()` 写在 `try` 外面**：如果加锁本身失败（例如带中断的加锁被中断），线程并没有拿到锁，不应该再去 `finally` 里释放一把不属于自己的锁。

名字里的 Reentrant 表示**可重入**：与 `synchronized` 一样，同一线程可以再次获取自己已经持有的锁，但加了几次锁就要解几次。

多写一个 `try-finally`，换来 `synchronized` 不具备的四项能力：

- `tryLock()` / `tryLock(1, TimeUnit.SECONDS)`：拿不到锁就立刻（或等待超时后）返回 `false`，不死等。
- `lockInterruptibly()`：等锁期间可以响应 `interrupt()` 中断（等待 `synchronized` 锁不能被中断）。
- `new ReentrantLock(true)` 在竞争时优先照顾已排队的线程，见 5.5 节。
- `lock.newCondition()`：一把锁配多个独立等待队列（见 5.6 节）。

`tryLock` 常用于接口快速失败，或避免两个线程互相死等对方的锁（死锁，见 10.4 节）：

```java
if (lock.tryLock(1, TimeUnit.SECONDS)) {   // 最多等 1 秒（会抛受检异常 InterruptedException，需捕获或声明）
    try {
        // 临界区
    } finally {
        lock.unlock();
    }
} else {
    // 1 秒内没拿到锁：返回“系统繁忙”或改做其他处理
}
```

## 5.2 等待 ReentrantLock 的线程状态

3.2 节看到，抢不到 `synchronized` 锁的线程状态是 BLOCKED。换成 `ReentrantLock`，抢不到锁的线程还是 BLOCKED 吗？

**普通 `lock()` 在队列中挂起时通常是 WAITING。** 它用 `LockSupport.park()` 暂停。限时获取锁可能看到 TIMED_WAITING，尚在尝试获取时也可能是 RUNNABLE。

做一组对照实验：同样让 `owner` 线程拿着 `ReentrantLock` 休眠 3 秒，`t2` 和 `t3` 先后来抢，打印锁对象、排队线程数和三个线程的状态。JDK 17 实测输出：

```text
java.util.concurrent.locks.ReentrantLock@7e9e5f8a[Locked by thread owner]
排队线程数=2
owner=TIMED_WAITING  t2=WAITING  t3=WAITING
t2 拿到了锁
t3 拿到了锁
```

运行期间用 `jstack -l <进程号>` 查看线程栈（节选）：

```text
"owner" ... waiting on condition
   java.lang.Thread.State: TIMED_WAITING (sleeping)
   Locked ownable synchronizers:
	- <0x0000000697c1b278> (a java.util.concurrent.locks.ReentrantLock$NonfairSync)

"t2" ... waiting on condition
   java.lang.Thread.State: WAITING (parking)
	- parking to wait for  <0x0000000697c1b278> (a java.util.concurrent.locks.ReentrantLock$NonfairSync)
	at java.util.concurrent.locks.LockSupport.park(java.base@17.0.16/LockSupport.java:211)
	at java.util.concurrent.locks.AbstractQueuedSynchronizer.acquire(java.base@17.0.16/AbstractQueuedSynchronizer.java:715)
```

对照 3.2 节的输出，能看到三个关键差异：

- **排队有序**：排队线程数是 2，先排队的 `t2` 先拿到锁。
- **状态是 WAITING 而非 BLOCKED**：BLOCKED 只在等 `synchronized` 锁时出现；这里的线程是被 `LockSupport.park()` 挂起的，与 Monitor 无关。
- **底层是 `AbstractQueuedSynchronizer`（AQS）**：排队和挂起由 AQS 完成，而 `NonfairSync` 是 `ReentrantLock` 交给 AQS 的“抢锁规则”。

线上排查注意：`ReentrantLock` 的持有者不会像 `synchronized` 那样显示在调用栈的 `- locked` 行里，执行 `jstack` 时必须加上 `-l` 参数，对照 `Locked ownable synchronizers` 里的对象地址（这里是 `0x0000000697c1b278`），才能看出谁持锁、谁在等。

代码：`examples/LockStateDemo.java`

## 5.3 AQS 和锁各负责什么

**AQS（AbstractQueuedSynchronizer，抽象队列同步器）负责组织等待，具体的锁决定什么时候能拿到资源。** 用一把可重入锁走一遍。

1. T1 先用 CAS 把 `state` 从 0 改成 1，记录自己是持有者。再次加锁时发现持有者是自己，计数变成 2。
2. T2、T3 发现锁被占用，加入 AQS 的同步队列，重试仍失败才挂起。队列记录谁在等锁。
3. T1 第一次解锁，计数从 2 回到 1，T2 还不能拿。第二次归零才完全释放，AQS 可以唤醒 T2。T2 要重新尝试获取。

这里的 `state` 是 AQS 提供的 `volatile int`。释放时更新状态，后续成功获取同一把锁的线程就能看到之前临界区里的修改。**`state` 怎么解释由子类决定**，到单元六它还可以表示剩余许可数。

独占模式下，子类通过 `tryAcquire` 和 `tryRelease` 实现获取与释放规则，AQS 的 `acquire`、`release` 负责重试、排队和唤醒。若只判断从 0 改成 1 才算成功，同一线程再次加锁就会等自己。可重入锁要额外记录持有者和次数。

**为什么先发唤醒信号也不一定丢？** 对已启动的线程，`unpark(t)` 可预留一份许可，最多一份。`park()` 有许可就消耗它并返回，不要求先持锁，也不会替你释放锁。中断或虚假返回也可能让它继续，所以醒来仍要检查条件。相比之下，`wait()` 要持有对应监视器，等待时会释放它，`notify()` 不能为未来的等待者存通知。

### 深入一层（可跳过）：用 MiniLock 验证不可重入

下面的锁只实现最简单的独占规则，省略测试入口。完整代码见 `examples/MiniLock.java`。

```java
public class MiniLock {
    private final Sync sync = new Sync();

    private static class Sync extends AbstractQueuedSynchronizer {
        @Override
        protected boolean tryAcquire(int arg) {
            // arg 为 lock() 传入的 1；MiniLock 不可重入，直接按 0/1 切换
            if (compareAndSetState(0, 1)) {                       // CAS 把 state 从 0 改成 1
                setExclusiveOwnerThread(Thread.currentThread());  // 记下持锁线程
                return true;
            }
            return false;                     // 失败返回 false，排队交给 AQS
        }

        @Override
        protected boolean tryRelease(int arg) {
            if (getExclusiveOwnerThread() != Thread.currentThread()) {
                throw new IllegalMonitorStateException();
            }
            setExclusiveOwnerThread(null);
            setState(0);                      // 改回 0：锁空出来
            return true;                      // 返回 true，AQS 去叫醒队头线程
        }
    }

    public void lock()   { sync.acquire(1); } // acquire、release 由 AQS 实现
    public void unlock() { sync.release(1); }
}
```

`MiniLock` 保护售票时可以互斥，但同一线程第二次 `lock()` 会进入等待。改成可重入要检查当前持有者，重入时增加次数，释放时减到 0 才清空持有者并返回 `true`。完整实现见 `examples/MyFairLock.java`。

## 5.4 AQS 的排队与唤醒

**为什么叫醒了 T2，却还不能说 T2 已经拿到锁？** 把上面的例子简化为 T1 只加锁一次，按 JDK 8 的独占模式跟着 T2、T3 走。表里分开看三件事。

- `state` 表示重入次数，持有者另有记录。
- `head` 是队列的头节点，`thread` 字段为空。它标记等待队列的起点，不能据此推断谁在持锁。
- `*` 表示后继把前驱标成了 `SIGNAL`，提醒释放时需要唤醒后继。

| 步骤 | 发生了什么 | state | 持有者 | 队列 |
| --- | --- | --- | --- | --- |
| ① | T1 调 `lock()`：CAS 把 `state` 从 0 改 1，成功，完全不碰队列 | 1 | T1 | 空 |
| ② | T2 调 `lock()`：CAS 失败。队列为空，先补建一个**虚拟 `head`**，再把 T2 接在后面 | 1 | T1 | head → T2 |
| ③ | T2 给前驱（`head`）打记号 `*`，然后 `park` 挂起 | 1 | T1 | head\* → T2 |
| ④ | T3 调 `lock()`：CAS 失败，接到 T2 后面，给 T2 打记号 `*`，然后 `park` | 1 | T1 | head\* → T2\* → T3 |
| ⑤ | T1 调 `unlock()`：`state` 归 0，清空持有者；看到 `head` 有记号，擦掉记号并 `unpark` 后继 T2 | 0 | 无 | head → T2\* → T3 |
| ⑥ | T2 醒来，发现前驱是 `head`，再次 CAS 成功；T2 的节点成为新的 `head` | 1 | T2 | head(T2)\* → T3 |
| ⑦ | T2 释放时同样叫醒 T3，T3 拿到锁后成为新的 `head` | 1 | T3 | head(T3) |

第 ⑤ 步最关键。`state` 已经归零，谁都没拿锁，`head` 还留着。直到第 ⑥ 步，T2 抢到锁，原来代表 T2 的节点才成为新的 `head`，并清空节点里的线程引用。

**被唤醒不等于已经拿到锁。** T2 醒来后必须重新执行 CAS；如果此时恰好有新线程把锁抢走（下一节的非公平锁），T2 只能重新给前驱打记号、继续 `park`。这和 3.3 节“`wait` 醒来后要用 `while` 重新检查条件”是同一个道理。

**为什么用双向队列？** 等待者要向前判断自己是否轮到、跳过已取消的前驱。释放时通常向后找需要唤醒的人。JDK 8 入队先接好 `prev`，更新队尾成功后才补 `next`，所以后向链接暂时缺失时，还能从队尾沿 `prev` 查找。

### 深入一层（可跳过）：JDK 8 怎样避免错过唤醒

如果 T2 刚决定要睡，T1 正好释放锁怎么办？T2 标记前驱后会回到循环重试。若锁已经空闲，重试就可能成功。若唤醒刚好发生在 `park()` 之前，还有那份许可。

- **`addWaiter`**：把当前线程包成 `Node`，先设 `node.prev = tail`，再 CAS 把 `tail` 指向自己，成功后才设 `前驱.next = node`。队列为空时先用 CAS 放入虚拟 `head`。
- **`acquireQueued`**：一个循环。前驱是 `head` 就调 `tryAcquire`，成功则 `setHead(node)`（清空节点里的 `thread`）并让旧 `head` 出队；否则调 `shouldParkAfterFailedAcquire` 将前驱 `waitStatus` 设为 `SIGNAL`（顺带跳过已取消的前驱）。第一次打完记号不会立刻睡，而是回到循环头再试一次，仍失败才 `parkAndCheckInterrupt()`。
- **`waitStatus` 取值**：`0` 为初始值；`SIGNAL(-1)` 表示需要唤醒后继；`CANCELLED(1)` 表示超时或被中断、已放弃排队；`CONDITION(-2)` 表示节点在条件队列里（见 5.6 节）；`PROPAGATE(-3)` 用于共享模式（见单元六）。
- **中断处理**：`acquire` 排队期间不直接抛中断异常，只记录中断状态，拿到锁后用 `selfInterrupt()` 补上标志；`lockInterruptibly()` 走 `acquireInterruptibly`，被中断时直接抛异常并取消节点。

## 5.5 公平锁与非公平锁

回到 5.4 节第 ⑤ 步：T1 刚刚释放锁并叫醒 T2，T2 还没来得及重新 CAS。这时新来的线程 T4 调用 `lock()`，该让它直接抢，还是排到队尾？

这就是**非公平锁**与**公平锁**的分岔点。

**非公平锁**允许新来的 T4 直接尝试把 0 改成 1。本次 T4 成功，T2 虽然醒了，却发现锁已被占，只好继续等。T4 也可能输给 T2，非公平只表示允许插队。

先看默认非公平锁下，T1 连续加锁两次、T2 和 T3 排队，T1 放锁唤醒 T2 时新来的 T4 如何直接插队：

[演示 · 非公平锁：T2 刚被唤醒，新来的 T4 插队成功](https://erha1499.github.io/learn-juc/#demo-aqs)

> - **非公平锁** T1 释放锁唤醒 T2 → 新来的 T4 直接 CAS 插队 → T2 白醒重新 park

**公平锁**在空闲时先用 `hasQueuedPredecessors()` 检查有没有更早的等待者。这次 T4 看到 T2 在前，排到了 T3 后面，T2 顺利取锁。以下是两种策略尝试从 0 变为 1 时的区别。

```java
// JDK 8 公平锁尝试首次获取，c 为当前 state
if (c == 0) {
    if (!hasQueuedPredecessors() && compareAndSetState(0, acquires)) { ... }
}
```

同样是 T1 刚放锁唤醒 T2 的瞬间，换成公平锁后 T4 的去向完全不同：

[演示 · 公平锁：T4 看到有人排队，转到队尾](https://erha1499.github.io/learn-juc/#demo-aqs-fair)

> - **公平锁** T1 释放锁唤醒 T2 → T4 查队列发现有人 → 转到队尾，T2 顺利拿锁

**允许插队为什么可能提高吞吐？** 4 个线程各加锁解锁 10 万次，临界区只记录本次持有者是否与上次不同，首次持有也记一次。JDK 17 测了 3 轮，下面是第 1 轮。相同工作量看耗时，另一列帮助判断是否经常由同一线程连续拿锁。

| 锁 | 耗时 | 换手计数（含首次） |
| --- | --- | --- |
| 非公平 | 7 ms | 8642 |
| 公平 | 964 ms | 398842 |

非公平锁下，仍在 CPU 上运行的线程可以连续拿锁。这与较少的换手和较短的总耗时相符。实验没有统计 `park`、`unpark` 次数，也没有测每个线程最长等了多久。不能把这次差距当成固定倍数，或把换手少直接当成更公平。

代码：`examples/FairVsUnfair.java`

**公平锁保证谁先执行吗？** 它在常规获取路径上优先考虑排队者，不能决定操作系统的调度顺序。尤其要注意，无参 `tryLock()` 在公平锁空闲时也可以插队。默认非公平策略可能让部分线程等待更久。

## 5.6 Condition

用 `synchronized` 时，所有等待条件的线程都挤在同一个 WaitSet 里。`ReentrantLock` 怎么按不同条件分开唤醒？**通过 `Condition`，为一把锁挂上多个独立的条件队列。**

用法上，`Condition` 由锁对象创建，与 `synchronized` 的 `wait` / `notify` 一一对应，规则也完全相同（**必须先持锁再调用，`await()` 必须放在 `while` 循环里**，原因见 3.3 节）：

| synchronized | ReentrantLock |
| --- | --- |
| `synchronized (obj) { ... }` | `lock.lock(); try { ... } finally { lock.unlock(); }` |
| `obj.wait()` | `cond.await()` |
| `obj.notify()` / `obj.notifyAll()` | `cond.signal()` / `cond.signalAll()` |

区别在于一把锁可以创建多个 `Condition`。以经典的生产者-消费者模型为例：几个线程往定长数组 `items` 里放元素（`count` 记录当前元素数），另几个线程往外取；数组满时生产者等“队列不满”，数组空时消费者等“队列不空”，各自用一个 `Condition`：

```java
final Condition notFull  = lock.newCondition();   // 生产者在这里等
final Condition notEmpty = lock.newCondition();   // 消费者在这里等

// 生产者 put（已持有 lock，items 为定长数组，count 为当前个数）：
while (count == items.length) notFull.await();    // 满了就等
// ……放入元素并 count++……
notEmpty.signal();                                // 只叫醒消费者
```

如果用 `synchronized`，生产者和消费者都挤在同一个 WaitSet 里，`notify()` 可能叫醒另一个生产者，只能用 `notifyAll()` 把所有人一起叫起来。有了两个 `Condition`，就能只唤醒需要干活的那一类线程（完整代码见 11.3 节和 `examples/ProducerConsumerCondition.java`）。

**原理**：每个 `Condition` 维护一条自己的**条件队列**（单向链表），与 5.4 节那条等锁的**同步队列**相互独立：

- **`await()`**：把当前线程包成节点加入条件队列，**完全释放锁**（无论重入了几次都一次归零，并记下重入次数以便恢复），然后 `park` 挂起。
- **`signal()`**：把条件队列的头节点**移到同步队列的队尾**。
- 被移过去的线程和其他等锁线程一样，等着被叫醒、重新竞争锁，拿到锁并恢复重入次数后才从 `await()` 返回。

**生产者已经 `signal()`，消费者为什么还不能取数据？** 消费者 C1 只是从等待数据的队列换到了等锁队列。生产者 P 仍持锁，直到 P 解锁、C1 重新获取并检查队列非空，才能取走元素。

[演示 · 生产者 signal 后，等待的消费者去了哪里？](https://erha1499.github.io/learn-juc/#demo-cond)

> - **等待数据** C1、C2 先后 await → 进入条件队列 → 等生产者放入数据
> - **收到通知** 生产者 signal → C1 转入同步队列 → 重新拿到锁后检查数据

## 5.7 synchronized 与 ReentrantLock 对比

| 比较项 | synchronized | ReentrantLock |
| --- | --- | --- |
| 释放方式 | 离开同步区域自动释放，包括异常退出 | 成功加锁后在 `finally` 解锁 |
| 等锁 | 竞争监视器时可能是 BLOCKED | AQS 排队，`park` 后通常 WAITING |
| 等锁时取消 | 不能给获取锁设置超时或中断退出 | 可用限时 `tryLock`、`lockInterruptibly` |
| 公平性 | 不保证公平 | 默认非公平，可选公平 |
| 等条件 | 同一对象一个等待集合 | 一把锁可建多个 `Condition` |

普通互斥优先考虑 `synchronized`。如果要求“最多等 1 秒就返回”，或要把等队列非空、等队列未满的两类线程分开通知，就有了选择 `ReentrantLock` 的具体理由。

## 面试这样说

**问：什么是 AQS？**

> AQS 是用来构建锁和同步器的框架，提供一个可见的状态值和等待队列。拿独占锁来说，子类判断能否取得或完全释放锁，AQS 负责失败后的排队、挂起和唤醒。等待者被唤醒后仍要重试。换一个同步器，状态含义也可以变，比如信号量记剩余许可数。

**问：ReentrantLock 的实现原理？公平锁和非公平锁有什么区别？**

> ReentrantLock 用 state 记持有次数，另记持有者。第一次通过 CAS 从 0 改为 1，同一线程重入再加一，减到 0 才完全释放。公平模式通常先看有没有排队更早的线程，非公平模式允许新线程直接尝试。这样可能减少切换，但有人可能等很久。无参 tryLock 是公平设置的例外。

**问：synchronized 和 Lock 有什么区别？**

> synchronized 由 JVM 管理进入和退出。Lock 是接口，常用实现 ReentrantLock 也可重入，但要显式解锁。需要限时等锁、响应中断、公平策略或分开通知不同条件的等待者时，可以选 ReentrantLock。

## 自测

- [ ] ReentrantLock 的 unlock 为什么必须放在 finally 里？lock() 为什么写在 try 外面？
- [ ] 等 ReentrantLock 的线程是什么状态？和等 synchronized 的线程有什么不同？
- [ ] 借 AQS 写一把锁，子类要实现哪两个方法？排队和唤醒是谁做的？
- [ ] T1 持有锁，T2、T3 排队。T1 释放后，state、head 和队列分别怎么变？head 节点的 thread 为什么是 null？
- [ ] 公平锁在获取时多检查什么？非公平锁为什么可能更快？
- [ ] Condition 的 await 和 signal 分别做了什么？收到 signal 就持锁了吗？
- [ ] park/unpark 和 wait/notify 有什么区别？
- [ ] 练习：给 `MiniLock` 加上可重入和公平。参考答案见 `examples/MyFairLock.java`。
- [ ] 公平锁刚释放，T2 已在排队，刚来的 T4 调无参 tryLock 能成功吗？
