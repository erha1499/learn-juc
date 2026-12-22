# 单元三 synchronized

`synchronized` 锁的是对象，锁状态就记在对象头里；JVM 围绕它做的所有优化，目标都是尽量不让线程进入内核态挂起。

单元二用 `synchronized` 修好了卖票程序的超卖问题。本单元拆开这个关键字，看字节码、Monitor、对象头和锁升级是如何配合工作的。

## 3.1 字节码层面

写下 `synchronized` 后，编译器在字节码里生成了什么？**同步代码块编译成 `monitorenter` 和 `monitorexit` 两条指令，同步方法则在方法元信息上打 `ACC_SYNCHRONIZED` 标志。**

- **同步代码块**：编译出 `monitorenter` 和 `monitorexit` 指令，分别对应加锁和解锁。
- **同步方法**：没有这两条指令，而是在方法上标记 `ACC_SYNCHRONIZED`，JVM 调用方法时识别到它就自动加锁。
- 两种写法最终都指向锁对象关联的 Monitor（见 3.2 节）。

同步代码块通常编译出**两个** `monitorexit`：一个在正常返回出口，一个在异常出口。编译器会为同步块生成异常表——块内抛出任何异常，都会先跳到异常处理路径执行 `monitorexit` 释放锁，再把异常重新抛出。这就是 `synchronized` 抛异常也会自动释放锁的原因，相当于编译器自动补上了 `finally`。

[演示 · 正常退出同步块：走第 1 个 monitorexit](https://erha1499.github.io/learn-juc/#demo-bytecode)

> - **正常路径** monitorenter 加锁 → 执行正常出口 monitorexit → goto 跳过异常块返回

当同步块内抛出异常时，流程会查异常表转去走第 2 个 `monitorexit`：

[演示 · 同步块里抛异常：走第 2 个 monitorexit](https://erha1499.github.io/learn-juc/#demo-bytecode-ex)

> - **异常路径** 同步块抛异常 → 查异常表跳到异常处理路径 → 先 monitorexit 解锁再 athrow

## 3.2 Monitor

Monitor（管程，也称监视器）是操作系统中的同步机制，由一把互斥锁加上等待队列组成。Java 把它和对象绑定在一起：`synchronized (obj)` 就是进入 `obj` 的 Monitor，`obj.wait()` 和 `obj.notify()` 则是在它的等待区里等待和唤醒。

HotSpot 用 C++ 对象 `ObjectMonitor` 实现 Monitor，理解它要把握三个事实：

- **它不在 Java 对象内部**，而是 JVM 另外分配的一块内存，Java 对象通过对象头里的 Mark Word 指向它（Mark Word 是对象头开头记录锁状态的 8 字节，3.4 节细讲）。
- **不是每个对象一创建就有 Monitor**。只有出现锁竞争，或在锁内调用 `wait()` 时，JVM 才会分配它，这个过程叫“锁膨胀”；没有竞争的 `synchronized` 根本用不到它（见 3.5 节）。
- **内部用 Owner、EntryList 和 WaitSet 三个区域管理线程**，线程待在哪个区域，就决定了它在 Java 里的状态。

**三个区域与线程流转**

用一间诊室来类比这三个区域：

| 区域 | 诊室类比 | 线程状态 |
| --- | --- | --- |
| Owner | 正在诊室看病的人，同一时刻最多一个 | 持有锁，通常是 RUNNABLE |
| EntryList | 门口排队、等着进诊室的人 | BLOCKED |
| WaitSet | 看到一半发现化验结果没出来，主动出门去休息室等叫号的人 | WAITING 或 TIMED\_WAITING |

在锁内调用 `wait()` 会释放锁进入 WaitSet，而调用 `sleep()` 只是暂停执行、不会释放锁（3.3 节会展开对比）。假设三个线程共用同一把锁：`waiter` 先拿到锁后调用 `wait()` 进休息室等待，`owner` 拿到锁后调用 `notify()` 叫号但还没走出诊室，`blocked` 同时在门口排队。

`waiter` 收到 `notify()` 后，能立刻继续执行吗？**不能。只要 `owner` 还没释放锁，`waiter` 只能先回到门口排队，和 `blocked` 一起重新抢锁：**

[演示 · 收到 notify 后，waiter 能立刻继续执行吗？](https://erha1499.github.io/learn-juc/#demo-monitordemo)

![Monitor 的三个区域 · 线程在其间的流转与状态](img/monitor.png)

> - **waiter** 调用 wait 释放锁 → 收到通知，重新排队 → 取得锁后才能返回
> - **owner** 拿到锁 → 调用 notify 后仍持锁 → 退出同步块时释放锁
> - **blocked** 尝试进入同步块 → 等 owner 释放锁 → 和 waiter 竞争

线程在 Monitor 中的流转可以概括为六步：

1. **抢锁**：用 **CAS** 原子指令把 Owner 设为自己（CAS 会先检查 Owner 是否为空，为空才写入，中间不可打断，单元四细讲）。
2. **重入**：如果 Owner 已经是自己，就把重入计数加 1。这就是 `synchronized` **可重入**的原理——同一线程的同步方法 A 调用同步方法 B 不会把自己锁死。
3. **排队挂起**：抢锁失败先原地自旋几轮（循环重试，不睡下），仍抢不到就进入 EntryList 挂起（BLOCKED）。
4. **主动等待**：持锁线程调用 `wait()`，释放锁并进入 WaitSet（WAITING）。
5. **收到通知**：其他线程调用 `notify()`，将 WaitSet 里的一个线程移回 EntryList，等它**重新抢锁**。
6. **释放锁**：重入计数减到 0 后清空 Owner，并唤醒排队的线程。被唤醒的线程要和刚到的新线程一起竞争，因此 **`synchronized` 是非公平锁**。

**实测：三个线程的状态与 jstack 快照**

按上面 `waiter`、`owner`、`blocked` 同样的场景在 JDK 17 上实测（让 `owner` 在调用 `notify()` 前后各 `sleep` 3 秒以便观察状态），在 `notify()` 前后各打印一次三个线程的状态：

```text
notify 前  owner=TIMED_WAITING  blocked=BLOCKED  waiter=WAITING
notify 后  owner=TIMED_WAITING  blocked=BLOCKED  waiter=BLOCKED
waiter 被唤醒并重新拿到了锁
```

- **notify 前**：`owner` 拿着锁在 `sleep`，状态是 TIMED\_WAITING，但它依然占着 Owner（`sleep` 不释放锁）；`blocked` 在 EntryList；`waiter` 在 WaitSet。
- **notify 后**：`owner` 还没退出同步块，`waiter` 从 WaitSet 挪到了 EntryList，状态从 WAITING 变成 **BLOCKED**，必须等 `owner` 释放锁后重新竞争。

程序运行时，可以用 JDK 自带的线程栈排查工具 `jstack <进程号>` 查看每个线程停在哪一行、持有或等待哪把锁（下面为 `notify` 前的输出节选）：

```text
"waiter" ... in Object.wait()
   java.lang.Thread.State: WAITING (on object monitor)
    - waiting on <0x0000000697c1c210> (a java.lang.Object)

"owner" ... waiting on condition
   java.lang.Thread.State: TIMED_WAITING (sleeping)
    - locked <0x0000000697c1c210> (a java.lang.Object)

"blocked" ... waiting for monitor entry
   java.lang.Thread.State: BLOCKED (on object monitor)
    - waiting to lock <0x0000000697c1c210> (a java.lang.Object)
```

| jstack 里的字样 | 含义 | 所在区域 |
| --- | --- | --- |
| `- locked <地址>` | 持有这把锁 | Owner |
| `- waiting to lock <地址>` | 抢锁失败，正在排队 | EntryList |
| `- waiting on <地址>` | 调用了 wait，在等通知 | WaitSet |
| `- waiting to re-lock in wait() <地址>` | 已被 notify，正在重新抢锁（notify 后的 waiter） | EntryList |

三个线程后面的对象地址都是 `0x0000000697c1c210`，说明它们围着同一个对象的 Monitor。线上排查锁问题时，按地址归类即可看出谁持锁、谁在排队。另注意两处细节：在完整的 `jstack` 输出中，`waiter` 自己的调用栈里有时还会带一行进入同步块时记录的 `- locked`，调用 `wait()` 后锁实际上已经释放了；`owner` 标题行里虽然印着 `waiting on condition`，但 HotSpot 对 `sleep` 也会这样显示，判断真实状态要看下一行的 `TIMED_WAITING (sleeping)` 和 `- locked`。

代码：`examples/MonitorStateDemo.java`

**重量级锁为什么“重”**：排队线程挂起和被唤醒都要进入内核态（见 1.3 节），一次切换是微秒级，而临界区代码往往只需几纳秒。此外，等待 `synchronized` 锁的过程不能被中断，也不能设置超时时间。因此 JVM 尽量让大多数加锁根本走不到 Monitor，这就是 3.5 节的锁升级。

### 深入一层（可跳过）：ObjectMonitor 的实现细节

**源码里的字段**：Owner 对应 `_owner`，重入计数对应 `_recursions`，WaitSet 对应 `_WaitSet`。EntryList 实际由 `_cxq` 和 `_EntryList` 两个队列组成。

**为什么等锁队列分 `_cxq` 和 `_EntryList` 两个？** 多个新线程并发入队时，用 CAS 压入单向链表 `_cxq`（后进先出）代价最低；释放锁时只有 Owner 一个线程操作，它把 `_cxq` 里的节点移到 `_EntryList`，再从中选一个唤醒。这样“多线程入队”只靠 CAS，“出队”无需额外同步。平时学习把两者统称为等锁队列即可。

**Monitor 什么时候回收？** 不再使用的 Monitor 会由 JVM 在后台异步回收，对象恢复无锁状态。常说的“锁不降级”，准确含义是正在被使用的重量级锁不会直接退回轻量级锁。

## 3.3 wait 与 notify

**`wait()` 让持锁线程在条件不满足时释放锁并等待，`notify()` / `notifyAll()` 在条件改变后唤醒等待线程。**

**`sleep` 与 `wait` 的区别**

| 对比项 | `Thread.sleep()` | `Object.wait()` |
| --- | --- | --- |
| 所属类 | `Thread` 的静态方法 | `Object` 的实例方法 |
| 是否释放锁 | **不释放** | **释放** Monitor 锁 |
| 使用前提 | 任意位置 | 必须在 `synchronized` 内，否则抛 `IllegalMonitorStateException` |
| 唤醒方式 | 时间到自动醒 | `notify` / `notifyAll`、超时、中断 |
| 用途 | 暂停执行 | 线程间协作（等待某个条件成立） |

- **`sleep` 会释放 CPU 吗？** 会。线程进入 TIMED\_WAITING 不再占用 CPU，但手里的锁不会放开。
- **为什么 `wait` 定义在 `Object` 而不是 `Thread`？** 锁挂在对象上，每个对象都可关联一个 Monitor（见 3.2 节）。`wait()` 要释放的是“这个对象的锁”并进入“这个对象的 WaitSet”；`sleep()` 与锁无关，只作用于当前线程，所以放在 `Thread` 上。
- **为什么 `wait` 必须在 `synchronized` 里？** 机制上只有 Monitor 的 Owner 才能操作 WaitSet；设计上是为了防止“丢失唤醒”——如果线程 A 刚判断完条件不满足、还没来得及 `wait()`，线程 B 就改好条件并 `notify()`，A 再去 `wait()` 就会永远等不到。“判断条件 + 进入等待”必须由同一把锁保成原子操作。

**`notify` 与 `notifyAll`，以及为什么必须用 `while`**

- `notify()` 从该对象的 WaitSet 中唤醒**任意一个**线程（规范不保证顺序）；`notifyAll()` 唤醒全部，再由它们竞争锁。
- 线程醒来后只是回到 EntryList 重新排队，真正拿到锁时条件可能已被其他线程改掉，也可能发生底层虚假唤醒，因此 **`wait()` 必须放在 `while` 循环里重新检查条件**：

```java
synchronized (lock) {
    while (!condition) {   // 不能用 if
        lock.wait();
    }
    // 条件成立，继续执行
}
```

当多个线程等待不同条件时，如果只调用 `notify()` 会怎样？**可能叫醒“错的人”，导致全员卡死。**

比如三个线程 A、B、C 轮流打印各自字母：A 打印完把轮次改成轮到 B，然后调用 `notify()`；如果 JVM 随机挑中了 C，C 醒来发现没轮到自己又回去 `wait()`，B 就会一直等不到通知：

[演示 · 只用 notify()：叫醒错的线程导致卡死](https://erha1499.github.io/learn-juc/#demo-notifydemo)

> - **只用 notify** A 挑中 C 唤醒 → C 没轮到又睡回去 → 三个线程全员卡死

换成 `notifyAll()` 把 B 和 C 一起叫起来，即使 C 没轮到睡回去，B 也能拿到锁继续打印：

[演示 · 改用 notifyAll()：全部叫醒，轮到 B 继续](https://erha1499.github.io/learn-juc/#demo-notifydemo-all)

> - **改用 notifyAll** B 和 C 全进 EntryList → C 没轮到睡回 → B 抢到锁继续打印

## 3.4 对象头里的 Mark Word

3.2 节提到，没有竞争时根本不会分配 Monitor。那对象的锁状态记在哪里？**记在对象头开头 8 字节的 Mark Word 里。**

Mark Word 一共 64 位，要同时承载多项信息，因此按**末尾两位（锁标志位）**决定如何解读其余位：

| 锁状态 | Mark Word 里存什么 | 末两位 |
| --- | --- | --- |
| 无锁 | hashCode（首次调用后写入）、GC 年龄 | 01 |
| 偏向锁 | 持有锁的线程指针（线程 ID）、GC 年龄 | 01 |
| 轻量级锁 | 指向持锁线程栈上 Lock Record（临时锁记录，3.5 节展开）的指针 | 00 |
| 重量级锁 | 指向 `ObjectMonitor` 的指针 | 10 |

无锁和偏向锁的末两位都是 `01`，靠倒数第三位（偏向位）区分：`0` 是无锁，`1` 是偏向锁。下面的实测输出重点看每行十六进制最末一位对应的二进制末三位（末位 `1` 对应 `001`，`0` 对应 `000`，`2` 对应 `010`）。

**实测：hashCode 与加锁时 Mark Word 的变化**

借助 JDK 内部能直接读写内存的 `sun.misc.Unsafe`，读出同一个对象开头的 8 字节，在 7 个关键时刻各看一次（JDK 17 默认关闭偏向锁，所以不会出现偏向状态）：

```text
1. 刚 new 出来      0x0000000000000001  末三位 001 → 无锁
2. 调用 hashCode 后  0x0000005c647e0501  末三位 001 → 无锁
   hashCode() = 0x5c647e05，Mark Word 第 8~38 位 = 0x5c647e05
3. 单线程加锁中      0x000000016bddaad0  末三位 000 → 轻量级锁
4. 释放锁后          0x0000005c647e0501  末三位 001 → 无锁
5. 另一线程在抢锁    0x000000012693e942  末三位 010 → 重量级锁（抢锁线程状态：BLOCKED）
6. 新对象加锁        0x000000016bddaad0  末三位 000 → 轻量级锁
7. 同一线程 wait 后  0x0000000109404962  末三位 010 → 重量级锁
```

- **第 1、2 行**：新对象初始的 hash 位全是 0；首次调用 `hashCode()` 后，中间那段 `5c647e05` 正好等于返回值，说明 hashCode 确实懒写入 Mark Word。
- **第 3、4 行**：单线程加锁时末两位变为 `00`（轻量级锁），前面变成指向当前线程栈上 Lock Record 的地址。原来的 Mark Word 会先备份到 Lock Record，释放锁时再原样写回，所以第 4 行与第 2 行完全一致。
- **第 5 行**：另一线程来抢锁，末两位变为 `10`，锁膨胀为重量级，指向 `ObjectMonitor`，抢锁线程进入 BLOCKED。
- **第 6、7 行**：第 5 行的旧对象已膨胀成重量级锁，这里换一个干净的新对象单独验证 `wait()`。哪怕完全没有竞争，只要在锁内调用 `wait()`，锁也会直接膨胀为重量级——因为只有 `ObjectMonitor` 才有 WaitSet 存放等待线程。

[演示 · 从 Mark Word 的低位辨认四种锁状态](https://erha1499.github.io/learn-juc/#demo-markword)

> - **锁标志位** 无锁 001 → 偏向锁 101 → 轻量级锁 00 → 重量级锁 10

代码：`examples/MarkWordDemo.java`

### 深入一层（可跳过）：64 位具体怎么分

| 锁状态 | 其余位存什么（从高位到低位） | 偏向位 | 锁标志位 |
| --- | --- | --- | --- |
| 无锁 | 未使用 25 位 + hashCode 31 位 + 未使用 1 位 + GC 年龄 4 位 | 0 | 01 |
| 偏向锁 | 持有锁的线程指针 54 位（常说的“线程 ID”）+ epoch 2 位 + 未使用 1 位 + GC 年龄 4 位 | 1 | 01 |
| 轻量级锁 | 指向持锁线程栈上 Lock Record 的指针 | — | 00 |
| 重量级锁 | 指向 `ObjectMonitor` 的指针 | — | 10 |
| GC 标记 | 给 GC 使用 | — | 11 |

3.4 节实测第 2 行的“第 8\~38 位”，对应的正是无锁状态下存放 hashCode 的那 31 位。

## 3.5 锁升级全过程

**JDK 1.6 起，`synchronized` 按竞争程度沿“无锁 → 偏向锁 → 轻量级锁 → 重量级锁”逐级升级，正在使用中的重量级锁一般不降级。**

其中偏向锁因撤销成本高、在现代多线程应用中收益很小，JDK 15 起已默认关闭并废弃；不过看清这四级逐层升级的逻辑，就能明白 JVM 锁优化的思路。

[演示 · 启用偏向锁时，竞争怎样改变对象头？](https://erha1499.github.io/learn-juc/#demo-upgrade)

![synchronized 锁升级 · 4 种状态，3 个触发条件](img/lock-upgrade.png)

> - **T1 再次加锁** 对象已偏向 T1 → T1 再次进入 → 比较线程标识
> - **T2 接手** T1 已退出 → 撤销偏向 → T2 用 CAS 加轻量级锁
> - **T3 竞争** T2 还持有锁 → 锁膨胀 → T3 等待 T2 释放

**① 偏向锁：针对“始终只有一个线程反复加锁”**

- 首次加锁时用一次 CAS 把线程指针写入 Mark Word。
- 此后同一线程再次进入，只需比对线程指针，**连 CAS 都省了**；退出同步块也不主动撤销偏向。
- 一旦其他线程来加锁，必须先**撤销偏向**再升级为轻量级锁。撤销需要等所有 Java 线程停在安全点（STW，Stop The World，与 GC 暂停类似），代价很高——这正是 JDK 15 废弃它的主要原因。
- 调用过 `hashCode()` 的对象无法进入偏向锁，因为 hashCode 与线程指针共用 Mark Word 的同一片空间，这类对象加锁直接走轻量级锁。

**② 轻量级锁：针对“多个线程交替加锁，几乎不同时抢”**

1. 线程在自己的栈帧里建一个 **Lock Record**，复制并保管对象当前的 Mark Word。
2. 用 CAS 把对象的 Mark Word 替换成指向该 Lock Record 的指针，成功即拿到锁。
3. CAS 失败时：若 Mark Word 指向的本就是自己的栈，说明是重入，再压入一条空 Lock Record 计数；否则说明出现竞争，**膨胀为重量级锁**。
4. 解锁时用 CAS 把备份的 Mark Word 写回对象头。

关于自旋：很多资料说“轻量级锁 CAS 失败后自旋，自旋失败才升级”。在 HotSpot 实际实现中，竞争失败会直接膨胀出 `ObjectMonitor`，再在重量级锁入口自适应自旋几轮（见 3.6 节），仍拿不到才挂起。

**③ 重量级锁：针对“真正的激烈竞争”**

- Mark Word 指向 `ObjectMonitor`，拿不到锁的线程进入 EntryList 挂起（见 3.2 节）。
- 挂起虽然贵，但激烈竞争下比让线程一直空转 CPU 更划算。

三级的开销逐级递增：偏向锁省去了 CAS，轻量级锁用 CAS 避免了内核挂起，只有竞争激烈时才退到重量级锁让线程睡下。

下面把 3.2 到 3.5 节的内容串在一起，跟踪一把锁从对象创建、轻量级锁、竞争膨胀、wait/notify 协作到 Monitor 回收的完整过程：

[演示 · synchronized 锁的完整生命周期](https://erha1499.github.io/learn-juc/#demo-lifecycle)

> - **加锁与膨胀** 无锁写入 hashCode → A 拿轻量级锁 → B 竞争膨胀为重量级锁
> - **协作与回收** A 调用 wait 让锁 → B 通知并退出 → A 完成后由 JVM 回收 monitor

## 3.6 JVM 对 synchronized 的其他优化

**除锁升级外，HotSpot 还通过自适应自旋、锁消除和锁粗化进一步压低加锁开销。**

- **自适应自旋**：自旋次数不固定，由上次在同一把锁上的自旋结果动态调整——上次自旋抢到了就多转几圈，否则少转甚至直接挂起。
- **锁消除**：JIT 通过逃逸分析发现某个锁对象只会在单个线程内部使用，就直接去掉加锁操作。例如方法内局部创建、用完即丢的 `StringBuffer`，其 `append()` 虽然带 `synchronized`，运行时也不会真的加锁。
- **锁粗化**：循环内反复对同一对象加锁解锁时，JIT 会合并成循环外的一次大范围加锁，减少来回切换。

## 面试这样说

**问：讲一下 synchronized 的底层原理。**

> synchronized 是对象锁，底层靠 JVM 的 Monitor 实现。同步代码块编译后是 monitorenter 和 monitorexit 指令，同步方法是方法上的 ACC\_SYNCHRONIZED 标志。Monitor 里有三个关键结构：Owner 记录持有锁的线程，EntryList 放抢锁失败、处于 BLOCKED 的线程，WaitSet 放调用了 wait 的线程。线程抢锁就是把 Owner 设成自己，如果 Owner 已经是自己就把重入计数加一，所以它是可重入的；释放时唤醒 EntryList 里的线程重新竞争，新来的线程也能抢，所以它是非公平的。

**问：抢不到 synchronized 锁的线程会怎样？**

> 看锁当时在哪一级。轻量级锁状态下 CAS 失败，说明出现了竞争，锁膨胀成重量级锁。到了重量级锁，线程先自适应自旋几轮，期间锁被释放就直接拿到；还拿不到，就进入 Monitor 的 EntryList 排队并挂起，状态是 BLOCKED。持有者释放锁时唤醒排队的线程，被唤醒的线程要和新来的线程一起重新抢，所以 synchronized 是非公平的。另外，等 synchronized 锁的过程不能被中断，也不能设超时。

**问：了解锁升级吗？**

> JDK 1.6 之后 synchronized 有四种状态：无锁、偏向锁、轻量级锁、重量级锁，记录在对象头的 Mark Word 里，随竞争程度升级。偏向锁针对只有一个线程反复加锁，第一次用 CAS 写入线程 ID，之后只比较 ID；轻量级锁针对多个线程交替加锁，用 CAS 把 Mark Word 换成指向栈中 Lock Record 的指针；一旦 CAS 失败、出现真正的竞争，就膨胀成重量级锁，线程自旋后挂起，要进入内核态。补充一点，偏向锁因为撤销要 STW、收益小，JDK 15 起默认关闭了。

## 自测

- [ ] wait 为什么必须在 synchronized 里，且要放在 while 里？
- [ ] Monitor 的三个区域各对应哪种线程状态？被 notify 的线程立刻就能执行吗？在 jstack 里会看到什么？
- [ ] synchronized 抛异常为什么能自动释放锁？
- [ ] 无锁、偏向、轻量、重量四种状态下 Mark Word 分别存什么？
- [ ] 偏向锁为什么被废弃？
- [ ] 调用过 hashCode 的对象，加锁会怎样？
- [ ] 为什么 synchronized 是非公平的？
- [ ] 用代码怎么证明 hashCode 存在 Mark Word 里？
- [ ] 只有一个线程、在锁里调用一次 wait()，锁会变成什么状态？为什么？
