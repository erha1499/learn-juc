# 附录 高频面试题速查表

先看题目，试着说出判断和理由。答不清时，点小节编号回到正文看例子，再回到原题试一次。

想练追问，可以试试改变一个条件。比如 7.9 节有一页导入失败怎么办，6.1 节限制同时执行的数量能否限制每秒请求数，11.4 节能否让最后启动的线程第一个打印。线程池还可以试答[连续提交 40 个任务](https://erha1499.github.io/learn-juc/#u7-interview)。

篇数来自一份 2026 年面经合集。1240 篇开发和测开面经中，544 篇涉及 Java。每道题按提到它的面经篇数排序，同一篇重复提问只计一次。篇数只反映这个样本，不能据此推算面试时被问到的概率。末尾 4 题没有单独计到，保留用于辨析。

| 问题 | 回答要点 | 篇数 | 单元 |
| --- | --- | --- | --- |
| 线程池参数和执行流程 | 七个参数是核心数、最大数、空闲时限及其单位、任务队列、线程工厂和拒绝策略。池运行时，线程数不足核心数就为新任务建线程，否则先尝试入队。队满再扩容，队满且线程数已到上限才拒绝。 | 56 | 七 |
| 进程和线程的区别，协程呢 | 进程通常有独立的地址空间。同一进程里的线程共享堆，各有自己的栈。平台线程通常由操作系统调度，协程一般由语言运行时调度。 | 55 | 一 |
| ThreadLocal 原理 | ThreadLocalMap 按线程分开存放。get 先找当前线程的表，再用 ThreadLocal 实例当键查值。同一个键在不同线程里可以对应不同的值。 | 43 | 九 |
| ConcurrentHashMap 怎么保证安全 | JDK 8 写空桶用 CAS；桶非空且未迁移时用 `synchronized` 只锁当前桶头（拿锁后再核对桶头未变），若遇到扩容转发节点则协助迁移。`get` 靠 `volatile` 语义无锁读取，复合的“先查再写”要用 `putIfAbsent` / `computeIfAbsent`。 | 41 | 十 |
| volatile 的作用和原理 | 保证共享变量的**可见性**并**禁止指令重排序**，但不保证复合操作的原子性。底层通过插入内存屏障阻止指令越界重排，让 volatile 写之前的修改对后续读到它的线程可见；但 `count++` 含读、改、写三步，多线程仍可能读到相同旧值互相覆盖。 | 32 | 二 |
| HashMap 为什么线程不安全 | 即使写不同的键，也可能写到同一个空桶，后写的会覆盖先写的。写不同桶时，size 自增仍会丢更新。JDK 8 改进了扩容，并发写仍需保护。 | 32 | 十 |
| 死锁条件与预防 | 四个必要条件是互斥、占有并等待、不可剥夺、循环等待。转账时无论方向都先锁 ID 较小的账户，就能打破循环等待。 | 25 | 十 |
| 乐观锁和悲观锁 | 悲观方式先拿锁，再检查和修改。乐观方式先读，提交时检查当前值或版本号是否还符合预期。发现冲突就重试或放弃。 | 24 | 四 |
| synchronized 底层原理 | 进入同步块要取得同一对象的监视器，退出时释放，对应 monitorenter 和 monitorexit。同步方法由同步标志标记，虚拟机负责进入和退出。 | 23 | 三 |
| 线程安全的单例 / DCL 为什么要 volatile | 外层检查让已有实例后免去加锁，内层检查防止并发首次调用重复创建。`new` 对象分为分配内存、初始化字段、引用赋值三步，不加 `volatile` 可能重排或缺失可见性，让锁外线程拿到字段尚未初始化的半初始化对象。 | 22 | 二 |
| 线程池的拒绝策略 | 默认 AbortPolicy 抛异常，DiscardPolicy 丢新任务。池仍在运行时，CallerRunsPolicy 让提交者执行，DiscardOldestPolicy 丢队头再试。 | 22 | 七 |
| CAS 是什么，有什么问题 | 只有当前值等于预期值，才换成新值。比较和替换不可分割。值变过又变回来可能漏检，竞争激烈时反复重试也会消耗 CPU。 | 19 | 四 |
| synchronized 和 ReentrantLock 区别 | 两者都可重入。synchronized 离开同步区自动释放。ReentrantLock 要在 finally 中解锁，可以选择公平策略、限时或可中断地等锁，还能设多个等待条件。 | 19 | 五 |
| ThreadLocal 内存泄漏 | `ThreadLocalMap` 的 `Entry` 对 key 是弱引用、对 value 是强引用。线程池里的线程长期存活，若不清理，临时 key 被 GC 后 value 仍被强引用滞留；静态 key 还在时更会让下个请求读到脏数据。必须在工作线程的 `finally` 里调用 `remove()`。 | 19 | 九 |
| 锁升级过程 | 经典 HotSpot 可用栈上锁记录实现轻量级锁。发生竞争或调用 wait 时可能膨胀为重量级锁。偏向锁从 JDK 15 起默认关闭，升级没有固定必经顺序。 | 16 | 三 |
| 怎么保证线程安全 | 先看能否避免共享可变数据。只传递停止信号可用 volatile。更新一个计数可用原子类。检查余票再扣减要把两步放进同一个临界区。 | 14 | 二、四、五、九 |
| 什么是可重入，synchronized 怎么实现 | 已持锁的线程可以再次进入同一监视器。每进一次，持有次数加一，每退出一次减一。减到零，其他线程才有机会取得锁。 | 12 | 三 |
| AQS 是什么 | AQS 是构建锁和同步工具的框架。子类决定 state 表示什么、何时允许通过。AQS 负责把没通过的线程排队、暂停，条件变化后唤醒它们重试。 | 12 | 五 |
| 公平锁和非公平锁实现区别 | 以 ReentrantLock 为例，锁空闲时，公平 lock 会先看前面有没有人等待，非公平 lock 允许新来的线程先抢。无参 tryLock 即使用公平锁也可能插队。 | 12 | 五 |
| 线程池大小怎么设 | 纯计算从可用核数附近开始试，等待较多时可增加线程。还要看数据库连接数等下游限制，压测时观察吞吐量、排队时间和拒绝率。 | 11 | 七 |
| 线程安全的集合有哪些 | 普通列表可用 synchronizedList 包装，遍历时还得锁住包装对象。读多写少可用 CopyOnWriteArrayList，按键并发更新用 ConcurrentHashMap，生产消费可用阻塞队列。 | 11 | 十 |
| 创建线程有几种方式 | 可以继承 Thread，或把 Runnable 交给 Thread，再调用 start。要返回值时可用 FutureTask 包装 Callable。把任务交给线程池，可能复用已有线程。 | 10 | 一 |
| 线程有哪些状态 | 新建 NEW、可运行 RUNNABLE、等监视器 BLOCKED、无限期等待 WAITING、限时等待 TIMED\_WAITING、终止 TERMINATED。RUNNABLE 也可能在等 CPU。 | 9 | 一 |
| 什么是 JMM | JMM 是屏蔽不同硬件与编译优化差异的跨平台读写规范，将共享变量抽象在主内存、各线程通过本地工作内存读写。它用 `volatile`、锁释放与获取、线程启停等 happens-before 规则，规定何时一个线程的写入对另一线程一定可见。 | 8 | 二 |
| Java 里有哪些锁 | 按冲突处理可分乐观与悲观，按排队策略分公平与非公平，按持有方式分独占与共享。同一把 ReentrantLock 可以既是独占锁，又是公平锁。 | 7 | 三、四、五、六 |
| 任务异常后线程销毁还是复用 | 在普通 ThreadPoolExecutor 中，execute 执行的任务若让异常逃出 run，工作线程会退出。submit 默认把异常保存在 Future 中，线程通常能继续接任务。 | 7 | 七 |
| Future 和 CompletableFuture | 先提交两个独立任务，线程够用时就有机会并行。普通 Future 要由调用者取结果，CompletableFuture 可用 thenCombine 在两项都成功后自动合并。最后调用 join 仍可能等待。 | 7 | 八 |
| 并发三大特性 | 原子性看其他线程能否在操作中途读到或改动相关状态，可见性看一个线程能否看到另一个线程的修改，有序性看哪些先后关系能得到保证。 | 6 | 二 |
| 读写锁 state 怎么用 | JDK 8 的 ReentrantReadWriteLock 用高 16 位记读锁总持有次数，低 16 位记写锁持有次数。写线程能先拿读锁再放写锁。只持读锁时不能直接升级。 | 6 | 六 |
| 父子线程传递 ThreadLocal | 普通 ThreadLocal 不自动传给子线程。InheritableThreadLocal 在线程创建时继承。线程池复用旧线程时，可显式传参，或提交时捕获、执行后恢复上下文。 | 6 | 九 |
| AtomicLong 和 LongAdder | AtomicLong 能原子地递增并返回新值。LongAdder 把更新分散到多个位置，适合高竞争统计。并发更新时 sum 取到的未必是同一时刻的总数。 | 5 | 四 |
| Java 线程和 OS 线程一样吗 | 平台线程通常与操作系统线程一一对应。JDK 21 的虚拟线程由 JVM 调度，多个虚拟线程可以复用一组平台线程。 | 3 | 一 |
| Monitor 有哪几个区域 | 可按三个角色理解。Owner 是持锁者，等锁队列里是竞争者，WaitSet 里是调用 wait 的等待者。收到通知后还要重新竞争锁。 | 3 | 三 |
| 抢不到 synchronized 锁的线程会怎样 | 虚拟机可能先让线程短暂自旋。线程阻塞在进入监视器这一步时，状态是 BLOCKED。持锁者放锁后再竞争，先等的人未必先拿到。 | 3 | 三 |
| ABA 怎么解决 | 用 AtomicStampedReference 一起读取引用和版本。更新时同时比较两者，成功后推进版本。即使引用从 A 变回 A，旧版本也对不上。 | 3 | 四 |
| Semaphore / CountDownLatch 原理 | 都用 AQS 共享模式。信号量的 state 记录剩余许可，拿走后能归还。门闩的 state 记录还差几次信号，减到零后所有等待者都能通过。 | 3 | 六 |
| 为什么不用 Executors | `FixedThreadPool` 与 `SingleThreadExecutor` 默认队列容量为 `Integer.MAX_VALUE`，积压易导致 OOM；`CachedThreadPool` 最大线程数为 `Integer.MAX_VALUE`，突发流量易耗尽系统线程与内存。手动用 `ThreadPoolExecutor` 指定有界队列、线程上限与拒绝策略更可控。 | 3 | 七 |
| CompletableFuture 为什么要自定义线程池 | 阻塞查询可能耗尽公共池里的线程，拖慢无关任务。独立的有界池可以隔离这类查询。还要避免父任务占满线程后同步等待同一个池里的子任务。 | 3 | 八 |
| 如何停止线程 | 调用 interrupt 发出中断请求，任务检查中断标志或响应 InterruptedException，清理后退出。若外层还要处理中断，就向上传播异常或恢复标志。 | 2 | 一 |
| 线程池怎么复用线程 | 同一个工作线程循环取任务，直接调用任务的 run。任务完成后回到循环，直到线程池关闭并满足退出条件，或发生空闲超时等情况。 | 2 | 七 |
| start 和 run 的区别 | start 启动新线程，由它执行 run。直接调用普通 Thread 的 run 时，代码在调用线程中执行。同一个线程对象只能 start 一次。 | 1 | 一 |
| sleep 和 wait 的区别 | sleep 暂停当前线程，保留已经持有的锁。wait 要先持有目标对象的监视器，等待时只释放这一把锁，返回前还要重新获得它。 | 1 | 三 |
| AQS 为什么用双向队列 | JDK 8 中，等待者沿 prev 检查前驱、跳过已取消节点。释放者通常沿 next 找后继。若 next 还没接好，还可以从队尾沿 prev 反向找。 | 1 | 五 |
| BLOCKED 和 WAITING 的区别 | BLOCKED 表示在等进入监视器。WAITING 表示无限期等待，例如调用无参 wait、join 或 park。wait 收到通知后若还拿不到锁，可能转为 BLOCKED。 | 0 | 一 |
| 偏向锁为什么被废弃 | 偏向锁只省同一线程反复进出时的 CAS；现代应用普遍用线程池，锁常在不同工作线程间交替，触发偏向撤销要等到全局安全点暂停线程，成本反而更高，加上 JVM 维护复杂，JDK 15 起默认关闭并废弃。 | 0 | 三 |
| CountDownLatch 和 CyclicBarrier | 门闩等 N 次信号，减到零就一直放行，发信号的人不用等。屏障要求参与者每轮都到齐才能继续，成功通过后能进入下一轮。 | 0 | 六 |
| shutdown 和 shutdownNow | 两者都停止接收新任务。shutdown 继续执行已接收的任务。shutdownNow 尝试中断正在执行的任务，返回队列中尚未执行的任务。两者都不等待线程池终止。 | 0 | 七 |

## 参考来源

- [Java 语言规范第 17 章 · 线程和锁](https://docs.oracle.com/javase/specs/jls/se17/html/jls-17.html)
- JDK 17 线程与对象 · [Thread](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/Thread.html)、[Thread.State](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/Thread.State.html)、[Object](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/Object.html)、[ThreadLocal](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/ThreadLocal.html)
- JDK 17 同步工具 · [ReentrantLock](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html)、[Condition](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/locks/Condition.html)、[CountDownLatch](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CountDownLatch.html)、[CyclicBarrier](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CyclicBarrier.html)
- JDK 17 任务与线程池 · [ThreadPoolExecutor](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html)、[Future](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/Future.html)、[CompletableFuture](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CompletableFuture.html)
- JDK 17 原子类与容器 · [AtomicStampedReference](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/atomic/AtomicStampedReference.html)、[LongAdder](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html)、[ConcurrentHashMap](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html)
- OpenJDK 8 源码 · [对象头布局](https://github.com/openjdk/jdk8u/blob/master/hotspot/src/share/vm/oops/markOop.hpp)、[AQS](https://github.com/openjdk/jdk8u/blob/master/jdk/src/share/classes/java/util/concurrent/locks/AbstractQueuedSynchronizer.java)、[ThreadPoolExecutor](https://github.com/openjdk/jdk8u/blob/master/jdk/src/share/classes/java/util/concurrent/ThreadPoolExecutor.java)、[ConcurrentHashMap](https://github.com/openjdk/jdk8u/blob/master/jdk/src/share/classes/java/util/concurrent/ConcurrentHashMap.java)

- [小林coding · Java 并发编程面试题](https://xiaolincoding.com/interview/juc.html)
- [JavaGuide · Java 并发常见面试题总结（上）](https://javaguide.cn/java/concurrent/java-concurrent-questions-01.html)：线程、多线程、死锁
- [JavaGuide · Java 并发常见面试题总结（中）](https://javaguide.cn/java/concurrent/java-concurrent-questions-02.html)：JMM、volatile、乐观锁、synchronized、ReentrantLock、读写锁
- [JavaGuide · Java 并发常见面试题总结（下）](https://javaguide.cn/java/concurrent/java-concurrent-questions-03.html)：ThreadLocal、线程池、Future、AQS、虚拟线程
