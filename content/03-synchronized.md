# 单元三 synchronized

**先找锁对象，再判断谁能同时进去。** `synchronized` 保证同一时刻只有一个线程持有同一把锁。释放锁之前做的修改，对随后拿到这把锁的线程可见。

两个售票窗口调用同一实例的同步方法，争的是同一个 `this`。换成两个实例，即使方法代码一模一样，也可能同时进入。静态同步方法锁的是类的 `Class` 对象。

## 3.1 同步块和同步方法怎样加锁

写下 `synchronized` 后，编译器在字节码里生成了什么？**先分清加锁的位置。**

- **同步代码块**：编译出 `monitorenter` 和 `monitorexit` 指令，分别对应加锁和解锁。
- **同步方法**：没有这两条指令，而是在方法上标记 `ACC_SYNCHRONIZED`，JVM 调用方法时识别到它就自动加锁。
- 两种写法最终都指向锁对象关联的 Monitor（见 3.2 节）。

像下面这个只有一个正常出口的同步块，编译后通常能看到**两个** `monitorexit`：一个在正常返回出口，一个在异常出口。编译器会为同步块生成异常表——块内抛出任何异常，都会先跳到异常处理路径执行 `monitorexit` 释放锁，再把异常重新抛出。这就是 `synchronized` 抛异常也会自动释放锁的原因，相当于编译器自动补上了 `finally`。

[演示 · 正常退出同步块：走第 1 个 monitorexit](https://erha1499.github.io/learn-juc/#demo-bytecode)

> - **正常路径** monitorenter 加锁 → 执行正常出口 monitorexit → goto 跳过异常块返回

当同步块内抛出异常时，流程会查异常表转去走第 2 个 `monitorexit`：

[演示 · 同步块里抛异常：走第 2 个 monitorexit](https://erha1499.github.io/learn-juc/#demo-bytecode-ex)

> - **异常路径** 同步块抛异常 → 查异常表跳到异常处理路径 → 先 monitorexit 解锁再 athrow

## 3.2 Monitor
每个 Java 对象都可以用作监视器（Monitor）。先看持有、竞争和等条件三件事。HotSpot 在需要时会为对象关联一个 `ObjectMonitor`，这个过程叫锁膨胀。用下面的简化模型就能读懂线程栈。

| 位置 | 线程在做什么 | 可能看到的状态 |
| --- | --- | --- |
| Owner | 持有锁，同一时刻最多一个 | 通常 RUNNABLE，持锁睡眠时也可能是 TIMED_WAITING |
| EntryList（这里泛指等锁队列） | 等着进入或重新进入同步块 | BLOCKED |
| WaitSet | 调了 `wait()`，放开这把锁等条件 | WAITING 或 TIMED_WAITING |

三个线程共用同一把锁。`waiter` 先拿锁后调用 `wait()`，释放锁并等待。`owner` 接着拿锁，`blocked` 也想进入同步块。现在 `owner` 调用 `notify()`，然后持锁睡眠。

**`waiter` 收到通知能立刻继续执行吗？** 不能。`owner` 睡着仍持锁，`waiter` 只能和 `blocked` 一起等待。等 `owner` 退出同步块，两人都有机会拿到锁。

[演示 · 收到 notify 后，waiter 能立刻继续执行吗？](https://erha1499.github.io/learn-juc/#demo-monitordemo)

![Monitor 的三个区域 · 线程在其间的流转与状态](img/monitor.png)

> - **waiter** 调用 wait 释放锁 → 收到通知，重新排队 → 取得锁后才能返回
> - **owner** 拿到锁 → 调用 notify 后仍持锁 → 退出同步块时释放锁
> - **blocked** 尝试进入同步块 → 等 owner 释放锁 → 和 waiter 竞争

**同一个线程能再拿一次这把锁吗？** 能，这叫可重入。假设同一个实例的同步方法 A 又调用同步方法 B，进入两次、退出两次。B 返回只退出其中一层，直到 A 也退出，其他线程才有机会拿锁。释放时不会保证按排队顺序交接，所以 `synchronized` 是非公平的。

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

**等锁和等通知能被中断吗？** 等进入 `synchronized` 时，中断请求不能取消这次取锁，也不能设置获取超时。`wait()` 则可以限时等待或响应中断，返回或抛出中断异常之前要重新取得锁。需要在等锁阶段就能取消，可以用 5.1 节的 `lockInterruptibly()`。

### 深入一层（可跳过）：ObjectMonitor 的实现细节

**源码里的字段**：Owner 对应 `_owner`，重入计数对应 `_recursions`，WaitSet 对应 `_WaitSet`。EntryList 实际由 `_cxq` 和 `_EntryList` 两个队列组成。

**为什么等锁队列分 `_cxq` 和 `_EntryList` 两个？** 多个新线程并发入队时，用 CAS 压入单向链表 `_cxq`（后进先出）代价最低；释放锁时只有 Owner 一个线程操作，它把 `_cxq` 里的节点移到 `_EntryList`，再从中选一个唤醒。这样“多线程入队”只靠 CAS，“出队”无需额外同步。平时学习把两者统称为等锁队列即可。

空闲的 Monitor 可以被 JVM 回收。不要把“当前正在使用的重量级锁不会直接退回轻量级锁”理解成对象终身保持同一种锁状态。

## 3.3 wait 与 notify

**`wait()` 让持锁线程在条件不满足时释放锁并等待，`notify()` / `notifyAll()` 在条件改变后唤醒等待线程。**

**`sleep` 与 `wait` 的区别**

| 对比项 | `Thread.sleep()` | `Object.wait()` |
| --- | --- | --- |
| 所属类 | `Thread` 的静态方法 | `Object` 的实例方法 |
| 是否释放锁 | **不释放** | **释放调用对象的锁**，其他锁不受影响 |
| 使用前提 | 无需持有监视器 | 必须持有调用对象的监视器，否则抛 `IllegalMonitorStateException` |
| 唤醒方式 | 时间到或中断 | 通知、超时、中断，也可能虚假唤醒 |
| 用途 | 暂停执行 | 线程间协作（等待某个条件成立） |

- **`sleep` 会释放 CPU 吗？** 会。线程进入 TIMED\_WAITING 不再占用 CPU，但手里的锁不会放开。
- **为什么 `wait` 定义在 `Object` 而不是 `Thread`？** 锁挂在对象上，每个对象都可关联一个 Monitor（见 3.2 节）。`wait()` 要释放的是“这个对象的锁”并进入“这个对象的 WaitSet”；`sleep()` 与锁无关，只作用于当前线程，所以放在 `Thread` 上。
- **为什么 `wait` 前要拿到同一把锁？** A 刚看完条件还没开始等，B 就改好条件并发出通知，这个通知可能错过。双方使用同一把锁，A 就能从检查条件一直保护到进入等待、释放锁，B 这时才能进来修改条件。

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

比如三个线程 A、B、C 轮流打印各自字母：A 打印完把轮次改成轮到 B，然后调用 `notify()`；如果 JVM 这次选中了 C，C 醒来发现没轮到自己又回去 `wait()`，B 就会一直等不到通知：

[演示 · 只用 notify()：叫醒错的线程导致卡死](https://erha1499.github.io/learn-juc/#demo-notifydemo)

> - **只用 notify** A 挑中 C 唤醒 → C 没轮到又睡回去 → 三个线程全员卡死

换成 `notifyAll()` 把 B 和 C 一起叫起来，即使 C 没轮到睡回去，B 也能拿到锁继续打印：

[演示 · 改用 notifyAll()：全部叫醒，轮到 B 继续](https://erha1499.github.io/learn-juc/#demo-notifydemo-all)

> - **改用 notifyAll** B 和 C 全进 EntryList → C 没轮到睡回 → B 抢到锁继续打印

## 3.4 对象头里的 Mark Word

**面试讲锁优化，先解释为什么不必每次都挂起线程。** 在本书使用的 64 位 HotSpot 环境里，对象头开头的 8 字节叫 Mark Word。无竞争时，JVM 通常能借助对象头和线程栈记录锁状态。需要管理等待者时，可以改为指向 `ObjectMonitor`。

下表比较 JDK 8 经典实现中的几种表示。JDK 15 起偏向锁默认关闭，本书 JDK 17 默认实验不经过偏向状态。

| 锁状态 | Mark Word 里存什么 | 末两位 |
| --- | --- | --- |
| 无锁 | hashCode（首次调用后写入）、GC 年龄 | 01 |
| 偏向锁 | 偏向的线程指针、GC 年龄 | 01 |
| 轻量级锁 | 指向持锁线程栈上 Lock Record（临时锁记录，3.5 节展开）的指针 | 00 |
| 重量级锁 | 指向 `ObjectMonitor` 的指针 | 10 |

**没有别的线程竞争，也可能变成重量级锁吗？** 可以。JDK 17 实测中，先对普通对象加锁，末两位从 `01` 变成 `00`，释放后恢复。另一个线程竞争时观察到 `10`。换一个新对象，仅让持锁线程调用一次限时 `wait`，也从 `00` 变成了 `10`，因为要用 Monitor 的等待集合记录等待者。

下面按位辨认不同的表示。无锁和偏向末两位都是 `01`，再看偏向位区分。

[演示 · 从 Mark Word 的低位辨认四种锁状态](https://erha1499.github.io/learn-juc/#demo-markword)

> - **锁标志位** 无锁 001 → 偏向锁 101 → 轻量级锁 00 → 重量级锁 10

代码：`examples/MarkWordDemo.java`

### 深入一层（可跳过）：对象哈希值与偏向锁

示例用 `Unsafe.getLong(obj, 0L)` 读取普通 Object 的对象头。一次运行中，`hashCode()` 返回 `0x5c647e05`，无锁对象头是 `0x0000005c647e0501`，右移 8 位取低 31 位正好一致。

对象的身份哈希值和偏向线程信息要用到重叠的空间。旧实现里，已经记录身份哈希值的对象不能再按通常路径偏向某个线程。这里说的是对象身份哈希，不包括任意重写的 `hashCode()`。

## 3.5 锁升级一定要经过偏向锁吗

**不一定。** JDK 8 常见的讲法把偏向、轻量级、重量级放在一起，分别为频繁由同一线程进入、交替进入、需要管理竞争与等待做优化。它们没有固定的必经顺序。

启用偏向锁时，T1 反复加锁可复用对象头中的偏向信息。换 T2 时可能要撤销偏向。竞争变多时，撤销会增加协调成本，收益也变小。JDK 15 起默认关闭并废弃该优化。

[演示 · 启用偏向锁时，竞争怎样改变对象头？](https://erha1499.github.io/learn-juc/#demo-upgrade)

![synchronized 锁升级 · 4 种状态，3 个触发条件](img/lock-upgrade.png)

> - **T1 再次加锁** 对象已偏向 T1 → T1 再次进入 → 比较线程标识
> - **T2 接手** T1 已退出 → 撤销偏向 → T2 用 CAS 加轻量级锁
> - **T3 竞争** T2 还持有锁 → 锁膨胀 → T3 等待 T2 释放

**换到本书的 JDK 17 默认环境，流程怎样变化？**

1. A 无竞争进入。它在栈上建一条锁记录，保存原来的 Mark Word，用 CAS 尝试把对象头改为指向这条记录。CAS 表示值符合预期才更新，详见单元四。
2. 若 A 自己再次进入，按重入处理。若 B 同时竞争，锁可能膨胀为重量级锁。B 可以先短暂自旋，仍抢不到再挂起，避免一直占着 CPU。
3. A 调用 `wait()` 释放锁，B 得以修改条件、通知再退出。A 重新拿到锁后继续。以后对象不再被使用作监视器时，JVM 可以回收空闲的 Monitor。

[演示 · synchronized 锁的完整生命周期](https://erha1499.github.io/learn-juc/#demo-lifecycle)

> - **加锁与膨胀** 无锁写入 hashCode → A 拿轻量级锁 → B 竞争膨胀为重量级锁
> - **协作与回收** A 调用 wait 让锁 → B 通知并退出 → A 完成后由 JVM 回收 monitor

## 3.6 JVM 对 synchronized 的其他优化

**除锁升级外，HotSpot 还通过自适应自旋、锁消除和锁粗化进一步压低加锁开销。**

- **自适应自旋**：自旋次数不固定，由上次在同一把锁上的自旋结果动态调整——上次自旋抢到了就多转几圈，否则少转甚至直接挂起。
- **锁消除**。若 JIT 能证明局部 `StringBuffer` 不会被其他线程访问，就可能省掉 `append()` 的同步开销。
- **锁粗化**。若相邻操作反复锁同一对象，JIT 可能合并加锁范围，减少重复获取和释放。

## 面试这样说

**问：讲一下 synchronized 的底层原理。**

> 先看锁的是哪个对象。同步块锁指定对象，实例同步方法锁 this，静态同步方法锁类对象。同步块有 monitorenter 和 monitorexit，同步方法有同步标志。JVM 保证同一把锁互斥、可重入，解锁前的修改对后来拿锁的线程可见。如果里面调用另一个同锁方法，最外层退出后才真正释放。

**问：抢不到 synchronized 锁的线程会怎样？**

> 竞争时 JVM 可能先短暂重试，需要等待进入监视器时能看到 BLOCKED。锁释放后还要竞争，没有先到先得的保证。若线程是主动调用 wait 等条件，它先释放锁，收到通知后还要拿回锁才能返回。

**问：了解锁升级吗？**

> 我会先说明 HotSpot 版本。JDK 8 开启偏向时，同一线程重复进入可以省掉部分操作。轻量级锁常用栈上锁记录和 CAS 处理无竞争的情况，竞争或 wait 可能让锁膨胀，交给 ObjectMonitor 管理。JDK 17 默认关闭偏向锁，所以不能背成固定的四步。

**问：wait 为什么要写在 while 里，改成 if 行吗？**

> 通知只表示条件可能变了。比如只有一件商品，两个消费者都醒了，第一个已经取走商品，第二个拿到锁时队列又空了。用 while 重新检查也能防止虚假唤醒。

**问：sleep 和 wait 都会让线程暂停，在同步块里有什么区别？**

> sleep 到点或中断后才能继续，期间仍持有锁。wait 要先拿到调用对象的锁，等待时只释放这把锁，返回前还得重新获得它。如果等的是别人修改共享条件，却拿着保护条件的锁一直睡，别人就没法进来修改。

## 自测

- [ ] wait 为什么必须在 synchronized 里，且要放在 while 里？
- [ ] Monitor 的三个区域各对应哪种线程状态？被 notify 的线程立刻就能执行吗？在 jstack 里会看到什么？
- [ ] synchronized 抛异常为什么能自动释放锁？
- [ ] JDK 17 默认会经过偏向锁吗？轻量级和重量级分别靠什么记录状态？
- [ ] 偏向锁为什么被废弃？
- [ ] 旧版 HotSpot 中，已经记录身份哈希值的对象为什么不能再偏向线程？
- [ ] 为什么 synchronized 是非公平的？
- [ ] 选读对象头实验时，怎么核对身份哈希值存在哪里？
- [ ] 只有一个线程、在锁里调用一次 wait()，锁会变成什么状态？为什么？
- [ ] 同一实例的同步方法 A 调用同步方法 B，B 返回时其他线程能进入 A 吗？
