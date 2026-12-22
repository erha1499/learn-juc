# 单元一 线程基础

一个 JVM 进程里，T1、T2 各执行一次 `count++`。**它们各有自己的执行进度，却可能修改同一个对象的字段。** 面试问进程和线程的区别，先分清哪些资源共享、哪些独立。

## 1.1 进程与线程

- **进程**是操作系统分配和隔离资源的单位。通常启动一个 Java 应用，就启动了一个 JVM 进程。
- **线程**是进程中的一条执行路径。操作系统可以独立调度不同的平台线程。

同一进程里的线程共享内存，通信直接，但也因此会产生并发读写冲突：

| 对比 | 进程 | 线程 |
| --- | --- | --- |
| 内存 | 各有一套，互相隔离 | 同一进程的线程共享 |
| 通信 | 常用管道、socket 等 | 可直接读写共享对象，并发修改需协调 |
| 创建和切换 | 重，需要准备整套内存空间 | 轻一些，但仍要操作系统介入 |
| 出了问题 | 一个进程崩了，不影响其他进程 | 一个线程耗光内存，整个进程一起内存溢出（OOM） |

学并发只需要先分清 Java 内存里的两块区域：

- **堆**中的对象可能被多个线程访问。例如让两个线程都拿到同一个计数器，改的就是同一个 `count` 字段。
- 每个线程有自己的**栈**。方法里的局部变量各有一份，但两个局部引用可以指向同一个对象。

**成员变量一定不安全吗？** 看对象有没有被共享，以及是否有并发修改。如果每个线程各建自己的计数器，成员变量也可以互不干扰。

## 1.2 Java 线程和操作系统线程

**平台线程通常与操作系统线程一一对应，虚拟线程由 JVM 调度到平台线程上执行。** 本书示例使用平台线程。

平台线程有独立的栈和系统资源，频繁创建有成本，线程池可以复用它。面试追问协程时，可以从调度层次解释。许多协程由语言运行时调度，多个任务复用较少的系统线程。

JDK 21 正式提供的虚拟线程也是这种多对多思路。比如等待网络响应时，虚拟线程通常能让出承载它的平台线程。这样可以同时等待更多请求，却不能让同样数量的 CPU 同时完成更多纯计算。

## 1.3 并发、并行与多线程的价值

**并发**是多个任务交替推进，**并行**是多个任务在多核上同时执行。一个人轮流做饭、打扫、洗衣服，是并发；三个人同时各干一件，是并行。

多核时多个线程可以并行计算。一个线程等待 IO 时，其他线程仍能使用 CPU。

单核 CPU 也能跑多线程，靠的是时间片轮转：每个线程跑一小段就换下一个。但单核下多线程不一定更快：纯计算（CPU 密集型）任务开多个线程，只会增加切换开销；经常等待网络、数据库或磁盘（IO 密集型）的任务才会明显受益。单元七估算线程池大小时会用到这一区分。

线程切换时，需要保存和恢复寄存器、执行位置等上下文。线程过多，CPU 花在切换上的时间也可能增加。所以面试问“线程数越多越快吗”，要先问任务主要在计算，还是在等外部结果。

## 1.4 创建线程

**先分清任务和线程。** `Runnable` 描述要做什么，`Callable` 还可以返回结果或抛出受检异常。`Thread.start()` 启动新线程，线程池则可以把新任务交给已有线程。常见的四种写法如下。

```java
// 1. 继承 Thread
class MyThread extends Thread { public void run() { System.out.println("hi"); } }
new MyThread().start();

// 2. 实现 Runnable（任务与线程解耦，常用）
new Thread(() -> System.out.println("hi")).start();

// 3. Callable + FutureTask（有返回值、允许 throws 抛出异常）
FutureTask<Integer> task = new FutureTask<>(() -> 1 + 1);
new Thread(task).start();
Integer r = task.get(); // 阻塞等结果

// 4. 线程池（工程中的常见做法，见单元七）
executor.submit(() -> 1 + 1);
```

`FutureTask` 把有返回值的任务包装成可运行的对象，同时保存结果。第 4 种写法只提交任务，是否建新线程由线程池决定。

**把 `t.start()` 换成 `t.run()` 会怎样？** 对这里的平台线程，`start()` 启动新线程，让它执行 `run()`。直接调用 `run()` 是当前线程自己执行普通方法。同一个线程对象调用两次 `start()` 会抛出 `IllegalThreadStateException`。

## 1.5 六种状态

**Java 在 `Thread.State` 枚举中定义了 6 种线程状态：新建、运行、结束，以及三种不同原因的等待。**

本节先建立 6 种状态的全局地图。下面提到的 `synchronized`、`wait()`、`LockSupport.park()` 等同步机制会在单元三、五逐一展开，这里先记住它们对应的状态即可。

先看生命周期的三个基本状态：

- **NEW**：刚 `new` 出来，还没调用 `start()`。
- **RUNNABLE** 包括正在执行和等待 CPU 调度。某些原生 IO 等待也显示为 RUNNABLE，不能只凭它判断 CPU 占用。
- **TERMINATED**：`run()` 执行结束，或因未捕获异常退出。

再看三种等待状态：

- **BLOCKED**：**只在等 `synchronized` 锁时出现**。抢锁失败时进入，锁释放后会自动再次竞争。
- **WAITING** 表示无期限等待。常见例子有 `wait()`、等待其他线程结束的 `join()` 和 `LockSupport.park()`。
- **TIMED_WAITING** 表示带时限的等待，例如 `sleep(100)`、`wait(100)` 和 `join(100)`。到期后还要等待调度。

[演示 · 等 synchronized 锁：BLOCKED 从哪来、回哪去？](https://erha1499.github.io/learn-juc/#demo-statemachine)

![Java 线程 6 种状态及转换](img/thread-states.png)

> - **等锁路径** NEW → start() 进入 RUNNABLE → 抢锁失败进 BLOCKED → 拿锁回 RUNNABLE → TERMINATED

**都在等锁，为什么一个是 BLOCKED，一个是 WAITING？** 前者在等进入 `synchronized`。后者可能是 `ReentrantLock` 的等待者，它在排队后调用了 `park()`。判断线程状态要看停在哪个操作上。

[演示 · park() 与 sleep()：不经过 BLOCKED](https://erha1499.github.io/learn-juc/#demo-statemachine-park)

> - **等待路径** RUNNABLE → park() 进 WAITING / sleep() 进 TIMED_WAITING → 醒来直接回 RUNNABLE

**`wait()` 被通知后能立刻往下走吗？** 调用 `wait()` 会释放当前对象的锁，返回前必须重新拿到它。通知者若还占着锁，等待者可能先变成 BLOCKED。若因中断退出等待，也要重新拿锁后才抛出 `InterruptedException`。

[演示 · wait() 被唤醒后如何回到 RUNNABLE](https://erha1499.github.io/learn-juc/#demo-statemachine-wait)

> - **唤醒路径** RUNNABLE → wait() 释锁进 WAITING → notify() 先变 BLOCKED → 抢回锁才回 RUNNABLE

## 1.6 中断与停止线程

**中断是协作请求。** 正在计算的线程要主动检查标志，正在等待的线程则要看等待方法如何响应中断。

- `t.interrupt()` 请求中断线程 t。若 `sleep`、`wait` 或 `join` 因此抛出 `InterruptedException`，中断标志会被清除。
- `t.isInterrupted()`：只查询标志，不修改。`Thread.interrupted()` 是静态方法，查询并**清除**当前线程的标志。

下面的循环靠标志退出。假设中断发生在 `sleep` 期间，恢复标志后，下轮检查就会退出。

```java
Thread t = new Thread(() -> {
    while (!Thread.currentThread().isInterrupted()) {
        try {
            doWork();
            Thread.sleep(100);
        } catch (InterruptedException e) {
            // 异常抛出时标志已被清除，要重新设置，否则循环停不下来
            Thread.currentThread().interrupt();
        }
    }
});
t.start();
t.interrupt();
```

[演示 · catch 里恢复中断标志：循环正常退出](https://erha1499.github.io/learn-juc/#demo-interruptdemo)

> - **恢复标志** sleep 抛异常时标志清零 → catch 重新设置标志 → while 读到中断退出

**捕获后都要再调一次 `interrupt()` 吗？** 方法可以向上抛出异常，负责结束任务的代码也可以清理后直接退出。像上例这样需要外层检查中断标志，就要恢复它。空的 `catch` 会让这个循环继续运行。

[演示 · catch 里什么都不做：中断被吞掉，循环不停](https://erha1499.github.io/learn-juc/#demo-interruptdemo-drop)

> - **忽略异常** sleep 抛异常时标志清零 → catch 什么都不做 → while 读到 0 继续循环

也可以自己定义一个 `boolean` 停止标志（需要加 `volatile`，原因见单元二），但它叫不醒正在 `sleep` 或阻塞等待的线程，所以中断更通用。

`Thread.stop()` 早已废弃：它会强行终止线程并立刻释放它持有的所有锁，容易让共享对象停在“改了一半”的损坏状态。

## 1.7 守护线程、join 与 yield

**除了启动和停止，线程还常用三个控制能力：设为后台守护线程、等待另一线程结束和提示让出 CPU。**

- **守护线程**：`setDaemon(true)`，必须在 `start()` 前调用。所有非守护线程结束后 JVM 就会直接退出，守护线程里的 `finally` 不保证执行。垃圾回收（GC）线程就是守护线程。
- **`join()`** 等待一个已启动的线程结束。对还没启动的线程调用无参 `join()` 会直接返回，见 11.4 节的反例。
- **`yield()`**：向调度器提示自己愿意让出当前 CPU，线程仍处于 RUNNABLE，也可能马上再次被选中。

**主线程先启动 T1、T2，再分别 `join()`，就能保证计数是 2 吗？** 可以确认两个线程都执行完了。若都读到 0 再各写回 1，等待结束也找不回丢失的更新。

## 面试这样说

**问：进程和线程有什么区别？协程呢？**
> 进程提供独立的资源和地址空间，线程是里面的执行路径。同一进程的线程共享堆，各有自己的栈。共享让通信方便，也让两个线程可能同时修改同一个对象。平台线程一般由操作系统调度，协程通常由运行时调度。Java 虚拟线程可以复用平台线程，适合大量等待 IO 的任务。
> 进程是资源分配的单位，线程是 CPU 调度的单位，一个进程里有多个线程。进程之间内存隔离，通信要靠管道、socket 这些手段，一个进程崩了不影响别的；同一进程的线程共享内存，直接读写共享对象就能通信，代价是要处理线程安全，而且一个线程把内存耗光会拖垮整个进程。线程比进程轻，但 Java 的平台线程和内核线程一对一，创建和切换仍要进内核。协程是由程序自己调度的轻量线程，切换不用进内核，一台机器能开几十万个，JDK 21 的虚拟线程就是这个思路，适合 IO 密集的场景。

**问：线程有哪些状态，怎么转换？**
> 从 NEW 启动进入 RUNNABLE，结束进入 TERMINATED。等进入同步块是 BLOCKED，无期限的 wait、join 或 park 是 WAITING，带时限的等待是 TIMED_WAITING。被通知只说明可以重新竞争，wait 返回前还得拿回锁。
> Java 在 Thread.State 里定义了 6 种状态。new 出来还没 start 是 NEW；start 后进入 RUNNABLE，它包含操作系统层面的就绪和运行；run 执行完就是 TERMINATED。中间有三种等待：抢 synchronized 锁失败进入 BLOCKED，拿到锁就回到 RUNNABLE；调用 wait、join 或 LockSupport.park 进入 WAITING，要等别人 notify 或 unpark；带超时的 sleep、wait(n) 进入 TIMED\_WAITING，时间到自动返回。补充一点：wait 的线程被唤醒后，要先回到 BLOCKED 重新抢锁。

**问：如何停止一个正在运行的线程？**
> 先发出中断请求。计算循环检查标志并退出，阻塞方法抛出 InterruptedException 时，传给上层处理或清理后退出。如果还要依赖上层检查标志，就恢复中断状态。只改一个停止标志叫不醒正在 sleep 的线程。
> 推荐用中断。调用 t.interrupt() 设置中断标志，线程在循环里检查 isInterrupted() 决定是否退出。如果线程正阻塞在 sleep、wait 上，会抛 InterruptedException 并清除标志，所以 catch 里要再调一次 interrupt() 恢复标志。也可以用 volatile 标志位，但它叫不醒正在 sleep 的线程。stop() 已经废弃，因为它会强行释放所有锁，让数据停在改了一半的状态。

**问：创建线程有几种方式？Callable 能直接交给 Thread 吗？**

> 常见写法有继承 Thread、传入 Runnable、用 FutureTask 包装 Callable，或者把任务交给线程池。Callable 可以返回结果，不能直接当 Runnable 传给 Thread，FutureTask 把运行和取结果连接起来。使用线程池时提交的是任务，线程可以复用。

## 自测

- [ ] 进程和线程有哪几点区别？虚拟线程和平台线程差在哪？
- [ ] 两个方法各自用局部变量引用同一个计数器，为什么仍会丢更新？
- [ ] BLOCKED 和 WAITING 有什么区别？各举一个进入的例子。
- [ ] 靠中断标志退出的循环，捕获 InterruptedException 后为什么要恢复标志？
- [ ] T1、T2 都启动后依次 join，能保证两次 count++ 的结果是 2 吗？
