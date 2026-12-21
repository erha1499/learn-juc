# 单元一 线程基础

Java 线程就是操作系统线程（1:1），创建、切换、阻塞都要操作系统出手，有实实在在的成本。这是后面“锁优化”和“线程池”存在的理由。

## 1.1 进程与线程

- **进程**是资源分配的单位：启动一个 `main` 就是启动一个 JVM 进程。
- **线程**是 CPU 调度的单位：一个进程里可以有很多线程，它们共享这个进程的内存。

两者的区别都从这两句话来：

| 对比 | 进程 | 线程 |
| --- | --- | --- |
| 内存 | 各有一套，互相隔离 | 同一进程的线程共享 |
| 通信 | 要借助管道、socket、文件 | 直接读写同一个对象，所以要加锁 |
| 创建和切换 | 重，要准备整套内存空间 | 轻一些，但仍要操作系统出手 |
| 出了问题 | 一个进程崩了，别的进程不受影响 | 一个线程把内存耗光，整个进程一起 OOM |

学并发只需要分清 Java 内存里的两块地方：

- **堆**：所有 new 出来的对象都在这里，所有线程共享。对象的字段（成员变量）可能被多个线程同时读写，并发问题就出在这里。
- **栈**：每个线程各有一份，存方法里的局部变量。别的线程看不到，所以局部变量天然线程安全。

## 1.2 Java 线程和操作系统线程

- 现在的 Java 线程是**平台线程，一个 Java 线程对应一个内核线程（1:1）**，调度交给 OS。所以创建一个线程要分配栈（默认 1MB）、要系统调用，成本不低。这就是工程里要用线程池复用线程的原因（单元七）。
- JDK 21 引入了**虚拟线程**：大量虚拟线程共用少量内核线程，等 IO 时把内核线程让出来，适合 IO 密集的场景。本手册讲的都是平台线程。
- 虚拟线程就是 Java 版的**协程**，Go 的 goroutine 也是这一类：由程序自己调度，切换不用操作系统出手，一台机器能开几十万个。

## 1.3 并发、并行与“为什么用多线程”

**并发**是同一段时间里多个任务交替执行，**并行**是同一时刻多个任务在多个核上同时执行。一个人轮流做饭、打扫、洗衣服，是并发；三个人各干一件，是并行。

多线程的价值有两个：多核时可以并行计算；一个线程等 IO 时，另一个线程可以用 CPU。

单核也能跑多线程，靠的是时间片轮转：每个线程跑一小段，就换下一个。但单核上多线程不一定更快：CPU 密集的任务开多个线程，只会多出切换的开销，IO 密集的任务才受益。单元七给线程池定大小时会用到这个结论。

线程被换下 CPU，叫**上下文切换**。时间片用完、主动 sleep 或 wait、等锁、等 IO，都会触发它。切换时要保存和恢复线程“执行到哪儿了”的现场，睡下和叫醒还要进内核。

**什么叫“进内核”**：线程的创建、挂起、唤醒都由操作系统内核负责。Java 线程要睡下或被叫醒，必须从普通程序运行的**用户态**切换到**内核态**，处理完再切回来。这一来一回通常要微秒级，而一次加法只要纳秒级，差了上千倍。

后文说的“重量级”“挂起开销”，指的都是这笔账：**锁优化的目标，就是尽量不让线程真的睡下去**。

## 1.4 创建线程

```java
// 1. 继承 Thread
class MyThread extends Thread { public void run() { System.out.println("hi"); } }
new MyThread().start();

// 2. 实现 Runnable（任务与线程解耦，推荐）
new Thread(() -> System.out.println("hi")).start();

// 3. Callable + FutureTask（有返回值、能抛受检异常）
FutureTask<Integer> task = new FutureTask<>(() -> 1 + 1);
new Thread(task).start();
Integer r = task.get(); // 阻塞等结果

// 4. 线程池（工程里的正确做法，见单元七）
executor.submit(() -> 1 + 1);
```

上面都只是“定义任务”的方式，**真正创建线程的只有 `new Thread().start()`**。FutureTask 本身就是一个 Runnable，线程池内部也是 new Thread。

**start() 和 run() 的区别**：`start()` 会让 JVM 向操作系统申请一个新线程，新线程准备好后再去执行 `run()`。直接调 `run()` 只是在当前线程里执行了一个普通方法。同一个线程对象 `start()` 两次，会抛 `IllegalThreadStateException`。

## 1.5 六种状态

`Thread.State` 枚举定义了 6 种状态：

- **NEW**：new 了还没 start。
- **RUNNABLE**：包含 OS 层面的“就绪”和“运行中”。Java 不区分两者，因为时间片只有几十毫秒，区分没意义。在做阻塞 IO 的线程，Java 里也是 RUNNABLE。
- **BLOCKED**：**只在等 `synchronized` 的锁时出现**。
- **WAITING**：主动等别人唤醒，无超时：`wait()`、`join()`，以及单元五会用到的 `LockSupport.park()`。
- **TIMED\_WAITING**：带超时的等待：`sleep(n)`、`wait(n)`、`join(n)`、`parkNanos`。
- **TERMINATED**：run 结束或抛出异常。

[演示 · 线程的六种状态怎样转换？](https://erha1499.github.io/learn-juc/#demo-statemachine)

![Java 线程 6 种状态及转换](img/thread-states.png)

**BLOCKED 和 WAITING 的区别**：BLOCKED 是在**等锁**，抢 synchronized 的锁没抢到，锁一释放就自动去抢；WAITING 是在**等通知**，自己主动停下，必须等别的线程 notify、unpark 或中断它。单元三会看到，这两种线程分别待在 monitor 的两个不同区域。

**wait 中的线程怎么回到 RUNNABLE**：被 notify/notifyAll、超时或被中断后，它**先进入 BLOCKED 重新抢锁**，抢到了才是 RUNNABLE，并从 `wait()` 的下一行继续执行。

## 1.6 中断与停止线程

Java 没有办法强制杀死一个线程，只能“请求”它停下——这就是中断。

- `t.interrupt()`：给 t 设置中断标志。如果 t 正阻塞在 `sleep/wait/join` 上，会被唤醒并抛 `InterruptedException`，**同时清除中断标志**。
- `t.isInterrupted()`：只查看标志。`Thread.interrupted()`：静态方法，查看并**清除**当前线程的标志。

**正确停止线程的写法**：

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

[演示 · sleep 被中断后，循环会停吗？](https://erha1499.github.io/learn-juc/#demo-interruptdemo)

> - **恢复标志** 抛出异常时标志清零 → catch 重新设置标志 → 循环退出
> - **忽略异常** 抛出异常时标志清零 → catch 什么也不做 → 循环继续

也可以自己定义一个 boolean 标志位（要加 volatile，原因见单元二），但它叫不醒正在 sleep 的线程，所以 interrupt 更通用。

`Thread.stop()` 已经废弃：它会立刻释放线程持有的所有锁，可能让对象停在“改了一半”的状态。

## 1.7 守护线程、join 与 yield

- **守护线程**：`setDaemon(true)` 且必须在 start 前调用。所有非守护线程结束后 JVM 就退出，守护线程的 finally 不保证执行。GC 线程就是守护线程。
- **join()**：`t.join()` 让当前线程等 t 执行完再继续，11.4 节会用它控制线程的执行顺序。
- **yield()**：提示调度器让出 CPU，仍是 RUNNABLE，可能马上又被选中。

## 面试这样说

**问：进程和线程有什么区别？协程呢？**

> 进程是资源分配的单位，线程是 CPU 调度的单位，一个进程里有多个线程。进程之间内存隔离，通信要靠管道、socket 这些手段，一个进程崩了不影响别的；同一进程的线程共享内存，直接读写共享对象就能通信，代价是要处理线程安全，而且一个线程把内存耗光会拖垮整个进程。线程比进程轻，但 Java 的平台线程和内核线程一对一，创建和切换仍要进内核。协程是由程序自己调度的轻量线程，切换不用进内核，一台机器能开几十万个，JDK 21 的虚拟线程就是这个思路，适合 IO 密集的场景。

**问：线程有哪些状态，怎么转换？**

> Java 在 Thread.State 里定义了 6 种状态。new 出来还没 start 是 NEW；start 后进入 RUNNABLE，它包含操作系统层面的就绪和运行；run 执行完就是 TERMINATED。中间有三种等待：抢 synchronized 锁失败进入 BLOCKED，拿到锁就回到 RUNNABLE；调用 wait、join 或 LockSupport.park 进入 WAITING，要等别人 notify 或 unpark；带超时的 sleep、wait(n) 进入 TIMED\_WAITING，时间到自动返回。补充一点：wait 的线程被唤醒后，要先回到 BLOCKED 重新抢锁。

**问：如何停止一个正在运行的线程？**

> 推荐用中断。调用 t.interrupt() 设置中断标志，线程在循环里检查 isInterrupted() 决定是否退出。如果线程正阻塞在 sleep、wait 上，会抛 InterruptedException 并清除标志，所以 catch 里要再调一次 interrupt() 恢复标志。也可以用 volatile 标志位，但它叫不醒正在 sleep 的线程。stop() 已经废弃，因为它会强行释放所有锁，让数据停在改了一半的状态。

## 自测

- [ ] 进程和线程有哪几点区别？虚拟线程和平台线程差在哪？
- [ ] 为什么局部变量是线程安全的，成员变量不是？
- [ ] BLOCKED 和 WAITING 有什么区别？各举一个进入的例子。
- [ ] catch 到 InterruptedException 后为什么要再调一次 interrupt()？
