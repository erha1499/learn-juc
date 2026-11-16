# 单元一 线程基础：线程是什么、怎么跑、怎么停

本单元的核心：Java 线程就是操作系统线程（1:1），创建、切换、阻塞都要操作系统出手，有实实在在的成本。这是后面“锁优化”和“线程池”存在的理由。

**学完这个单元，你能：**

- 说清进程和线程的区别，以及为什么局部变量天然线程安全。
- 说出线程的 6 种状态，分清“等锁”的 BLOCKED 和“等通知”的 WAITING。
- 用中断正确地停止一个线程，并处理好 InterruptedException。

## 1.1 进程与线程

- **进程**是资源分配的单位：启动一个 `main` 就是启动一个 JVM 进程。
- **线程**是 CPU 调度的单位：一个进程里可以有很多线程，它们共享这个进程的内存。

学并发只需要分清 Java 内存里的两块地方：

- **堆**：所有 new 出来的对象都在这里，所有线程共享。对象的字段（成员变量）可能被多个线程同时读写，并发问题就出在这里。
- **栈**：每个线程各有一份，存方法里的局部变量。别的线程看不到，所以局部变量天然线程安全。

## 1.2 Java 线程和操作系统线程

- 现在的 Java 线程是**平台线程，一个 Java 线程对应一个内核线程（1:1）**，调度交给 OS。所以创建一个线程要分配栈（默认 1MB）、要系统调用，成本不低。这就是工程里要用线程池复用线程的原因（单元七）。
- JDK 21 引入了**虚拟线程**：大量虚拟线程共用少量内核线程，等 IO 时把内核线程让出来，适合 IO 密集的场景。本手册讲的都是平台线程。

## 1.3 并发、并行与“为什么用多线程”

- **并发**：同一时间段内多个任务交替执行；**并行**：同一时刻多个任务在多个核上同时执行。
- 多线程的价值：多核并行计算；一个线程等 IO 时，另一个线程用 CPU。
- **单核支持多线程吗？** 支持，靠时间片轮转（抢占式调度）。
- **单核上多线程一定更快吗？** 不一定。CPU 密集型任务在单核上开多线程只会增加上下文切换开销；IO 密集型才受益。这个结论直接影响单元七的线程池大小。
- **上下文切换**：时间片用完、主动 sleep/wait、等锁、等 IO 时发生。要保存和恢复线程“执行到哪儿了”的现场，并在用户态和内核态之间来回。
- 多线程带来的问题：线程安全（结果错）、死锁、上下文切换开销、内存泄漏（如 ThreadLocal）。

类比记忆：一个人轮流做饭、打扫、洗衣服，是**并发**（同一段时间应对多件事）；三个人各干一件，是**并行**（同一时刻都在做）。两个人抢一口锅时就产生了竞争，这就是后面要学“锁”的原因。

**什么叫“进内核”**：线程的创建、挂起、唤醒都由操作系统内核负责。Java 线程要睡下或被叫醒，必须从普通程序运行的**用户态**切换到**内核态**，处理完再切回来。这一来一回通常要微秒级，而一次 CAS 或一次加法只要纳秒级，差了上千倍。后文说的“重量级”“挂起开销”指的都是这笔账：**锁优化的目标，就是尽量不让线程真的睡下去**。

## 1.4 创建线程：写法很多，本质只有一种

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

`Thread.State` 枚举定义了 6 种状态（下方还会画一张状态转换图）：

- **NEW**：new 了还没 start。
- **RUNNABLE**：包含 OS 层面的“就绪”和“运行中”。Java 不区分两者，因为时间片只有几十毫秒，区分没意义。在做阻塞 IO 的线程，Java 里也是 RUNNABLE。
- **BLOCKED**：**只在等 `synchronized` 的锁时出现**。
- **WAITING**：主动等别人唤醒，无超时：`wait()`、`join()`、`LockSupport.park()`。
- **TIMED\_WAITING**：带超时的等待：`sleep(n)`、`wait(n)`、`join(n)`、`parkNanos`。
- **TERMINATED**：run 结束或抛出异常。

![Java 线程 6 种状态及转换](img/thread-states.png)

上排是主线；下排三种等待状态都从 RUNNABLE 进入，也都回到 RUNNABLE。

**BLOCKED 和 WAITING 的区别**：BLOCKED 是在**等锁**，抢 synchronized 的锁没抢到，锁一释放就自动去抢；WAITING 是在**等通知**，自己主动停下，必须等别的线程 notify、unpark 或中断它。单元三会看到，这两种线程分别待在 monitor 的两个不同区域。

一个反直觉的点：**等 `ReentrantLock` 的线程是 WAITING，不是 BLOCKED**。因为 AQS 是用 `LockSupport.park()` 挂起线程的（见单元五）。用 jstack 看到大量 `WAITING (parking)` 就是这个原因。

**wait 中的线程怎么回到 RUNNABLE**：被 notify/notifyAll、超时或被中断后，它**先进入 BLOCKED 重新抢锁**，抢到了才是 RUNNABLE，并从 `wait()` 的下一行继续执行。

## 1.6 中断与停止线程

Java 没有办法强制杀死一个线程，只能“请求”它停下——这就是中断。

- `t.interrupt()`：给 t 设置中断标志。如果 t 正阻塞在 `sleep/wait/join` 上，会被唤醒并抛 `InterruptedException`，**同时清除中断标志**。
- `t.isInterrupted()`：只查看标志。`Thread.interrupted()`：静态方法，查看并**清除**当前线程的标志。
- 对 `LockSupport.park()` 中的线程，interrupt 会让它直接返回，不抛异常，也不清标志。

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

- 也可以用 `volatile boolean running` 标志位，但它叫不醒正在 sleep 的线程，所以 interrupt 更通用。
- `Thread.stop()` 已废弃：它会立刻释放线程持有的所有锁，可能让对象停在“改了一半”的状态。
- 线程池里的任务：`future.cancel(true)` 或 `shutdownNow()`，底层也是 interrupt。

## 1.7 守护线程、join 与 yield

- **守护线程**：`setDaemon(true)` 且必须在 start 前调用。所有非守护线程结束后 JVM 就退出，守护线程的 finally 不保证执行。GC 线程就是守护线程。
- **join()**：`t.join()` 让当前线程等 t 执行完再继续，11.4 节会用它控制线程的执行顺序。
- **yield()**：提示调度器让出 CPU，仍是 RUNNABLE，可能马上又被选中。

## 面试这样说

**问：线程有哪些状态，怎么转换？**

> Java 在 Thread.State 里定义了 6 种状态。new 出来还没 start 是 NEW；start 后进入 RUNNABLE，它包含操作系统层面的就绪和运行；run 执行完就是 TERMINATED。中间有三种等待：抢 synchronized 锁失败进入 BLOCKED，拿到锁就回到 RUNNABLE；调用 wait、join 或 LockSupport.park 进入 WAITING，要等别人 notify 或 unpark；带超时的 sleep、wait(n) 进入 TIMED\_WAITING，时间到自动返回。补充一点：wait 的线程被唤醒后，要先回到 BLOCKED 重新抢锁。

**问：如何停止一个正在运行的线程？**

> 推荐用中断。调用 t.interrupt() 设置中断标志，线程在循环里检查 isInterrupted() 决定是否退出。如果线程正阻塞在 sleep、wait 上，会抛 InterruptedException 并清除标志，所以 catch 里要再调一次 interrupt() 恢复标志。也可以用 volatile 标志位，但它叫不醒正在 sleep 的线程。stop() 已经废弃，因为它会强行释放所有锁，让数据停在改了一半的状态。

## 自测

- [ ] 为什么局部变量是线程安全的，成员变量不是？
- [ ] 等 ReentrantLock 的线程是什么状态？为什么？
- [ ] catch 到 InterruptedException 后为什么要再调一次 interrupt()？
