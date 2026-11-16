# 单元二 JMM 与 volatile：并发 bug 从哪里来

本单元的核心：并发 bug 来自三个硬件/编译器优化，JMM 用 happens-before 给出可见性承诺，volatile 用内存屏障兑现其中的**可见性和有序性，但不管原子性**。

**学完这个单元，你能：**

- 用两段能跑的代码，说清可见性、有序性、原子性三类问题从哪来。
- 用 synchronized 修好一段线程不安全的代码。
- 说清 volatile 能保证什么、不能保证什么，并写出正确的 DCL 单例。

## 2.0 先看现象：两段会出错的代码

先把问题跑出来，后面的原理就是在解释这两个现象。

**现象一：改了变量，循环却停不下来（可见性）**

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

在 JDK 17 上实测：打印了“已把 stop 改为 true”，但 3 秒后程序仍在循环。把 `stop` 改成 `volatile` 后，循环立刻结束。原因在 JIT（即时编译器）：HotSpot 一开始逐条解释执行字节码，发现某段代码执行得特别频繁（热点代码），就把它编译成机器码并做激进优化。这里循环执行次数太多，JIT 认为 `stop` 在循环里没人改，就把它提到循环外只读一次，等价于 `while (true)`。volatile 告诉 JIT 和 CPU：这个变量每次都要读最新值。

**现象二：票卖重了（原子性）**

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

4 个线程一共调用 20000 次 `sell()`，票应该全部卖光。实测 3 次得到剩余 2183、1645、0。余票没减完，说明有两个线程读到了同一个票数、各自减 1 后写回，同一张票被卖了两次。还要注意，第 3 次的结果刚好对了：**并发 bug 不是每次都会出现，跑对一次不代表代码正确**。

## 2.1 先修好它：synchronized 怎么用

现象二只要给 `sell()` 加上 `synchronized` 就对了。synchronized 是 Java 内置的锁：同一时刻，只允许一个线程执行被它保护的代码。它有三种写法，区别在于锁的是哪个对象：

```java
public synchronized void a() {}          // 锁当前实例 this
public static synchronized void b() {}   // 锁当前类的 Class 对象
synchronized (lockObj) { }               // 锁括号里的对象
```

- **静态方法和普通方法的区别**：锁的是不同对象（Class 对象 vs this），所以一个线程调静态同步方法、另一个调实例同步方法，**不互斥**。
- 不要锁 String 常量和 `Integer` 等包装类：字符串常量池和 Integer 缓存会让不相关的代码锁到同一个对象；`count++` 之后 Integer 又变成了新对象，锁就失效了。
- 构造方法不能用 synchronized 修饰（语法不允许），因为对象构造完成前其他线程本来就拿不到它的引用。

## 2.2 三大问题的根源

| 问题 | 根源 | 典型现象 | 谁来解决 |
| --- | --- | --- | --- |
| 可见性 | 每个 CPU 核有自己的缓存，写入先进缓存/写缓冲 | 线程 A 把 flag 改成 true，线程 B 一直读到 false，死循环 | volatile、synchronized、Lock |
| 有序性 | 编译器和 CPU 为了性能重排指令 | DCL 单例拿到半初始化对象 | volatile、synchronized |
| 原子性 | 线程在任意两条指令之间都可能被切走 | `count++` 丢失更新 | synchronized、Lock、CAS/原子类 |

**有序性为什么会出问题**：编译器和 CPU 都会为了性能调整指令顺序，但遵守 as-if-serial 规则：不管怎么重排，**单线程**的执行结果不变，有数据依赖的指令也不会被重排。问题在于它只照顾单线程：你在一个线程里先后写两个没有依赖的变量，另一个线程看到的顺序可能是反的。

`count++` 为什么不是原子的？它在编译后是三条独立的指令：读 count → 加 1 → 写回（用 `javap -c` 反编译 `examples/SyncBytecode.java` 能亲眼看到）。线程可以在任意两条之间被切走：两个线程都读到 5，各自加 1 后都写回 6，就丢了一次更新。

**场景题：两个线程各对 `int x = 0` 执行 50 次 `x++`，结果可能是多少？** 答：最大 100；大多数人会答最小 50，但理论最小是 **2**。构造方式：A 读到 0 后被挂起；B 跑完 49 次；A 写回 1；B 读到 1 后被挂起；A 跑完剩下 49 次；B 写回 2。

## 2.3 底层预备：从 CPU 缓存到 JMM

CPU 算得比内存快得多，所以每个核都有自己的缓存。各个核之间有一套缓存一致性协议（常说的 MESI）保证数据最终一致，但为了不让 CPU 干等，写操作会先放进核里的**写缓冲**，别的核收到的“失效”通知也会先排队。结果是：A 核写了一个变量，B 核可能还在读自己缓存里的旧值（可见性）；A 核先后写的两个变量，B 核看到的顺序也可能是反的（有序性）。CPU 提供了一种叫**内存屏障**的指令，作用是强制把写缓冲刷出去、让别的核丢掉旧缓存，volatile 靠的就是它（2.5 节）。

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

## 2.4 happens-before：JMM 给的承诺

**定义**：如果 A happens-before B，那么 A 的结果对 B 可见，且 A 的执行顺序看起来在 B 之前。它说的是**可见性**，不是时间上的先后；JVM 可以重排，只要结果不违反这个关系。

最常用的 4 条规则：

1. **程序顺序规则**：同一线程内，前面的操作 hb 后面的操作。
2. **锁规则**：解锁 hb 之后对同一把锁的加锁。
3. **volatile 规则**：对 volatile 变量的写 hb 之后对它的读。
4. **传递性**：A hb B，B hb C，则 A hb C。

另外两条很直观：调用 `t.start()` 之前做的事，线程 t 都看得到；线程 t 里做的事，`t.join()` 返回之后都看得到。

规则 1、3、4 组合起来就是 volatile 的“顺风车”效应：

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
// ① hb ②（程序顺序），② hb ③（volatile），③ hb ④（程序顺序）⇒ ① hb ④
```

## 2.5 volatile 的底层：内存屏障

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

**volatile 的适用场景**：一写多读的状态标志位（如 `running`）、DCL 单例、配合 CAS 使用（原子类和 AQS 里的 value/state 都是 volatile）。

## 2.7 DCL 单例：为什么已经有 synchronized 还要 volatile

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

`instance = new Singleton()` 实际是三步：① 分配内存 → ② 调用构造方法初始化 → ③ 把引用赋给 instance。②③ 可能重排为 ①③②。线程 A 执行完 ③ 还没 ② 时，线程 B 在**锁外面**的第一次检查看到 instance 不为 null，直接拿去用，就用到了未初始化的对象。

synchronized 只保证锁内的线程看到正确结果，第一次检查在锁外，不受它保护。volatile 写前面的屏障保证②一定在③之前完成。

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
