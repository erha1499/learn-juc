# 单元七 线程池

线程池是一个**生产者-消费者模型**：提交任务的线程是生产者，阻塞队列是缓冲区，线程池里的线程是消费者。线程能复用，是因为每个线程都在一个循环里不停地从队列取任务。

单元一说过，Java 线程就是内核线程，创建、销毁都不便宜。本单元看线程池怎么把建好的线程留下来反复用，以及任务太多时怎么排队、怎么拒绝。

## 7.1 为什么用线程池

- **降低资源消耗**：Java 线程是内核线程（单元一），创建销毁贵，复用更划算。
- **提高响应速度**：任务来了不用等创建线程。
- **可管理**：限制并发数、缓冲任务、统一监控和拒绝。无限制地 new Thread 会耗尽内存和 CPU。

“线程池和直接开三个线程比有什么优势”也是这三点：线程用完不销毁、任务多了可以排队、过载时有拒绝策略兜底。

## 7.2 七个参数

```java
public ThreadPoolExecutor(int corePoolSize,
                          int maximumPoolSize,
                          long keepAliveTime,
                          TimeUnit unit,
                          BlockingQueue<Runnable> workQueue,
                          ThreadFactory threadFactory,
                          RejectedExecutionHandler handler)
```

| 参数 | 含义 | 类比（银行窗口） |
| --- | --- | --- |
| corePoolSize | 核心线程数，默认不会被回收 | 常开的窗口 |
| maximumPoolSize | 最大线程数（核心 + 非核心） | 最多能开的窗口 |
| keepAliveTime + unit | 非核心线程空闲多久后销毁 | 临时窗口闲多久就关闭 |
| workQueue | 任务队列 | 等候区的椅子 |
| threadFactory | 创建线程的工厂，用来设置线程名、是否守护等 | 给柜员发工牌 |
| handler | 线程和队列都满时的拒绝策略 | 等候区也满了怎么办 |

## 7.3 提交一个任务时发生了什么

`execute(task)` 的判断顺序：

1. 当前线程数 < corePoolSize → **创建核心线程**执行它（即使有核心线程空闲，也会新建）。
2. 否则，尝试**放入队列**。
3. 队列满了 → 线程数 < maximumPoolSize 时**创建非核心线程**执行这个新任务。
4. 线程数也到了 max → **执行拒绝策略**。

假设核心线程数为 2，最多开 4 个线程，队列能放 3 个任务。一次提交 5 个长任务，前 2 个在执行，后 3 个排队。**如果还没有任务完成，第 6、7 个任务会各自新建线程执行，第 8 个触发拒绝策略。**

[演示 · 线程池模拟器](https://erha1499.github.io/learn-juc/#demo-pool)

![ThreadPoolExecutor.execute 的判断流程 · 3 个判断，4 种结果](img/thread-pool.png)

反直觉的点：**是先进队列，队列满了才扩到 max 线程**。所以用无界队列时，maximumPoolSize 完全不起作用。这个设计偏向 CPU 密集型任务。有些 Web 服务器的线程池为了 IO 密集型请求，改成了“先扩线程到 max，再进队列”。

### 深入一层（可跳过）：入队后的二次检查

任务放进队列后，execute 还会再检查一次：线程池如果已经关闭（调过 shutdown，7.7 节），就把任务移出队列并拒绝；线程数如果是 0，就补一个线程。

后一条回答了“核心线程数能不能设为 0”：可以。任务会先进队列，二次检查发现线程数为 0，就创建一个非核心线程来处理。但队列很大时，就只有这一个线程在干活，空闲超时后线程数又回到 0。

## 7.4 四种拒绝策略

| 策略 | 行为 | 适用 |
| --- | --- | --- |
| AbortPolicy（默认） | 抛 `RejectedExecutionException` | 需要感知失败的场景 |
| CallerRunsPolicy | 由提交任务的线程自己执行 | 不允许丢任务 |
| DiscardPolicy | 静默丢弃 | 不重要的任务 |
| DiscardOldestPolicy | 丢掉队列里最老的任务，再重试提交 | 新任务比旧任务重要 |

- **希望尽量不丢任务**：选 CallerRunsPolicy。它还自带“反压”效果：调用方忙于执行任务，就没空继续提交了。
- **CallerRunsPolicy 的风险**：如果提交者是处理 Web 请求的线程或主线程，一个慢任务就会堵住它，导致接口大面积变慢。解决：合理设置队列和线程数；或自定义拒绝策略，把任务持久化到数据库或 MQ，稍后再拉取执行。

## 7.5 阻塞队列与内置线程池

| 队列 | 特点 | 谁在用 |
| --- | --- | --- |
| ArrayBlockingQueue | 数组实现，有界，一把锁 | 自定义线程池常用 |
| LinkedBlockingQueue | 链表，默认容量 `Integer.MAX_VALUE`（几乎无界），读写两把锁 | FixedThreadPool、SingleThreadExecutor |
| SynchronousQueue | 不存任务，放一个必须等一个取 | CachedThreadPool |
| DelayedWorkQueue | 按延迟时间排序的堆，无界 | ScheduledThreadPool |
| PriorityBlockingQueue | 优先级堆，无界 | 优先级线程池 |

**为什么不推荐用 Executors 内置线程池**：

- `FixedThreadPool`、`SingleThreadExecutor`：队列几乎无界，任务堆积导致 **OOM**。
- `CachedThreadPool`：max 是 `Integer.MAX_VALUE`，任务多时无限建线程导致 **OOM**。
- `ScheduledThreadPool`：队列无界，同样的问题。
- 正确做法：直接 `new ThreadPoolExecutor(...)`，用有界队列，并明确设置拒绝策略。

```java
ThreadPoolExecutor pool = new ThreadPoolExecutor(
        4, 8, 60, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(1000),
        new ThreadFactoryBuilder().setNameFormat("order-pool-%d").build(), // Guava，给线程命名
        new ThreadPoolExecutor.CallerRunsPolicy());
```

线程命名：用 Guava 的 `ThreadFactoryBuilder`，或自己实现 `ThreadFactory`。出问题时 jstack 能一眼看出是哪个业务的线程。

## 7.6 线程是怎么复用的

线程池里的每个线程都包在一个 **Worker** 对象里。Worker 持有一个 `Thread`，以及创建它时带来的第一个任务 `firstTask`；它本身也是一个 Runnable，线程启动后执行的是 `runWorker`：

```java
final void runWorker(Worker w) {
    Runnable task = w.firstTask;
    w.firstTask = null;
    while (task != null || (task = getTask()) != null) {   // ← 复用的秘密
        w.lock();
        try {
            beforeExecute(wt, task);   // 钩子方法
            task.run();                // 直接调 run，不是 start
            afterExecute(task, null);  // 钩子方法
        } finally {
            task = null;
            w.unlock();
        }
    }
    processWorkerExit(w, ...);         // getTask 返回 null，线程退出
}
```

- `getTask()` 从队列取任务：允许回收的线程用 `poll(keepAliveTime)`，超时返回 null，线程就退出了；否则用 `take()` 一直阻塞。这就是 keepAliveTime 的实现。
- **核心线程和非核心线程在代码里没有标记**，只按“当前数量是否 > corePoolSize”决定谁用 poll。
- **核心线程会被回收吗？** 默认不会。调 `allowCoreThreadTimeOut(true)` 后也会按 keepAliveTime 回收。
- **核心线程空闲时是什么状态？** 阻塞在 `workQueue.take()` 上。队列内部用 Condition.await，底层是 park，所以是 **WAITING**。

### 深入一层（可跳过）：ctl 与 Worker 的锁

**ctl：一个变量存两个信息**。`AtomicInteger ctl` 的高 3 位是运行状态，低 29 位是线程数。放在一起是为了用一次 CAS 同时判断和修改“状态 + 数量”，不用加锁。五种状态：

- **RUNNING**：接收新任务，处理队列任务。
- **SHUTDOWN**：调了 `shutdown()`。不接收新任务，但会把队列里的任务处理完。
- **STOP**：调了 `shutdownNow()`。不接收新任务，清空队列并返回未执行的任务，中断正在运行的线程。
- **TIDYING**：线程和任务都清空了，将调用 `terminated()` 钩子。
- **TERMINATED**：`terminated()` 执行完毕。

**Worker 为什么要继承 AQS，实现一把不可重入锁？** 用锁状态表示“是否在执行任务”。`shutdown()` 只中断能 `tryLock` 成功的线程，也就是空闲线程，不打断正在干活的。不可重入是为了防止任务里调用 `setCorePoolSize` 等方法时，线程把自己中断了。

## 7.7 异常、提交与关闭

**execute 与 submit**：

| 对比项 | execute | submit |
| --- | --- | --- |
| 参数 | Runnable | Runnable 或 Callable |
| 返回值 | 无 | Future |
| 任务抛异常后，线程 | **销毁**，线程池再建一个补上 | **继续复用** |
| 异常去哪了 | 打印到控制台 | 存进 Future，调 `get()` 时才抛出 `ExecutionException` |

所以“线程异常后销毁还是复用”，要看提交方式。用 submit 又不调 get，异常谁都看不到。线上建议在任务里自己 try-catch，或重写 `afterExecute`，或给 ThreadFactory 设置 `UncaughtExceptionHandler`。

**shutdown 与 shutdownNow**：前者温和，把队列里的任务跑完；后者强硬，对所有线程调 interrupt，并返回未执行的任务列表。两者都不阻塞，要等完全结束用 `awaitTermination(timeout)`。

**提交的任务能撤回吗？** 能。`future.cancel(false)` 可以取消还没开始的任务；`cancel(true)` 还会对正在执行的线程调 interrupt，但任务是否停下取决于它是否响应中断。也可以用 `pool.remove(runnable)` 从队列中移除。

## 7.8 参数怎么设

- **CPU 密集型**：N + 1（N 为 CPU 核数）。多的那一个用来在某线程因缺页等原因暂停时顶上。
- **IO 密集型**：2N 起步。更精确的公式是 N × (1 + 等待时间 / 计算时间)。比如一个请求 90% 时间在等数据库，8 核机器大约 8 × 10 = 80。
- 公式只是起点，需要**压测 + 监控**（队列积压、活跃线程数、拒绝次数）来调。不同业务应该用不同的线程池做隔离，避免互相拖累。

**动态修改参数**：`setCorePoolSize`、`setMaximumPoolSize` 可以在运行时调用，配合配置中心就能不重启调整线程数；队列容量是 final 的，要改得自定义队列。

需要按优先级执行任务时，可以把队列换成 `PriorityBlockingQueue`，但它是无界队列，要自己控制任务数量，防止撑爆内存。

## 7.9 项目里哪里会用到多线程

下面四个场景，基本能套到大多数业务里：

| 场景 | 做法 | 用到的工具 |
| --- | --- | --- |
| 批量数据导入（如上线前把千万级数据从数据库同步到 ES） | 分页查询，每页交给线程池一个任务，全部完成后再汇报 | 线程池 + CountDownLatch |
| 接口数据汇总（订单详情要调订单、商品、物流三个服务） | 三个互不依赖的远程调用并行发出，最后合并。总耗时从三者之和降到最慢的那一个 | CompletableFuture + 自定义线程池（见 8.2） |
| 异步处理非核心逻辑（搜索时保存搜索记录、下单后发通知） | 主流程直接返回，次要逻辑交给线程池，失败不影响主流程 | 线程池 / Spring `@Async` |
| 限流（某个耗资源的接口最多 N 个线程同时调用） | 进入方法先 `tryAcquire`，拿不到就快速失败 | Semaphore（见 6.1） |

批量导入的核心代码（业务方法名换成你自己项目里的）：

```java
int pages = (int) Math.ceil(total / (double) PAGE_SIZE);
CountDownLatch latch = new CountDownLatch(pages);
for (int p = 1; p <= pages; p++) {
    final int page = p;
    pool.execute(() -> {
        try {
            List<Item> items = itemMapper.selectPage(page, PAGE_SIZE);
            esClient.bulkIndex(items);
        } finally {
            latch.countDown();            // 即使这一页失败，也要计数，否则主线程永远等
        }
    });
}
latch.await(30, TimeUnit.MINUTES);       // 加超时，防止一直卡住
log.info("全部 {} 页导入完成", pages);
```

## 面试这样说

**问：说一下线程池的核心参数和执行原理。**

> 线程池的核心是 ThreadPoolExecutor 的 7 个参数：核心线程数、最大线程数、非核心线程的存活时间和单位、任务队列、线程工厂和拒绝策略。提交任务时，先看核心线程满没满，没满就新建核心线程执行；满了就放进队列；队列也满了，再看是否达到最大线程数，没达到就创建非核心线程执行；都满了就执行拒绝策略。拒绝策略有四种，默认 AbortPolicy 抛异常，还有 CallerRunsPolicy 由调用者线程执行、DiscardPolicy 直接丢弃、DiscardOldestPolicy 丢弃队列里最老的任务。线程能复用，是因为每个 Worker 的 run 方法里有一个循环，不停从队列里取任务执行。

**问：核心线程 5、最大线程 10、队列容量 20，一下子提交 40 个执行很久的任务，会怎样？**

> 按顺序算。前 5 个任务各新建一个核心线程执行；第 6 到 25 个进队列，把 20 个位置排满；第 26 到 30 个队列放不下，再新建 5 个非核心线程执行，线程数到了 10；第 31 到 40 个，线程和队列都满了，触发拒绝策略，默认的 AbortPolicy 抛 RejectedExecutionException。最后是 10 个线程在跑、20 个任务在排队、10 个被拒绝。注意第 26 到 30 个任务是新建的非核心线程直接拿去执行的，比队列里排着的先执行。

**问：核心线程数怎么确定？**

> 先看任务类型。CPU 密集型设成 CPU 核数加一；IO 密集型的线程大部分时间在等待，可以设成核数的两倍，或者按“核数 ×（1 + 等待时间 / 计算时间）”估算。但公式只是起点，上线前要压测，线上配合监控和动态调参。另外我们不用 Executors 创建线程池，因为它的队列或线程数是无界的，可能 OOM。

## 自测

- [ ] 不看图，说出 execute 的 4 步判断。
- [ ] 线程池的线程是怎么做到复用的？
- [ ] keepAliveTime 是怎么实现的？
- [ ] execute 和 submit 的任务抛异常，线程分别会怎样？
- [ ] 为什么不让用 Executors？
- [ ] 核心线程 2、最大线程 4、队列容量 3，连续提交 10 个执行很久的任务，从第几个开始被拒绝？
