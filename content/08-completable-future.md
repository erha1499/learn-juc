# 单元八 Future 与 CompletableFuture

`CompletableFuture` 允许提前登记“结果出来后做什么”的回调，让多个异步任务自动串联或合并，主线程直到真正需要结果时才等待。

单元七里，调用 `submit` 提交任务会拿到一个 `Future`。如果业务要同时发出多个异步查询、等它们全部完成后汇总结果，同时主线程还有别的活要干，只靠 `Future` 写起来会很别扭。本单元看 `CompletableFuture` 如何编排异步任务。

## 8.1 Future 与 FutureTask

**`Future` 代表异步任务的结果凭证，但只能阻塞调用 `get()` 取值，无法表达任务之间的链式依赖与组合。**

- `Callable` 是“有返回值的任务”，`Future` 是“取结果的凭证”；把 `Callable` 提交到线程池就会拿到一个 `Future`。
- 常用方法包括 `get()`（阻塞等结果）、`get(timeout, unit)`（限时等待）、`isDone()`（是否完成）以及 `cancel(mayInterrupt)`（取消任务，见 7.7 节）。
- **`FutureTask`** 同时实现了 `Runnable` 和 `Future`，既能直接交给线程或线程池执行，又能用来取结果。

`Future` 的四个局限：

1. `get()` 是阻塞的，调用方只能干等或循环轮询 `isDone()`。
2. 无法声明“任务 A 完成后，自动拿它的结果去跑任务 B”的链式依赖。
3. 无法方便组合多个 `Future`（如等全部完成，或任一完成即返回）。
4. 没有内置的异常回调机制。

## 8.2 并行查询与结果合并

以订单详情页为例：同时查用户信息和订单列表，两个远程调用互不依赖，想并行查完后再拼成页面对象。用 `CompletableFuture` 可以这样写：

```java
ExecutorService pool = new ThreadPoolExecutor(...);   // 自定义线程池

CompletableFuture<User> userF =
        CompletableFuture.supplyAsync(() -> userService.get(id), pool);
CompletableFuture<List<Order>> orderF =
        CompletableFuture.supplyAsync(() -> orderService.list(id), pool);

// 两个查询并行执行，都完成后合并结果；出错时返回兜底页面
CompletableFuture<Page> pageF = userF
        .thenCombine(orderF, (user, orders) -> new Page(user, orders))
        .exceptionally(ex -> {
            log.error("build page failed", ex);
            return Page.empty();
        });

Page page = pageF.join();
```

`supplyAsync` 把任务提交给线程池并立刻返回 `CompletableFuture`，不阻塞当前线程；`thenCombine` 提前登记合并动作，`exceptionally` 登记异常兜底，直到最后调用 `join()` 主线程才真正停下来等。

如果要同时等待超过两个独立任务（例如 3 个异步查询 `f1`、`f2`、`f3`），可以用 `CompletableFuture.allOf(f1, f2, f3).join()` 等它们全部完成，再分别对各自的 `CompletableFuture` 调用 `join()` 取结果。

假设用户服务耗时 1.0 秒、订单服务耗时 1.4 秒、合并结果需要 0.1 秒，主线程另有 0.6 秒的独立工作。如果先用 `Future` 依次 `get()`，和用 `CompletableFuture` 提前登记回调相比，总耗时各是多少？

**立即 `get()` 要 2.1 秒，登记回调只要 1.5 秒。** 前者让主线程白等了 1.4 秒才去做独立工作；后者让主线程先做完 0.6 秒的工作再等待，而且最后查完的线程（`pool-2`）会顺手完成合并。（单纯为了不阻塞独立工作，`Future` 也能把 `get()` 挪到独立工作之后，但无法把合并步骤挂给工作线程自动接力。）

[演示 · Future 立即 get()：主线程干等 1.4 秒，总耗时 2.1 秒](https://erha1499.github.io/learn-juc/#demo-cf)

> - **立即 get** 提交两个查询 → main 阻塞等待 1.4 秒 → 合并后再做其他工作，总计 2.1 秒

改用 `CompletableFuture` 提前登记合并回调后，主线程不必干等，时间线立刻压缩：

[演示 · CompletableFuture 登记回调：主线程先干活，总耗时 1.5 秒](https://erha1499.github.io/learn-juc/#demo-cf-async)

> - **登记回调** thenCombine 只登记不等 → main 先做 0.6 秒其他工作 → pool-2 顺手合并，总计 1.5 秒

## 8.3 常用 API

**`CompletableFuture` 同时实现了 `Future` 和 `CompletionStage`，常用方法按用途分为“任务编排”和“异常处理与取结果”两组。**

创建方式有三种：`supplyAsync(supplier, executor)`（有返回值）、`runAsync(runnable, executor)`（无返回值）和 `completedFuture(value)`（包装已有结果）。

**串联与组合**：

| 场景 | 方法 | 说明 |
| --- | --- | --- |
| 结果转换 | `thenApply(r -> ...)` | 拿上一步结果，返回新的普通值 |
| 消费结果 | `thenAccept(r -> ...)` / `thenRun(() -> ...)` | 前者拿结果无返回，后者不拿结果 |
| 串联异步任务 | `thenCompose(r -> asyncTask(r))` | 拿上一步结果，返回一个新的 `CompletableFuture` 并展平 |
| 合并两个独立任务 | `thenCombine(other, (r1, r2) -> ...)` | 两个都完成后合并两者的结果 |
| 等待多个任务 | `allOf(cfs...)` / `anyOf(cfs...)` | 全部完成 / 任一完成即返回 |

注意区分 **`thenApply` 和 `thenCompose`**：如果回调函数返回普通对象（例如 `user -> user.getName()`），用 `thenApply`；如果回调函数本身又发起一次异步调用、返回新的 `CompletableFuture`（例如 `user -> queryOrdersAsync(user)`），用 `thenApply` 会套出 `CompletableFuture<CompletableFuture<T>>`，需要用 `thenCompose` 把它“拍平”成一层（类似 Stream API 的 `map` 与 `flatMap`）。

**异常处理与取结果**：

| 场景 | 方法 | 说明 |
| --- | --- | --- |
| 异常兜底 | `exceptionally(ex -> ...)` | 仅在异常时触发，返回默认值 |
| 统一处理 | `handle((r, ex) -> ...)` | 正常与异常都触发，可改写结果 |
| 观察结果 | `whenComplete((r, ex) -> ...)` | 正常与异常都触发，但**不改变**原结果（常用于打日志） |
| 取结果 | `join()` / `get()` | `get()` 抛受检异常须显式处理，`join()` 抛未受检的 `CompletionException` |

**带 `Async` 后缀与不带的区别**：`thenApply` 由完成上一步的线程顺手接着跑（若注册时上一步已经结束，则由当前调用线程直接跑）；`thenApplyAsync` 会把这一步重新提交到线程池执行。

## 8.4 异常处理

异步链条中途抛了异常，后面的回调还会执行吗？不处理异常又会怎样？

- **沿链传播**：某一步抛异常后，后面的 `thenApply`、`thenAccept` 不会执行，异常直接传给后续的 `exceptionally`、`handle` 或 `whenComplete`。
- **拆包真实异常**：回调里拿到的异常通常包了一层 `CompletionException`，需通过 `ex.getCause()` 获取原始异常。
- **防吞异常**：提交异步任务后如果既不 `join()` 也不挂异常回调，异常不会打印出来。
- **`allOf` 的快速失败**：`allOf` 默认会等所有子任务都结束后才对外抛出异常。如果希望任一子任务失败就立刻终止等待，可以新建一个汇总的 `CompletableFuture`，在各子任务的 `exceptionally` 里调用它的 `completeExceptionally(ex)` 主动触发失败。

## 8.5 为什么要自定义线程池

调用 `CompletableFuture.supplyAsync` 时不传自定义线程池，会出什么问题？

**它会默认使用全 JVM 共享的 `ForkJoinPool.commonPool()`，线程数很少，几个慢 IO 调用就可能把它占满。**

- **避免拖垮全局池**：`ForkJoinPool.commonPool()` 是 JDK 内置的全局默认线程池（集合并行流 `parallelStream` 也共用它），默认线程数只有 `CPU 核数 - 1`。业务里的远程调用、查数据库大多耗时在等 IO，几个慢接口就能把公共池占满，连带拖慢整个进程里其他依赖它的代码。
- **按业务隔离与调参**：自定义线程池能按 IO 密集型配置线程数、设置独立队列与拒绝策略，并给线程加上业务前缀方便排查。
- **父子任务不要共用同一个线程池**：如果父任务把线程池的所有线程占满，又在内部 `join()` 等待自己提交的子任务，子任务排在队列里永远分不到线程，就会形成**线程饥饿死锁**。父子任务必须隔离到不同线程池。

### 深入一层（可跳过）：后续动作是怎么被触发的

`CompletableFuture` 内部有两个核心字段：`volatile Object result`（保存结果或异常）和 `volatile Completion stack`（保存依赖它的后续回调，用 CAS 压栈维护的无锁链表）。注册 `thenApply` 时，若 `result` 已就绪就直接执行，否则把回调压入 `stack`；任务完成时先用 CAS 写入 `result`，再调用 `postComplete()` 依次弹出并触发后续回调。本质上依然是“volatile + CAS”的无锁套路。

## 面试这样说

**问：CompletableFuture 和 Future 有什么区别？**

> Future 只能通过 get 阻塞等结果，没法表达任务之间的依赖，也没法组合多个任务。CompletableFuture 实现了 Future 和 CompletionStage，可以注册回调，用 thenApply、thenCompose 串联任务，用 thenCombine、allOf 并联任务，用 exceptionally、handle 处理异常，整个过程不阻塞。我在项目里用它并行调用多个服务再汇总数据。使用时要传自定义线程池，因为默认的 ForkJoinPool.commonPool 是全局共享的，线程数只有核数减一，IO 任务容易把它占满。

## 自测

- [ ] Future 有哪些不足？CompletableFuture 各用什么方法解决？
- [ ] thenApply 和 thenCompose 的区别？
- [ ] exceptionally、handle、whenComplete 的区别？
- [ ] 为什么要给 CompletableFuture 传自定义线程池？
