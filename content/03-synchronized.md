# 单元三 synchronized

synchronized 锁的是**对象**，锁的状态就记在对象自己身上。JVM 对它的所有优化只有一个目的：**能不进内核就不进内核**。

单元二用 synchronized 修好了卖票程序（2.1 节）。本单元回答：这一个关键字在 JVM 里到底做了什么。

## 3.1 字节码层面

- **同步代码块**：编译出 `monitorenter` 和 `monitorexit` 两条指令，分别对应加锁和解锁。
- **同步方法**：没有这两条指令，而是在方法上打一个 `ACC_SYNCHRONIZED` 标记。JVM 调用方法时看到它，就先去加锁。
- 两者最终都是去获取对象关联的 monitor（3.2 节）。

同步代码块通常有**两个** monitorexit，一个在正常出口，一个在异常出口。编译器为同步块生成了一张异常表：块里抛出任何异常，都先跳到一段解锁代码，执行完 monitorexit 再把异常抛出去。这就是 synchronized 抛异常也会自动释放锁的原因，相当于编译器替你写好了 finally。

[演示 · 同步块有两个 monitorexit，实际执行几个？](https://erha1499.github.io/learn-juc/#demo-bytecode)

> - **正常返回** 进入同步块 → 执行正常出口的解锁 → 返回
> - **发生异常** 进入同步块 → 走异常处理路径解锁 → 重新抛出异常

## 3.2 Monitor

Monitor（管程，也叫监视器）是操作系统里的经典同步机制：一把互斥锁，加上排队和等待用的队列，保证同一时刻只有一个线程在里面执行。Java 把它和对象绑在了一起：`synchronized(obj)` 就是进入 obj 的 monitor，`obj.wait()` 和 `obj.notify()` 就是在这个 monitor 的等待区里等和叫人。

HotSpot 用一个 C++ 对象 `ObjectMonitor` 实现 monitor。有三点最容易误解：

- **它不在 Java 对象里**，是 JVM 另外分配的一块内存。对象通过对象头里的 Mark Word 找到它（Mark Word 是对象头里记录锁状态的 8 个字节，3.4 节细讲）。
- **不是每个对象一出生就有 monitor**。出现锁竞争，或者在锁内调用 `wait()` 时，JVM 才给对象分配一个，这叫“锁膨胀”。没有竞争的 synchronized 根本用不到它（3.5 节的锁升级）。
- **它内部分三个区域**，线程待在哪个区域，决定了它在 Java 里是什么状态。

用一间诊室来类比这三个区域：

| 区域 | 诊室类比 | 线程状态 |
| --- | --- | --- |
| Owner | 正在诊室里看病的人，同一时刻最多一个 | 持有锁，通常是 RUNNABLE |
| EntryList | 门口排队、等着进诊室的人 | BLOCKED |
| WaitSet | 看到一半发现化验结果没出来，主动出门去休息室等叫号的人 | WAITING 或 TIMED\_WAITING |

**收到通知的线程还要重新抢锁。** 比如 `waiter` 在休息室等，`owner` 在诊室里叫了号，门口还有一个等锁的线程 `blocked`。只要 `owner` 还没出来，另外两个线程都进不去。

[演示 · 收到 notify 后，waiter 还要等什么？](https://erha1499.github.io/learn-juc/#demo-monitordemo)

![Monitor 的三个区域 · 线程在其间的流转与状态](img/monitor.png)

> - **waiter** 调用 wait 释放锁 → 收到通知，重新排队 → 取得锁后才能返回
> - **owner** 拿到锁 → 调用 notify 后仍持锁 → 退出同步块时释放锁
> - **blocked** 尝试进入同步块 → 等 owner 释放锁 → 和 waiter 竞争

线程在 monitor 里的流转：

1. 抢锁：把 Owner 设成自己。这一步用的是一条叫 **CAS** 的原子指令：先看 Owner 是不是空的，是空的才写入，中间不会被别的线程打断，所以几个线程同时抢，只有一个能成功（单元四细讲）。
2. 重入：如果 Owner 已经是自己，就把重入计数加一。这就是 synchronized **可重入**的实现：同一个线程可以再次拿到自己已经持有的锁，同步方法 A 调用同步方法 B 不会把自己堵住。
3. 抢不到：先自旋几轮（原地循环重试，不睡下），还抢不到就进入 EntryList，然后挂起（BLOCKED）。
4. 持锁线程调用 `wait()`：释放锁，进入 WaitSet。
5. 其他线程调用 `notify()`：把 WaitSet 里的一个线程挪到 EntryList，它要**重新抢锁**。
6. 释放锁：重入计数减到 0 后清空 Owner，并唤醒一个等锁的线程。被唤醒的线程要和刚好到来的新线程一起抢，所以 **synchronized 是非公平锁**。

**三个线程分别待在三个区域时，Java 里看到的状态是什么？** 让 waiter 先拿到锁并调用 `wait()`，进 WaitSet；owner 再拿到锁，sleep 3 秒后 notify，再 sleep 3 秒；blocked 在 owner 持锁期间来抢锁。在 notify 前后各打印一次三个线程的状态。

JDK 17 实测输出：

```text
notify 前  owner=TIMED_WAITING  blocked=BLOCKED  waiter=WAITING
notify 后  owner=TIMED_WAITING  blocked=BLOCKED  waiter=BLOCKED
waiter 被唤醒并重新拿到了锁
```

notify 前：owner 拿着锁在 sleep，状态是 TIMED\_WAITING，但它仍然是 Owner，因为 **sleep 不释放锁**。blocked 在 EntryList，waiter 在 WaitSet。

notify 后：owner 还没退出同步块。waiter 从 WaitSet 被挪到了 EntryList，状态从 WAITING 变成了 **BLOCKED**，还要等 owner 释放锁后再去抢。

程序运行时用 `jstack <进程号>` 看线程栈，能直接看到每个线程卡在 monitor 的哪个区域（notify 前，节选）：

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

三个线程后面的地址都是 `0x0000000697c1c210`，说明它们围着同一个对象的 monitor。线上排查锁问题时，按这个地址把线程归类，就能看出谁拿着锁、谁在排队。注意：jstack 在 waiter 自己的栈帧下也会显示一行 `- locked`，那只表示它是在这个同步块里调用的 wait，锁其实已经释放了。

代码：`examples/MonitorStateDemo.java`

**重量级锁为什么“重”**：等锁的线程要被挂起、再被唤醒，这两步都要进内核（1.3 节），一次可能要微秒级，而临界区代码可能只要几纳秒。所以 JVM 想尽办法让大多数加锁根本用不到 monitor，这就是 3.5 节的锁升级。

### 深入一层（可跳过）：ObjectMonitor 的实现细节

**源码里的字段**：Owner 是 `_owner`，重入计数是 `_recursions`，WaitSet 是 `_WaitSet`。EntryList 实际由 `_cxq` 和 `_EntryList` 两个队列组成。

**为什么等锁的队列有两个（\_cxq 和 \_EntryList）？** 新来的线程要并发地入队，用 CAS 压进 `_cxq` 最便宜（它是单向链表，后进先出）。释放锁时只有 Owner 一个线程在操作，它把 `_cxq` 里的线程挪到 `_EntryList`，再从 `_EntryList` 挑一个唤醒。这样“很多线程同时入队”只需要 CAS，“出队”完全不用额外同步。学习时把两者统称为“等锁队列”就够了。

**monitor 什么时候回收？** 不再使用的 monitor 会被 JVM 在后台回收，对象回到无锁状态。所以常说的“锁不降级”，准确意思是：正在被使用的重量级锁，不会退回轻量级锁。

## 3.3 wait 与 notify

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
- 多个线程等不同条件时（如 ABC 轮流打印），用 notify 可能叫醒“错的人”，导致全员等待，所以要用 notifyAll。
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

[演示 · 轮到 B 打印时，notify 恰好叫醒了 C](https://erha1499.github.io/learn-juc/#demo-notifydemo)

> - **notify** C 抢到锁 → 发现没轮到自己，再次等待 → B 可能一直等不到通知
> - **notifyAll** B 和 C 都能竞争 → C 先拿锁，又去等待 → B 仍能拿锁打印

## 3.4 对象头里的 Mark Word

3.2 节说过，monitor 是需要时才分配的。平时锁的状态直接记在对象自己身上，具体是对象头里一块叫 **Mark Word** 的 8 字节区域。

它只有 64 位，却要存 hashCode、GC 用的信息和锁状态，所以是**复用**的：JVM 先看末尾两位（锁标志位），再决定怎么解读其余的位。

| 锁状态 | Mark Word 里存什么 | 末两位 |
| --- | --- | --- |
| 无锁 | hashCode（调用过才有）、GC 年龄 | 01 |
| 偏向锁 | 持有锁的线程 ID、GC 年龄 | 01 |
| 轻量级锁 | 一个指针，指向持锁线程栈上的 Lock Record（3.5 节） | 00 |
| 重量级锁 | 一个指针，指向 ObjectMonitor | 10 |

无锁和偏向锁的末两位都是 01，靠倒数第三位区分：0 是无锁，1 是偏向锁。所以下面的程序看的是末三位。

**hashCode 真的存在 Mark Word 里吗？加锁时 Mark Word 怎么变？** 用 `sun.misc.Unsafe`（JDK 内部一个能直接读写内存的类）读出对象开头的 8 个字节，就是 Mark Word。在下面 7 个时刻各读一次。JDK 17 默认关闭了偏向锁，所以不会出现偏向状态。实测输出（节选）：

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

[演示 · 从 Mark Word 的低位辨认锁状态](https://erha1499.github.io/learn-juc/#demo-markword)

代码：`examples/MarkWordDemo.java`

### 深入一层（可跳过）：64 位具体怎么分

| 锁状态 | 其余位存什么（从高位到低位） | 偏向位 | 锁标志位 |
| --- | --- | --- | --- |
| 无锁 | 未使用 25 位 + hashCode 31 位 + 未使用 1 位 + GC 年龄 4 位 | 0 | 01 |
| 偏向锁 | 持有锁的线程指针 54 位（常说的“线程 ID”）+ epoch 2 位 + 未使用 1 位 + GC 年龄 4 位 | 1 | 01 |
| 轻量级锁 | 指向持锁线程栈上 Lock Record 的指针 | — | 00 |
| 重量级锁 | 指向 ObjectMonitor 的指针 | — | 10 |
| GC 标记 | 给 GC 使用 | — | 11 |

上面输出第 2 行的“第 8\~38 位”，就是无锁状态下 hashCode 的那 31 位。

## 3.5 锁升级全过程

JDK 1.6 之前 synchronized 一上来就是重量级锁。1.6 引入了分级：**无锁 → 偏向锁 → 轻量级锁 → 重量级锁**，按竞争程度逐级升级，一般不降级。理解的关键是问自己：**每一级针对什么场景，省掉了什么开销？**

[演示 · 启用偏向锁时，竞争怎样改变对象头？](https://erha1499.github.io/learn-juc/#demo-upgrade)

![synchronized 锁升级 · 4 种状态，3 个触发条件](img/lock-upgrade.png)

> - **T1 再次加锁** 对象已偏向 T1 → T1 再次进入 → 比较线程标识
> - **T2 接手** T1 已退出 → 撤销偏向 → T2 用 CAS 加轻量级锁
> - **T3 竞争** T2 还持有锁 → 锁膨胀 → T3 等待 T2 释放

**① 偏向锁：针对“始终只有一个线程反复加锁”**

- 第一次加锁时，用一次 CAS 把线程 ID 写进 Mark Word。
- 之后同一个线程再进入，只比较一下线程 ID，**连 CAS 都不用**。退出时也不主动撤销偏向。
- 另一个线程来加锁时，要先**撤销偏向**，再升级为轻量级锁。撤销要等所有 Java 线程都停下来（这叫 STW，Stop The World，GC 时也会这样停），所以很贵。
- 调用过 `hashCode()` 的对象进不了偏向锁：线程 ID 和 hashCode 要占 Mark Word 里同一块位置。这样的对象加锁时直接走轻量级。

**JDK 15 起偏向锁默认关闭并被废弃**。撤销要 STW，而现代应用大多是线程池里多个线程竞争，偏向锁很少派得上用场，得不偿失。

**② 轻量级锁：针对“多个线程交替加锁，但几乎不同时抢”**

1. 线程在自己的栈帧里建一个 **Lock Record**，把对象当前的 Mark Word 复制进去保管。
2. 用 CAS 把对象的 Mark Word 改成指向这个 Lock Record 的指针。成功就拿到锁。
3. CAS 失败：如果 Mark Word 指向的就是自己的栈，说明是重入，再放一个空的 Lock Record 计数；否则说明有竞争，**膨胀为重量级锁**。
4. 解锁时用 CAS 把保管的 Mark Word 换回去。

关于自旋：常见的说法是“轻量级锁 CAS 失败后自旋，自旋失败才升级”。在 HotSpot 里，实际是先膨胀出 ObjectMonitor，在重量级锁的入口自旋几轮（3.6 节的自适应自旋），还拿不到才挂起。

**③ 重量级锁：针对“真正的激烈竞争”**

- Mark Word 指向 ObjectMonitor，抓不到锁的线程进队列并挂起（3.2 节）。
- 挂起虽然贵，但竞争激烈时比一直自旋空转 CPU 更划算。

一句话串起来：偏向锁连 CAS 都省了，轻量级锁用 CAS 代替了内核互斥量，重量级锁才真的让线程睡觉。

[演示 · 一次 synchronized 竞争中，谁持有锁？](https://erha1499.github.io/learn-juc/#demo-lifecycle)

> - **A 等条件** A 持锁，B 等锁 → A 调用 wait → B 取得锁
> - **B 发通知** B 修改条件并通知 → B 退出同步块 → A 重新拿锁检查条件

## 3.6 JVM 对 synchronized 的其他优化

- **自适应自旋**：自旋次数不固定，由上次在同一把锁上的自旋结果决定。上次自旋成功就多转几圈，否则少转或不转。
- **锁消除**：JIT 发现一个锁对象只会在一个线程里用（这种分析叫逃逸分析），就把锁直接去掉。例如方法里 new 出来、用完就丢的 `StringBuffer`，它的 `append()` 虽然带 synchronized，也不会真的加锁。
- **锁粗化**：循环里反复加解同一把锁，合并成一次大范围的加锁。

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
