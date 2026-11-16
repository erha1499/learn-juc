# 单元五 AQS：一套通用的“排队取锁”框架

本单元的核心：AQS = **volatile int state（资源状态）+ 双向 FIFO 等待队列 + CAS + LockSupport.park/unpark**。AQS 负责“抢不到怎么排队、怎么睡、怎么叫醒”，子类只负责“state 怎么算抢到了”。

**学完这个单元，你能：**

- 用“先试、入队、睡下、被叫醒再试”四步，讲清 AQS 怎么管理抢锁的线程。
- 说清 state、等待队列、park/unpark 各自负责什么。
- 说清 Condition 和 wait/notify 的对应关系。

类比记忆：把 AQS 想成银行的一个窗口。state 是窗口上方“有人 / 空闲”的指示灯，用 CAS 保证一次只有一个人能把灯拨到“有人”；等待队列是叫号排队的座椅区，坐下的人闭眼休息（park）；前一个人办完，就拍醒后面那个人（unpark）。公平锁不许插队，非公平锁允许刚进门的人趁窗口空着直接上去。

把它和单元三对照着记，AQS 其实就是“用 Java 代码写的 monitor”：

| ObjectMonitor（synchronized） | AQS（ReentrantLock） |
| --- | --- |
| `_owner` | `exclusiveOwnerThread` |
| `_recursions` | `state`（重入次数） |
| `_cxq` / `_EntryList` | 同步队列（CLH 变体） |
| `_WaitSet` | Condition 条件队列（可以有多个） |
| OS mutex 挂起 | `LockSupport.park()` |

## 5.1 三个组成部分

**① state**：`private volatile int state`，用 `getState/setState/compareAndSetState` 操作。它的含义由子类决定：

| 同步器 | state 的含义 |
| --- | --- |
| ReentrantLock | 0 = 未锁，>0 = 被锁且值为重入次数 |
| Semaphore | 剩余许可证数 |
| CountDownLatch | 还要等几次 countDown |
| ReentrantReadWriteLock | 高 16 位 = 读锁持有次数，低 16 位 = 写锁重入次数 |

state 是 volatile 的：释放锁时写 state，加锁时读 state。按 happens-before 的 volatile 规则（2.4 节），上一个线程在临界区里改过的普通变量，下一个拿到锁的线程一定能看到。这就是 AQS 能当锁用的可见性保证。

**② 同步队列**：CLH 锁队列的变体，一个双向链表。每个节点 Node 封装一个等待线程：

```java
static final class Node {
    volatile int waitStatus;  // 节点状态
    volatile Node prev, next;
    volatile Thread thread;
    Node nextWaiter;          // 独占/共享标记，或条件队列里的下一个
}
private transient volatile Node head, tail;
```

- `head` 是一个**虚节点（哨兵）**，代表“当前持有锁的那个人”，它的 thread 字段是 null。
- waitStatus：最常见的是 `SIGNAL(-1)`，意思是“我释放锁时要叫醒后继”；另外还有表示已取消的 `CANCELLED(1)`、表示在条件队列里的 `CONDITION(-2)`，初始值是 0。

**为什么 SIGNAL 记在前驱身上**：这个队列借鉴了 CLH 锁的思路，每个线程只盯着**前驱节点**的状态。所以线程睡下之前，要把**前驱**的 waitStatus 设成 SIGNAL，意思是“你释放锁时记得叫醒我”。AQS 把 CLH 原来的自旋改成了 park，不空转 CPU；又加了 next 指针，变成双向链表，方便唤醒后继和移除取消的节点。

**③ LockSupport.park/unpark**：挂起和唤醒指定线程。和 wait/notify 的区别：不需要先拿锁；可以精确唤醒某个线程；基于“许可证”，**先 unpark 再 park 也不会阻塞**（许可证最多 1 个，不累加），所以不会丢失唤醒。

## 5.2 模板方法：子类要实现什么

| 模式 | 子类重写 | AQS 提供的入口 | 典型代表 |
| --- | --- | --- | --- |
| 独占 | `tryAcquire`、`tryRelease`、`isHeldExclusively` | `acquire`、`release` | ReentrantLock、写锁 |
| 共享 | `tryAcquireShared`、`tryReleaseShared` | `acquireShared`、`releaseShared` | Semaphore、CountDownLatch、读锁 |

这是典型的**模板方法模式**：`acquire` 的流程是固定的，只有 `tryAcquire` 这一步是可变的。`tryAcquireShared` 的返回值有讲究：负数 = 失败，0 = 成功但没有剩余，正数 = 成功且还有剩余（要继续唤醒后面的共享节点）。

## 5.3 独占获取：acquire 流程

```java
public final void acquire(int arg) {
    if (!tryAcquire(arg) &&                              // ① 先试一下
        acquireQueued(addWaiter(Node.EXCLUSIVE), arg))   // ② 入队 ③ 在队里等
        selfInterrupt();                                 // ④ 补上中断标志
}
```

1. **先试**：调子类的 tryAcquire，比如用 CAS 把 state 从 0 改成 1。成功就直接返回，完全不碰队列。
2. **入队**：失败就把当前线程包成一个节点，用 CAS 接到队尾。
3. **睡下**：在队列里循环。轮到自己（前驱是 head）就再试一次；没轮到就把前驱标成 SIGNAL，然后 park。
4. **被叫醒再试**：被 unpark 后回到循环开头，再试一次。拿到锁后，自己的节点成为新的 head。

### 深入一层（可跳过）：acquire 的源码细节

- **addWaiter**：把当前线程包成 Node，先设 `node.prev = tail`，再 CAS 把 tail 指向自己，成功后才设 `pred.next = node`。队列为空时先初始化一个虚的 head。
- **acquireQueued**：在队列里自旋：
   - 如果前驱是 head（轮到我了），再 tryAcquire 一次。成功就把自己设为新 head（thread 置 null），旧 head 出队。
   - 否则调 `shouldParkAfterFailedAcquire`：把前驱的 waitStatus 设为 SIGNAL（“你放锁时记得叫我”），顺便跳过已 CANCELLED 的前驱。
   - 设置成功后 `parkAndCheckInterrupt()` 挂起。被唤醒后回到循环开头重试。
- **selfInterrupt**：`acquire` 不响应中断，等待中被中断只记一笔，拿到锁后再把中断标志补上。要响应中断用 `acquireInterruptibly`，被中断就抛异常并取消节点。

## 5.4 独占释放：release

```java
public final boolean release(int arg) {
    if (tryRelease(arg)) {                 // 子类实现：state 减到 0 才返回 true
        Node h = head;
        if (h != null && h.waitStatus != 0)
            unparkSuccessor(h);            // 唤醒 head 的后继
        return true;
    }
    return false;
}
```

子类的 tryRelease 把 state 减到 0，才算真正释放；这时 AQS 叫醒 head 后面那个节点里的线程，让它回到第 3 步的循环里去抢锁。

### 深入一层（可跳过）：唤醒时为什么从 tail 往前找

`unparkSuccessor` 的一个经典细节：**如果 head.next 为 null 或已取消，会从 tail 往前找**离 head 最近的有效节点。为什么从尾部找？因为 addWaiter 是先设 prev、再 CAS tail、最后才设 next。任何时刻 prev 链都是完整的，而 next 链可能暂时断开。这也解释了**为什么要用双向链表**：取消节点和判断“前驱是不是 head”都要向前看。

## 5.5 共享模式

和独占的区别在于“唤醒会传播”：一个共享节点拿到资源后，如果还有剩余（返回值 > 0），就在 `setHeadAndPropagate` 里继续唤醒下一个共享节点，一个接一个。所以 `CountDownLatch` 归零时，所有 await 的线程会像多米诺骨牌一样全部被唤醒。

## 5.6 Condition：条件队列

`ConditionObject` 是 AQS 的内部类，每个 Condition 维护一条**单向的条件队列**。一把锁可以有多个 Condition，这是它比 wait/notify 强的地方。

- `await()`：把当前线程加入条件队列 → **完全释放锁**（重入了几次就释放几次，记下来以后恢复）→ park。
- `signal()`：把条件队列的第一个节点**转移到同步队列**的尾部。
- 被转移的线程在同步队列里走 `acquireQueued` 重新抢锁，抢到后从 `await()` 返回。

这和 monitor 的 WaitSet → EntryList 完全对应。和 wait 一样，await 也必须在持有锁时调用，也必须放在 while 循环里。

## 5.7 练习：用 AQS 写一个可重入的公平锁

能写出来，说明你真的理解了“AQS 管排队、子类管 state”。

```java
public class MyFairLock {
    private final Sync sync = new Sync();

    private static class Sync extends AbstractQueuedSynchronizer {
        @Override
        protected boolean tryAcquire(int arg) {
            Thread current = Thread.currentThread();
            int c = getState();
            if (c == 0) {
                // 公平：队列里有人比我先来，我就不抢
                if (!hasQueuedPredecessors() && compareAndSetState(0, arg)) {
                    setExclusiveOwnerThread(current);
                    return true;
                }
            } else if (current == getExclusiveOwnerThread()) {
                setState(c + arg);   // 重入：只有持有者能走到这，不用 CAS
                return true;
            }
            return false;
        }

        @Override
        protected boolean tryRelease(int arg) {
            if (Thread.currentThread() != getExclusiveOwnerThread())
                throw new IllegalMonitorStateException();
            int c = getState() - arg;
            boolean free = (c == 0);
            if (free) setExclusiveOwnerThread(null);
            setState(c);             // volatile 写，保证临界区修改对下一个线程可见
            return free;
        }

        @Override
        protected boolean isHeldExclusively() {
            return getExclusiveOwnerThread() == Thread.currentThread();
        }

        Condition newCondition() { return new ConditionObject(); }
    }

    public void lock()   { sync.acquire(1); }
    public void unlock() { sync.release(1); }
    public Condition newCondition() { return sync.newCondition(); }
}
```

## 面试这样说

**问：什么是 AQS？**

> AQS 是 AbstractQueuedSynchronizer，是 JUC 里构建锁和同步器的基础框架，ReentrantLock、Semaphore、CountDownLatch 都基于它。它的核心是三样东西：一个 volatile 的 int state 表示资源状态，用 CAS 修改；一个 FIFO 的双向等待队列，抢不到资源的线程被封装成节点排队；以及 LockSupport 的 park/unpark，用来挂起和唤醒线程。它用模板方法模式，子类只需要实现 tryAcquire、tryRelease，定义 state 怎么算，排队和唤醒都由 AQS 完成。可以把它类比成用 Java 写的 Monitor：同步队列对应 EntryList，Condition 队列对应 WaitSet。

**问：AQS 是公平锁还是非公平锁？**

> AQS 本身只提供排队机制，公平与否由子类的 tryAcquire 决定。新来的线程先看队列里有没有人排在前面、有就去排队，是公平锁；不看队列直接 CAS 抢，是非公平锁。ReentrantLock 默认是非公平的。

## 自测

- [ ] 用一句话说清 AQS 的组成。
- [ ] head 节点的 thread 为什么是 null？
- [ ] 唤醒后继时为什么要从 tail 往前找？
- [ ] Condition.await 和 signal 分别把节点从哪个队列挪到哪个队列？
- [ ] park/unpark 和 wait/notify 有什么区别？
