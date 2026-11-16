# 附录 高频面试题速查表

这张表是各单元「面试这样说」的压缩版，面试前快速过一遍：先用一句话答出框架，追问时再展开成单元末尾那段口述；答不上来就回到对应单元重读。场景题另见：“项目里哪里用到多线程”看 7.9，“控制方法并发数”看 6.1，“T1、T2、T3 按顺序执行”看 11.4。

| 问题 | 一句话答法 | 单元 |
| --- | --- | --- |
| Java 线程和 OS 线程一样吗 | 平台线程 1:1 对应内核线程；JDK 21 虚拟线程是 M:N | 一 |
| 创建线程有几种方式 | Thread / Runnable / Callable+FutureTask / 线程池，本质都是 new Thread().start() | 一 |
| start 和 run 的区别 | start 调 native start0 创建新线程再回调 run；直接 run 只是普通方法调用 | 一 |
| 线程有哪些状态 | NEW、RUNNABLE、BLOCKED、WAITING、TIMED\_WAITING、TERMINATED | 一 |
| BLOCKED 和 WAITING 的区别 | BLOCKED 只在等 synchronized 锁；WAITING 是主动 wait/join/park，要别人唤醒 | 一 |
| Monitor 有哪几个区域 | Owner 持有锁；EntryList 放等锁的线程（BLOCKED）；WaitSet 放调了 wait 的线程（WAITING）；notify 只是把线程挪回 EntryList | 三 |
| sleep 和 wait 的区别 | sleep 不释放锁、在 Thread 上；wait 释放锁、在 Object 上、必须在 synchronized 内 | 三 |
| 如何停止线程 | interrupt + 线程内检查中断标志；catch 到 InterruptedException 后要重新设置标志 | 一 |
| 并发三大特性 | 可见性（CPU 缓存）、有序性（重排序）、原子性（线程切换） | 二 |
| 什么是 JMM | 屏蔽硬件差异的规范，用 happens-before 规定一个线程的写何时对另一个线程可见 | 二 |
| volatile 的作用和原理 | 保证可见性和禁止重排，靠内存屏障（x86 上是 lock 前缀）；不保证原子性 | 二 |
| DCL 为什么要 volatile | new 对象的“初始化”和“赋值引用”可能重排，锁外的线程会拿到半初始化对象 | 二 |
| synchronized 底层原理 | 代码块用 monitorenter/exit，方法用 ACC\_SYNCHRONIZED；最终抢对象关联的 ObjectMonitor | 三 |
| synchronized 怎么实现可重入 | ObjectMonitor 记录 owner 和重入计数 \_recursions，减到 0 才释放 | 三 |
| 锁升级过程 | 无锁 → 偏向（写线程 ID）→ 轻量级（CAS Lock Record）→ 重量级（monitor + park），一般不降级 | 三 |
| 偏向锁为什么被废弃 | 撤销要等安全点、开销大；现代应用多线程竞争多，收益小且代码复杂；JDK 15 起默认关闭 | 三 |
| CAS 是什么，有什么问题 | CPU 的 cmpxchg 原子指令；问题是 ABA、自旋开销、只能管一个变量 | 四 |
| ABA 怎么解决 | 加版本号：AtomicStampedReference | 四 |
| AtomicLong 和 LongAdder | LongAdder 把热点分散到 base + Cell\[\]，高并发更快，但 sum 不是精确快照 | 四 |
| AQS 是什么 | volatile state + CLH 双向队列 + CAS + park/unpark；子类只实现 tryAcquire/tryRelease | 五 |
| AQS 为什么用双向队列 | 取消节点和判断“前驱是否为 head”要往前找；prev 链始终完整 | 五 |
| 公平锁和非公平锁实现区别 | 公平锁抢锁前先 hasQueuedPredecessors()；非公平可插队，少一次挂起唤醒，吞吐更高 | 五 |
| synchronized 和 ReentrantLock 区别 | JVM vs API；后者支持公平、可中断、超时、多个 Condition，但要手动 unlock | 五 |
| 读写锁 state 怎么用 | 高 16 位读、低 16 位写；写锁可降级，读锁不可升级 | 六 |
| Semaphore / CountDownLatch 原理 | AQS 共享模式；state 分别是剩余许可、剩余计数 | 六 |
| CountDownLatch 和 CyclicBarrier | 前者一个等多个、一次性；后者多个互相等、可重用，基于 ReentrantLock + Condition | 六 |
| 线程池参数和执行流程 | 7 个参数；核心线程 → 队列 → 非核心线程 → 拒绝策略 | 七 |
| 线程池怎么复用线程 | Worker 的 runWorker 循环调 getTask 从队列取任务，直接调 task.run() | 七 |
| 为什么不用 Executors | Fixed/Single 队列无界、Cached 线程数无界，都可能 OOM | 七 |
| 线程池大小怎么设 | CPU 密集 N+1，IO 密集 N × (1 + 等待/计算)，再压测调优，支持动态调参 | 七 |
| 任务异常后线程销毁还是复用 | execute：线程销毁并补新的；submit：异常存入 Future，线程复用 | 七 |
| shutdown 和 shutdownNow | 前者停收新任务但跑完队列；后者中断所有线程并返回未执行任务 | 七 |
| Future 和 CompletableFuture | Future 只能阻塞 get；CF 支持回调、链式编排、组合和异常处理 | 八 |
| CF 为什么要自定义线程池 | 默认 commonPool 全局共享且只有核数 - 1 个线程，IO 任务会拖垮它 | 八 |
| ThreadLocal 原理 | 数据存在 Thread 的 ThreadLocalMap 里，key 是 ThreadLocal（弱引用），value 强引用 | 九 |
| ThreadLocal 内存泄漏 | key 被回收后 value 仍被线程强引用，线程池线程不死就泄漏；用完 remove | 九 |
| 父子线程传递 ThreadLocal | InheritableThreadLocal 只在创建线程时复制；线程池用 TTL 在提交任务时复制 | 九 |
| ConcurrentHashMap 怎么保证安全 | JDK 8：空桶 CAS，非空桶 synchronized 锁桶头，get 无锁，计数用 CounterCell | 十 |
| 死锁条件与预防 | 互斥、占有并等待、不可剥夺、循环等待；常用固定顺序加锁或 tryLock 超时 | 十 |

## 参考来源

- [小林coding · Java 并发编程面试题](https://xiaolincoding.com/interview/juc.html)
- [JavaGuide · Java 并发常见面试题总结（上）](https://javaguide.cn/java/concurrent/java-concurrent-questions-01.html)：线程、多线程、死锁
- [JavaGuide · Java 并发常见面试题总结（中）](https://javaguide.cn/java/concurrent/java-concurrent-questions-02.html)：JMM、volatile、乐观锁、synchronized、ReentrantLock、读写锁
- [JavaGuide · Java 并发常见面试题总结（下）](https://javaguide.cn/java/concurrent/java-concurrent-questions-03.html)：ThreadLocal、线程池、Future、AQS、虚拟线程
