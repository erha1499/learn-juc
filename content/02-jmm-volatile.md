# 单元二 JMM 与 volatile

**给停止标志加 `volatile` 能解决可见性问题，给余票加上它却仍可能超卖。** 区别在于前者只要读到一次新值，后者要把判断和扣减作为一个整体。面试追问 JMM 时，就从这两段代码解释 Java 保证了什么。

## 2.0 两段可能出错的代码

多个线程同时读写同一个共享变量，会出现什么现象？先看两段极简的代码。

**示例一：改了停止标志，循环会停吗？**

**不保证停。** 线程 A 在休眠后写入 `stop = true`，主线程 B 反复检查 `!stop`。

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

JDK 17 的一次测试中，程序打印了“已把 stop 改为 true”，3 秒后循环仍未结束。把声明改为 `static volatile boolean stop` 后，测试中的循环退出了。

**为什么普通字段明明写了，另一个线程却可能看不见？** 两个线程没有约定如何同步这次读写。即时编译器（JIT）可能让循环复用第一次读到的值。仅凭 3 秒未退出，无法断定这次运行具体做了哪种优化。

给 `stop` 加上 `volatile`，在没有其他写入的前提下，B 在这次写之后再读就能看到 `true`。B 何时得到 CPU、何时执行下一次读，仍由调度决定。

**示例二：4 个线程合卖 10000 张票，余票一定是 0 吗？**

**不一定。** 4 个线程各调 5000 次 `sell()`，共尝试卖 20000 次。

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

同一张票可能被卖多次。只剩 1 张时，两个线程都能通过检查，各自读到 1 并写回 0。即使余票看起来正确，也有两次售票成功。**检验是否超卖，还要核对实际售出的总数。**

## 2.1 用 synchronized 修好卖票程序

**用同一把锁保护检查和扣减。** 4 个线程调用同一个 `demo` 的方法，只有拿到这个实例的锁才能进入下面的临界区。

```java
public synchronized void sell() {
    if (tickets > 0) tickets--;
}
```

只给 `tickets--` 加锁够吗？还剩 1 张时，两个线程可能已经在锁外通过检查。即使扣减依次进行，第二个也能把库存减成负数。

`synchronized` 是 Java 内置的互斥锁，有三种写法，区别在于锁的是哪个对象：

```java
public synchronized void a() {}          // 锁当前实例 this
public static synchronized void b() {}   // 锁当前类的 Class 对象
synchronized (lockObj) { }               // 锁括号里的对象
```

- **静态方法与普通方法不互斥**：前者锁的是类的 `Class` 对象，后者锁的是实例 `this`，不是同一把锁。
- **不要锁字符串常量或 `Integer` 这类包装类**：字符串常量池和 `Integer` 缓存（-128 到 127）会让毫不相干的代码锁到同一个对象上；另外，如果锁住一个 `Integer` 变量并在锁内做自增，自动装箱会生成新的 `Integer` 对象，后续线程锁的就不再是同一个对象了。
**为什么同一个类的两个实例还能同时进同步方法？** 两次调用各自锁自己的 `this`。如果保护的是全类共用的静态库存，要让所有访问都使用同一把锁，例如该类的 `Class` 对象。

## 2.2 并发三大问题

**2.0 节的死循环和超卖分别暴露了可见性与原子性问题，再加上指令重排引发的有序性问题，就是并发编程面对的三大问题。**

| 问题 | 根源 | 典型现象 | 解决手段 |
| --- | --- | --- | --- |
| 可见性 | 线程间没有同步这次读写 | 改了 `stop`，另一线程仍用旧值 | `volatile`、同一把锁 |
| 有序性 | 其他线程缺少观察顺序的保证 | 看到了就绪标志，数据却没准备好 | 正确发布数据，见 2.4 节 |
| 原子性 | 多个步骤之间可能穿插其他操作 | `count++` 丢更新 | 同一把锁、合适的原子操作 |

编译器和 CPU 可以在保持单线程语义的前提下调整执行顺序。要让另一个线程也观察到需要的顺序，就要建立跨线程的同步关系。

**原子性为什么会出问题**：就像导读里看到的，假设共享变量 `count` 初值为 0，T1 和 T2 各执行一次 `count++`。它拆成“读、加 1、写回”三步，两个线程交错执行就可能把结果覆盖成 1；用同一把锁包住这三步，结果才是 2。

[演示 · 普通 count++ 交错执行：两次自增结果变成 1](https://erha1499.github.io/learn-juc/#demo-race)

> - **交错丢失** T1 与 T2 都读到 0 → T1 写回 1 → T2 用旧值写回 1 覆盖更新

加上 `synchronized` 把读、加 1、写回绑成整体后，另一个线程连读旧值的机会都没有：

[演示 · 加上 synchronized：两次自增一定得到 2](https://erha1499.github.io/learn-juc/#demo-race-sync)

> - **加锁互斥** T1 持锁完成读加写回 1 → T2 拿锁读到 1 → 写回 2

再看一个极端交错：如果两个线程各自对初值为 0 的 `x` 执行 50 次 `x++`，最终结果最小可能是多少？

按每次自增都分成读、加、写，所有步骤依次交错的教学模型，最多 100，**最少 2**。A 读到 0 暂停，B 加到 49，A 写回 1。接着 B 最后一次读到 1 暂停，A 加到 50，B 仍用刚才的 1 写回 2。

[演示 · 两个线程各加 50 次，结果最小是多少？](https://erha1499.github.io/learn-juc/#demo-min2)

| 步骤 | 线程 A | 线程 B | 内存里的 x |
| --- | --- | --- | --- |
| 1 | 读到 0，还没写回就被切走 | | 0 |
| 2 | | 一口气做完 49 次 | 49 |
| 3 | 用读到的 0 算出 1，写回 | | 1 |
| 4 | | 第 50 次：读到 1，还没写回就被切走 | 1 |
| 5 | 做完剩下的 49 次 | | 50 |
| 6 | | 用读到的 1 算出 2，写回 | 2 |

为什么不能是 1？两个线程第一次自增都有可能读到 0。但最后写回的一定是某个线程的第 50 次自增。它自己早已写过正数，期间谁也不会写回 0，所以这次至少读到 1。这个下界只讨论上面的交错模型。

## 2.3 JMM 解决什么问题

**Java 内存模型（JMM）规定线程间哪些写入必须对哪些读取可见。** 堆和栈回答数据放在哪里，JMM 回答即便共享同一个字段，另一个线程能否依赖这次修改。用同一套规则写程序，不必逐台判断 CPU 的缓存策略。

回看停止标志。A 写入 `true`，B 此前读到的是 `false`。普通字段缺少跨线程的可见性保证，下面展示复用旧值的一种可能执行。

[演示 · 普通变量 stop：线程 B 沿用旧值停不下来](https://erha1499.github.io/learn-juc/#demo-visibility)

> - **普通变量** B 先读到 false → A 改为 true → B 可能沿用旧值，循环不退出

改成 `volatile` 后，B 不能用之前读到的 `false` 代替后续的读取。只要 B 继续检查，就能在写入后的读取中看到新值。

[演示 · 加上 volatile，B 在写入后的读取中看见 true](https://erha1499.github.io/learn-juc/#demo-visibility-vol)

> - **volatile** B 先读到 false → A 写入 true → B 再读到 true 并退出

### 深入一层（可跳过）：缓存一致性和可见性

CPU 按缓存行传输数据。MESI 等缓存一致性协议协调不同核心对同一缓存行的访问。即便硬件能协调缓存，如果编译器让循环一直复用一个旧值，线程也不会发起新的读取。写缓冲等机制还会影响不同地址的写入何时能被观察到。

所以面试追问“有了缓存一致性协议为什么还要 volatile”，要把编译器优化、处理器顺序和 Java 层的同步规则分开说。

## 2.4 happens-before

写并发代码时，不可能每次都去查 CPU 缓存和内存屏障。Java 提供了 **happens-before** 规则，直接用来判断“操作 A 的结果是否一定对操作 B 可见”。

如果 A happens-before B，那么 A 的结果对 B 可见，且 A 的效果看起来发生在 B 之前。它约定的是**可见性结果**，不是物理时间先后——只要不违背这一关系，JVM 依然可以自由重排。

最常用的 4 条规则：

1. **程序顺序规则**：同一线程内，前面的操作 happens-before 后面的操作。
2. **锁规则**：对同一把锁，解锁 happens-before 之后的加锁。
3. **volatile 规则**：对 `volatile` 变量的写 happens-before 之后对它的读。
4. **传递性**：若 A happens-before B 且 B happens-before C，则 A happens-before C。

另外两条常用于启动和收尾。调用 `t.start()` 之前的操作对 t 可见。t 结束前的操作对成功等到它结束的线程可见。限时 `join` 超时返回、对未启动的线程调用 `join`，都不能用来证明 t 已经执行完任务。

**`data` 没加 `volatile`，能保证打印 42 吗？** 只有 A 写这两个字段。B 若先读到 `false`，就什么也不打印。若 B 读到 A 写的 `true`，一定打印 42。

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
// 以下推导以 ③ 读到 ② 写的 true 为前提
// ① → ② 和 ③ → ④ 来自各自线程的程序顺序
// ② → ③ 来自同一 volatile 字段的写和随后的读
// 合起来 ① → ④，所以进入分支后一定看到 42
```

[演示 · ready 加 volatile，读到 true 后为什么能看到 42？](https://erha1499.github.io/learn-juc/#demo-hb)

> - **volatile** ③ 读到 true → ① 到 ④ 有完整的传递关系 → 打印 42

去掉 `ready` 上的 `volatile`，即使看见 `true` 也推不出 `data` 的值，B 可能打印初值 0。

[演示 · ready 不加 volatile：链条断开，可能打印 0](https://erha1499.github.io/learn-juc/#demo-hb-plain)

> - **普通变量** ② 与 ③ 缺少跨线程规则 → 传递链断开 → 可能打印 0

## 2.5 volatile 与内存屏障

**JVM 约束编译器优化，并按处理器需要使用内存屏障。** 屏障限制某些读写跨过指定位置，让其他线程看到的结果符合 JMM。用发布数据的例子理解两个方向。

- 写端先填 `data`，再把 `ready` 写成 `true`，相当于发布前面准备好的数据。
- 读端先读 `ready`，读到 `true` 后再取 `data`，接收这次发布的内容。

**把 A 的两句写操作交换还行吗？** 不行。B 可以刚好在 A 写完 `ready`、还没写 `data` 时执行，合法地打印 0。即使两者都加了 `volatile`，也修不好这个顺序。

### 深入一层（可跳过）：为什么不同机器上的指令不同

常说的释放（release）和获取（acquire）描述两个方向的顺序约束。JVM 还要满足 volatile 操作的同步顺序。不同处理器本身提供的顺序保证不同，可能需要不同的屏障指令。面试时先讲 2.4 节的可见性推导，别把某一条机器指令当成 Java 规定的实现。

## 2.6 volatile 与原子性

给计数器 `count` 加上 `volatile` 后，10 个线程各执行 1000 次 `count++`，结果一定是 10000 吗？

**不保证。** 即使每次读与每次写各自都是原子的，T1 和 T2 仍能先后读到 5，再各写回 6。整个自增由多步组成。单个计数器可以用 `AtomicInteger.incrementAndGet()`，判断余票再扣减则需要把条件也纳入保护。

**`volatile` 的适用场景**：一写多读的状态标志位（如 `stop`、`running`），以及下一节的双重检查锁单例。

## 2.7 双重检查锁单例与 volatile

单例模式希望整个程序里只创建一个实例。为了线程安全又避免每次调用 `getInstance()` 都加锁，常见写法是双重检查锁（DCL，Double-Checked Locking）：锁外先判空，为空才加锁再判一次。

```java
public class Singleton {
    private static volatile Singleton inst;
    private String config;
    private Singleton() { config = "已加载"; }

    public static Singleton getInstance() {
        if (inst == null) {                    // 已有实例就跳过加锁
            synchronized (Singleton.class) {
                if (inst == null) {            // 等锁期间可能已有别人创建
                    inst = new Singleton();
                }
            }
        }
        return inst;
    }
}
```

**两次判空和 `volatile` 各解决什么问题？** 外层判空让后续调用可以直接返回。内层判空防止两个已通过外层检查的线程先后创建实例。`volatile` 负责把构造完成的对象安全地交给锁外读者。

去掉 `volatile`，B 在锁外看到 `inst != null` 时，可能仍看不到构造方法写入的 `config`。下面用“先看见引用，后看见初始化”表示一种允许的观察结果。

[演示 · DCL 不加 volatile：锁外拿到半成品对象](https://erha1499.github.io/learn-juc/#demo-dcl)

> - **无 volatile** 重排先赋值引用 → B 在锁外读到非空 → 拿到未初始化的半成品

恢复 `volatile` 后，构造时写入 `config` 在发布 `inst` 之前。B 读到这个非空引用后，就能看到“已加载”。这和 2.4 节用 `ready` 发布 `data` 是同一条规则。

[演示 · DCL 加上 volatile：先初始化再公开引用](https://erha1499.github.io/learn-juc/#demo-dcl-vol)

> - **加 volatile** 屏障确保先初始化 → 再写引用 → B 拿到的一定是完整对象

## 2.8 volatile 与 synchronized 对比

**只需要发布一个状态或准备好的数据，可以用 `volatile`。多个线程要一起维护一条约束，例如库存不能小于 0，就要保护整个判断和修改。**

| 比较项 | volatile | synchronized |
| --- | --- | --- |
| 作用位置 | 字段 | 方法或代码块 |
| 可见性从哪里来 | 同一字段的写和后续读 | 同一把锁的释放和后续获取 |
| 能否保护多步操作 | 单次读写原子，不能把多步合并 | 共用同一把锁的临界区互斥 |
| 是否等锁 | 不需要 | 竞争时可能阻塞 |

## 面试这样说

**问：谈谈你对 volatile 的理解。**

> volatile 给同一字段的写和后续读建立可见性和顺序保证。比如先写数据再写就绪标志，另一线程读到标志为真后也能看到之前准备的数据。JVM 会约束优化并按需使用内存屏障。它没有把多步操作合并，两个线程还是能读到相同的旧值，所以自增还要用原子类或锁。

**问：线程安全应该从哪些方面考虑？**

> 先看能不能不共享可变状态，比如使用局部数据或不可变对象。需要共享时，先区分发布和更新。只发布一个状态可以用 volatile，单变量条件更新可以用 CAS，多步操作或多个字段要一起变更就用同一把锁保护。

**问：双重检查锁已经用了 synchronized，还需要 volatile 吗？**

> 需要。外面第一次读引用时还没有拿锁，不能靠随后可能跳过的锁保证可见性。构造完成后写入 volatile 引用，其他线程从这个引用读到对象时，就能看到之前的初始化结果。锁里面那次检查也要留着，防止排队的线程再创建一次。

## 自测

- [ ] 选读缓存一致性时，有了 MESI 为什么还需要 volatile？
- [ ] 用 happens-before 解释 2.4 节的 data/ready 例子。
- [ ] DCL 去掉 volatile 会出什么问题？去掉第二次检查呢？
- [ ] 两个线程各加 50 次，最小结果为什么是 2？
- [ ] ready 是 volatile，先写 ready 再写 data，读到 true 后能否打印 0？
