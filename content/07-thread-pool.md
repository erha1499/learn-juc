# 单元七 线程池

线程池本质上是一个**生产者-消费者模型**：调用方提交任务进阻塞队列，池里的工作线程在循环中不停取任务执行，从而实现线程复用。

单元一讲过，Java 平台线程对应内核线程，频繁创建和销毁成本很高。本单元看 `ThreadPoolExecutor` 如何复用线程、安排任务排队或拒绝，以及工程中如何配置参数。

## 7.1 为什么用线程池

直接不停 `new Thread()` 来跑任务会有什么问题？建线程贵、来不及响应，并发一高还会拖垮机器。线程池从三方面解决它：

- **降低资源消耗**：线程执行完任务不销毁而是留下来复用，避开反复创建和销毁内核线程的系统开销（见单元一）。
- **提高响应速度**：任务到达时可以直接交给现成线程，不必临时申请创建。
- **可控与兜底**：统一限制最大并发数、用队列缓冲突发流量、过载时走拒绝策略，防止无节制 `new Thread` 耗尽内存和 CPU。

## 7.2 七个参数与基本写法

**自定义线程池统一通过 `ThreadPoolExecutor` 构造器的 7 个参数控制线程规模、缓冲队列、线程命名和拒绝策略。**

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
| `corePoolSize` | 核心线程数，默认空闲时也不回收 | 常开的窗口 |
| `maximumPoolSize` | 最大线程数（核心 + 非核心） | 最多能开的窗口 |
| `keepAliveTime` + `unit` | 非核心线程空闲多久后销毁 | 临时窗口闲多久后关闭 |
| `workQueue` | 存放等待任务的阻塞队列 | 等候区的座椅 |
| `threadFactory` | 创建线程的工厂，用来设线程名、是否守护等 | 给柜员发工牌 |
| `handler` | 线程数和队列都满时的拒绝策略 | 等候区也满了怎么办 |

创建好线程池后，调用 `execute(Runnable)` 提交不需要返回值的任务，或调用 `submit(...)` 提交需要通过 `Future`（异步获取结果的凭证，见单元八）取结果的任务（两者区别见 7.7 节）：

```java
pool.execute(() -> System.out.println("run by " + Thread.currentThread().getName()));
Future<Integer> f = pool.submit(() -> 1 + 1);
```

## 7.3 任务提交流程

向线程池提交一个任务时，它是立刻新建线程执行，还是先放进队列？

**优先用核心线程；核心线程满了先放进队列，队列也满了才建非核心线程，最后才走拒绝策略。**

`execute(task)` 的四步判断顺序：

1. 当前线程数 < `corePoolSize` → **新建核心线程**执行该任务（未达到核心数前优先把常驻线程预热补齐，即使已有核心线程空闲也会新建）。
2. 否则，尝试把任务**放入队列**。
3. 队列满了 → 若线程数 < `maximumPoolSize`，**新建非核心线程**直接执行这个新任务。
4. 线程数也已达到上限 → **执行拒绝策略**。

假设核心线程数为 2、最大线程数为 4、队列容量为 3。连续提交 5 个耗时较长的任务：前 2 个由核心线程执行，第 3 到 5 个进队列等待。**如果此时还没有任务完成，第 6、7 个任务会各自新建非核心线程立刻执行，第 8 个触发拒绝策略。**

[演示 · 核心 2、队列 3、最大 4：8 个任务如何分配？](https://erha1499.github.io/learn-juc/#demo-pool)

![ThreadPoolExecutor.execute 的判断流程 · 3 个判断，4 种结果](img/thread-pool.png)

> - **分配顺序** #1~#2 建核心线程 → #3~#5 进队列 → #6~#7 扩非核心线程 → #8 触发拒绝策略

容易搞反的一点是**先进队列，队列满后才扩到最大线程数**。因此如果配了无界队列，`maximumPoolSize` 形同虚设。这种设计偏向 CPU 密集型任务——CPU 核数有限，线程超过核数只会增加切换开销，不如先缓冲排队；而部分 Web 容器（如 Tomcat）面对大量等 IO 的请求，会改写成“先扩到最大线程，再进队列”。

### 深入一层（可跳过）：入队后的二次检查

任务成功入队后，`execute` 还会再检查一次：若线程池已关闭（调用过 `shutdown`，见 7.7 节），就把任务移出队列并拒绝；若当前线程数是 0，就补建一个非核心线程来消费队列。

这也是 `corePoolSize` 允许设为 0 的原因：任务先入队，二次检查发现工作线程为 0 便补建一个线程处理；不过在队列很大时，就只有这一个线程干活，空闲超时后线程数又回到 0。

## 7.4 四种拒绝策略

**线程数和队列同时打满时，新任务交给 `RejectedExecutionHandler` 处理，默认策略是直接抛出异常。**

| 策略 | 行为 | 适用场景 |
| --- | --- | --- |
| `AbortPolicy`（默认） | 抛出 `RejectedExecutionException` | 需要调用方立刻感知过载 |
| `CallerRunsPolicy` | 由提交任务的线程自己执行 | 尽量不丢任务，借此给提交方降速 |
| `DiscardPolicy` | 静默丢弃新任务 | 允许丢弃的次要统计或日志 |
| `DiscardOldestPolicy` | 丢掉队头最老的任务，再重试提交 | 新数据比旧数据更有价值 |

选用 `CallerRunsPolicy` 时要注意权衡：它自带“反压”效果（提交方忙着跑任务，自然来不及继续提交），但如果提交方是处理 Web 请求的线程或主线程，一个慢任务会堵住整条链路，拖慢接口响应。遇到重要且不能堵住主流程的任务，可以自定义拒绝策略，把溢出的任务持久化到数据库或消息队列（MQ）稍后补偿。

[演示 · CallerRunsPolicy：打满后提交线程自己跑，形成反压](https://erha1499.github.io/learn-juc/#demo-pool-caller)

> - **反压过程** 线程与队列全满 → main 亲自执行 #8 → 停止提交让工作线程消化队列 → 恢复提交

## 7.5 阻塞队列与内置线程池

线程池靠阻塞队列缓冲任务。先看阻塞队列怎么存取，再看为什么线上不建议直接用 `Executors` 的内置工厂方法。

**阻塞队列（`BlockingQueue`）** 是线程安全的队列，特点是队列空时取元素的线程可以等待，队列满时放元素的线程也可以等待。它的入队与出队方法按“满/空时的行为”分为四组：

| 放 / 取 | 队列满或空时的行为 |
| --- | --- |
| `add` / `remove` | 直接抛异常 |
| `offer` / `poll` | 立刻返回 `false` / `null`（`execute` 入队用 `offer`，队列满时不阻塞提交者） |
| `put` / `take` | 一直阻塞等待 |
| `offer(e, timeout)` / `poll(timeout)` | 等待指定时间，超时返回 `false` / `null` |

线程池常用的几种阻塞队列：

| 队列 | 特点 | 常见使用处 |
| --- | --- | --- |
| `ArrayBlockingQueue` | 数组实现，有界，一把锁 | 自定义线程池常用 |
| `LinkedBlockingQueue` | 链表，默认容量 `Integer.MAX_VALUE`（近乎无界），读写两把锁 | `FixedThreadPool`、`SingleThreadExecutor` |
| `SynchronousQueue` | 不存任务，放一个必须等一个取走 | `CachedThreadPool` |
| `DelayedWorkQueue` | 按延迟时间排序的堆，无界 | `ScheduledThreadPool` |
| `PriorityBlockingQueue` | 按优先级排序的堆，无界 | 需要按优先级消费任务 |

**为什么不推荐用 `Executors` 内置线程池**：`Executors` 提供了几种快捷工厂方法，但把队列或线程数上限隐藏掉了：

- `FixedThreadPool`（固定线程数）、`SingleThreadExecutor`（单线程顺序执行）：队列默认近乎无界，请求堆积会耗尽堆内存导致 **OOM**。
- `CachedThreadPool`（按需弹性扩缩）：最大线程数是 `Integer.MAX_VALUE`，高并发下无限建线程同样导致 **OOM**。
- `ScheduledThreadPool`（定时与延迟任务）：队列无界，隐患相同。

推荐写法是直接 `new ThreadPoolExecutor(...)`，明确指定有界队列、拒绝策略和带业务前缀的线程名（排查问题时 `jstack` 一眼就能定位是哪个业务池的线程）：

```java
AtomicInteger seq = new AtomicInteger(1);
ThreadPoolExecutor pool = new ThreadPoolExecutor(
        4, 8, 60, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(1000),
        r -> new Thread(r, "order-pool-" + seq.getAndIncrement()),
        new ThreadPoolExecutor.CallerRunsPolicy());
```

如果项目已引入 Guava，也可以用 `ThreadFactoryBuilder` 来配置线程名和守护标志。

## 7.6 线程复用与回收原理

线程池里的线程执行完一个任务后，为什么不会退出，还能接着跑下一个任务？**因为每个工作线程启动后，都在 `runWorker` 的循环里不断从队列取任务并直接调用 `task.run()`。**

线程池把每个工作线程包装成一个 **`Worker`** 对象。`Worker` 持有线程本身和创建时顺带接手的第一个任务 `firstTask`，自身也实现了 `Runnable`，启动后执行 `runWorker`：

```java
final void runWorker(Worker w) {
    Thread wt = Thread.currentThread();
    Runnable task = w.firstTask;
    w.firstTask = null;
    while (task != null || (task = getTask()) != null) {   // 线程复用的核心循环
        w.lock();
        try {
            beforeExecute(wt, task);   // 留给子类扩展的空方法（钩子方法）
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

- **`keepAliveTime` 的实现**：`getTask()` 从队列取任务。允许回收的线程调用 `workQueue.poll(keepAliveTime, unit)`，超时拿不到任务就返回 `null`，跳出 `while` 循环并销毁线程；不允许回收的线程调用 `workQueue.take()` 一直阻塞等待。
- **核心与非核心没有静态标签**：代码里并不记录“哪个线程是核心线程”，只看当前总线程数是否大于 `corePoolSize`，大于就走 `poll` 超时淘汰。
- **核心线程能否回收**：默认不回收；调用 `allowCoreThreadTimeOut(true)` 后，核心线程空闲超时同样会回收。
- **空闲核心线程处于什么状态**：阻塞在 `workQueue.take()` 上。阻塞队列内部用的是 `Condition.await()`，底层是 `LockSupport.park()`，因此状态为 **WAITING**。

[演示 · runWorker 循环：工作线程怎样复用与超时回收？](https://erha1499.github.io/learn-juc/#demo-pool-reuse)

> - **复用与回收** 跑完取队列下一个任务 → 队列空且超核心数走 poll 超时退出 → 降到核心数走 take 常驻

### 深入一层（可跳过）：ctl 与 Worker 的锁

**`ctl`：一个变量同时记录状态与数量**。`AtomicInteger ctl` 的高 3 位存线程池运行状态，低 29 位存有效线程数。合在一个整型里，就能用一次 CAS 同时校验并修改“状态 + 数量”，免去加锁。五种运行状态依次为：

- **RUNNING**：正常接收新任务并处理队列里的任务。
- **SHUTDOWN**：调用 `shutdown()` 后进入；不再收新任务，但会把队列里已有任务跑完。
- **STOP**：调用 `shutdownNow()` 后进入；不收新任务、清空队列并返回未执行任务，同时中断正在运行的线程。
- **TIDYING**：所有任务和工作线程均已清空，准备执行 `terminated()` 钩子。
- **TERMINATED**：`terminated()` 执行完毕，线程池彻底终止。

**`Worker` 为什么继承 AQS 实现一把不可重入锁？** 这把锁用来标识线程“是否正在干活”。`shutdown()` 只会中断能 `tryLock()` 成功的空闲线程，不打断正在执行的任务；做成不可重入，是为了防止任务内部调用 `setCorePoolSize` 等控制方法时误把自己中断。

## 7.7 异常、提交与关闭

向线程池提交任务有 `execute` 和 `submit` 两种方式。任务抛出未捕获异常时，执行它的线程会销毁还是继续复用？

**`execute` 会销毁该线程并补建新的；`submit` 会把异常收进 `Future`，线程继续复用（但忘了调 `get()` 就会吞掉异常）。**

| 对比项 | `execute` | `submit` |
| --- | --- | --- |
| 参数 | `Runnable` | `Runnable` 或 `Callable` |
| 返回值 | 无 | `Future` |
| 任务抛异常后，线程 | **销毁**，线程池再新建一个补上 | **继续复用** |
| 异常去向 | 直接输出到控制台 / 异常处理器 | 封装进 `Future`，调用 `get()` 时才抛 `ExecutionException` |

使用 `submit` 时如果忘了调用 `get()`，异常会静默消失。线上实践通常在任务内部做好 `try-catch`，或重写 `afterExecute`，或给 `ThreadFactory` 设置 `UncaughtExceptionHandler`。

**关闭线程池**：`shutdown()` 温和关闭，不再接收新任务但跑完队列里的存量任务；`shutdownNow()` 强硬关闭，中断所有工作线程并返回队列里尚未执行的任务列表。两者都不会阻塞等待，需要等待彻底退出时配合 `awaitTermination(timeout, unit)`。

**取消已提交的任务**：通过 `submit` 拿到的 `future.cancel(false)` 可以取消还没开始执行的任务；`cancel(true)` 还会向正在执行的线程发 `interrupt()`（任务能否停下取决于是否响应中断）。也可以用 `pool.remove(runnable)` 把尚未执行的任务从队列移除。

## 7.8 参数怎么设

**线程数没有万能公式：先按任务偏向计算还是偏向等待估一个起点，再通过压测与线上监控微调。**

- **CPU 密集型**：`N + 1`（N 为 CPU 核数）。多出的 1 个线程用于在某个线程偶发缺页或短暂停顿时顶上。
- **IO 密集型**：可从 `2N` 起步，或按公式 `N × (1 + 等待时间 / 计算时间)` 估算。例如一个请求 90% 时间在等数据库、10% 在做计算（比值为 9），8 核机器估算起点约为 `8 × (1 + 9) = 80`。
- **压测与隔离**：公式只能定初值，上线前需压测并持续监控队列积压、活跃线程数和拒绝次数。不同业务之间应使用独立线程池隔离，避免一个慢接口拖垮全局。

**动态调参**：`setCorePoolSize` 和 `setMaximumPoolSize` 支持在运行时调用，配合配置中心即可不重启调整线程数；JDK 自带阻塞队列的容量大多是 `final` 的，要动态改队列长度需自定义队列。若任务需要按优先级执行，可换成 `PriorityBlockingQueue`，但它是无界队列，必须由业务侧限制提交总量以防撑爆内存。

## 7.9 工程中的常见并发场景

**实际后端开发中，线程池主要用在批量任务并行处理、非核心逻辑异步解耦，以及多接口并行汇总三类场景。**

| 场景 | 做法 | 常用组合 |
| --- | --- | --- |
| 批量数据导入（如将大表数据同步到 Elasticsearch） | 分页查询，每页作为一个任务交给线程池，全部完成后汇总 | 线程池 + `CountDownLatch` |
| 非核心逻辑异步化（如下单后发通知、记操作日志） | 主流程直接返回，耗时次要逻辑交给线程池，失败不影响主链路 | 线程池 / Spring `@Async` |
| 接口聚合查询（如订单页同时查用户、商品、物流） | 多个互不依赖的远程调用并行发出，总耗时由之和降到最慢那一个 | 线程池 + `CompletableFuture`（见单元八） |

以常见的分页同步业务为例（省略了 Spring/MyBatis 的 Mapper 和客户端注入声明），核心骨架如下：

```java
int pages = (int) Math.ceil(total / (double) PAGE_SIZE);
CountDownLatch latch = new CountDownLatch(pages);
for (int p = 1; p <= pages; p++) {
    final int page = p;
    pool.execute(() -> {
        try {
            List<Item> items = itemMapper.selectPage(page, PAGE_SIZE);
            esClient.bulkIndex(items);    // 批量写入 Elasticsearch
        } finally {
            latch.countDown();            // 单页失败也要减数，防止主线程一直等
        }
    });
}
latch.await(30, TimeUnit.MINUTES);        // 加超时兜底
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
