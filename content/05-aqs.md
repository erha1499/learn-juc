# 单元五 ReentrantLock 与 AQS

`ReentrantLock` 是一把纯 Java 实现的锁：抢锁靠 CAS 把状态变量 `state` 从 0 改成 1，抢不到就排队挂起；排队、挂起和唤醒这套通用骨架，JDK 封装成了 **AQS**。

单元三的 `synchronized` 靠 JVM 底层和 C++ 的 `ObjectMonitor` 实现，单元四学了用 CAS 无锁修改变量。本单元把两者接起来，看 JDK 如何只用 Java 代码做出一把完整的锁。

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
- `new ReentrantLock(true)`：公平锁，先来先得（见 5.5 节）。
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

**不是，它们会进入 WAITING 状态。**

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

## 5.3 借 AQS 自己写一把锁

如果不靠 JVM 内置的 `synchronized`，只用纯 Java 代码怎么写一把锁？**需要三样积木：状态变量、等待队列和挂起/唤醒工具。** AQS 把后两样封装成了通用框架，子类只需定义怎么改 `state`。

**三样核心积木**

1. **状态变量**：`volatile int state`，0 表示空闲，非 0 表示被占用。抢锁时用 CAS 把 0 改成 1（见单元四），多线程并发修改只有一个能成功。
2. **等待队列**：抢不到锁的线程按到达顺序排队。
3. **挂起与唤醒工具**：`LockSupport.park()` 让当前线程挂起（进入 WAITING），`LockSupport.unpark(t)` 唤醒指定线程 `t`。

`park` / `unpark` 与 `wait` / `notify` 都能挂起和唤醒线程，但有三点不同：不要求先持有锁，任何位置都能调用；`unpark(t)` 可以精准指定唤醒哪个线程；每个线程像带有一个“单张许可证”槽位，`unpark` 放入一张（最多一张，不累加），`park` 消耗一张、没有才睡，所以哪怕先 `unpark` 后 `park` 也不会丢失唤醒。

**用十几行代码写一把 MiniLock**

自己用 CAS 维护多线程并发入队的链表、处理各种挂起与中断边界非常繁琐。JDK 把 `state`、等待队列和 `park` / `unpark` 统一封装进抽象类 **AQS（`AbstractQueuedSynchronizer`）**。写一把锁只需继承它，定义“怎么改 `state` 算抢到锁，怎么改算释放锁”：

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
            setExclusiveOwnerThread(null);
            setState(0);                      // 改回 0：锁空出来
            return true;                      // 返回 true，AQS 去叫醒队头线程
        }
    }

    public void lock()   { sync.acquire(1); } // acquire、release 由 AQS 实现
    public void unlock() { sync.release(1); }
}
```

用 `MiniLock` 保护单元二的卖票程序（4 个线程共卖 10000 张票），JDK 17 实测 3 次：不加锁时剩余 2136、2535、2212 张，加上 `MiniLock` 后 3 次都是 0。

这种“固定流程写在父类，可变步骤交给子类”的分工叫**模板方法模式**：子类实现的 `tryAcquire` / `tryRelease` 只管改 `state`，一行都不碰队列；AQS 的 `acquire` / `release` 负责失败入队、`park` 挂起和 `unpark` 唤醒。

同时，`state` 是 `volatile` 变量：释放锁时写 `state`，下一个线程抢锁时读 `state`，按 happens-before 的 `volatile` 规则（见 2.4 节），前一个线程在临界区里做的修改，对下一个拿到锁的线程天然可见。

**加上可重入：从 MiniLock 到 ReentrantLock**

`MiniLock` 有一个明显缺陷——**不可重入**。同一线程连续调用两次 `lock()`，第二次 CAS 看到 `state` 已是 1 会失败，于是排进队列等自己释放自己，直接卡死（`examples/MiniLock.java` 末尾验证了这一点，线程状态停在 WAITING）。

`ReentrantLock` 的 `tryAcquire` 多加了一个判断：如果 `state != 0` 但持有者就是当前线程，就把 `state` 加 1。`state` 的含义也随之从“有没有人占”升级为“重入了几次”：

```java
// ReentrantLock 非公平版的 tryAcquire（JDK 8，有删减；acquires 通常传入 1）
int c = getState();
if (c == 0) {
    if (compareAndSetState(0, acquires)) {     // 无人持有：CAS 抢锁
        setExclusiveOwnerThread(current);
        return true;
    }
} else if (current == getExclusiveOwnerThread()) {
    setState(c + acquires);                    // 自己重入：state 加 1
    return true;                               // 只有持锁线程能走到这里，无需 CAS
}
return false;
```

相应地，`tryRelease` 每次把 `state` 减 1，**只有减到 0 时才清空持有者并返回 `true`**，AQS 这时才去叫醒下一个排队线程。这与 `synchronized` 的重入计数（见 3.2 节）思路完全一致。

代码：`examples/MiniLock.java`

## 5.4 AQS 的排队与唤醒

抢不到锁的线程进入 AQS 队列后，怎么排、怎么睡、释放锁时又怎么叫醒？

**AQS 用双向等待队列把等锁线程串起来：每个节点给前驱打上唤醒记号后挂起，释放锁时由 `head` 叫醒紧跟其后的线程。**

可以把 AQS 想成银行的一个办事窗口：

- **`state`** 是窗口上方的指示灯：0 表示空闲，非 0 表示有人。用 CAS 拨灯，同一时刻只有一个人能拨成功。
- **等待队列**是一排等候座椅，坐下的人闭眼打盹（`park`）。
- 每个坐下的人都叮嘱前一个人“办完拍我一下”；前一个人办完，就拍醒后面那个（`unpark`）。

用一个具体场景走一遍：T1 持有锁，T2、T3 先后来抢，之后 T1 释放。阅读下表重点看后三列（`state`、持有者、队列）。队列从左到右是 `head` 到 `tail`：`head` 代表“正在窗口办事的人”，其 `thread` 字段为 `null`；带 `*` 表示这个节点被打上了“释放时叫醒后继”的记号（源码里的 `waitStatus = SIGNAL`）：

| 步骤 | 发生了什么 | state | 持有者 | 队列 |
| --- | --- | --- | --- | --- |
| ① | T1 调 `lock()`：CAS 把 `state` 从 0 改 1，成功，完全不碰队列 | 1 | T1 | 空 |
| ② | T2 调 `lock()`：CAS 失败。队列为空，先补建一个**虚拟 `head`** 代表正在办事的 T1，再把 T2 接在后面 | 1 | T1 | head → T2 |
| ③ | T2 给前驱（`head`）打记号 `*`，然后 `park` 挂起 | 1 | T1 | head\* → T2 |
| ④ | T3 调 `lock()`：CAS 失败，接到 T2 后面，给 T2 打记号 `*`，然后 `park` | 1 | T1 | head\* → T2\* → T3 |
| ⑤ | T1 调 `unlock()`：`state` 归 0，清空持有者；看到 `head` 有记号，擦掉记号并 `unpark` 后继 T2 | 0 | 无 | head → T2\* → T3 |
| ⑥ | T2 醒来，发现前驱是 `head`，再次 CAS 成功；T2 的节点成为新的 `head` | 1 | T2 | head(T2)\* → T3 |
| ⑦ | T2 释放时同样叫醒 T3，T3 拿到锁后成为新的 `head` | 1 | T3 | head(T3) |

T1 没排过队就拿到锁，所以 T2 第一个入队时要先替 T1 补一个虚拟 `head`；T2 抢到锁后，自己的节点就取代旧 `head` 成为新 `head`（表中 `head(T2)` 表示原 T2 节点成为新的 `head`，同时节点内的 `thread` 字段已清空）。记号永远打在前驱节点上，释放锁的人只看 `head` 有没有记号，有才唤醒后继。

**被唤醒不等于已经拿到锁。** T2 醒来后必须重新执行 CAS；如果此时恰好有新线程把锁抢走（下一节的非公平锁），T2 只能重新给前驱打记号、继续 `park`。这和 3.3 节“`wait` 醒来后要用 `while` 重新检查条件”是同一个道理。

把上面的过程对照回 AQS 的 `acquire` 和 `release` 源码（JDK 8）：

```java
public final void acquire(int arg) {
    if (!tryAcquire(arg) &&                              // 1. 先试
        acquireQueued(addWaiter(Node.EXCLUSIVE), arg))   // 2~4. 排队、睡下、醒来再试
        selfInterrupt();                                 // 补上排队期间收到过的中断标志
}

public final boolean release(int arg) {
    if (tryRelease(arg)) {                 // 子类确认锁已完全释放
        Node h = head;
        if (h != null && h.waitStatus != 0)
            unparkSuccessor(h);            // 叫醒 head 后面的线程
        return true;
    }
    return false;
}
```

整套加锁路径归纳为四步：

1. **先试**：调用子类的 `tryAcquire`，成功直接返回，不碰队列（步骤 ①）。
2. **排队**：失败则把当前线程包成节点，用 CAS 接到队尾（步骤 ②、④）。
3. **睡下**：给前驱打上 `SIGNAL` 记号，然后 `park`（步骤 ③、④）。
4. **醒来再试**：被唤醒后若前驱是 `head`，再调一次 `tryAcquire`；成功则成为新 `head`，失败回到第 3 步继续睡（步骤 ⑥）。

### 深入一层（可跳过）：acquire 和 release 的源码细节

- **`addWaiter`**：把当前线程包成 `Node`，先设 `node.prev = tail`，再 CAS 把 `tail` 指向自己，成功后才设 `前驱.next = node`。队列为空时先用 CAS 放入虚拟 `head`。
- **`acquireQueued`**：一个循环。前驱是 `head` 就调 `tryAcquire`，成功则 `setHead(node)`（清空节点里的 `thread`）并让旧 `head` 出队；否则调 `shouldParkAfterFailedAcquire` 将前驱 `waitStatus` 设为 `SIGNAL`（顺带跳过已取消的前驱）。第一次打完记号不会立刻睡，而是回到循环头再试一次，仍失败才 `parkAndCheckInterrupt()`。
- **`waitStatus` 取值**：`0` 为初始值；`SIGNAL(-1)` 表示需要唤醒后继；`CANCELLED(1)` 表示超时或被中断、已放弃排队；`CONDITION(-2)` 表示节点在条件队列里（见 5.6 节）；`PROPAGATE(-3)` 用于共享模式（见单元六）。
- **中断处理**：`acquire` 排队期间不直接抛中断异常，只记录中断状态，拿到锁后用 `selfInterrupt()` 补上标志；`lockInterruptibly()` 走 `acquireInterruptibly`，被中断时直接抛异常并取消节点。
- **为什么唤醒时从 `tail` 往前找**：`unparkSuccessor` 发现 `head.next` 为 `null` 或已取消时，会从 `tail` 沿 `prev` 往前找离 `head` 最近的有效节点。因为 `addWaiter` 先连 `prev`、再 CAS `tail`、最后才连 `next`，任意时刻 `prev` 链都是完整的，而 `next` 链可能暂时断开。这也是等待队列设计成**双向链表**的原因——取消节点和判断前驱是否为 `head` 都需要往前找。
- **CLH 队列**：AQS 的等待队列是经典自旋锁队列 CLH 的变体。原版 CLH 里每个线程自旋盯着前驱状态（“记号打在前驱上”即源于此），AQS 把自旋改成了 `park` 挂起，并补充了 `next` 指针。

## 5.5 公平锁与非公平锁

回到 5.4 节第 ⑤ 步：T1 刚刚释放锁并叫醒 T2，T2 还没来得及重新 CAS。这时新来的线程 T4 调用 `lock()`，该让它直接抢，还是排到队尾？

这就是**非公平锁**与**公平锁**的分岔点。

**非公平锁（`ReentrantLock` 默认）**：允许插队。T4 不看队列直接 CAS，成功就拿走锁，刚醒来的 T2 白醒一次、继续 `park`。实际上非公平锁会插两次队：`lock()` 入口先直接 CAS 一次，失败后进入 `acquire()`，在 `tryAcquire` 里再 CAS 一次，两次都不看队列；都失败才入队，**一旦进队列，就和公平锁一样按先后顺序等待**。

先看默认非公平锁下，T1 连续加锁两次、T2 和 T3 排队，T1 放锁唤醒 T2 时新来的 T4 如何直接插队：

[演示 · 非公平锁：T2 刚被唤醒，新来的 T4 插队成功](https://erha1499.github.io/learn-juc/#demo-aqs)

> - **非公平锁** T1 释放锁唤醒 T2 → 新来的 T4 直接 CAS 插队 → T2 白醒重新 park

**公平锁（`new ReentrantLock(true)`）**：不许插队。T4 抢锁前先调 `hasQueuedPredecessors()` 检查队列里有没有比自己早来的线程，有就老实去队尾排队。两者在 `tryAcquire` 里只差这一个判断：

```java
// 公平锁的 tryAcquire：比 5.3 节的非公平版只多了 !hasQueuedPredecessors()
if (c == 0) {
    if (!hasQueuedPredecessors() && compareAndSetState(0, acquires)) { ... }
}
```

同样是 T1 刚放锁唤醒 T2 的瞬间，换成公平锁后 T4 的去向完全不同：

[演示 · 公平锁：T4 看到有人排队，转到队尾](https://erha1499.github.io/learn-juc/#demo-aqs-fair)

> - **公平锁** T1 释放锁唤醒 T2 → T4 查队列发现有人 → 转到队尾，T2 顺利拿锁

**两种策略的速度差多少？** 让 4 个线程各自加锁解锁 10 万次（共 40 万次），统计总耗时以及“锁换了几次主人”（本次持锁线程与上次不同），两列都是越小越好。JDK 17 实测 3 轮结果接近，取第 1 轮：

| 锁 | 耗时 | 锁换主人的次数（共加锁 40 万次） |
| --- | --- | --- |
| 非公平 | 7 ms | 8642 |
| 公平 | 964 ms | 398842 |

第二列直接解释了第一列：非公平锁下，刚释放锁的线程还在 CPU 上运行，下一轮循环立刻就能把锁抢回来，几乎不需要挂起和唤醒；公平锁下几乎每次释放都要交给队头正在休眠的线程，每次都得 `unpark` 并等操作系统重新调度，来回都是微秒级开销（见 1.3 节）。

代码：`examples/FairVsUnfair.java`

非公平锁的代价是**饥饿**——排在队列里的线程可能不断被新线程插队，迟迟拿不到锁。因此默认选非公平锁，只有业务明确要求严格先来先得时才用公平锁。顺带注意两点：`synchronized` 只有非公平模式；无参的 `tryLock()` 即使在公平锁上也会直接插队。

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

这与 Monitor 里线程从 WaitSet 回到 EntryList（见 3.2 节）完全对应：被 `signal()` 不代表立刻继续执行，仍要重新排队抢锁。

[演示 · 生产者 signal 后，等待的消费者去了哪里？](https://erha1499.github.io/learn-juc/#demo-cond)

> - **等待数据** C1、C2 先后 await → 进入条件队列 → 等生产者放入数据
> - **收到通知** 生产者 signal → C1 转入同步队列 → 重新拿到锁后检查数据

## 5.7 synchronized 与 ReentrantLock 对比

两种锁都学完了，把它们的底层结构和使用能力放在一起对照。

先看底层结构（AQS 在结构上像一个用 Java 实现的 Monitor）：

| 底层结构 | synchronized | ReentrantLock |
| --- | --- | --- |
| 实现方式 | JVM 关键字，C++ 的 `ObjectMonitor` | JDK 类，基于 AQS（纯 Java 代码） |
| 持锁记录 | Monitor 的 Owner | `exclusiveOwnerThread` |
| 重入计数 | Monitor 的重入计数 | `state` |
| 等锁位置与状态 | EntryList（BLOCKED） | 同步队列（WAITING / park） |
| 等条件位置 | WaitSet，只有 1 个 | `Condition` 条件队列，可有多个 |

再看使用能力：

| 使用能力 | synchronized | ReentrantLock |
| --- | --- | --- |
| 加解锁 | 自动，抛异常也会释放 | 手动，必须在 `finally` 里 `unlock()` |
| 公平性 | 只有非公平 | 默认非公平，可选公平 |
| 超时与可中断 | 不支持 | `tryLock(timeout)`、`lockInterruptibly()` |
| 锁优化 | 无竞争/轻竞争有锁升级优化 | 直接走 CAS + AQS 队列 |

日常开发中，简单互斥优先 `synchronized`，代码干净且不会忘了解锁；需要用 `tryLock` 避免死锁、做接口快速失败，或在生产者-消费者里精准唤醒不同角色时，再使用 `ReentrantLock`。

## 面试这样说

**问：什么是 AQS？**

> AQS 是 AbstractQueuedSynchronizer，是 JUC 里构建锁和同步器的基础框架，ReentrantLock、Semaphore、CountDownLatch 都基于它。它的核心是三样东西：一个 volatile 的 int state 表示资源状态，用 CAS 修改；一个 FIFO 的双向等待队列，抢不到资源的线程被封装成节点排队；以及 LockSupport 的 park/unpark，用来挂起和唤醒线程。它用模板方法模式，子类只需要实现 tryAcquire、tryRelease，定义 state 怎么改算抢到，排队和唤醒都由 AQS 完成。可以把它类比成用 Java 写的 Monitor：同步队列对应 EntryList，Condition 队列对应 WaitSet。

**问：ReentrantLock 的实现原理？公平锁和非公平锁有什么区别？**

> ReentrantLock 是基于 AQS 的可重入互斥锁。加锁时用 CAS 把 state 从 0 改成 1，成功就把持有者设成自己；如果持有者就是自己，state 加一，这就是重入；都不满足就进入 AQS 的队列，把前驱节点标成 SIGNAL 后 park。释放时 state 减到 0 才算真正释放，然后唤醒 head 后面的线程，它醒来后再去抢锁。公平和非公平只差一步：公平锁抢锁前先用 hasQueuedPredecessors 看有没有人排在前面，非公平锁直接 CAS。非公平锁让正在运行的线程直接拿到锁，省掉了挂起和唤醒，吞吐量高得多，但排队的线程可能饥饿，所以 ReentrantLock 默认是非公平的。

**问：synchronized 和 Lock 有什么区别？**

> 第一，层面不同：synchronized 是 JVM 关键字，Lock 是 JDK 的接口，常用实现是基于 AQS 的 ReentrantLock。第二，使用方式：synchronized 自动释放，异常也会释放；Lock 要在 finally 里手动 unlock。第三，功能：Lock 支持公平锁、可中断、超时获取和多个 Condition 精准唤醒，synchronized 都不支持。两者都是可重入的悲观锁。竞争不激烈时 synchronized 有锁升级优化，性能差不多，所以简单场景优先 synchronized，需要高级功能时用 Lock。

## 自测

- [ ] ReentrantLock 的 unlock 为什么必须放在 finally 里？lock() 为什么写在 try 外面？
- [ ] 等 ReentrantLock 的线程是什么状态？和等 synchronized 的线程有什么不同？
- [ ] 借 AQS 写一把锁，子类要实现哪两个方法？排队和唤醒是谁做的？
- [ ] T1 持有锁，T2、T3 排队。T1 释放后，state、head 和队列分别怎么变？head 节点的 thread 为什么是 null？
- [ ] 公平锁和非公平锁在代码上只差哪一行？非公平锁为什么快？
- [ ] Condition 的 await 和 signal 分别把节点从哪个队列挪到哪个队列？
- [ ] park/unpark 和 wait/notify 有什么区别？
- [ ] 练习：给 `MiniLock` 加上可重入和公平。参考答案见 `examples/MyFairLock.java`。
