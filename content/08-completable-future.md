# 单元八 Future 与 CompletableFuture

用 CompletableFuture 可以提前安排好“结果出来后做什么”。主线程能先做自己的事，直到需要结果时才等待。

单元七里，调用 `submit` 提交任务会拿到一个 Future。现在要同时发起两个查询，等它们都完成后合并结果。如果主线程还有别的工作，什么时候调用 `get()` 合适？

## 8.1 Future 与 FutureTask

- `Callable` 是“有返回值的任务”，`Future` 是“拿结果的凭证”。提交 Callable 到线程池就拿到一个 Future。
- Future 的方法：`get()`（阻塞等结果）、`get(timeout)`、`isDone()`、`cancel(mayInterrupt)`、`isCancelled()`。
- **FutureTask** 同时实现了 Runnable 和 Future，所以既能交给线程执行，又能拿结果。

**Future 的不足**：

1. `get()` 是阻塞的，只能主动去等或轮询 `isDone()`。
2. 无法表达“A 完成后拿结果做 B”这种链式依赖。
3. 无法组合多个 Future，比如“等全部完成”或“任一完成”。
4. 没有异常回调。

## 8.2 一个任务依赖另外两个

订单详情页要同时查用户信息和订单列表。两个查询互不依赖，可以并行，都完成后再拼成一页：

```java
ExecutorService pool = new ThreadPoolExecutor(...);   // 自定义线程池

CompletableFuture<User> userF =
        CompletableFuture.supplyAsync(() -> userService.get(id), pool);
CompletableFuture<List<Order>> orderF =
        CompletableFuture.supplyAsync(() -> orderService.list(id), pool);

// pageF 依赖 userF 和 orderF：两个并行，都完成后合并
CompletableFuture<Page> pageF = userF
        .thenCombine(orderF, (user, orders) -> new Page(user, orders))
        .exceptionally(ex -> {
            log.error("build page failed", ex);
            return Page.empty();
        });

Page page = pageF.join();

// 更多个任务时用 allOf
CompletableFuture.allOf(f1, f2, f3).join();   // allOf 本身返回 Void，结果要各自 join
```

`supplyAsync` 把查询提交到线程池，立刻返回一个 CompletableFuture，不等结果。`thenCombine` 登记“两个都完成后做什么”，`exceptionally` 登记“出错了返回什么”。直到最后 `join`，主线程才真正停下来等。

假设两次查询并行执行，较慢的那次用时 1.4 秒，合并结果还需要 0.1 秒。主线程另有 0.6 秒的独立工作。让它在查询期间做完这件事，示例里的总耗时就从 2.1 秒缩短到 1.5 秒。**省下的时间来自工作重叠。** 用 Future 也可以先做这件事，再调用 `get()`。

[演示 · 两个查询都在跑，主线程在做什么？](https://erha1499.github.io/learn-juc/#demo-cf)

> - **立即 get** 等待查询 1.4 秒 → 合并后再做其他工作 → 2.1 秒完成
> - **登记回调** 先做其他工作 → 等待查询和合并完成 → 1.5 秒完成

## 8.3 常用 API

上面用到的方法，和其他常用的放在一起。CompletableFuture 同时实现了 `Future` 和 `CompletionStage`，后者就是定义这些“完成后做什么”方法的接口。创建方式：`supplyAsync(supplier, executor)`（有返回值）、`runAsync(runnable, executor)`（无返回值）、`completedFuture(value)`。

| 场景 | 方法 | 说明 |
| --- | --- | --- |
| 结果转换 | `thenApply(fn)` | 拿上一步结果，返回新结果（类似 map） |
| 消费结果 | `thenAccept(consumer)` / `thenRun(runnable)` | 前者拿结果无返回，后者不拿结果 |
| 串联两个异步任务 | `thenCompose(fn)` | fn 返回一个新的 CompletableFuture（类似 flatMap） |
| 合并两个独立任务 | `thenCombine(other, bifn)` | 两个都完成后合并结果 |
| 等多个 | `allOf(cfs...)` / `anyOf(cfs...)` | 全部完成 / 任一完成 |
| 异常兜底 | `exceptionally(fn)` | 只在异常时触发，返回默认值 |
| 统一处理 | `handle((r, ex) -> ...)` | 正常和异常都触发，可以改结果 |
| 观察结果 | `whenComplete((r, ex) -> ...)` | 都触发，但**不改变**结果（常用于打日志） |
| 取结果 | `join()` / `get()` | join 抛未受检 `CompletionException`，get 抛受检异常 |

**带 Async 后缀和不带的区别**：`thenApply` 由完成上一步的线程接着执行（如果注册时上一步已完成，就由当前调用线程执行）；`thenApplyAsync` 会把这一步重新提交到线程池。

## 8.4 异常处理

- 异常会沿着链向后传播：中间的 thenApply 不会执行，直到遇到 `exceptionally`/`handle`/`whenComplete`。
- 在回调里拿到的异常通常被包成了 `CompletionException`，用 `ex.getCause()` 取真实异常。
- 常见坑：异步任务抛了异常，但没人 join，也没挂 exceptionally，异常就静默消失了。
- `allOf` 中任一任务失败，整体就是异常完成。如果希望“一个失败就快速失败”，可以在每个子任务的 exceptionally 里去 `completeExceptionally` 一个总的 future。

## 8.5 为什么要自定义线程池

- 不传 executor 时用 `ForkJoinPool.commonPool()`，它是**全 JVM 共享**的，默认大小是 CPU 核数 - 1。`parallelStream` 也用它。
- 业务任务多是 IO 型（调接口、查库），几个慢调用就能占满 commonPool，拖慢所有用它的代码。
- 自定义线程池可以按业务隔离、按 IO 密集型设大小、设拒绝策略、给线程命名。
- 另一个坑：**父任务和子任务用同一个线程池**，父任务占满线程并 join 子任务，子任务在队列里永远拿不到线程，形成死锁。父子任务要用不同的线程池。

### 深入一层（可跳过）：后续动作是怎么被触发的

CompletableFuture 内部有两个关键字段：`volatile Object result`（结果或异常）和 `volatile Completion stack`（依赖它的后续动作，一个用 CAS 压栈的链表）。调用 thenApply 时，如果结果已经有了就直接执行；否则把动作压入 stack。任务完成时 CAS 写入 result，再调 `postComplete()` 依次弹出并触发后续动作。这也是“volatile + CAS”套路。

## 面试这样说

**问：CompletableFuture 和 Future 有什么区别？**

> Future 只能通过 get 阻塞等结果，没法表达任务之间的依赖，也没法组合多个任务。CompletableFuture 实现了 Future 和 CompletionStage，可以注册回调，用 thenApply、thenCompose 串联任务，用 thenCombine、allOf 并联任务，用 exceptionally、handle 处理异常，整个过程不阻塞。我在项目里用它并行调用多个服务再汇总数据。使用时要传自定义线程池，因为默认的 ForkJoinPool.commonPool 是全局共享的，线程数只有核数减一，IO 任务容易把它占满。

## 自测

- [ ] Future 有哪些不足？CompletableFuture 各用什么方法解决？
- [ ] thenApply 和 thenCompose 的区别？
- [ ] exceptionally、handle、whenComplete 的区别？
- [ ] 为什么要给 CompletableFuture 传自定义线程池？
