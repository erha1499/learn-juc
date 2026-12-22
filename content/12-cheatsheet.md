# 附录 高频面试题速查表

先遮住答法，用自己的话解释原因。说不清就点小节编号，回到正文看例子。变形题可直接看 7.9 节的导入失败、6.1 节的并发上限、11.4 节的线程执行顺序，以及[连续提交 40 个任务](https://erha1499.github.io/learn-juc/#u7-interview)。

篇数取自一份 2026 年面经合集。1240 篇开发和测开面经中，544 篇涉及 Java。按提及该问题的面经篇数排序，同一篇重复提问只计一次。末尾 4 题在该样本中未单独计到，作为补充辨析保留。

| 问题 | 一句话答法 | 篇数 | 单元 |
| --- | --- | --- | --- |
| 线程池参数和执行流程 | 七个参数管线程数、队列、空闲回收、建线程和拒绝。先建到核心数，再入队，队满再扩到上限，最后拒绝。 | 56 | 七 |
| 进程和线程的区别，协程呢 | 进程隔离资源，线程共享进程内存、各有栈。平台线程通常由 OS 调度，协程一般由运行时调度。 | 55 | 一 |
| ThreadLocal 原理 | 先找当前线程的 ThreadLocalMap，再用 ThreadLocal 实例作键查值。不同线程各有自己的表。 | 43 | 九 |
| ConcurrentHashMap 怎么保证安全 | JDK 8 空桶 CAS，普通非空桶锁桶头再复查，遇到迁移可帮忙。get 通常不取写锁，复合操作要选原子方法。 | 41 | 十 |
| volatile 的作用和原理 | 写对同一字段的后续读可见，并约束重排。JVM 按需用屏障实现，无法把 count++ 合成一步。 | 32 | 二 |
| HashMap 为什么线程不安全 | 并发写可覆盖桶里的节点、丢失 size 更新或破坏结构。JDK 8 避开了旧式头插成环，仍不支持无保护的并发写。 | 32 | 十 |
| 死锁条件与预防 | 互斥、占有并等待、不可剥夺、循环等待。按统一顺序拿锁可破坏循环等待。 | 25 | 十 |
| 乐观锁和悲观锁 | 悲观方式先加锁再改。乐观方式提交时用 CAS 或版本号校验，冲突时重试或放弃。 | 24 | 四 |
| synchronized 底层原理 | 同步块用 monitorenter/monitorexit，同步方法有同步标志。对同一监视器互斥、可重入，退出后释放。 | 23 | 三 |
| 线程安全的单例 / DCL 为什么要 volatile | 外层检查省去重复加锁，内层检查防止重复创建。volatile 让锁外读到引用的线程也看到初始化结果。 | 22 | 二 |
| 线程池的拒绝策略 | 默认 Abort 抛异常，CallerRuns 在池运行时交给提交者，Discard 丢新任务，DiscardOldest 丢队头再试。 | 22 | 七 |
| CAS 是什么，有什么问题 | 当前值等于预期值才原子更新。可能遇到 ABA、重试开销和单次更新范围有限的问题。 | 19 | 四 |
| synchronized 和 ReentrantLock 区别 | 两者都可重入。前者自动释放，后者要显式解锁，支持公平、等锁超时、中断和多个 Condition。 | 19 | 五 |
| ThreadLocal 内存泄漏 | 临时键可被回收，值却可能被活线程保留。静态键未清理还可能串数据，使用后在 finally 中 remove。 | 19 | 九 |
| 锁升级过程 | 经典 HotSpot 轻量级用栈上锁记录，竞争或 wait 可能膨胀。偏向锁从 JDK 15 起默认关闭，没有固定必经顺序。 | 16 | 三 |
| 怎么保证线程安全 | 优先减少共享可变状态。发布用 volatile，单变量条件更新可用 CAS，多步约束用同一把锁。 | 14 | 二、四、五、九 |
| 什么是可重入，synchronized 怎么实现 | 持有者再次进入同一监视器不会阻塞自己。进入和退出次数配对，最外层退出才真正放锁。 | 12 | 三 |
| AQS 是什么 | 子类定义 state 的含义和获取、释放规则。AQS 组织排队、挂起、唤醒和重试，支持独占和共享。 | 12 | 五 |
| 公平锁和非公平锁实现区别 | 公平 lock 先检查队列前驱，非公平允许直接尝试，可能减少交接开销。无参 tryLock 可绕过公平检查。 | 12 | 五 |
| 线程池大小怎么设 | 纯计算从可用核数附近试起，等待多时适当增加。结合下游容量、排队时长、拒绝率压测调整。 | 11 | 七 |
| 线程安全的集合有哪些 | 同步包装用同一把锁，读多写少可用 CopyOnWriteArrayList，按键并发更新用 ConcurrentHashMap，生产消费用阻塞队列。 | 11 | 十 |
| 创建线程有几种方式 | 可继承 Thread、传入 Runnable、用 FutureTask 包装 Callable，或把任务提交给池。提交任务未必新建线程。 | 10 | 一 |
| 线程有哪些状态 | NEW、RUNNABLE、BLOCKED、WAITING、TIMED\_WAITING、TERMINATED。区分等监视器和等条件。 | 9 | 一 |
| 什么是 JMM | Java 内存模型规定线程间能观察到哪些写入，可以用 happens-before 推导可见性和顺序保证。 | 8 | 二 |
| Java 里有哪些锁 | 按冲突处理分乐观与悲观，按排队策略分公平与非公平，按持有方式分独占与共享。这些维度可以组合。 | 7 | 三、四、五、六 |
| 任务异常后线程销毁还是复用 | 普通 execute 任务未捕获异常可使工作线程退出，池按需补充。submit 通常把异常存在 Future 里。 | 7 | 七 |
| Future 和 CompletableFuture | 两者都能并行。Future 由调用方取结果，CompletableFuture 可编排回调、组合和恢复，join 仍可能等待。 | 7 | 八 |
| 并发三大特性 | 可见性看能否观察到写入，有序性看观察顺序，原子性看操作能否被拆开交错执行。 | 6 | 二 |
| 读写锁 state 怎么用 | 高 16 位记读锁总次数，低 16 位记写锁重入次数。可先取读锁再放写锁，只持读锁时不能直接升级。 | 6 | 六 |
| 父子线程传递 ThreadLocal | InheritableThreadLocal 在创建线程时继承。池中复用要显式传参，或在提交时捕获、执行后恢复。 | 6 | 九 |
| AtomicLong 和 LongAdder | AtomicLong 可做单点原子更新。LongAdder 分散写入，适合高竞争统计，并发时 sum 没有统一快照。 | 5 | 四 |
| Java 线程和 OS 线程一样吗 | 平台线程通常一对一对应系统线程。JDK 21 虚拟线程由 JVM 调度到平台线程上，多对多复用。 | 3 | 一 |
| Monitor 有哪几个区域 | Owner 表示持有者，等锁队列放竞争者，WaitSet 放调用 wait 的线程。收到通知还要重新拿锁。 | 3 | 三 |
| 抢不到 synchronized 锁的线程会怎样 | 竞争时可能短暂自旋，等进入监视器时处于 BLOCKED。释放后重新竞争，没有先来先得保证。 | 3 | 三 |
| ABA 怎么解决 | 用 AtomicStampedReference 同时读取引用与版本，每次更新同时校验并推进版本。 | 3 | 四 |
| Semaphore / CountDownLatch 原理 | 都用 AQS 共享模式。信号量记录剩余许可，门闩记录还差几次完成信号。 | 3 | 六 |
| 为什么不用 Executors | 常用工厂可能隐藏近乎无界的队列或极大的线程上限。显式配置上限和拒绝策略能控制过载。 | 3 | 七 |
| CompletableFuture 为什么要自定义线程池 | 阻塞 IO 可能占满公共池。自定义池可隔离慢任务，还要防止父任务占满池后等待同池子任务。 | 3 | 八 |
| 如何停止线程 | 发中断请求，任务按标志或中断异常退出。需要外层继续感知时，传播异常或恢复标志。 | 2 | 一 |
| 线程池怎么复用线程 | Worker 先执行首个任务，再循环取任务并直接调用 run，直到满足退出条件。 | 2 | 七 |
| start 和 run 的区别 | start 启动新线程，直接调 run 在当前线程执行。一个线程对象只能 start 一次。 | 1 | 一 |
| sleep 和 wait 的区别 | sleep 暂停当前线程并保留锁。wait 要先持有目标监视器，等待时释放它，返回前重新获取。 | 1 | 三 |
| AQS 为什么用双向队列 | 向前判断前驱或跳过取消节点，向后找待唤醒者。JDK 8 中 next 尚未接好时可从尾部沿 prev 查找。 | 1 | 五 |
| BLOCKED 和 WAITING 的区别 | BLOCKED 在等进入监视器，WAITING 是无时限等待，例如 wait、join、park。 | 0 | 一 |
| 偏向锁为什么被废弃 | 反复由同一线程获取时能省操作，换线程时撤销有成本。收益下降且实现复杂，JDK 15 起默认关闭。 | 0 | 三 |
| CountDownLatch 和 CyclicBarrier | 门闩让一个或多个等待者等 N 次信号，归零后一直开放。屏障让参与者每轮互相等齐，可重用。 | 0 | 六 |
| shutdown 和 shutdownNow | 都停止接收任务。前者继续处理已接收任务，后者尝试中断执行者并返回尚未开始的任务。都不等池终止。 | 0 | 七 |

## 参考来源

- [Java 语言规范第 17 章 · 线程和锁](https://docs.oracle.com/javase/specs/jls/se17/html/jls-17.html)
- [JDK 17 · Thread](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/Thread.html)、[CountDownLatch](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CountDownLatch.html)、[ThreadPoolExecutor](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ThreadPoolExecutor.html)
- [JDK 17 · CompletableFuture](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CompletableFuture.html)、[ReentrantLock](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html)、[ConcurrentHashMap](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html)、[AtomicStampedReference](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/atomic/AtomicStampedReference.html)

- [小林coding · Java 并发编程面试题](https://xiaolincoding.com/interview/juc.html)
- [JavaGuide · Java 并发常见面试题总结（上）](https://javaguide.cn/java/concurrent/java-concurrent-questions-01.html)：线程、多线程、死锁
- [JavaGuide · Java 并发常见面试题总结（中）](https://javaguide.cn/java/concurrent/java-concurrent-questions-02.html)：JMM、volatile、乐观锁、synchronized、ReentrantLock、读写锁
- [JavaGuide · Java 并发常见面试题总结（下）](https://javaguide.cn/java/concurrent/java-concurrent-questions-03.html)：ThreadLocal、线程池、Future、AQS、虚拟线程
