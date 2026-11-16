# 单元五 ReentrantLock 与 AQS：用 Java 代码写一把锁

本单元的核心：ReentrantLock 是一把纯 Java 写的锁。抢锁就是用 CAS 把一个 volatile 变量 `state` 从 0 改成 1；抢不到的线程排进队列，park 睡下；释放时把 state 改回 0，再 unpark 排在最前面的线程。这套“排队、睡下、叫醒”的流程是通用的，JDK 把它写成了 **AQS**，每种锁只需要告诉它“state 怎么改算抢到”。

**学完这个单元，你能：**

- 用 ReentrantLock 正确加锁、解锁，说出它比 synchronized 多了哪些能力。
- 借 AQS 写出一把能用的锁，并用“先试、排队、睡下、被叫醒再试”讲清 AQS 在背后做了什么。
- 说清公平锁和非公平锁差在哪一步，以及 Condition 和 wait/notify 的对应关系。

单元三的 synchronized 靠 JVM 实现：锁状态记在对象头里，排队靠 C++ 写的 ObjectMonitor。单元四学了 CAS：不加锁也能原子地修改一个变量。本单元把两者接起来，看 JDK 怎么只用 Java 代码做出一把锁。顺序是：先学会用 ReentrantLock（5.1），看抢不到锁的线程在干什么（5.2），然后借 AQS 自己写一把锁（5.3），再一步一步看 AQS 在背后做了什么（5.4），最后是公平锁（5.5）、Condition（5.6），以及和 synchronized 怎么选（5.7）。

## 5.1 先会用：ReentrantLock

单元二的卖票程序，换成 ReentrantLock 是这样写的：

```java
private final ReentrantLock lock = new ReentrantLock();

public void sell() {
    lock.lock();            // 加锁，抢不到就等
    try {
        if (tickets > 0) {
            tickets--;
        }
    } finally {
        lock.unlock();      // 一定要在 finally 里解锁
    }
}
```

和 synchronized 比，要多注意两点：

- **解锁要自己写，而且必须放在 finally 里**。synchronized 抛异常时，编译器生成的代码会替你解锁（3.1 节）；ReentrantLock 只是一个普通的 Java 对象，临界区抛了异常又没走到 unlock，这把锁就永远没人释放了。
- **`lock()` 写在 try 外面**。如果 lock 本身失败了，不应该再去 finally 里 unlock 一把没拿到的锁。

名字里的 Reentrant 是“可重入”：和 synchronized 一样，同一个线程可以再次拿到自己已经持有的锁，但加了几次锁，就要解几次。

多写一个 finally，换来的是 synchronized 做不到的四件事：

- `tryLock()` / `tryLock(1, TimeUnit.SECONDS)`：拿不到锁就立刻（或等一会儿后）返回 false，不死等。
- `lockInterruptibly()`：等锁时可以被 interrupt 打断。
- `new ReentrantLock(true)`：公平锁，先来先得（5.5 节）。
- `lock.newCondition()`：一把锁配多个等待队列（5.6 节）。

`tryLock` 的典型写法，避免死锁、接口快速失败都靠它：

```java
if (lock.tryLock(1, TimeUnit.SECONDS)) {   // 最多等 1 秒
    try {
        // 临界区
    } finally {
        lock.unlock();
    }
} else {
    // 1 秒内没拿到锁：返回“系统繁忙”，或者先去做别的事
}
```

## 5.2 先看现象：抢不到 ReentrantLock 的线程在干什么

3.2 节的 `MonitorStateDemo` 看过抢不到 synchronized 的线程：它们在 EntryList 里，状态是 BLOCKED。把锁换成 ReentrantLock 再看一次：`examples/LockStateDemo.java` 让 owner 线程拿着锁睡 3 秒，t2、t3 先后来抢。

JDK 17 实测输出：

```text
java.util.concurrent.locks.ReentrantLock@7e9e5f8a[Locked by thread owner]
排队线程数=2
owner=TIMED_WAITING  t2=WAITING  t3=WAITING
t2 拿到了锁
t3 拿到了锁
```

运行期间用 `jstack -l <进程号>` 看线程栈（节选）：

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

从这些输出能读出三件事，本单元剩下的内容就是在解释它们：

- **抢不到锁的线程在排队**：排队线程数是 2，先来的 t2 先拿到锁。
- **它们是 WAITING，不是 BLOCKED**（1.5 节提过）：BLOCKED 专指等 synchronized 的锁。这里的线程是被 `LockSupport.park()` 挂起的，和 monitor 无关。
- **排队和挂起的代码在 `AbstractQueuedSynchronizer` 里**，锁对象内部还有一个 `NonfairSync`。前者就是 AQS，后者是 ReentrantLock 交给 AQS 的“抢锁规则”。

排查线上问题时注意：ReentrantLock 的持有者在 jstack 的调用栈里看不出来（没有 synchronized 那样的 `- locked` 行），要加 `-l` 参数，看 `Locked ownable synchronizers` 一栏。按地址 `0x0000000697c1b278` 对照，就知道谁拿着锁、谁在等。

## 5.3 自己写一把锁：AQS 替你做了什么

不靠 JVM，用 Java 代码写一把锁，需要三样东西：

1. **一个变量记录锁有没有被占**：`volatile int state`，0 表示空闲，1 表示有人。抢锁就是用 CAS 把它从 0 改成 1（单元四），多个线程同时改，只有一个能成功。
2. **一个队列**：抢不到的线程按先来后到排在里面。
3. **让线程睡下、再叫醒指定线程的办法**：`LockSupport.park()` 让当前线程睡下（状态变成 WAITING），`LockSupport.unpark(t)` 叫醒线程 t。

park/unpark 和 wait/notify 都是“睡下、叫醒”，区别有三点：

- 不用先拿锁，在哪都能调用。
- unpark 指定叫醒哪一个线程；notify 叫醒的是任意一个。
- 先 unpark 再 park，park 会直接返回、不睡。可以理解成每个线程有一个“许可证”槽位：unpark 放进一张（最多一张，不累加），park 用掉一张，没有才睡。所以“叫醒”比“睡下”先到也不会丢。

后两样写起来很繁琐：多个线程同时入队要用 CAS 维护链表，睡前要做什么、该叫醒谁，都有很多边界情况。JDK 把它们连同 state 一起写进了一个抽象类 **AQS**（`AbstractQueuedSynchronizer`，抽象队列同步器）。写一把锁的人只需要继承它，回答一个问题：**state 怎么改算抢到锁，怎么改算释放锁**。

`examples/MiniLock.java` 就是这样一把锁，核心只有十几行：

```java
public class MiniLock {
    private final Sync sync = new Sync();

    private static class Sync extends AbstractQueuedSynchronizer {
        @Override
        protected boolean tryAcquire(int arg) {
            if (compareAndSetState(0, 1)) {                       // CAS 把 state 从 0 改成 1
                setExclusiveOwnerThread(Thread.currentThread());  // 记下谁拿着锁
                return true;
            }
            return false;                     // 失败就返回 false，排队的事 AQS 来做
        }

        @Override
        protected boolean tryRelease(int arg) {
            setExclusiveOwnerThread(null);
            setState(0);                      // 改回 0：锁空出来了
            return true;                      // 返回 true，AQS 就去叫醒排在最前面的线程
        }
    }

    public void lock()   { sync.acquire(1); } // acquire、release 是 AQS 写好的
    public void unlock() { sync.release(1); }
}
```

用它保护单元二的卖票程序（4 个线程共卖 10000 张票），JDK 17 实测 3 次：不加锁时剩余 2136、2535、2212 张，加上 MiniLock 每次都是 0。

分工是这样的：

- 子类写的 `tryAcquire`、`tryRelease` 只管改 state、返回成功还是失败，**一行都不碰队列**。
- AQS 写好的 `acquire`、`release` 负责剩下的一切：`acquire` 先调子类的 tryAcquire，失败就把线程排进队列并 park；`release` 先调子类的 tryRelease，返回 true 就 unpark 排在最前面的线程。

这种“流程写死在父类、可变的那一步留给子类”的写法叫**模板方法模式**。AQS 只管排队，抢锁的规则交给子类，说的就是这个分工。

state 还顺带保证了可见性：释放锁时写 state（volatile 写），下一个线程加锁时读 state（volatile 读）。按 happens-before 的 volatile 规则（2.4 节），上一个线程在临界区里改过的变量，下一个拿到锁的线程一定看得见。

**从 MiniLock 到 ReentrantLock：加上重入**

MiniLock 不可重入：同一个线程加锁两次，第二次 CAS 会失败（state 已经是 1），它就排进队列，等自己释放自己，永远等不到。`MiniLock.java` 的最后一段测了这件事，第二次 lock 之后线程状态是 `WAITING`，它把自己锁死了。

ReentrantLock 的 tryAcquire 多了一个分支：state 不为 0，但持有者就是自己，就把 state 加一。state 的含义也就从“有没有人”变成了“重入了几次”：

```java
// ReentrantLock 非公平版的 tryAcquire（JDK 8，有删减）
int c = getState();
if (c == 0) {
    if (compareAndSetState(0, acquires)) {     // 没人占：CAS 抢
        setExclusiveOwnerThread(current);
        return true;
    }
} else if (current == getExclusiveOwnerThread()) {
    setState(c + acquires);                    // 是我自己：重入，state 加一
    return true;                               // 只有持有者能走到这，不用 CAS
}
return false;
```

释放时 tryRelease 把 state 减一，**减到 0 才返回 true**，AQS 这时才去叫醒下一个线程。这和 synchronized 的重入计数 `_recursions`（3.2 节）是一回事。

## 5.4 AQS 在背后做了什么：三个线程抢一把锁

把 AQS 想成银行的一个办事窗口：

- **state** 是窗口上方的指示灯，0 是“空闲”，非 0 是“有人”。用 CAS 拨灯，一次只有一个人能拨成功。
- **等待队列**是排队的座椅，坐下的人闭眼打盹（park）。
- 每个坐下的人都会跟前面那个人说一句“你办完拍我一下”。前一个人办完，就拍醒后面那个（unpark）。

用 5.2 节的场景过一遍：T1 拿着锁，T2、T3 先后来抢，然后 T1 释放。表里的队列从左到右是 head 到 tail，带 `*` 的节点被做了“办完叫醒后面的人”的记号（源码里是 `waitStatus = SIGNAL`）。

| 步骤 | 发生了什么 | state | 持有者 | 队列 |
| --- | --- | --- | --- | --- |
| ① | T1 调 lock：CAS 把 state 从 0 改成 1，成功。完全没碰队列 | 1 | T1 | 空 |
| ② | T2 调 lock：CAS 失败。队列还是空的，先建一个**虚拟 head** 节点代表正在办事的 T1，再把 T2 接在后面 | 1 | T1 | head → T2 |
| ③ | T2 给前一个节点（head）做记号，然后 park | 1 | T1 | head\* → T2 |
| ④ | T3 调 lock：CAS 失败，接到 T2 后面，给 T2 做记号，然后 park | 1 | T1 | head\* → T2\* → T3 |
| ⑤ | T1 调 unlock：state 改回 0，持有者清空。看到 head 有记号，就擦掉记号，unpark 它后面的 T2 | 0 | 无 | head → T2\* → T3 |
| ⑥ | T2 醒来，发现自己排在 head 后面，再 CAS 一次，成功。T2 的节点变成新的 head | 1 | T2 | head(T2)\* → T3 |
| ⑦ | T2 释放时同样叫醒 T3，T3 拿到锁后成为新的 head | 1 | T3 | head(T3) |

读这张表抓住三点：

- **head 永远代表“正在窗口办事的人”**，它的 thread 字段是空的。T1 没排过队就直接拿到了锁，所以队列初始化时要给它补一个虚拟节点；T2 拿到锁后，自己的节点就成了新的 head。
- **记号做在前一个节点上**：每个人只盯着自己前面那个人。释放锁的人只看 head 上有没有记号：有，说明后面有人睡着，要 unpark；没有，就省掉这次 unpark。
- **被叫醒不等于拿到锁**：第⑥步 T2 醒来后还要再 CAS 一次。在第⑤步和第⑥步之间，如果有新线程刚好来抢，锁可能被它抢走（5.5 节的非公平锁），T2 就重新做记号、继续睡。这和 3.3 节“wait 醒来后要用 while 重新检查条件”是同一个道理。

把这张表压缩一下，就是 AQS 的 `acquire` 和 `release`：

```java
// AQS（JDK 8）
public final void acquire(int arg) {
    if (!tryAcquire(arg) &&                              // ① 先试
        acquireQueued(addWaiter(Node.EXCLUSIVE), arg))   // ② 排队 ③ 睡下 ④ 被叫醒再试
        selfInterrupt();
}

public final boolean release(int arg) {
    if (tryRelease(arg)) {                 // 子类说“真正释放了”
        Node h = head;
        if (h != null && h.waitStatus != 0)
            unparkSuccessor(h);            // 叫醒 head 后面的线程
        return true;
    }
    return false;
}
```

1. **先试**：调子类的 tryAcquire。成功就直接返回，完全不碰队列（第①步）。
2. **排队**：失败就把当前线程包成一个节点，用 CAS 接到队尾（第②、④步）。
3. **睡下**：给前一个节点做记号，然后 park（第③、④步）。
4. **被叫醒再试**：醒来后如果排在 head 后面，就再试一次。成功就成为新的 head，失败就回到第 3 步（第⑥步）。

想一步一步看这个过程，可以打开可视化实验室的 [AQS 排队](https://erha1499.github.io/learn-juc/lab/index.html#aqs) 演示，它还能切换公平锁和非公平锁做对比。

### 深入一层（可跳过）：acquire 和 release 的源码细节

- **addWaiter**：把当前线程包成 Node，先设 `node.prev = tail`，再 CAS 把 tail 指向自己，成功后才设 `前驱.next = node`。队列为空时先用 CAS 放一个虚拟 head。
- **acquireQueued**：一个死循环。前驱是 head 就 tryAcquire，成功则 `setHead(node)`（把节点的 thread 置空），旧 head 出队。否则调 `shouldParkAfterFailedAcquire`，把前驱的 waitStatus 设为 SIGNAL，顺便跳过已取消的前驱。第一次做完记号不会立刻睡，而是回到循环开头再试一次，还失败才 `parkAndCheckInterrupt()`。
- **waitStatus 的取值**：0 是初始值；`SIGNAL(-1)` 就是上面的记号；`CANCELLED(1)` 表示等待超时或被中断、已经放弃排队；`CONDITION(-2)` 表示在条件队列里（5.6 节）；`PROPAGATE(-3)` 用于共享模式（单元六）。
- **中断**：`acquire` 不响应中断，排队时被 interrupt 只记一笔，拿到锁后用 `selfInterrupt()` 把中断标志补上。`lockInterruptibly()` 走的是 `acquireInterruptibly`，被中断就抛异常并取消节点。
- **唤醒时为什么从 tail 往前找**：`unparkSuccessor` 发现 head.next 为 null 或已取消时，会从 tail 往前找离 head 最近的有效节点。因为 addWaiter 是先设 prev、再 CAS tail、最后才设 next，任何时刻 prev 链都是完整的，而 next 链可能暂时断开。这也是队列要做成**双向链表**的原因：取消节点、判断“前驱是不是 head”都要往前看。
- **CLH**：这个队列是 CLH 锁（一种经典的自旋锁队列）的变体。CLH 里每个线程自旋盯着前驱的状态，“记号做在前驱上”就是从这里来的。AQS 把自旋改成了 park，又加了 next 指针。

## 5.5 公平锁与非公平锁

回到 5.4 节表格的第⑤步和第⑥步之间：T1 已经释放，T2 刚被叫醒、还没来得及 CAS。这时新来的 T4 调用 lock，该不该让它直接拿锁？

- **非公平锁**（ReentrantLock 默认）：让。T4 不看队列直接 CAS，成功就拿走锁，T2 白醒一次、继续睡。
- **公平锁**（`new ReentrantLock(true)`）：不让。T4 抢之前先调 `hasQueuedPredecessors()`，看队列里有没有比自己早来的人，有就去排队。

两者在代码上只差这一个判断：

```java
// 公平锁的 tryAcquire：比 5.3 节的非公平版只多了 !hasQueuedPredecessors()
if (c == 0) {
    if (!hasQueuedPredecessors() && compareAndSetState(0, acquires)) { ... }
}
```

非公平锁其实插了两次队：`lock()` 一进来先 CAS 一次，失败后进 `acquire`，tryAcquire 里再 CAS 一次，两次都不看队列。两次都失败才去排队，**一旦进了队列，就和公平锁一样按顺序来**。

**非公平锁快多少？** `examples/FairVsUnfair.java` 让 4 个线程各加锁、解锁 10 万次，并统计“锁换了几次主人”（这次拿到锁的线程和上一次不是同一个）。JDK 17 实测 3 轮结果相近，取第 1 轮：

| 锁 | 耗时 | 锁换主人的次数（共加锁 40 万次） |
| --- | --- | --- |
| 非公平 | 7 ms | 8642 |
| 公平 | 964 ms | 398842 |

第二列解释了第一列。非公平锁下，刚释放锁的线程还在 CPU 上跑，下一轮循环马上又能把锁抢回来，锁很少换主人，也就很少有线程需要睡下、被叫醒。公平锁下几乎每次释放都要把锁交给队头，而队头线程是睡着的：每次都要 unpark，再等操作系统把它调度起来，这一来一回要微秒级（1.3 节）。

代价是**饥饿**：非公平锁下，队列里的线程可能一直被插队，迟迟拿不到锁。所以默认用非公平锁，业务确实要求先来先得时才用公平锁。

另外两点：synchronized 是非公平锁（3.2 节），而且没法改成公平的；无参的 `tryLock()` 即使在公平锁上也会插队。

## 5.6 Condition：一把锁配多个等待室

先看用法。Condition 从锁上创建，用法和 wait/notify 一一对应：

| synchronized | ReentrantLock |
| --- | --- |
| `synchronized (obj) { ... }` | `lock.lock(); try { ... } finally { lock.unlock(); }` |
| `obj.wait()` | `cond.await()` |
| `obj.notify()` / `obj.notifyAll()` | `cond.signal()` / `cond.signalAll()` |

规矩也一样：**必须先拿到锁才能调用，await 必须放在 while 循环里**（原因见 3.3 节）。

不同的是一把锁可以创建多个 Condition。生产者-消费者问题里，生产者等“队列不满”，消费者等“队列不空”，各用一个 Condition：

```java
final Condition notFull  = lock.newCondition();   // 生产者在这里等
final Condition notEmpty = lock.newCondition();   // 消费者在这里等

// 生产者 put（已持有 lock）：
while (count == items.length) notFull.await();    // 满了就等
// ……放入元素……
notEmpty.signal();                                // 只叫醒消费者
```

用 synchronized 时，生产者和消费者都挤在同一个 WaitSet 里，notify 可能叫醒的是另一个生产者，只好用 notifyAll 把所有人都叫起来。有了两个 Condition，就能只叫醒该醒的那一类。完整代码见 11.3 节和 `examples/ProducerConsumerCondition.java`。

**原理**：每个 Condition 有自己的一条**条件队列**（单向链表），和 5.4 节那条等锁的队列（下面叫**同步队列**）是两条不同的队。

- `await()`：把当前线程包成节点放进条件队列，**完全释放锁**（重入了几次就释放几次，并记下这个数，以后恢复），然后 park。
- `signal()`：把条件队列的第一个节点**挪到同步队列的队尾**。
- 被挪过去的线程像普通排队者一样，等着被叫醒、重新抢锁，抢到后从 `await()` 返回。

这和 monitor 里线程从 WaitSet 回到 EntryList（3.2 节的图）完全对应：被 signal 不等于马上能执行，还要重新排队抢锁。

## 5.7 synchronized 还是 ReentrantLock

两种锁都学完了，放在一起对比。表的上半部分是原理（AQS 就像一个用 Java 代码写的 monitor），下半部分是用法：

| 对比项 | synchronized | ReentrantLock |
| --- | --- | --- |
| 实现 | JVM 关键字，C++ 的 ObjectMonitor | JDK 的类，基于 AQS（Java 代码） |
| 谁持有锁 | `_owner` | `exclusiveOwnerThread` |
| 重入计数 | `_recursions` | `state` |
| 等锁的线程在哪 | EntryList | 同步队列 |
| 等条件的线程在哪 | WaitSet，只有一个 | Condition 的条件队列，可以有多个 |
| 等锁线程的状态 | BLOCKED | WAITING（park） |
| 加解锁 | 自动，异常也会释放 | 手动，必须在 finally 里 unlock |
| 公平性 | 只有非公平 | 默认非公平，可选公平 |
| 可中断、超时 | 不支持 | `lockInterruptibly()`、`tryLock(timeout)` |

**怎么选**：简单互斥优先用 synchronized，代码简洁、不会忘了释放，没有竞争时还有锁升级优化（3.5 节）。需要可中断、超时、公平、多个 Condition 时用 ReentrantLock。典型场景：用 `tryLock` 避免死锁，生产者消费者的“不满 / 不空”两个 Condition。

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
