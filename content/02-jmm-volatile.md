# 单元二 JMM 与 volatile

并发 bug 有三个来源：CPU 缓存让一个线程的写入别人暂时看不见，编译器和 CPU 会调换指令的顺序，线程随时会被切走。volatile 管得了前两个，管不了第三个。

单元一说过，堆里的对象所有线程共享。本单元看两个线程同时读写一个字段时会出什么错，以及 Java 给了哪些工具来避免。

## 2.0 两段会出错的代码

先把问题跑出来，后面的原理都是在解释这两段代码。

**改了变量，循环却停不下来（可见性）**

```java
public class ForeverLoop {
    static boolean stop = false;            // 加上 volatile 后循环就能停下

    public static void main(String[] args) throws InterruptedException {
        new Thread(() -> {
            try { Thread.sleep(100); } catch (InterruptedException ignored) {}
            stop = true;
            System.out.println("已把 stop 改为 true");
        }).start();

        int i = 0;
        while (!stop) {                     // JIT 优化后可能变成 while (true)
            i++;
        }
        System.out.println("循环结束，i = " + i);
    }
}
```

JDK 17 实测：打印了“已把 stop 改为 true”，3 秒后程序仍在循环。把 `stop` 改成 `volatile` 后，循环立刻结束。

原因在 JIT（即时编译器）。HotSpot 一开始逐条解释执行字节码，发现某段代码执行得特别频繁，就把它编译成机器码，并做激进的优化。这个循环跑了太多次，JIT 认为循环里没人改 `stop`，就把它提到循环外只读一次，等价于 `while (true)`。

volatile 告诉 JIT 和 CPU：这个变量每次都要读最新值。

**票卖重了（原子性）**

```java
public class TicketDemo {
    private int tickets = 10000;

    public void sell() {                    // 改成 synchronized void sell() 就正确了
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

4 个线程一共调用 20000 次 `sell()`，票应该全部卖光。JDK 17 实测 3 次，剩余票数分别是 2183、1645、0。

余票没减完，说明有两个线程读到了同一个票数，各自减 1 后写回，同一张票被卖了两次。第 3 次的结果刚好对了，这一点更要注意：**并发 bug 不是每次都会出现，跑对一次不代表代码正确**。

## 2.1 用 synchronized 修好它

卖票程序只要给 `sell()` 加上 `synchronized` 就对了。synchronized 是 Java 内置的锁：同一时刻，只允许一个线程执行被它保护的代码。它有三种写法，区别在于锁的是哪个对象：

```java
public synchronized void a() {}          // 锁当前实例 this
public static synchronized void b() {}   // 锁当前类的 Class 对象
synchronized (lockObj) { }               // 锁括号里的对象
```

- **静态方法和普通方法的区别**：锁的是不同对象（Class 对象 vs this），所以一个线程调静态同步方法、另一个调实例同步方法，**不互斥**。
- 不要锁 String 常量和 `Integer` 这类包装类。字符串常量池和 Integer 缓存，会让不相关的代码锁到同一个对象上；而 `count++` 之后 Integer 变成了一个新对象，锁就失效了。
- 构造方法不能用 synchronized 修饰（语法不允许），因为对象构造完成前其他线程本来就拿不到它的引用。

## 2.2 三大问题的根源

两段代码各暴露了一类问题，再加上指令重排带来的一类，就是常说的三大问题：

| 问题 | 根源 | 典型现象 | 谁来解决 |
| --- | --- | --- | --- |
| 可见性 | 每个 CPU 核有自己的缓存，写入先进缓存/写缓冲 | 线程 A 把 stop 改成 true，线程 B 一直读到 false，死循环 | volatile、synchronized、Lock（单元五） |
| 有序性 | 编译器和 CPU 为了性能重排指令 | DCL 单例拿到半初始化对象（2.7 节） | volatile、synchronized |
| 原子性 | 线程在任意两条指令之间都可能被切走 | `count++` 丢失更新 | synchronized、Lock、原子类（单元四） |

**有序性为什么会出问题**：编译器和 CPU 都会为了性能调整指令顺序，但遵守 as-if-serial 规则：不管怎么重排，**单线程**的执行结果不变，有数据依赖的指令也不会被重排。问题在于它只照顾单线程：你在一个线程里先后写两个没有依赖的变量，另一个线程看到的顺序可能是反的。

**两个线程各加一次，结果可能只增加 1。** 回到导读里的 `count++`。把它拆成读、加一、写回三步。T1 和 T2 都读到 0，各自算出 1，后一次写回就覆盖了前一次。用同一把锁保护这三步，第二个线程读到的是 1，最后就能得到 2。

[演示 · 对比 count++ 的两种执行顺序](https://erha1499.github.io/learn-juc/#demo-race)

**如果两个线程各对同一个计数器执行 50 次 `x++` 呢？** 设 `x` 初值为 0，仍按读、加一、写回三步交错执行。最多能得到 100，最少可以只有 **2**。关键在于线程可以保留一个早先读到的值，等另一个线程加了几十次之后才写回。

[演示 · 各加 50 次，怎样交错会得到 2？](https://erha1499.github.io/learn-juc/#demo-min2)

| 步骤 | 线程 A | 线程 B | 内存里的 x |
| --- | --- | --- | --- |
| 1 | 读到 0，还没写回就被切走 | | 0 |
| 2 | | 一口气做完 49 次 | 49 |
| 3 | 用读到的 0 算出 1，写回 | | 1 |
| 4 | | 第 50 次：读到 1，还没写回就被切走 | 1 |
| 5 | 做完剩下的 49 次 | | 50 |
| 6 | | 用读到的 1 算出 2，写回 | 2 |

为什么不能更小？只有第一次自增可能读到 0。最后一次写回来自某个线程的第 50 次自增，它至少读到 1，加一后至少是 2。

## 2.3 底层预备：从 CPU 缓存到 JMM

CPU 算得比内存快得多，所以每个核都有自己的缓存。各个核之间有一套缓存一致性协议（常说的 MESI），保证数据最终一致。但为了不让 CPU 干等，写操作会先放进核里的**写缓冲**，过一会儿才真正生效。

结果有两个。A 核写了一个变量，B 核可能还在读自己缓存里的旧值，这是可见性问题。A 核先后写的两个变量，B 核看到的顺序可能是反的，这是有序性问题。

编译器可以借助 CPU 的**内存屏障**约束读写顺序（见 2.5 节）。下面用两个核来示意 `stop` 的可见性。缓存和写缓冲是帮助理解的一种模型，具体指令随平台而变。

[演示 · A 写了 stop，B 什么时候能看见？](https://erha1499.github.io/learn-juc/#demo-visibility)

> - **普通变量** A 写入 true → B 可能一直沿用旧值 → 循环可能不停
> - **volatile** A 写入 true → B 随后再读 stop → 读到 true 并退出

**JMM 把这些硬件细节抽象成一个简单模型**：

- JMM（Java Memory Model）是一套**规范**，不是 JVM 的内存区域（1.1 节说的堆和栈），别混在一起。
- 它的抽象：共享变量在**主内存**，每个线程有自己的**工作内存**（对应 CPU 缓存、寄存器、写缓冲）。线程只能操作工作内存，再同步回主内存。
- 它的作用：屏蔽 x86、ARM 等硬件内存模型的差异，给程序员一个统一的承诺：**只要你按规则写（用 volatile/锁），就能看到正确的结果**。

### 深入一层（可跳过）：缓存层级、MESI 与写缓冲

CPU 和内存之间隔着好几层缓存，越靠近核越快，容量也越小：

| 层级 | 归属 | 访问耗时（量级） |
| --- | --- | --- |
| 寄存器 | 每个核私有 | 不到 1 纳秒 |
| L1 / L2 缓存 | 每个核私有 | 1\~5 纳秒 |
| L3 缓存 | 多个核共享 | 十几纳秒 |
| 内存 | 所有核共享 | 约 100 纳秒 |

- **缓存行**：缓存不是一个变量一个变量地存，而是按“行”整块搬运，常见的 x86 是 64 字节。一个核改了某个变量，实际是改了它所在的那一整行。4.5 节的伪共享就是这么来的。
- **MESI 协议**：保证多个核缓存同一行时数据一致。每个缓存行有 4 种状态：M（已修改，只有我有，和内存不一致）、E（独占，只有我有，和内存一致）、S（共享，多个核都有）、I（失效，不能再用）。核心规则只有一条：**一个核要写某一行，必须先让其他核里的这一行变成 I**。
- **写缓冲与失效队列**：严格按 MESI 走，每次写都要等其他核回复“已失效”，太慢了。所以 CPU 加了两个队列：写操作先放进**写缓冲（Store Buffer）**就接着往下执行；收到的失效通知先放进**失效队列（Invalidate Queue）**，稍后再处理。

所以“有了 MESI 为什么还要 volatile”的答案是：MESI 本身是一致的，不一致来自它前面的写缓冲和失效队列；内存屏障的作用，就是强制清空这两个队列。

## 2.4 happens-before

**定义**：如果 A happens-before B，那么 A 的结果对 B 可见，且 A 的执行顺序看起来在 B 之前。它说的是**可见性**，不是时间上的先后；JVM 可以重排，只要结果不违反这个关系。

最常用的 4 条规则：

1. **程序顺序规则**：同一线程内，前面的操作 happens-before 后面的操作。
2. **锁规则**：解锁 happens-before 之后对同一把锁的加锁。
3. **volatile 规则**：对 volatile 变量的写 happens-before 之后对它的读。
4. **传递性**：A happens-before B，B happens-before C，则 A happens-before C。

另外两条很直观：调用 `t.start()` 之前做的事，线程 t 都看得到；线程 t 里做的事，`t.join()` 返回之后都看得到。

程序顺序、volatile、传递性三条规则组合起来，就是 volatile 的“顺风车”效应：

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
// 传递性：① happens-before ④，所以 ④ 看得到 ① 写的 42
```

[演示 · B 读到 ready 为 true，能保证打印 42 吗？](https://erha1499.github.io/learn-juc/#demo-hb)

> - **volatile** A 写 data 再写 ready → B 读到 ready 为 true → B 读到 42
> - **普通变量** A 写 data 再写 ready → B 读到 ready 为 true → B 仍可能读到 0

## 2.5 volatile 靠内存屏障

**可见性**：写 volatile 变量时，会立刻刷出写缓冲，并让其他核里这个变量的旧缓存失效；读 volatile 变量时，一定去拿最新值。

**有序性**：编译器会在 volatile 读写的前后插入内存屏障，禁止某些重排。记法只有一句：**volatile 写是“收尾”**，它前面的写必须先完成；**volatile 读是“开头”**，它后面的读写必须等它读完。

使用技巧（由上面的规则直接推出）：一组写操作里，**把 volatile 变量的写放在最后**；一组读操作里，**把 volatile 变量的读放在最前**。2.4 节的 data/ready 例子就是这样写的。如果把 volatile 加在 data 上、ready 不加，就挡不住 ready 的写被提前，就保证不了顺序。

### 深入一层（可跳过）：四类内存屏障与 x86 的实现

屏障按“禁止哪两类操作交换顺序”分 4 种：LoadLoad、StoreStore、LoadStore、StoreLoad。volatile 读写前后插入的是：

| 位置 | 插入的屏障 | 作用 |
| --- | --- | --- |
| volatile 写之前 | StoreStore | 前面的普通写不能排到 volatile 写后面 |
| volatile 写之后 | StoreLoad | volatile 写不能和后面的读交换（开销最大的一种） |
| volatile 读之后 | LoadLoad | 后面的读不能排到 volatile 读前面 |
| volatile 读之后 | LoadStore | 后面的写不能排到 volatile 读前面 |

x86 本身只会发生 Store-Load 这一种重排，所以 JIT 实际只需要在 volatile 写后面加一条 `lock addl $0x0,(%rsp)` 指令：`lock` 前缀会清空写缓冲，并让其他核的缓存失效。

## 2.6 volatile 不保证原子性

```java
volatile int count = 0;
// 10 个线程各执行 1000 次 count++，结果通常小于 10000
```

volatile 只保证“读到的是最新值”，但读、加、写三步之间仍然会被别的线程插队。解决方式：`synchronized`、`ReentrantLock`、`AtomicInteger`。

**volatile 的适用场景**：一写多读的状态标志位（如 `running`），以及下一节的 DCL 单例。

## 2.7 DCL 单例为什么要 volatile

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

`instance = new Singleton()` 实际是三步：分配内存、调用构造方法初始化、把引用赋给 instance。后两步没有数据依赖，可能被重排成“先赋值、后初始化”。

如果真的重排了：线程 A 刚把引用赋给 instance，还没来得及初始化，线程 B 在**锁外面**的第一次检查就看到 instance 不为 null，直接拿去用，用到的是一个还没初始化的对象。

synchronized 只保证锁内的线程看到正确结果，第一次检查在锁外，不受它保护。给 instance 加上 volatile 后，volatile 写前面的屏障保证初始化一定在赋值之前完成。

[演示 · 双重检查锁里，另一个线程会拿到什么？](https://erha1499.github.io/learn-juc/#demo-dcl)

> - **普通引用** A 发布了引用 → B 在锁外读到非空 → 字段可能尚未初始化
> - **volatile** A 初始化后发布引用 → B 在锁外读到非空 → 初始化结果可见

## 2.8 volatile 与 synchronized 对比

| 对比项 | volatile | synchronized |
| --- | --- | --- |
| 修饰对象 | 只能修饰变量 | 方法、代码块 |
| 可见性 | 保证 | 保证（解锁前刷主存，加锁时清工作内存） |
| 有序性 | 保证（禁止重排） | 保证“结果有序”（临界区内仍可重排，但单线程执行，外界无感） |
| 原子性 | **不保证** | 保证 |
| 是否阻塞 | 不阻塞 | 可能阻塞 |
| 性能 | 轻量，读几乎和普通变量一样 | 经锁优化后也不差，但重度竞争时要进内核 |

## 面试这样说

**问：谈谈你对 volatile 的理解。**

> volatile 修饰共享变量，有两个作用。第一是可见性：一个线程写了它，其他线程马上能读到最新值。比如用 boolean 做停止标志，不加 volatile 的话，JIT 可能把循环优化成死循环。第二是禁止指令重排：读写它时会插入内存屏障，典型应用是 DCL 单例，防止别的线程拿到还没初始化完的对象。但它不保证原子性，count++ 这种读改写操作还是要用锁或 AtomicInteger。

## 自测

- [ ] 有了 MESI，为什么还需要 volatile？
- [ ] 用 happens-before 解释上面的 data/ready 例子。
- [ ] DCL 去掉 volatile 会出什么问题？去掉第二次检查呢？
- [ ] 两个线程各加 50 次，最小结果为什么是 2？
