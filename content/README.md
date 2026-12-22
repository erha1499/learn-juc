# Java 并发学习手册

## 导读：两个线程各执行一次 `count++`，结果是什么？

假设共享变量 `count` 的初值是 0，线程 T1 和 T2 各执行一次 `count++`。**结果可能是 2，也可能是 1。**

为什么会出现 1？因为 `count++` 并不是一步完成的，而是拆成“读出当前值、加 1、写回内存”三步。如果两个线程在对方写回之前先后读到了 0，执行过程就会交错成下面这样：

| 步骤 | 线程 T1 | 线程 T2 | 内存里的 count |
| --- | --- | --- | --- |
| 1 | 读到 0 | | 0 |
| 2 | | 读到 0 | 0 |
| 3 | 算出 1 并写回 | | 1 |
| 4 | | 算出 1 并写回 | 1 |

**T2 用的是第 2 步读到的旧值 0。** 它同样算出 1，写回时覆盖了 T1 的更新。用同一把锁保护“读、加 1、写回”这三步，后拿到锁的线程就会读到 1，最终写回 2。[在 2.2 节看分步过程与加锁对比](https://erha1499.github.io/learn-juc/#demo-race)

Java 并发要处理的问题主要有两类：多个线程读写同一份数据时怎么不出错，以及多个任务一起跑时怎么复用线程、协调先后顺序。

### 单元顺序

| 单元 | 这一单元解决什么问题 | 依赖前置 |
| --- | --- | --- |
| [一 线程基础](01-thread-basics.md) | 线程的创建、六种状态、正确停止方式与切换开销 | 无 |
| [二 JMM 与 volatile](02-jmm-volatile.md) | 可见性、有序性与原子性问题，以及 volatile 的作用与边界 | 一 |
| [三 synchronized](03-synchronized.md) | Monitor 结构、wait/notify 协作、Mark Word 与锁升级 | 二 |
| [四 CAS 与原子类](04-cas-atomic.md) | 无锁更新原理、ABA 问题、LongAdder 与乐观锁 | 二 |
| [五 ReentrantLock 与 AQS](05-aqs.md) | ReentrantLock 用法、AQS 排队与唤醒、公平锁和 Condition | 三、四 |
| [六 Semaphore、CountDownLatch 与读写锁](06-aqs-synchronizers.md) | 用 AQS 共享模式实现限流、等待一组任务、循环屏障与读写分离 | 五 |
| [七 线程池](07-thread-pool.md) | 核心参数、任务提交流程、阻塞队列、拒绝策略与线程复用 | 一、六 |
| [八 Future 与 CompletableFuture](08-completable-future.md) | 异步获取结果、串联与合并多个异步任务、线程池隔离 | 七 |
| [九 ThreadLocal](09-threadlocal.md) | 线程私有数据隔离、弱引用与内存泄漏、跨线程传递 | 一、七 |
| [十 并发容器与死锁](10-concurrent-containers.md) | HashMap 与 ArrayList 并发问题、ConcurrentHashMap、死锁预防与排查 | 四、六 |
| [十一 手写实操题](11-hands-on.md) | 循环打印 ABC、交替打印奇偶、生产者-消费者与简易线程池 | 三、六、七 |

### 怎么读这份手册

第一遍只读正文和图解就能跟上，无需安装 JDK。演示就在讲解旁边，想追踪某一步时，可以对照高亮的代码看线程状态、持锁者和队列的变化。想看源码细节，再展开「深入一层」。

准备面试可以先看[高频题速查表](https://erha1499.github.io/learn-juc/#u12)，再回到相应单元用「面试这样说」和自测题复习。想动手写代码，可以从单元十一开始，示例在仓库的 `examples/` 目录里。

源码分析以 JDK 8 为基准，示例在 JDK 17 上运行过。分步演示展示的是一种可能的执行过程，实际运行时线程顺序可能不同。
