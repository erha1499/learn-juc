# Java 并发（JUC）系统学习手册

## 导读：一条主线串起整个 JUC

并发问题的根源只有三个：**可见性、有序性、原子性**。JUC 里几乎所有东西，都是在用不同的代价解决这三个问题。按这条主线学，比按题背更容易记住。

整条主线可以这样理解：

1. **硬件层**：CPU 有缓存、会重排序、线程会被切换 → 产生可见性、有序性、原子性问题。
2. **语言层（JMM）**：Java 用 happens-before 规则给程序员承诺，用 volatile、synchronized、final 兑现。
3. **锁的两种路线**：
   - 悲观路线：synchronized（JVM 实现，靠对象头 + monitor）。
   - 乐观路线：CAS（CPU 指令 cmpxchg），是原子类和 AQS 的地基。
4. **AQS**：CAS + volatile state + 等待队列 + park/unpark，搭出一个通用的“排队取锁”框架；ReentrantLock、Semaphore、CountDownLatch 都只是在它上面改了“state 怎么算”。
5. **工程层**：线程池管理线程，CompletableFuture 编排异步任务，ThreadLocal 隔离数据，并发容器替代手动加锁。

### 单元顺序

| 单元 | 一句话核心 | 依赖前置 |
| --- | --- | --- |
| [一 线程基础](01-thread-basics.md) | 线程是什么、怎么跑、怎么停 | 无 |
| [二 JMM 与 volatile](02-jmm-volatile.md) | 三大问题从哪来，volatile 解决了哪两个 | 一 |
| [三 synchronized](03-synchronized.md) | 对象头 + monitor，锁升级为了少进内核 | 二 |
| [四 CAS 与原子类](04-cas-atomic.md) | 无锁的乐观并发，AQS 的地基 | 二 |
| [五 ReentrantLock 与 AQS](05-aqs.md) | 纯 Java 写的锁：CAS 抢 state，抢不到就排队 park | 三、四 |
| [六 Semaphore、CountDownLatch 与读写锁](06-aqs-synchronizers.md) | 换一种 state 的算法，就是一个新的同步器 | 五 |
| [七 线程池](07-thread-pool.md) | 7 个参数 + 一张执行流程图 | 一、六 |
| [八 CompletableFuture](08-completable-future.md) | Future 的缺点与异步编排 | 七 |
| [九 ThreadLocal](09-threadlocal.md) | Thread 里挂一张 Map，弱引用与泄漏 | 一 |
| [十 并发容器与死锁](10-concurrent-containers.md) | CHM、COW、阻塞队列，死锁四条件 | 四、六 |
| [十一 手写题](11-hands-on.md) | 用 synchronized / Lock / Semaphore 做线程协作 | 三、六 |

### 怎么用这份文档

每个单元都按同一个节奏组织：

1. **先看现象，再学原理**：单元开头列出学完能做到的几件事。能用代码复现的问题（死循环停不下来、票卖超了），先给出可运行的代码和真实结果，再解释为什么。标着「深入一层（可跳过）」的部分是源码和底层细节，第一遍可以跳过。
2. **动手**：网页版在关键位置嵌了可以一步一步执行的演示；文中的示例代码都在仓库的 `examples/` 目录里，建议亲手跑一遍。单元十一的手写题一定要在 IDE 里自己敲。
3. **检验**：单元末尾的「面试这样说」是原理的口述压缩版，读懂原理后再看。最后合上文档做自测题，答不上来就回看正文。

源码分析以 JDK 8 为准，示例代码都在 JDK 17 上实际跑过。
