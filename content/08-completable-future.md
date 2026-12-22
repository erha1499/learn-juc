# 单元八 Future 与 CompletableFuture

订单页要同时查用户和订单，两个结果都回来才能拼成页面。**两个 `Future` 也能并行查询。`CompletableFuture` 的优势是能提前写下结果之间的依赖，以及失败时怎么办。**

## 8.1 Future 与 FutureTask

`submit` 返回的 `Future` 是取结果的凭证。可以先提交两次，再取结果。`get()` 遇到尚未完成的任务才会等待，也可以指定超时。`isDone()` 只表示已结束，失败或取消也算。`FutureTask` 同时实现了 `Runnable` 和 `Future`，所以既能交给线程执行，又能保存结果或异常。

**先交一个任务就 `get()`，拿到结果才交第二个，会怎样？** 两次查询就被串行化了。把两次提交都放在取结果之前，线程池有空闲线程时就能并行查。不过，两个结果齐了该谁合并、一个失败了怎么处理，仍要由调用方安排。

## 8.2 并行查询与结果合并

用户查询要 1.0 秒，订单查询要 1.4 秒，合并要 0.1 秒。主线程另有 0.6 秒的独立工作。假设两次查询同时开始，忽略调度开销，下面是推算的总耗时。

| 做法 | 主线程何时做独立工作 | 耗时 |
| --- | --- | --- |
| 两次提交后立即 `get()` | 等 1.4 秒，合并后再做 | 2.1 秒 |
| 同样用 `Future`，延后 `get()` | 先做，等到 1.4 秒再合并 | 1.5 秒 |
| `thenCombine` 登记合并动作 | 先做，再 `join()` 等页面 | 1.5 秒 |

**哪一步省下了 0.6 秒？** 独立工作和查询重叠了。后两种写法一样快，区别在于第三种可以让两个结果就绪时自动触发合并。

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

doOtherWork();              // 0.6 秒，和两个查询没有依赖
Page page = pageF.join();   // 结果未就绪，仍会等待
```

这里 `supplyAsync` 提交查询，`thenCombine` 等两个查询都成功才合并，`exceptionally` 在链路失败时返回兜底页面。假设线程池正常接收任务，主线程在第 0.6 秒调用 `join()`，还要再等 0.9 秒。

[演示 · Future 立即 get()：主线程干等 1.4 秒，总耗时 2.1 秒](https://erha1499.github.io/learn-juc/#demo-cf)

> - **立即 get** 提交两个查询 → main 阻塞等待 1.4 秒 → 合并后再做其他工作，总计 2.1 秒

下面这次执行中，最后查完订单的 `pool-2` 接着合并。对照上图，留意主线程那段 0.6 秒的工作移到了哪里。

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
| 观察结果 | `whenComplete((r, ex) -> ...)` | 成功和失败时都执行，回调正常返回时保留原结果 |
| 取结果 | `join()` / `get()` | `get()` 抛受检异常须显式处理，`join()` 抛未受检的 `CompletionException` |

**谁执行回调？** 不带 `Async` 的后续动作可能由完成前一步的线程执行，登记时结果已经就绪也可能由登记线程执行，不能依赖固定线程名。需要把耗时操作交给指定池时，用 `thenApplyAsync(fn, pool)` 等显式传入执行器。

## 8.4 异常处理

**订单服务失败，`join()` 会抛异常还是拿到空页面？** 在 8.2 节的代码里，合并函数不会执行。异常沿链传给 `exceptionally`，它成功返回 `Page.empty()`，所以最后拿到的是空页面。去掉兜底，对失败的页面任务调用 `join()` 才会抛出 `CompletionException`。业务需要分清“没有订单”和“查询失败”时，应保留失败状态。

**三个查询中一个先失败，`allOf` 会马上返回吗？** 它要等全部结束。若有任务失败，汇总任务也会异常完成。全部成功时，`allOf(f1, f2, f3).join()` 只表示等齐了，具体结果仍要从各个任务取。若只想记录错误并向上传递，可用正常返回的 `whenComplete` 记录日志。

## 8.5 为什么要自定义线程池

调用 `CompletableFuture.supplyAsync` 时不传自定义线程池，会出什么问题？

**阻塞查询占住共享池时，其他任务也会排队。** 在 JDK 8、17 中，未指定执行器的 `supplyAsync` 通常用公共的 `ForkJoinPool.commonPool()`。公共池并行度不足 2 时，默认会为每个任务新建线程。慢查询应按下游容量设置独立的有界线程池并处理拒绝。

**换了自定义池就安全了吗？** 假设固定池只有两个线程，两个父任务各占一个线程，又把子任务放进同一个池的队列，随后都调用 `join()`。两个工作线程都在等待，子任务永远轮不到执行。可以改用 `thenCompose` 表达依赖，让父任务返回后腾出线程，也可以把阻塞任务隔离到另一个池。

### 深入一层（可跳过）：后续动作是怎么被触发的

`CompletableFuture` 内部有两个核心字段：`volatile Object result`（保存结果或异常）和 `volatile Completion stack`（保存依赖它的后续回调，用 CAS 压栈维护的无锁链表）。注册 `thenApply` 时，若 `result` 已就绪就直接执行，否则把回调压入 `stack`；任务完成时先用 CAS 写入 `result`，再调用 `postComplete()` 依次弹出并触发后续回调。本质上依然是“volatile + CAS”的无锁套路。

## 面试这样说

**问：CompletableFuture 和 Future 有什么区别？**

> Future 允许我先提交任务，稍后再取结果。CompletableFuture 还能把“结果出来后做什么”交给程序调度。比如查用户和订单可以同时发起，用 thenCombine 合并，用 exceptionally 兜底。若还要根据用户去异步查权限，就用 thenCompose 串起来。最后需要同步拿结果时，join 仍可能等待。

**问：把 get 换成 join 就不阻塞了吗？**

> 两者拿不到结果时都可能等。get 需要处理受检异常，也有超时版本。join 遇到任务失败通常抛出未受检的 CompletionException。减少等待要看哪些工作能并行、在哪里真正需要结果。

**问：什么时候选 thenCompose，什么时候选 thenCombine？**

> 先看两个请求能不能同时发。如果查权限依赖上一步返回的用户，就用 thenCompose 接着发异步请求。如果用户和订单可以各查各的，就先都发出去，用 thenCombine 合并两个结果。

## 自测

- [ ] Future 有哪些不足？CompletableFuture 各用什么方法解决？
- [ ] thenApply 和 thenCompose 的区别？
- [ ] exceptionally、handle、whenComplete 的区别？
- [ ] 为什么要给 CompletableFuture 传自定义线程池？
- [ ] 订单查询的例子里，普通 Future 能做到 1.5 秒吗？那为什么还要用 thenCombine？
