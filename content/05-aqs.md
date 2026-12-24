# 单元五 ReentrantLock 与 AQS

**如果售票窗口最多只愿意等锁 1 秒，怎么办？** `synchronized` 不能给获取锁设置时限。`ReentrantLock` 可以设超时、响应中断，还能选择公平策略。代价是要自己负责解锁。

先看怎样用这把锁，再回答一个实现问题。T1 拿着锁，T2、T3 该在哪里等？T1 释放锁后，它们怎么知道可以继续了？

## 5.1 ReentrantLock 用法

`Lock` 是 Java 提供的锁接口，`ReentrantLock` 是其中一种实现。回到单元二，余票是售票对象上的实例字段。四个窗口都调用这一个售票对象的 `sell()`，因此共用它的 `lock`。

```java
private final ReentrantLock lock =
    new ReentrantLock();

public void sell() {
    lock.lock();
    try {
        if (tickets > 0) {
            tickets--;
        }
    } finally {
        lock.unlock();
    }
}
```

**为什么先 `lock()`，再进入 `try`？** 只有拿到锁，才需要负责释放它。进入 `try` 之后，无论正常返回还是抛出异常，都能由 `finally` 调用 `unlock()`。如果漏掉这一步，其他售票窗口就可能一直等下去。

**最多等 1 秒怎么写？** 将上面的 `lock.lock()` 换成下面的判断。限时获取还可能因中断抛出 `InterruptedException`，这里选择交给调用方处理。

```java
public boolean sell()
        throws InterruptedException {
    if (!lock.tryLock(1, TimeUnit.SECONDS)) {
        return false;  // 等锁超时
    }
    try {
        if (tickets <= 0) return false;
        tickets--;
        return true;
    } finally {
        lock.unlock();
    }
}
```

返回 `true` 表示卖出一张票。这里为简化示例，把超时和无票都记为未售出。注意，1 秒只限制等锁的时间，拿到锁后的业务耗时另算。

**不想继续等锁时，中断有用吗？** 普通 `lock()` 不会因为收到中断就放弃获取锁。可以换成 `lockInterruptibly()`，等锁期间收到中断就抛出 `InterruptedException`。如果一刻都不想等，用无参 `tryLock()`，拿不到就返回 `false`。

名字里的 Reentrant 表示**可重入**。同一线程可以再次拿到自己持有的锁，加锁几次就要解锁几次。

## 5.2 等待 ReentrantLock 的线程状态

**同样在等锁，线程状态取决于它停在哪个操作上。** 进入 `synchronized` 时要等对象监视器，状态是 BLOCKED。调用 `ReentrantLock.lock()` 时，排队的线程可以用 `LockSupport.park()` 暂停，这时通常看到 WAITING。

JDK 17 上运行 `examples/LockStateDemo.java`。`owner` 持锁睡眠 3 秒，`t2` 和 `t3` 先后来取锁。在 `owner` 睡眠期间，观察到两个线程排队。

| 线程 | 正在做什么 | 当时的状态 |
| --- | --- | --- |
| owner | 持有锁，正在睡眠 | TIMED_WAITING |
| t2、t3 | 停在 `park()` 等锁 | WAITING |

这一次 `t2` 先拿到锁，`t3` 随后拿到。一次运行的顺序不能证明锁是公平的。改用限时 `tryLock`，等待时还可能看到 TIMED_WAITING。线程刚开始尝试获取锁时，也可能仍是 RUNNABLE。

### 深入一层（可跳过）：从线程栈找出谁持有 ReentrantLock

用 `jstack -l <进程号>` 查看线程栈。先在等待者的 `parking to wait for` 后面找到对象地址，再去找哪个线程的 `Locked ownable synchronizers` 里有同一个地址。下面是一次运行的节选。

```text
"owner" ... waiting on condition
   TIMED_WAITING (sleeping)
   Locked ownable synchronizers:
   - <0x0000000697c1b278> (…NonfairSync)

"t2" ... waiting on condition
   WAITING (parking)
   - parking to wait for
     <0x0000000697c1b278> (…NonfairSync)
   at …LockSupport.park(…)
   at …AbstractQueuedSynchronizer.acquire(…)
```

两处地址都是 `0x0000000697c1b278`，所以 `owner` 持有的正是 `t2` 等的锁。`NonfairSync` 表示这把锁使用默认的非公平策略。`t2` 调用栈中的 `AbstractQueuedSynchronizer` 负责安排它等待，下面就看这部分工作。

## 5.3 AQS 和锁各负责什么

**锁决定谁有资格拿到它，AQS 负责让暂时拿不到的线程排队、暂停和重试。** AQS 全称是 AbstractQueuedSynchronizer，中文叫抽象队列同步器。除了锁，下一单元的信号量等工具也会复用它。

AQS 提供一个整数 `state`。在 `ReentrantLock` 里，它记录**持锁者还需要解锁多少次**。谁持有锁则单独记录。看 T1 连续加两次锁时会发生什么。

1. 锁空闲，`state` 是 0。T1 用 CAS 把它改成 1，并记录自己是持有者。
2. T1 再加一次锁。持有者就是自己，允许进入，`state` 加到 2。如果换成 T2 来申请，就要等待。
3. T1 第一次解锁，`state` 从 2 减到 1。T1 仍持锁。第二次解锁减到 0，才轮到别人竞争。

**为什么还要记录持有者？** 只看 `state = 1`，无法区分是 T1 自己再次进入，还是 T2 第一次来抢。若一律要求从 0 改到 1 才算成功，T1 就会在第二次加锁时等自己。

这些规则由 `ReentrantLock` 内部的 AQS 子类实现。一次只让一个线程持有锁，叫**独占模式**。拿锁时 AQS 的 `acquire` 调用子类的 `tryAcquire` 问“能拿到吗”，释放时 `release` 调用 `tryRelease` 问“完全放开了吗”。

`state` 声明为 `volatile int`。解锁前的修改，对后来成功拿到同一把锁的线程可见。这和 `synchronized` 提供的可见性保证一致。

### 深入一层（可跳过）：用 MiniLock 验证不可重入

下面的锁只实现最简单的独占规则，省略测试入口。完整代码见 `examples/MiniLock.java`。

```java
public class MiniLock {
  private final Sync sync = new Sync();

  private static class Sync
      extends AbstractQueuedSynchronizer {
    protected boolean tryAcquire(int n) {
      if (!compareAndSetState(0, 1)) {
        return false;
      }
      setExclusiveOwnerThread(
          Thread.currentThread());
      return true;
    }

    protected boolean tryRelease(int n) {
      Thread me = Thread.currentThread();
      if (getExclusiveOwnerThread() != me) {
        throw new IllegalMonitorStateException();
      }
      setExclusiveOwnerThread(null);
      setState(0);
      return true;
    }
  }

  public void lock() {
    sync.acquire(1);
  }

  public void unlock() {
    sync.release(1);
  }
}
```

`MiniLock` 保护售票时可以互斥，但同一线程第二次 `lock()` 会进入等待。改成可重入要检查当前持有者，重入时增加次数，释放时减到 0 才清空持有者并返回 `true`。完整实现见 `examples/MyFairLock.java`。

## 5.4 AQS 的排队与唤醒

**唤醒只让等待者有机会再试一次。** 以 JDK 8 的独占模式为例，这一轮 T1 只加锁一次，T2、T3 依次来等。先把等待者排成一列，这就是 AQS 的**同步队列**。

第一次需要排队时，AQS 先创建一个空的头节点 `head`，再把等待线程所在的节点接到后面。`head` 用来标出队列起点，持锁者另有记录。下表的队列从左往右读，最左边是 `head`。

| 发生了什么 | 持锁者与次数 | 同步队列 |
| --- | --- | --- |
| T1 拿到锁 | T1，1 次 | 尚未创建 |
| T2、T3 依次排队 | T1，1 次 | head → T2 → T3 |
| T1 释放，唤醒 T2 | 无，0 次 | head → T2 → T3 |
| T2 重试成功 | T2，1 次 | head → T3 |
| T2 释放，T3 取得锁 | T3，1 次 | head |

**排好队，T2 还要一直占着 CPU 试吗？** 不用。T2 排在 `head` 后面，会先重试。T1 仍然持锁时，T2 可以调用 `LockSupport.park()` 暂停。T3 前面还有 T2，也在队列里等待。

**T1 释放锁时做了什么？** T1 清空持有者，把 `state` 改成 0，再通过 `unpark(T2)` 让 T2 有机会继续执行。到这里，锁已经空了，T2 却还没拿到锁。

**T2 什么时候才真正持锁？** T2 需要自己用 CAS 把 0 改成 1。成功后，T2 的节点才成为新的 `head`，节点里的线程引用随之清空，持有者另外记录为 T2。此时 `head` 后面的第一个等待者变成了 T3。

**如果 T2 还没来得及睡，唤醒会不会丢？** 对已启动的 T2，`unpark(T2)` 可以先留下一份许可。T2 之后执行 `park()` 时会用掉这份许可，直接返回。许可最多留一份，连续给两次也不能抵消两次等待。

这和 `wait()` 不同。`notify()` 只会通知当时已经在等待集合里的线程。`wait()` 要求先持有相应对象的锁，等待时还会释放它。`park()` 既不要求先持锁，也不会替你释放锁。中断等原因也可能让它返回，返回后仍要检查能不能拿锁。

**为什么用双向队列？** 每个节点的 `prev` 指向前面的人，`next` 指向后面的人。等待者往前看，判断自己是不是排在第一位，也能跳过已取消的节点。释放锁时往后看，寻找要唤醒的等待者。

### 深入一层（可跳过）：JDK 8 怎样避免错过唤醒

以 T2 排在 `head` 后面为例。图里的 `SIGNAL` 写在前一个节点上，意思是“我后面有人可能要睡，释放锁时记得通知他”。

1. T2 取锁失败，把前一个节点的状态设为 `SIGNAL`。它不会立刻睡下，而是回到循环再试。
2. 如果 T1 已经释放了锁，T2 可能直接拿到。如果锁仍被占用，T2 确认前一个节点有标记后，才调用 `park()`。
3. 如果通知恰好落在最后一次检查和 `park()` 之间，预留的许可仍能让 T2 继续。

入队时也有一个短暂的空隙。JDK 8 先设新节点的 `prev`，再用 CAS 更新队尾，最后才补前一个节点的 `next`。如果此时从头往后找不到合适的等待者，还可以从队尾沿 `prev` 往前找。

JDK 8 中，普通 `lock()` 的等待者若因中断从 `park()` 返回，AQS 会记下这次中断并继续尝试获取锁。等到成功拿锁后，再恢复中断标志。

## 5.5 公平锁与非公平锁

假设 T1 刚释放锁，T2 收到唤醒信号，还没来得及执行 CAS。这时新来的 T4 调用 `lock()`。**T4 能不能抢在 T2 前面拿到锁？**

默认的**非公平锁**允许 T4 直接尝试把 `state` 从 0 改成 1。如果 T4 先成功，T2 醒来时锁已经被占用，只好再等。也有可能是 T2 先成功。非公平只表示允许插队。

下面把前面两节连起来。T1 先重入一次，T2、T3 排队。图中 `head` 和 `tail` 标记队头和队尾，`SIGNAL` 表示后面有等待者需要被唤醒。看到 T1 第二次解锁时，注意 T4 的动作。

[演示 · 非公平锁：T2 刚被唤醒，新来的 T4 插队成功](https://erha1499.github.io/learn-juc/#demo-aqs)

> - **非公平锁** T1 释放锁唤醒 T2 → 新来的 T4 直接 CAS 插队 → T2 没拿到锁，再次 park

**公平锁**用 `new ReentrantLock(true)` 创建。沿用同一个场景，只看 T1 即将完全释放锁的时刻。T4 发现锁空闲，还会调用 `hasQueuedPredecessors()` 检查是否有人更早排队。这里 T2、T3 都在前面，所以 T4 去队尾等，T2 得以先拿锁。

[演示 · 公平锁：T4 看到有人排队，转到队尾](https://erha1499.github.io/learn-juc/#demo-aqs-fair)

> - **公平锁** T1 释放锁唤醒 T2 → T4 查队列发现有人 → 转到队尾，T2 顺利拿锁

**如果排队时 T1 还没解锁，自己又调了一次公平锁的 `lock()` 呢？** T1 是持有者，可以直接重入。要是连它也必须等在 T2 后面，T2 在等 T1 放锁，T1 却没法继续执行到解锁那一步，双方就卡住了。公平检查针对的是来争空闲锁的线程。

**允许插队为什么可能提高吞吐量？** 吞吐量看的是同样长的时间能做完多少次操作。刚释放锁的线程可能仍在 CPU 上执行。如果它马上又需要这把锁，直接拿到就能继续做事，省去等另一个线程恢复运行的时间。

让 4 个线程各加锁、解锁 10 万次。锁内只记录持有者是否换人，第一次也计一次。总工作量相同，耗时越短，说明完成这些操作越快。下面是 JDK 17 三轮实验中第一轮的数据。

| 锁 | 耗时 | 换手计数（含首次） |
| --- | --- | --- |
| 非公平 | 7 ms | 8642 |
| 公平 | 964 ms | 398842 |

40 万次加锁中，非公平锁只记录到 8642 次换手，说明同一线程经常连续拿锁。这有助于解释它为什么在这次短任务实验中更快。实验没有统计唤醒次数，也没有测每个人等了多久，不能据此推断固定的性能倍数。

代码：`examples/FairVsUnfair.java`

**公平锁保证谁先执行吗？** 它在常规获取路径上优先考虑排队者，不能决定操作系统的调度顺序。尤其要注意，无参 `tryLock()` 在公平锁空闲时也可以插队。默认非公平策略可能让部分线程等待更久。

## 5.6 Condition 怎样分开通知生产者和消费者

**同一把锁上有两类等待者，怎样只通知其中一类？** 回到 3.3 节的商品队列。现在队列有容量上限。队列满了，生产者要等空位。队列空了，消费者要等商品。如果共用一个对象的等待集合，`notify()` 可能叫醒暂时无法继续的人。

`ReentrantLock` 可以创建多个 `Condition`，每个条件都有自己的等待队列。`notFull` 表示“还有空位”，`notEmpty` 表示“有商品可取”。**等待哪个条件，就在它上面调用 `await()`。让哪个条件成立，就在它上面调用 `signal()`。**

```java
Condition notFull = lock.newCondition();
Condition notEmpty = lock.newCondition();

// 生产者已拿到 lock，count 是已有商品数
while (count == items.length) {
    notFull.await();
}
putItem();
count++;
notEmpty.signal();
```

生产者等空位，放入商品后通知消费者。反过来，消费者等商品，取走一件后通知生产者。两边都要持锁操作，用 `while` 重新检查条件，并在 `finally` 中解锁。完整代码见 11.3 节。

**生产者 P 调了 `signal()`，消费者 C1 就能拿走商品了吗？** 还不能。它先要从“等商品”转为“等锁”。

1. **等商品。** C1、C2 发现队列为空，先后调用 `notEmpty.await()`。各自进入条件队列，完全释放锁并等待。
2. **等锁。** P 放入一件商品，调用 `notEmpty.signal()`。C1 的节点从条件队列转入同步队列，C2 继续等商品。P 这时仍然持锁。
3. **重新检查。** P 解锁后，C1 还要重新拿到锁，恢复调用 `await()` 前的持有次数。等 `await()` 返回，C1 再检查队列，确认有商品才取。

[演示 · 生产者 signal 后，等待的消费者去了哪里？](https://erha1499.github.io/learn-juc/#demo-cond)

> - **等待数据** C1、C2 先后 await → 进入条件队列 → 等生产者放入数据
> - **收到通知** 生产者 signal → C1 转入同步队列 → 重新拿到锁后检查数据

**已经只叫醒 C1，为什么还要用 `while`？** 假设锁是非公平的。P 放锁后，刚到的消费者 C3 可能抢在 C1 前面拿到锁，取走唯一的商品。等 C1 终于拿到锁，队列又空了。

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

- [ ] ReentrantLock 的 unlock 为什么必须放在 finally 里？lock() 为什么写在 try 外面？ <!-- q1 -->
- [ ] 等 ReentrantLock 的线程是什么状态？和等 synchronized 的线程有什么不同？ <!-- q2 -->
- [ ] 借 AQS 写独占锁，判断能否获得和释放锁、排队和唤醒各由谁负责？ <!-- q3 -->
- [ ] T1 释放锁、T2 刚被唤醒时谁持锁？T2 成功拿锁后，head 和 T3 在哪里？ <!-- q4 -->
- [ ] 公平锁在获取时多检查什么？非公平锁为什么可能更快？ <!-- q5 -->
- [ ] 公平锁刚释放，T2 已在排队，刚来的 T4 调无参 tryLock 能成功吗？ <!-- q9 -->
- [ ] 生产者只 signal 了 C1，C1 返回后为什么还得检查队列？ <!-- q6 -->
- [ ] park/unpark 和 wait/notify 有什么区别？ <!-- q7 -->
- [ ] 选读 · 给 MiniLock 增加可重入和公平策略，获取与释放时分别要改什么？ <!-- q8 -->
