# 单元三 synchronized：对象头 + monitor + 锁升级

本单元的核心：synchronized 锁的是**对象**。抢不到锁的线程在对象的 monitor 里排队，锁的状态记在对象头的 Mark Word 里。锁升级的全部意义只有一个：**能不进内核就不进内核**。

**学完这个单元，你能：**

- 说清没抢到锁的线程在哪里排队，调用 wait 的线程又在哪里等。
- 正确使用 wait/notify：写在 synchronized 里，用 while 检查条件，多数情况用 notifyAll。
- 说出锁升级的四个状态，以及每一级省掉了什么开销。

单元二用 synchronized 修好了卖票程序（2.1 节）。本单元回答：这一个关键字在 JVM 里到底做了什么。顺序是：先看它编译成了什么（3.1），再看抢不到锁的线程在哪里排队（3.2），然后是在锁里等待和唤醒（3.3），接着看锁的状态怎么记在对象头里（3.4），最后把这些串成锁升级的全过程（3.5）。

## 3.1 字节码层面

- **同步代码块**：编译出 `monitorenter` 和 `monitorexit` 两条指令，分别对应加锁和解锁。
- **同步方法**：没有这两条指令，而是在方法上打一个 `ACC_SYNCHRONIZED` 标记。JVM 调用方法时看到它，就先去加锁。
- 两者最终都是去获取对象关联的 monitor（3.2 节）。

同步代码块通常有**两个** monitorexit，一个在正常出口，一个在异常出口。编译器为同步块生成了一张异常表：块里抛出任何异常，都先跳到一段解锁代码，执行完 monitorexit 再把异常抛出去。这就是 synchronized 抛异常也会自动释放锁的原因，相当于编译器替你写好了 finally。完整的反编译输出可以用 `javap -c -v` 查看 `examples/SyncBytecode.java`。

## 3.2 Monitor：抢不到锁的线程在哪里等

Monitor（管程，也叫监视器）是操作系统里的经典同步机制：一把互斥锁，加上排队和等待用的队列，保证同一时刻只有一个线程在里面执行。Java 把它和对象绑在了一起：`synchronized(obj)` 就是进入 obj 的 monitor，`obj.wait()` 和 `obj.notify()` 就是在这个 monitor 的等待区里等和叫人。

HotSpot 用一个 C++ 对象 `ObjectMonitor` 实现 monitor。有三点最容易误解：

- **它不在 Java 对象里**，是 JVM 另外分配的一块内存。对象通过对象头里的 Mark Word 找到它（Mark Word 是对象头里记录锁状态的 8 个字节，3.4 节细讲）。
- **不是每个对象一出生就有 monitor**。出现锁竞争，或者在锁内调用 `wait()` 时，JVM 才给对象分配一个，这叫“锁膨胀”。没有竞争的 synchronized 根本用不到它（3.5 节的锁升级）。
- **它内部分三个区域**，线程待在哪个区域，决定了它在 Java 里是什么状态。

用一间诊室来类比这三个区域：

| 区域 | 源码字段 | 诊室类比 | 线程状态 |
| --- | --- | --- | --- |
| Owner | `_owner` | 正在诊室里看病的人，同一时刻最多一个 | 持有锁，通常是 RUNNABLE |
| EntryList | `_EntryList`、`_cxq` | 门口排队、等着进诊室的人 | BLOCKED |
| WaitSet | `_WaitSet` | 看到一半发现化验结果没出来，主动出门去休息室等叫号的人 | WAITING 或 TIMED\_WAITING |

线程在三个区域间怎么流转，见下图。最关键的是最后一步：**叫号（notify）只是把人从休息室叫回门口排队，不是直接请进诊室**。

![Monitor 的三个区域 · 线程在其间的流转与状态](img/monitor.png)

左边是对象本身，重量级锁时 Mark Word 存的是 ObjectMonitor 的地址。右边的三个区域里，虚线是 Owner 释放锁时叫醒一个等锁的线程，加粗的线是 notify 把线程送回 EntryList。

线程在 monitor 里的流转：

1. 抢锁：用 CAS 把 `_owner` 设为自己。如果 `_owner` 已经是自己，就把重入计数 `_recursions` 加一。这就是 synchronized **可重入**的实现：同一个线程可以再次拿到自己已经持有的锁，同步方法 A 调用同步方法 B 不会把自己堵住。
2. 抢不到：先自旋几轮，还抢不到就进入 EntryList，然后挂起（BLOCKED）。
3. 持锁线程调用 `wait()`：释放锁，进入 WaitSet。
4. 其他线程调用 `notify()`：把 WaitSet 里的一个线程挪到 EntryList，它要**重新抢锁**。
5. 释放锁：重入计数减到 0 后清空 `_owner`，并唤醒一个等锁的线程。被唤醒的线程要和刚好到来的新线程一起抢，所以 **synchronized 是非公平锁**。

**跑一下看看**：`examples/MonitorStateDemo.java` 让三个线程分别待在三个区域里，再打印它们的状态。waiter 先拿到锁并调用 `wait()`；owner 拿到锁后 sleep 3 秒，然后 notify，再 sleep 3 秒；blocked 在 owner 持锁期间来抢锁。

JDK 17 实测输出：

```text
阶段一  owner=TIMED_WAITING  blocked=BLOCKED  waiter=WAITING
阶段二  owner=TIMED_WAITING  blocked=BLOCKED  waiter=BLOCKED
waiter 被唤醒并重新拿到了锁
```

- 阶段一：owner 拿着锁在 sleep，状态是 TIMED\_WAITING，但它仍然是 Owner，因为 **sleep 不释放锁**。blocked 在 EntryList，waiter 在 WaitSet。
- 阶段二：owner 已经 notify，但还没退出同步块。waiter 从 WaitSet 被挪到了 EntryList，状态从 WAITING 变成了 **BLOCKED**，还要等 owner 释放锁后再去抢。

程序运行时用 `jstack <进程号>` 看线程栈，能直接看到每个线程卡在 monitor 的哪个区域（阶段一，节选）：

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
| `- waiting to re-lock in wait() <地址>` | 已被 notify，正在重新抢锁（阶段二的 waiter） | EntryList |

三个线程后面的地址都是 `0x0000000697c1c210`，说明它们围着同一个对象的 monitor。线上排查锁问题时，按这个地址把线程归类，就能看出谁拿着锁、谁在排队。注意：jstack 在 waiter 自己的栈帧下也会显示一行 `- locked`，那只表示它是在这个同步块里调用的 wait，锁其实已经释放了。

**重量级锁为什么“重”**：等锁的线程要被挂起、再被唤醒，这两步都要进内核（1.3 节），一次可能要微秒级，而临界区代码可能只要几纳秒。所以 JVM 想尽办法让大多数加锁根本用不到 monitor，这就是 3.5 节的锁升级。

### 深入一层（可跳过）：ObjectMonitor 的实现细节

**为什么等锁的队列有两个（\_cxq 和 \_EntryList）？** 新来的线程要并发地入队，用 CAS 压进 `_cxq` 最便宜（它是单向链表，后进先出）。释放锁时只有 Owner 一个线程在操作，它把 `_cxq` 里的线程挪到 `_EntryList`，再从 `_EntryList` 挑一个唤醒。这样“很多线程同时入队”只需要 CAS，“出队”完全不用额外同步。学习时把两者统称为“等锁队列”就够了。

**monitor 什么时候回收？** 不再使用的 monitor 会被 JVM 在后台回收，对象回到无锁状态。所以常说的“锁不降级”，准确意思是：正在被使用的重量级锁，不会退回轻量级锁。

## 3.3 wait 与 notify：在 Monitor 里等通知

持有锁的线程发现条件还不满足（比如队列是空的），可以调用 `wait()` 让出锁、进 WaitSet 等着；别的线程把条件改好后，用 `notify()` 叫醒它。

**sleep 与 wait 的区别**

| 对比项 | `Thread.sleep()` | `Object.wait()` |
| --- | --- | --- |
| 所属类 | Thread 的静态方法 | Object 的实例方法 |
| 是否释放锁 | **不释放** | **释放** monitor 锁 |
| 使用前提 | 任意位置 | 必须在 `synchronized` 内，否则抛 `IllegalMonitorStateException` |
| 唤醒方式 | 时间到自动醒 | notify/notifyAll、超时、中断 |
| 用途 | 暂停执行 | 线程间协作（等条件） |

- **sleep 会释放 CPU 吗？** 会，线程进入 TIMED\_WAITING，不参与调度；但它握着的锁不放。
- **为什么 wait 定义在 Object 而不是 Thread？** 因为锁属于对象。每个对象都可以关联一个 monitor（3.2 节），wait 要释放的是“这个对象的锁”，并进入“这个对象的等待集合（WaitSet）”。sleep 和锁无关，只影响当前线程，所以在 Thread 上。
- **为什么 wait 必须在 synchronized 里？** 机制上，只有 monitor 的 Owner 才能操作 WaitSet（3.2 节），没拿锁就调用会抛异常。设计上，这样规定是为了避免“丢失唤醒”：线程 A 判断条件不满足、还没来得及 wait，线程 B 就改了条件并 notify，A 再 wait 就永远等不到了。“判断条件 + wait”必须是原子的。

**notify 与 notifyAll**

- `notify()` 从该对象的 WaitSet 中唤醒一个线程，`notifyAll()` 唤醒全部，被唤醒的线程再竞争锁。
- **notify 选哪个？** JVM 规范说是“任意一个”，代码不能依赖唤醒顺序。
- 多个线程等不同条件时（如 ABC 轮流打印），用 notify 可能叫醒“错的人”导致全员等待，所以要用 notifyAll，或者换成多个 Condition 精准唤醒。
- 被唤醒后条件不一定成立（其他线程可能先抢到锁改了数据，或者发生虚假唤醒），所以**wait 必须放在 while 循环里**：

```java
synchronized (lock) {
    while (!condition) {   // 不能用 if
        lock.wait();
    }
    // do something
}
```

“必须用 while”的原因：被叫醒只是回到 EntryList 重新排队（3.2 节的图）。真正拿到锁时，条件可能已经被先进去的线程改掉了，也可能根本没人改过（虚假唤醒），所以醒来后要重新检查条件。

## 3.4 对象头：锁的状态记在 Mark Word 里

3.2 节说过，monitor 是需要时才分配的；平时锁的状态直接记在对象自己身上，具体是对象头里一块叫 **Mark Word** 的 8 字节区域。它只有 64 位，却要存 hashCode、GC 用的信息和锁状态，所以是**复用**的：JVM 先看最低 2 位的锁标志位，再决定怎么解读其余的位。还有一个细节：hashCode 不是对象一创建就有的，第一次调用 `hashCode()` 时才算出来写进去。

下表是每种锁状态下这 64 位分别存什么：

| 锁状态 | 其余位存什么（从高位到低位） | 偏向位 | 锁标志位 |
| --- | --- | --- | --- |
| 无锁 | 未使用 25 位 + hashCode 31 位 + 未使用 1 位 + GC 年龄 4 位 | 0 | 01 |
| 偏向锁 | 持有锁的线程指针 54 位（常说的“线程 ID”）+ epoch 2 位 + 未使用 1 位 + GC 年龄 4 位 | 1 | 01 |
| 轻量级锁 | 指向持锁线程栈上 Lock Record 的指针 | — | 00 |
| 重量级锁 | 指向 ObjectMonitor 的指针 | — | 10 |
| GC 标记 | 给 GC 使用 | — | 11 |

**亲手打印出来**：用 `sun.misc.Unsafe` 读出对象开头的 8 个字节，就是 Mark Word。`examples/MarkWordDemo.java` 在不同时刻读它，并按最低 3 位判断锁状态。JDK 17 实测输出（节选）：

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

逐行看：

- **第 1、2 行**：刚创建时 hash 位全是 0；调用 hashCode() 后，中间那段 `5c647e05` 正好等于 hashCode() 的返回值。hashCode 确实存在 Mark Word 里，而且是第一次调用时才写进去的。
- **第 3、4 行**：单线程加锁，末两位变成 00（轻量级锁），前面变成一个地址，指向当前线程栈上的 Lock Record。原来的 Mark Word 被搬到 Lock Record 里保管，释放锁时原样换回，所以第 4 行和第 2 行一模一样。
- **第 5 行**：另一个线程来抢，末两位变成 10，锁膨胀成重量级，地址指向 ObjectMonitor。抢锁线程是 BLOCKED，待在 EntryList。
- **第 6、7 行**：**没有任何竞争**，只是同一个线程在锁里调了一次 wait，锁也膨胀成了重量级。因为只有 ObjectMonitor 才有 WaitSet，轻量级锁没有地方放等待的线程。

运行说明：JDK 17 默认关闭偏向锁，所以第 1 行直接是无锁。

**对象调用过 `hashCode()` 后还能进入偏向锁吗？** 不能。偏向锁要把线程 ID 写进 Mark Word，和 hashCode 抢同一块位置。已计算 hash 的对象直接走轻量级；偏向状态下调用 hashCode 会导致偏向撤销。轻量级和重量级没这个问题，因为原 Mark Word 被保存在 Lock Record 或 monitor 里了。

## 3.5 锁升级全过程

JDK 1.6 之前 synchronized 一上来就是重量级锁。1.6 引入了分级：**无锁 → 偏向锁 → 轻量级锁 → 重量级锁**，按竞争程度逐级升级，一般不降级（下方会画一张升级图）。理解的关键是问自己：**每一级针对什么场景，省掉了什么开销？**

![synchronized 锁升级 · 4 种状态，3 个触发条件](img/lock-upgrade.png)

每一级的左侧是对象头里存了什么，右侧是触发升级的事件；越往下竞争越激烈、单次加锁越贵。

**① 偏向锁：针对“始终只有一个线程反复加锁”**

- 第一次加锁时，用一次 CAS 把线程 ID 写进 Mark Word。
- 之后同一个线程再进入，只比较一下线程 ID，**连 CAS 都不用**。退出时也不主动撤销偏向。
- 另一个线程来加锁时，要**撤销偏向**：等全局安全点（safepoint：JVM 让所有 Java 线程都停在已知位置的时刻，也就是 STW，GC 也靠它），检查原线程是否还在同步块里，再升级为轻量级。这一步很贵。
- **JDK 15 起偏向锁默认关闭并被废弃**。原因：撤销要 STW，收益只在旧式同步集合（Vector、Hashtable）上明显；现代应用大多是线程池、多线程竞争，得不偿失；且代码复杂、维护成本高。

**② 轻量级锁：针对“多个线程交替加锁，但几乎不同时抢”**

1. 线程在自己的栈帧里建一个 **Lock Record**，把对象当前的 Mark Word 复制进去（叫 Displaced Mark Word）。
2. 用 CAS 把对象的 Mark Word 改成指向这个 Lock Record 的指针。成功就拿到锁。
3. CAS 失败：如果 Mark Word 指向的就是自己的栈，说明是重入，再放一个空的 Lock Record 计数；否则说明有竞争，**膨胀为重量级锁**。
4. 解锁时用 CAS 把 Displaced Mark Word 换回去。

关于“自旋”：常见的说法是“轻量级锁 CAS 失败后自旋，自旋失败才升级”。在 HotSpot 里，实际是先膨胀出 ObjectMonitor，在重量级锁的入口做**自适应自旋**，还拿不到才 park。

**③ 重量级锁：针对“真正的激烈竞争”**

- Mark Word 指向 ObjectMonitor，抓不到锁的线程进队列并挂起（3.2 节）。
- 挂起虽然贵，但竞争激烈时比一直自旋空转 CPU 更划算。

一句话串起来：偏向锁连 CAS 都省了，轻量级锁用 CAS 代替了内核互斥量，重量级锁才真的让线程睡觉。

## 3.6 JVM 对 synchronized 的其他优化

- **自适应自旋**：自旋次数不固定，由上次在同一把锁上的自旋结果决定。上次自旋成功就多转几圈，否则少转或不转。
- **锁消除**：JIT 发现一个锁对象只会在一个线程里用（这种分析叫逃逸分析），就把锁直接去掉。例如方法里 new 出来、用完就丢的 `StringBuffer`，它的 `append()` 虽然带 synchronized，也不会真的加锁。
- **锁粗化**：循环里反复加解同一把锁，合并成一次大范围的加锁。

## 面试这样说

**问：讲一下 synchronized 的底层原理。**

> synchronized 是对象锁，底层靠 JVM 的 Monitor 实现。同步代码块编译后是 monitorenter 和 monitorexit 指令，同步方法是方法上的 ACC\_SYNCHRONIZED 标志。Monitor 里有三个关键结构：Owner 记录持有锁的线程，EntryList 放抢锁失败、处于 BLOCKED 的线程，WaitSet 放调用了 wait 的线程。线程抢锁就是把 Owner 设成自己，如果 Owner 已经是自己就把重入计数加一，所以它是可重入的；释放时唤醒 EntryList 里的线程重新竞争，新来的线程也能抢，所以它是非公平的。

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
