# 单元一 线程基础

Java 的平台线程直接对应操作系统内核线程（1:1），创建、切换和阻塞都有实实在在的系统开销。

线程是并发编程的起点。本单元先理清线程为什么有成本、怎么创建和停止，以及运行过程中会经历哪几种状态。

## 1.1 进程与线程

- **进程**是资源分配的单位：启动一个 `main` 方法，就是启动一个 JVM 进程。
- **线程**是 CPU 调度的单位：一个进程里可以有多个线程，它们共享这个进程的内存空间。

同一进程里的线程共享内存，通信直接，但也因此会产生并发读写冲突：

| 对比 | 进程 | 线程 |
| --- | --- | --- |
| 内存 | 各有一套，互相隔离 | 同一进程的线程共享 |
| 通信 | 借助管道、socket、文件 | 直接读写共享对象，需要同步控制 |
| 创建和切换 | 重，需要准备整套内存空间 | 轻一些，但仍要操作系统介入 |
| 出了问题 | 一个进程崩了，不影响其他进程 | 一个线程耗光内存，整个进程一起内存溢出（OOM） |

学并发只需要先分清 Java 内存里的两块区域：

- **堆**：所有 `new` 出来的对象都在堆里，所有线程共享。对象的成员变量可能被多个线程同时读写，并发问题就出在这里。
- **栈**：每个线程各有一份，存放方法里的局部变量。别的线程访问不到，所以局部变量本身是线程安全的（但如果它指向一个共享对象，那个对象本身仍可能被并发修改）。

## 1.2 Java 线程和操作系统线程

在 Java 里 `new Thread()` 建出来的线程，和操作系统里的线程是一回事吗？**对平台线程来说是的（1:1 对应），所以不能无限制创建；JDK 21 起则新增了轻量的虚拟线程。**

- **平台线程（1:1）**：一个 Java 线程对应一个内核线程，调度由操作系统负责。创建一个线程需要分配栈空间（默认约 1MB）并触发系统调用，成本不低，这也是工程里常用线程池复用线程的原因（见单元七）。
- **虚拟线程（JDK 21）**：大量虚拟线程共用少量内核线程；某个虚拟线程等待网络或磁盘 IO 时，会把内核线程让给其他虚拟线程，适合 IO 密集型场景。本手册后续内容均以平台线程为准。
- **协程**：虚拟线程就是 Java 版的协程，Go 的 goroutine 同属这一类。它们由程序自身而非操作系统调度，切换无需进内核，单机可创建数十万个。

## 1.3 并发、并行与多线程的价值

**并发**是多个任务交替推进，**并行**是多个任务在多核上同时执行。一个人轮流做饭、打扫、洗衣服，是并发；三个人同时各干一件，是并行。

多线程的价值主要有两个：多核时可以并行计算；一个线程等待 IO 时，其他线程可以继续使用 CPU。

单核 CPU 也能跑多线程，靠的是时间片轮转：每个线程跑一小段就换下一个。但单核下多线程不一定更快：纯计算（CPU 密集型）任务开多个线程，只会增加切换开销；经常等待网络、数据库或磁盘（IO 密集型）的任务才会明显受益。单元七估算线程池大小时会用到这一区分。

线程被换下 CPU 称为**上下文切换**。时间片用完、主动休眠、等锁或等 IO 都会触发它。切换时要保存和恢复线程“执行到哪儿了”的现场，挂起和唤醒还要进内核。

**什么叫“进内核”**：线程的创建、挂起和唤醒都由操作系统内核负责。Java 线程睡下或被叫醒时，必须从普通程序运行的**用户态**切到**内核态**，处理完再切回来。这一来一回通常是微秒级，而一次简单加法只要纳秒级，相差上千倍。因此后面各类锁的优化，核心目标都是尽量减少线程真正挂起的次数。

## 1.4 创建线程

Java 里创建线程常见有四种写法，但底层真的有四种创建方式吗？**没有——真正向操作系统申请新线程的只有 `new Thread().start()`。**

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

前三种写法中，继承 `Thread` 是把任务直接写进线程类，`Runnable` 和 `Callable` 是把任务与线程解耦（`FutureTask` 本身实现了 `Runnable`），最终都依赖 `new Thread().start()` 启动线程；线程池则是在内部创建并复用线程。

**`start()` 和 `run()` 的区别**：`start()` 会让 JVM 向操作系统申请一个新线程，准备好之后由新线程执行 `run()`；直接调用 `run()` 只是在当前线程里跑一个普通方法。同一个线程对象调用两次 `start()` 会抛出 `IllegalThreadStateException`。

## 1.5 六种状态

**Java 在 `Thread.State` 枚举中定义了 6 种线程状态：新建、运行、结束，以及三种不同原因的等待。**

本节先建立 6 种状态的全局地图。下面提到的 `synchronized`、`wait()`、`LockSupport.park()` 等同步机制会在单元三、五逐一展开，这里先记住它们对应的状态即可。

先看生命周期的三个基本状态：

- **NEW**：刚 `new` 出来，还没调用 `start()`。
- **RUNNABLE**：包含操作系统层面的“就绪”和“运行中”。Java 不区分两者，因为时间片很短，区分意义不大；正在做阻塞 IO 的线程在 Java 里同样显示为 RUNNABLE。
- **TERMINATED**：`run()` 执行结束，或因未捕获异常退出。

再看三种等待状态：

- **BLOCKED**：**只在等 `synchronized` 锁时出现**。抢锁失败时进入，锁释放后会自动再次竞争。
- **WAITING**：没有超时时间的等待，必须等其他线程显式唤醒，或等待目标线程结束。常见触发方式是调用对象的 `wait()`、等待另一线程结束的 `join()`（见 1.7 节），以及单元五中 ReentrantLock 底层用的 `LockSupport.park()`。
- **TIMED\_WAITING**：带超时时间的等待，到期后自动恢复。常见触发方式是 `Thread.sleep(n)`，以及带超时的 `wait(n)`、`join(n)`。

[演示 · 等 synchronized 锁：BLOCKED 从哪来、回哪去？](https://erha1499.github.io/learn-juc/#demo-statemachine)

![Java 线程 6 种状态及转换](img/thread-states.png)

> - **等锁路径** NEW → start() 进入 RUNNABLE → 抢锁失败进 BLOCKED → 拿锁回 RUNNABLE → TERMINATED

**BLOCKED 和 WAITING 的区别**：BLOCKED 是被动**等锁**，抢 `synchronized` 锁没抢到，锁一释放就自动参与竞争；WAITING 是主动**等通知或等另一线程结束**，必须由别的线程唤醒、等待目标结束，或被中断后才能继续。单元三会看到，在 `synchronized` 底层，这两种线程位于两个不同的区域。

[演示 · park() 与 sleep()：不经过 BLOCKED](https://erha1499.github.io/learn-juc/#demo-statemachine-park)

> - **等待路径** RUNNABLE → park() 进 WAITING / sleep() 进 TIMED_WAITING → 醒来直接回 RUNNABLE

**`wait()` 中的线程怎样回到 RUNNABLE**：线程调用 `wait()` 时会先释放手里的 `synchronized` 锁（单元三细讲）；等它被唤醒、超时或中断后，并不会立刻继续执行，而是**先进入 BLOCKED 重新抢锁**，抢到锁后才是 RUNNABLE，再从 `wait()` 的下一行继续运行。

[演示 · wait() 被唤醒后如何回到 RUNNABLE](https://erha1499.github.io/learn-juc/#demo-statemachine-wait)

> - **唤醒路径** RUNNABLE → wait() 释锁进 WAITING → notify() 先变 BLOCKED → 抢回锁才回 RUNNABLE

## 1.6 中断与停止线程

**Java 不能从外部强行杀死线程，只能通过中断标志“请求”线程自己停下来。**

- `t.interrupt()`：给线程 `t` 打上中断标志。如果 `t` 正阻塞在 `sleep`、`wait` 或 `join` 上，会被立刻唤醒并抛出 `InterruptedException`，**同时清除中断标志**。
- `t.isInterrupted()`：只查询标志，不修改。`Thread.interrupted()` 是静态方法，查询并**清除**当前线程的标志。

正确停止线程的标准写法：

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

反过来，如果 `catch` 里忘了恢复标志，中断信号就会被吞掉：

[演示 · catch 里什么都不做：中断被吞掉，循环不停](https://erha1499.github.io/learn-juc/#demo-interruptdemo-drop)

> - **忽略异常** sleep 抛异常时标志清零 → catch 什么都不做 → while 读到 0 继续循环

也可以自己定义一个 `boolean` 停止标志（需要加 `volatile`，原因见单元二），但它叫不醒正在 `sleep` 或阻塞等待的线程，所以中断更通用。

`Thread.stop()` 早已废弃：它会强行终止线程并立刻释放它持有的所有锁，容易让共享对象停在“改了一半”的损坏状态。

## 1.7 守护线程、join 与 yield

**除了启动和停止，线程还常用三个控制能力：设为后台守护线程、等待另一线程结束和提示让出 CPU。**

- **守护线程**：`setDaemon(true)`，必须在 `start()` 前调用。所有非守护线程结束后 JVM 就会直接退出，守护线程里的 `finally` 不保证执行。垃圾回收（GC）线程就是守护线程。
- **`join()`**：`t.join()` 让当前线程进入等待，直到线程 `t` 执行完再继续。11.4 节会用它控制多个线程的执行顺序。
- **`yield()`**：向调度器提示自己愿意让出当前 CPU，线程仍处于 RUNNABLE，也可能马上再次被选中。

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
