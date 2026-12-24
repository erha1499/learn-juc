# 单元八 Future 与 CompletableFuture

订单页要查用户和订单，两个结果都回来才能拼成页面。**只用普通 `Future`，也可以把两个任务先交给线程池并行执行。换用 `CompletableFuture`，还能提前告诉程序，结果到了以后做什么、失败了怎么办。**

## 8.1 Future 与 FutureTask

**提交任务和等待结果是两件事。** `pool.submit(...)` 返回的 `Future` 代表这次计算。调用 `get()` 取结果时，如果结果还没准备好，调用线程就会等待。

若最多愿意等 1 秒，可以用 `get(1, TimeUnit.SECONDS)`。时间到了还没等到结果，它会抛出 `TimeoutException`，后台任务可能还在跑。

`isDone()` 返回 `true` 能证明成功吗？不能。正常返回、抛出异常和取消都会让它变成 `true`。甚至在取消成功后，任务代码也可能还没有停。

假设用户和订单都可以用已有的用户 ID 查询。把两次查询都提交给线程池，再去取第一个结果。只要有两个空闲线程，两次查询就有机会同时进行。

```java
Future<User> userF = pool.submit(
    () -> queryUser(id));
Future<Orders> orderF = pool.submit(
    () -> queryOrders(id));

User user = userF.get();
Orders orders = orderF.get();
```

**两次 `get()` 是按顺序写的，查询也会串行吗？** 不会因此串行。等用户结果时，订单查询早就提交了，另一个线程可以继续查。如果把 `userF.get()` 移到第二次提交之前，才会变成等用户查完再发起订单查询。

**那 `FutureTask` 是什么？** 它同时实现了 `Runnable` 和 `Future`。线程池把它当任务执行，提交者用它取结果。上一个单元讲的 `submit` 能保存任务异常，就是因为它默认用了这层包装。

## 8.2 并行查询与结果合并

**两个查询已经并行了，主线程还有必要一直等吗？** 假设用户查询要 1.0 秒，订单查询要 1.4 秒，两者同时开始。主线程另有 0.6 秒的独立工作，最后还要花 0.1 秒合并查询结果。下面忽略调度开销，只推算时间。

| 做法 | 主线程怎样安排这 0.6 秒 | 总耗时 |
| --- | --- | --- |
| 提交后立刻 `get()` | 等到 1.4 秒，合并后再做 | 2.1 秒 |
| 还是用 `Future`，稍后再 `get()` | 先做，再等 0.8 秒，最后合并 | 1.5 秒 |
| 用 `thenCombine` 提前安排合并 | 先做，再等页面准备好 | 1.5 秒 |

第一种做法把三段时间硬串在一起，`1.4 + 0.1 + 0.6 = 2.1` 秒。后两种都让主线程趁后台查库时先把 0.6 秒独立工作干完，总共只要 `1.4 + 0.1 = 1.5` 秒。**省下的 0.6 秒来自主线程与后台查询的时间重叠。**

**既然第二种用普通 `Future` 也能做到 1.5 秒，为什么实际开发还要用 `CompletableFuture`？** 在这个只有两步的极简例子里，手动挪一下 `get()` 的位置确实够用；但一旦异步链路变复杂，普通 `Future` 很快就会卡壳：

- 普通 `Future` 没有回调机制，主线程必须亲自按顺序调 `get()` 把结果一个个接回来，再去触发下一步。假如还有一条分支是“用户查询（1.0s）一回来，**立刻**拿用户里的组织 ID 去查权限（0.5s），同时订单查询（1.4s）还在跑”，主线程要是先 `orderF.get()` 等满 1.4 秒，权限查询就被白白耽误了 0.4 秒；如果查三家渠道“谁最快返回就立刻用谁”，普通 `Future` 更是没法写。
- 换用 `CompletableFuture`，主线程只管提前把“两项都成功后怎么合并（`thenCombine`）”“某一步报错怎么降级兜底（`exceptionally`）”编排成流水线。哪个工作线程最后查完数据，就顺手把合并逻辑跑掉，主线程全程不用在中间当搬运工。下面的 `pool` 是提前建好的业务线程池。

```java
CompletableFuture<User> userF =
    CompletableFuture.supplyAsync(
        () -> queryUser(id), pool);
CompletableFuture<Orders> orderF =
    CompletableFuture.supplyAsync(
        () -> queryOrders(id), pool);

CompletableFuture<Page> pageF = userF
    .thenCombine(orderF, Page::new)
    .exceptionally(ex -> {
        log.error("查询页面失败", ex);
        return Page.empty();
    });

doOtherWork();
Page page = pageF.join();
```

`supplyAsync` 提交有结果的查询。`thenCombine` 把两个成功的结果交给 `Page` 的构造方法，生成页面。如果查询或合并失败，`exceptionally` 负责记录错误并返回空页面。

**改用 `join()` 就不用等了吗？** 主线程做完独立工作时只过去 0.6 秒，离页面就绪还有 0.9 秒。此时调用 `pageF.join()` 仍会等待。这里等的是页面结果。单元一的 `thread.join()` 等的是线程终止，名字一样，等待的对象不同。

[演示 · 两次提交后立刻 get()，总耗时 2.1 秒](https://erha1499.github.io/learn-juc/#demo-cf)

> - **立即 get** 提交两个查询 → main 阻塞等待 1.4 秒 → 合并后再做其他工作，总计 2.1 秒

再看提前安排合并的做法。主线程先去做独立工作。这次假设订单查询最后完成，由刚查完订单的 `pool-2` 接着合并结果。

[演示 · 先做独立工作，两个查询完成后自动合并](https://erha1499.github.io/learn-juc/#demo-cf-async)

> - **登记回调** thenCombine 只登记不等 → main 先做 0.6 秒其他工作 → pool-2 顺手合并，总计 1.5 秒

## 8.3 转换结果、串联查询和合并结果

**先看两次查询有没有依赖。** 查订单只需要已有的用户 ID，可以和查用户一起发起。如果查权限还需要从用户资料里拿到组织编号，就得等用户查询成功后再发起。

| 接下来要做什么 | 选哪个方法 | 什么时候得到结果 |
| --- | --- | --- |
| 从用户资料里取名字 | `thenApply` | 取出名字就完成 |
| 根据用户资料异步查权限 | `thenCompose` | 权限查询也完成才有最终结果 |
| 把用户和订单拼成页面 | `thenCombine` | 两项都成功才能合并 |

**查权限时误用 `thenApply` 会怎样？** 假设 `queryRolesAsync(u)` 返回 `CompletableFuture<Roles>`，其中 `Roles` 是权限列表。下面是两种独立写法。都能拿到权限，差别在于要取几层结果。

```java
// 写法一，先拿到异步查询，再取它的结果
Roles a = userF
    .thenApply(u -> queryRolesAsync(u))
    .join().join();

// 写法二，组合后直接拿到最终结果
Roles b = userF
    .thenCompose(u -> queryRolesAsync(u))
    .join();
```

可以用 `Stream` 里的 `map` 和 `flatMap` 来秒懂两者的区别：`thenApply` 就像 **`map`**，用来做普通同步转换（输入 `User`，直接算出 `String` 用户名）；而 `thenCompose` 就像 **`flatMap`**——当下一步本身又返回一个新的 `CompletableFuture<Roles>` 时，如果误用 `thenApply`，就会套娃变成两层 `CompletableFuture<CompletableFuture<Roles>>`，得连调两次 `.join().join()` 才能拆出来；用 `thenCompose` 则会自动把两层异步结果**拍平**成一层 `CompletableFuture<Roles>`，调一次 `join()` 直接拿到 `Roles`。

**谁执行回调？** 不带 `Async` 的回调可能由完成查询的工作线程执行。如果登记时结果已经就绪，也可能由登记它的线程当场执行。需要把耗时操作明确交给某个线程池，可以用 `thenApplyAsync(fn, pool)`。

### 深入一层（可跳过）：其他常用的异步操作

| 想做什么 | 可以选什么 |
| --- | --- |
| 只提交动作，无须返回业务结果 | `runAsync` |
| 已有结果，想接着安排后续操作 | `completedFuture` |
| 上一步成功后打印它返回的值 | `thenAccept` |
| 上一步成功后发通知，不用它的返回值 | `thenRun` |
| 等一组任务全部完成，或只等最先完成的一个 | `allOf` 或 `anyOf`，最先完成的也可能失败 |

## 8.4 查询失败后，让异常继续传递还是返回默认值

**订单查询失败，`join()` 会抛异常还是拿到空页面？** 看失败之后有没有人把异常处理成正常结果。

1. 回到 8.2 节，订单查询失败，`thenCombine` 就不会调用页面构造方法。
2. 失败传给 `exceptionally`，它返回 `Page.empty()`。因此最终的 `pageF.join()` 拿到的是空页面。
3. 去掉这段恢复逻辑，原来的查询异常就会继续传递。此时 `join()` 通常抛出 `CompletionException`，`get()` 则抛出需要显式处理的 `ExecutionException`。

如果“没有订单”和“查询失败”必须显示成两种状态，就不能把两者都处理成空页面。根据你想保留什么来选回调。

| 回调 | 什么时候运行 | 对结果有什么影响 |
| --- | --- | --- |
| `exceptionally` | 失败时 | 可以返回备用值 |
| `handle` | 成功和失败时 | 根据结果或异常计算新结果 |
| `whenComplete` | 成功和失败时 | 适合记录日志。回调正常返回时，保留原结果或异常 |

**三个查询里有一个先失败，其他两个还没结束，`allOf` 会怎样？** 调用 `allOf` 会立即得到一个新的异步结果。这个结果要等三项都结束才完成。只要其中一项失败，汇总结果就会异常完成。

如果三项都成功，`allOf(f1, f2, f3).join()` 也只表示等齐了。要取得三份数据，还得分别从 `f1`、`f2`、`f3` 读取。

## 8.5 为什么要自定义线程池

**`CompletableFuture` 的 `supplyAsync` / `runAsync` 如果不传第二个线程池参数，默认会把任务扔进整个 JVM 进程共用的 `ForkJoinPool.commonPool()`。**

这个公共池原本是为纯 CPU 计算（如 `parallelStream()`）设计的，默认工作线程数只有 **`CPU 核数 - 1`**（例如 4 核机器上只有 **3 条**线程；单核或双核机器导致并行度不足 2 时，则会退化为每任务新建线程）。一旦某处慢数据库或慢 HTTP 接口偷懒没传自定义线程池，这仅有的几条公共线程瞬间就会被网络 IO 阻塞占满，导致同一个进程里其他用默认异步或并行流的业务一起排队卡死！

因此生产环境使用 `CompletableFuture` 处理 IO 任务时，**务必显式传入按业务隔离的自定义有界线程池**。

**换了自己的线程池，就一定不会卡死吗？小心“父子任务共用同一线程池”导致的饥饿死锁！** 假设你的自定义固定线程池只有 2 条工作线程：

1. 两个父任务各占一条线程。它们分别向同一个池提交一个子任务。
2. 两个父任务都调用子任务的 `CompletableFuture.join()` 等结果，继续占着线程。
3. 两个子任务排在队列里。只有父任务先返回，才有线程能来取它们。双方就这样一直等下去。

**怎样把线程腾出来？** 回到查权限的例子。假设两个用户查询都由这个固定池执行，随后也把权限查询提交到同一个池。下面两种写法任选其一。

```java
// 回调占着工作线程等权限
userF.thenApply(u -> queryRolesAsync(u).join());

// 回调交出异步结果，工作线程可以接别的任务
userF.thenCompose(u -> queryRolesAsync(u));
```

第一种写法中，如果两个回调都在工作线程里等，权限查询就没有线程执行。第二种写法中，回调提交完查询就返回，工作线程可以去取队列里的任务。调用方仍然要等到权限查完才能使用结果。

### 深入一层（可跳过）：后续动作是怎么被触发的

以 JDK 8 为例。`result` 记录当前任务的结果或异常，`stack` 保存等它完成后要执行的动作。两个字段都用 `volatile` 声明。

如果登记 `thenApply` 时结果已经准备好，就可以直接运行回调。否则，先用 CAS 把后续动作放进 `stack`。当任务完成时，完成方写入 `result`，再由 `postComplete()` 等逻辑取出这些动作，尝试触发它们。

## 面试这样说

**问：CompletableFuture 和 Future 有什么区别？**

> Future 允许我先提交任务，稍后再取结果。CompletableFuture 还能把“结果出来后做什么”交给程序调度。比如查用户和订单可以同时发起，用 thenCombine 合并，用 exceptionally 兜底。若还要根据用户去异步查权限，就用 thenCompose 串起来。最后需要同步拿结果时，join 仍可能等待。

**问：把 get 换成 join 就不阻塞了吗？**

> 两者拿不到结果时都可能等。get 需要处理受检异常，也有超时版本。join 遇到任务失败通常抛出未受检的 CompletionException。减少等待要看哪些工作能并行、在哪里真正需要结果。

**问：什么时候选 thenCompose，什么时候选 thenCombine？**

> 先看两个请求能不能同时发。如果查权限依赖上一步返回的用户，就用 thenCompose 接着发异步请求（类似 flatMap，把两层 CompletableFuture 拍平成一层）。如果用户和订单互不依赖、可以同时发出去并行查，就用 thenCombine 等两边都返回后合并结果。

**问：CompletableFuture 为什么要传自定义线程池？**

> 不传线程池时默认共用全局的 ForkJoinPool.commonPool()，线程数通常只有 CPU 核数减 1。一旦在里面跑数据库或远程接口这类阻塞 IO，几条公共线程很快就会被占满，把进程里其他默认异步任务或并行流一起卡住。按业务传入独立的自定义有界线程池能做好资源隔离；同时还要避免父子任务共用同一个池并同步 join 等待，防止父任务占满线程导致子任务饿死在队列里。

## 自测

- [ ] 订单查询的例子里，普通 Future 能做到 1.5 秒吗？那为什么还要用 thenCombine？ <!-- q5 -->
- [ ] Future 有哪些不足？CompletableFuture 各用什么方法解决？ <!-- q1 -->
- [ ] 从用户资料取名字和异步查权限，分别用 thenApply 还是 thenCompose？异步查权限时误用 thenApply 会得到什么？ <!-- q2 -->
- [ ] 订单查询失败，想返回空页面或仅记录失败，exceptionally、handle、whenComplete 怎么选？ <!-- q3 -->
- [ ] 为什么要给 CompletableFuture 传自定义线程池？ <!-- q4 -->
- [ ] 三个请求中一个先失败，另外两个还在执行，allOf 返回的结果现在能结束吗？ <!-- q6 -->
