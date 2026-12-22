# 单元二 JMM 与 volatile

并发 bug 有三个根源：CPU 缓存让修改暂时不可见、指令重排打乱执行顺序、线程切换打断复合操作。volatile 管得了前两个，管不了第三个。

单元一讲过，堆里的对象被所有线程共享。当多个线程同时读写同一个字段时，会出现哪些违背直觉的现象？本单元先复现问题，再看 Java 提供的工具和底层模型。

## 2.0 两段会出错的代码

多个线程同时读写同一个共享变量，会出现什么现象？先看两段极简的代码。

**示例一：改了停止标志，循环会停吗？**

**不会，程序可能永远卡在循环里。** 下面的代码里，子线程在 100 毫秒后把 `stop` 改成 `true`，主线程在循环里一直判断 `!stop`：

```java
public class ForeverLoop {
    static boolean stop = false;

    public static void main(String[] args) throws InterruptedException {
        new Thread(() -> {
            try { Thread.sleep(100); } catch (InterruptedException ignored) {} // 演示用单次休眠，省略中断恢复
            stop = true;
            System.out.println("已把 stop 改为 true");
        }).start();

        int i = 0;
        while (!stop) {                     // 主线程一直检查 stop
            i++;
        }
        System.out.println("循环结束，i = " + i);
    }
}
```

JDK 17 实测：程序打印了“已把 stop 改为 true”，但 3 秒后主线程仍在循环。给 `stop` 加上 `volatile` 后，循环立刻结束。

原因在 **JIT（即时编译器）**。HotSpot 一开始逐条解释执行字节码，发现某个循环跑得特别频繁，就把它编译成机器码并做激进优化。这个循环里主线程自己没有改过 `stop`，JIT 就把读取 `stop` 提到循环外只读一次，等价于 `while (true)`。

`volatile` 告诉 JIT 和 CPU：每次读取这个变量都必须拿到最新值，不要做这类缓存优化。

**示例二：4 个线程合卖 10000 张票，余票一定是 0 吗？**

**不一定，而且每次跑出的结果都不一样。** 下面的代码让 4 个线程各调 5000 次 `sell()`，总共尝试卖 20000 次：

```java
public class TicketDemo {
    private int tickets = 10000;

    public void sell() {
        if (tickets > 0) {
            tickets--;
        }
    }

    public static void main(String[] args) throws InterruptedException {
        TicketDemo demo = new TicketDemo();
        Thread[] ts = new Thread[4];
        for (int i = 0; i < 4; i++) {
            ts[i] = new Thread(() -> { for (int j = 0; j < 5000; j++) demo.sell(); });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        System.out.println("剩余票数：" + demo.tickets + "（正确应为 0）");
    }
}
```

4 个线程一共调用 20000 次 `sell()`，10000 张票应该全部卖光。JDK 17 实测 3 次，剩余票数分别是 2183、1645、0。

余票没减完，说明有多个线程读到了同一个票数，各自减 1 后写回，同一张票被卖了多次。尤其要注意第 3 次刚好对了的结果：**并发 bug 不是每次都会出现，跑对一次不代表代码正确**。

## 2.1 用 synchronized 修好卖票程序

**给 `sell()` 加上 `synchronized`，同一时刻只允许一个线程进入被保护的代码区（常称为临界区），余票就不会再卖重。**

`synchronized` 是 Java 内置的互斥锁，有三种写法，区别在于锁的是哪个对象：

```java
public synchronized void a() {}          // 锁当前实例 this
public static synchronized void b() {}   // 锁当前类的 Class 对象
synchronized (lockObj) { }               // 锁括号里的对象
```

- **静态方法与普通方法不互斥**：前者锁的是类的 `Class` 对象，后者锁的是实例 `this`，不是同一把锁。
- **不要锁字符串常量或 `Integer` 这类包装类**：字符串常量池和 `Integer` 缓存（-128 到 127）会让毫不相干的代码锁到同一个对象上；另外，如果锁住一个 `Integer` 变量并在锁内做自增，自动装箱会生成新的 `Integer` 对象，后续线程锁的就不再是同一个对象了。
- **构造方法不能加 `synchronized`**：语法不支持，而且对象构造完成前其他线程本就拿不到它的引用。

## 2.2 并发三大问题

**2.0 节的死循环和超卖分别暴露了可见性与原子性问题，再加上指令重排引发的有序性问题，就是并发编程面对的三大问题。**

| 问题 | 根源 | 典型现象 | 解决手段 |
| --- | --- | --- | --- |
| 可见性 | 每个 CPU 核有私有缓存，写入不会立刻对其他核可见 | `stop` 改成 `true`，另一个线程仍读到 `false` | `volatile`、`synchronized`、Lock（单元五） |
| 有序性 | 编译器和 CPU 为性能重排指令 | 对象还没初始化完就被其他线程拿到（见 2.7 节） | `volatile`、`synchronized` |
| 原子性 | 线程在任意两条指令之间都可能被切走 | `tickets--`、`count++` 丢失更新 | `synchronized`、Lock、原子类（单元四） |

**有序性为什么会出问题**：编译器和 CPU 都会为了性能调整指令顺序，但遵守 as-if-serial 规则——无论怎么重排，**单线程**执行结果不变，有数据依赖的指令也不会颠倒。问题在于它只照顾单线程：一个线程先后写两个没有依赖的变量，另一个线程看到的顺序可能是反的。

**原子性为什么会出问题**：就像导读里看到的，假设共享变量 `count` 初值为 0，T1 和 T2 各执行一次 `count++`。它拆成“读、加 1、写回”三步，两个线程交错执行就可能把结果覆盖成 1；用同一把锁包住这三步，结果才是 2。

[演示 · 普通 count++ 交错执行：两次自增结果变成 1](https://erha1499.github.io/learn-juc/#demo-race)

> - **交错丢失** T1 与 T2 都读到 0 → T1 写回 1 → T2 用旧值写回 1 覆盖更新

加上 `synchronized` 把读、加 1、写回绑成整体后，另一个线程连读旧值的机会都没有：

[演示 · 加上 synchronized：两次自增一定得到 2](https://erha1499.github.io/learn-juc/#demo-race-sync)

> - **加锁互斥** T1 持锁完成读加写回 1 → T2 拿锁读到 1 → 写回 2

再看一个极端交错：如果两个线程各自对初值为 0 的 `x` 执行 50 次 `x++`，最终结果最小可能是多少？

最多是 100，**最小可以只有 2**。只要一个线程先读到旧值并挂起，等另一个线程加完几十次后再写回，就能把前面几十次自增全部盖掉：

[演示 · 两个线程各加 50 次，结果最小是多少？](https://erha1499.github.io/learn-juc/#demo-min2)

| 步骤 | 线程 A | 线程 B | 内存里的 x |
| --- | --- | --- | --- |
| 1 | 读到 0，还没写回就被切走 | | 0 |
| 2 | | 一口气做完 49 次 | 49 |
| 3 | 用读到的 0 算出 1，写回 | | 1 |
| 4 | | 第 50 次：读到 1，还没写回就被切走 | 1 |
| 5 | 做完剩下的 49 次 | | 50 |
| 6 | | 用读到的 1 算出 2，写回 | 2 |

为什么不能比 2 更小？因为只有第一次写回可能基于 0 算出 1；最后一次写回一定来自某个线程的第 50 次自增，它读到的至少是 1，加 1 后至少是 2。

## 2.3 从 CPU 缓存到 JMM

2.0 节的 `ForeverLoop` 里，JIT 把读取提到循环外导致循环停不下来。就算关闭这类编译器优化，在多核 CPU 上，一个线程改了变量，另一个线程依然可能暂时看不到，甚至看到颠倒的顺序——根源在硬件层的**私有缓存、写缓冲与失效队列**。

CPU 运算远快于访问内存，所以每个核心都配有私有缓存。多核之间通过缓存一致性协议（常见的是 MESI）保证数据最终一致；但为了不让 CPU 干等同步完成，写操作会先放进核心内部的**写缓冲**稍后刷出，其他核收到的缓存作废通知也会先排进**失效队列**稍后处理。

这直接带来两个后果：一个核写入变量后，另一个核可能还在读旧缓存（可见性问题）；一个核先后写入两个变量，另一个核看到的生效顺序可能相反（有序性问题）。而 `volatile` 会同时约束硬件与编译器两层：一边插入 CPU **内存屏障**强制同步缓存（见 2.5 节），一边禁止 JIT 把循环里的读取缓存到寄存器中。

以 2.0 节的停止标志 `stop` 为例，下面用两个核（核 0 运行线程 A，核 1 运行线程 B）先看普通变量为什么会一直读到旧值（缓存与队列是便于理解的模型，具体指令随硬件平台而异）：

[演示 · 普通变量 stop：线程 B 沿用旧值停不下来](https://erha1499.github.io/learn-juc/#demo-visibility)

> - **普通变量** A 写进写缓冲 → B 沿用旧缓存 → JIT 把读提到循环外导致死循环

给 `stop` 加上 `volatile` 后，读写双方都会跳过延迟队列并禁止 JIT 外提：

[演示 · 加上 volatile：A 写入后 B 立刻看见](https://erha1499.github.io/learn-juc/#demo-visibility-vol)

> - **volatile** A 写完刷出写缓冲 → B 收到失效通知重读 → 读到 true 并退出

不同 CPU 硬件的内存规则各不相同，Java 用 **JMM（Java Memory Model）** 向上层屏蔽这些差异：

- JMM 是一套**规范**，不是 1.1 节说的 JVM 内存区域（堆和栈），不要混在一起。
- 抽象模型：共享变量存放在**主内存**，每个线程有自己的**工作内存**（对应 CPU 缓存、寄存器、写缓冲）。线程读写变量都在工作内存中进行，再同步回主内存。
- 实际价值：屏蔽 x86、ARM 等不同硬件内存模型的差异——只要按规则使用 `volatile` 或锁，在任何平台上都能得到一致的可见性保证。

### 深入一层（可跳过）：缓存层级、MESI 与写缓冲

CPU 和内存之间隔着多层缓存，越靠近核心越快，容量也越小：

| 层级 | 归属 | 访问耗时（量级） |
| --- | --- | --- |
| 寄存器 | 每个核私有 | 不到 1 纳秒 |
| L1 / L2 缓存 | 每个核私有 | 1\~5 纳秒 |
| L3 缓存 | 多个核共享 | 十几纳秒 |
| 内存 | 所有核共享 | 约 100 纳秒 |

- **缓存行**：缓存不是按单个变量存取，而是按“行”整块搬运，x86 常见为 64 字节。一个核修改某个变量，实际修改的是它所在的那一整行（4.5 节的伪共享即源于此）。
- **MESI 协议**：维护多核缓存一致的协议，每个缓存行有 4 种状态——M（已修改，仅我有且与内存不同）、E（独占，仅我有且与内存一致）、S（共享，多核共有）、I（失效，不可用）。核心规则只有一条：**一个核要写某一行，必须先让其他核里的这一行变成 I**。
- **写缓冲与失效队列**：如果每次写都死等其他核回复“已失效”，开销太大。CPU 在 MESI 前加了两个异步队列：写操作先进**写缓冲（Store Buffer）**就继续往下执行，收到的失效通知先进**失效队列（Invalidate Queue）**稍后处理。

因此，MESI 本身能保证缓存最终一致，真正导致暂时看不见或乱序的是它前面的写缓冲与失效队列；内存屏障的作用，就是强制刷出写缓冲并处理失效队列。

## 2.4 happens-before

写并发代码时，不可能每次都去查 CPU 缓存和内存屏障。Java 提供了 **happens-before** 规则，直接用来判断“操作 A 的结果是否一定对操作 B 可见”。

如果 A happens-before B，那么 A 的结果对 B 可见，且 A 的效果看起来发生在 B 之前。它约定的是**可见性结果**，不是物理时间先后——只要不违背这一关系，JVM 依然可以自由重排。

最常用的 4 条规则：

1. **程序顺序规则**：同一线程内，前面的操作 happens-before 后面的操作。
2. **锁规则**：对同一把锁，解锁 happens-before 之后的加锁。
3. **volatile 规则**：对 `volatile` 变量的写 happens-before 之后对它的读。
4. **传递性**：若 A happens-before B 且 B happens-before C，则 A happens-before C。

另外两条很直观：调用 `t.start()` 之前做的修改，线程 `t` 都看得见；线程 `t` 里做的修改，`t.join()` 返回之后都看得见。

把程序顺序、volatile 和传递性组合起来，就能推导出 `volatile` 的“顺风车”效应——`data` 本身不是 `volatile`，但借助 `ready` 也能对线程 B 可见：

```java
int data = 0;
volatile boolean ready = false;

// 线程 A
data = 42;        // ①
ready = true;     // ② volatile 写

// 线程 B
if (ready) {      // ③ volatile 读
    print(data);  // ④ 一定是 42
}
// ① happens-before ②（程序顺序规则）
// ② happens-before ③（volatile 规则）
// ③ happens-before ④（程序顺序规则）
// 传递性：① happens-before ④，所以 ④ 一定能看到 ① 写的 42
```

[演示 · ready 加 volatile：推导出一定打印 42](https://erha1499.github.io/learn-juc/#demo-hb)

> - **volatile** ① → ② → ③ → ④ 连成传递链 → 一定打印 42

如果去掉 `ready` 上的 `volatile`，跨线程的那条链就会断开：

[演示 · ready 不加 volatile：链条断开，可能打印 0](https://erha1499.github.io/learn-juc/#demo-hb-plain)

> - **普通变量** ② 与 ③ 缺少跨线程规则 → 传递链断开 → 可能打印 0

## 2.5 volatile 与内存屏障

2.4 节从规范层面说明了 `volatile` 能保证可见性，底层靠的是什么？**靠编译器在读写前后插入内存屏障。**

- **可见性**：写 `volatile` 变量时，立刻刷出写缓冲并让其他核里的旧缓存失效；读 `volatile` 变量时，强制读取最新值。
- **有序性**：编译器在 `volatile` 读写前后插入内存屏障禁止越界重排。**`volatile` 写是“收尾”**，它前面的写必须先完成；**`volatile` 读是“开头”**，它后面的读写必须等它读完。

由此直接推出一条用法原则：一组写操作里，把 `volatile` 变量的**写放在最后**；一组读操作里，把 `volatile` 变量的**读放在最前**。2.4 节的 `data` / `ready` 就是如此；如果把 `volatile` 改加在 `data` 上而 `ready` 不加，就拦不住 `ready = true` 被重排到前面，也就保证不了顺序。

### 深入一层（可跳过）：四类内存屏障与 x86 的实现

内存屏障按“禁止哪两类操作交换顺序”分为 4 种：LoadLoad、StoreStore、LoadStore、StoreLoad。`volatile` 读写前后插入的屏障如下：

| 位置 | 插入的屏障 | 作用 |
| --- | --- | --- |
| volatile 写之前 | StoreStore | 前面的普通写不能排到 volatile 写后面 |
| volatile 写之后 | StoreLoad | volatile 写不能和后面的读交换（开销最大的一种） |
| volatile 读之后 | LoadLoad | 后面的读不能排到 volatile 读前面 |
| volatile 读之后 | LoadStore | 后面的写不能排到 volatile 读前面 |

x86 架构本身只会发生 Store-Load 这一种重排，所以 JIT 实际只需在 `volatile` 写后面加一条带 `lock` 前缀的指令（如 `lock addl $0x0,(%rsp)`），用来刷出写缓冲并让其他核的缓存失效。

## 2.6 volatile 与原子性

给计数器 `count` 加上 `volatile` 后，10 个线程各执行 1000 次 `count++`，结果一定是 10000 吗？

**不是，结果通常小于 10000——`volatile` 不保证原子性。**

```java
volatile int count = 0;
// 10 个线程各执行 1000 次 count++，最终结果通常小于 10000
```

`volatile` 只保证每次读到的都是最新值，但无法把“读、加 1、写回”绑成一个不可分割的整体；两个线程依然可能在同时读到最新值后交替写回，丢掉一次更新。要保证这类复合操作的原子性，需要用 `synchronized`，或者后面单元四的原子类（如 `AtomicInteger`）与单元五的 `ReentrantLock`。

**`volatile` 的适用场景**：一写多读的状态标志位（如 `stop`、`running`），以及下一节的双重检查锁单例。

## 2.7 双重检查锁单例与 volatile

单例模式希望整个程序里只创建一个实例。为了线程安全又避免每次调用 `getInstance()` 都加锁，常见写法是双重检查锁（DCL，Double-Checked Locking）：锁外先判空，为空才加锁再判一次。

```java
public class Singleton {
    private static volatile Singleton instance;   // volatile 不能少
    private Singleton() {}

    public static Singleton getInstance() {
        if (instance == null) {                  // 第一次检查：避免每次都加锁
            synchronized (Singleton.class) {
                if (instance == null) {          // 第二次检查：防止重复创建
                    instance = new Singleton();
                }
            }
        }
        return instance;
    }
}
```

这里如果去掉 `instance` 上的 `volatile`，会出问题吗？**会——另一个线程可能在锁外拿到尚未初始化完成的对象。**

原因在于 `instance = new Singleton()` 实际包含三步：分配内存、调用构造方法初始化、把引用赋给 `instance`。后两步在单线程里没有依赖关系，可能被重排成“先赋值引用、再初始化”。

一旦重排，线程 A 刚把未初始化对象的地址写进 `instance`，线程 B 在**锁外**的第一次检查就看到 `instance != null`，直接返回去用，拿到的是一个字段还没初始化完的半成品对象：

[演示 · DCL 不加 volatile：锁外拿到半成品对象](https://erha1499.github.io/learn-juc/#demo-dcl)

> - **无 volatile** 重排先赋值引用 → B 在锁外读到非空 → 拿到未初始化的半成品

`synchronized` 只保护锁内的线程，第一次检查在锁外面，不受它约束。给 `instance` 加上 `volatile` 后，写操作前的屏障保证初始化一定在赋值引用之前完成：

[演示 · DCL 加上 volatile：先初始化再公开引用](https://erha1499.github.io/learn-juc/#demo-dcl-vol)

> - **加 volatile** 屏障确保先初始化 → 再写引用 → B 拿到的一定是完整对象

## 2.8 volatile 与 synchronized 对比

**`volatile` 轻量且不阻塞，但只管单变量可见性与有序性；`synchronized` 还能保证原子性，代价是竞争激烈时线程会阻塞。**

| 对比项 | volatile | synchronized |
| --- | --- | --- |
| 修饰对象 | 只能修饰变量 | 方法、代码块 |
| 可见性 | 保证 | 保证（解锁前刷主内存，加锁时清工作内存） |
| 有序性 | 保证（禁止越界重排） | 保证“结果有序”（临界区内仍可重排，但单线程执行，外界无感） |
| 原子性 | **不保证** | 保证 |
| 是否阻塞 | 不阻塞 | 可能阻塞 |
| 性能 | 轻量，读几乎和普通变量一样 | 无竞争或轻度竞争开销很小，重度竞争时要进内核 |

## 面试这样说

**问：谈谈你对 volatile 的理解。**

> volatile 修饰共享变量，有两个作用。第一是可见性：一个线程写了它，其他线程马上能读到最新值。比如用 boolean 做停止标志，不加 volatile 的话，JIT 可能把循环优化成死循环。第二是禁止指令重排：读写它时会插入内存屏障，典型应用是 DCL 单例，防止别的线程拿到还没初始化完的对象。但它不保证原子性，count++ 这种读改写操作还是要用锁或 AtomicInteger。

## 自测

- [ ] 有了 MESI，为什么还需要 volatile？
- [ ] 用 happens-before 解释 2.4 节的 data/ready 例子。
- [ ] DCL 去掉 volatile 会出什么问题？去掉第二次检查呢？
- [ ] 两个线程各加 50 次，最小结果为什么是 2？
