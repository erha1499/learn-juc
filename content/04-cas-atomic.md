# 单元四 CAS 与原子类

CAS 是一条 CPU 原子指令：先比较内存里的当前值是否等于预期值，相等才写入新值，失败则重试而不让线程挂起。

单元二用 `synchronized` 修好了卖票程序的超卖，代价是竞争激烈时线程要排队并进入内核态挂起。本单元换一条无锁思路：靠一条 CPU 指令保证“读、改、写”不被其他线程打断。

## 4.1 不加锁的 count++

不加锁，多个线程并发执行 `count++` 能算对吗？**可以。用 `AtomicInteger` 替代普通 `int`，结果每次都准确，代价是竞争激烈时会反复重试。**

让 4 个线程各自对同一个计数器加 10 万次，正确结果应为 400000。对照组用普通 `int`，实验组用 JDK 提供的 `AtomicInteger`，每次自增的核心循环如下：

```java
while (true) {
    int v = atomic.get();                       // 读最新值
    if (atomic.compareAndSet(v, v + 1)) break;  // 当前值仍是 v，才改成 v + 1
    // 返回 false 说明别的线程抢先改过了，回到循环开头重来
}
```

`compareAndSet(v, v + 1)` 就是 CAS：如果计数器现在的值仍是刚才读到的 `v`，就改成 `v + 1` 并返回 `true`；如果已被别的线程修改，则什么都不做并返回 `false`。测试程序顺带统计了 CAS 失败重试的总次数，JDK 17 实测一次的输出：

```text
应为          400000
普通 int      375385
AtomicInteger 400000，CAS 失败重试 598251 次
```

连跑 3 次，普通 `int` 每次都少两三万，`AtomicInteger` 每次都正好是 400000；但失败重试次数 3 次都在 55 万次以上，甚至超过成功的 40 万次。全程没有线程被阻塞，冲突了就重来，结果依然准确；代价是高竞争下大量 CPU 时间花在重试上（见 4.3 节）。

代码：`examples/AtomicCounter.java`

## 4.2 CAS 怎么做到原子的

4.1 节的 `compareAndSet` 没加锁，凭什么保证“比较”和“修改”之间不被别的线程插队？**因为 CAS（Compare And Swap，比较并交换）把这两步合进了一条 CPU 原子指令里执行。**

CAS 接收三个参数：内存位置、预期值和新值。只有内存里的值等于预期值时才会改成新值并返回成功，否则不做修改并返回失败。

硬件上，x86 对应的是 `cmpxchg` 指令。多核环境下会加上 `lock` 前缀锁住对应缓存行，防止其他核心同时修改；`lock` 前缀本身也是一道内存屏障（见 2.5 节），因此 CAS 还顺带具备 `volatile` 读写的可见性效果。

Java 层面通过 `Unsafe` 类的本地方法（`native`，底层由 C++ 调用 CPU 指令）`compareAndSwapInt` 触发这条指令，按“对象引用 + 字段在对象内的内存偏移量”定位要修改的字段。4.1 节手写的循环，正是 `AtomicInteger` 自增的真实实现：

```java
public class AtomicInteger {
    private volatile int value;              // volatile 保证可见性
    private static final long valueOffset;   // value 字段在对象里的偏移量

    public final int getAndIncrement() {
        return unsafe.getAndAddInt(this, valueOffset, 1);
    }
}

// JDK 8 Unsafe 内部实现（JDK 9+ 迁至 jdk.internal.misc.Unsafe，方法改名为 compareAndSetInt，原理相同）
public final int getAndAddInt(Object o, long offset, int delta) {
    int v;
    do {
        v = getIntVolatile(o, offset);                     // 读最新值
    } while (!compareAndSwapInt(o, offset, v, v + delta)); // 失败就自旋重试
    return v;
}
```

假设内存里的 `value` 初值是 5，线程 T1 和 T2 同时调用 `getAndIncrement()` 并都读到了 5，接下来会发生什么？

[演示 · 两个线程都读到 5，CAS 会怎么处理？](https://erha1499.github.io/learn-juc/#demo-cas)

> - **第一次** T1 把 5 改成 6 → T2 还以为是 5 → T2 更新失败
> - **重试** T2 重读得到 6 → 比较并写入 7 → 两次自增都生效

这套“`volatile` 保证可见性 + CAS 保证原子性 + 自旋重试”的组合，也是下一单元 AQS 锁的基础。

## 4.3 CAS 的三个局限

**CAS 不是万能的：它存在 ABA 问题、高竞争下自旋消耗 CPU，且单次只能保护一个变量。**

**ABA 问题**：内存值从 A 变成 B 又变回 A，CAS 检查时只看“现在是不是 A”，误以为一直没变过。对单纯计数通常无害，但对链表、栈这类指针结构会破坏数据结构。例如一个无锁栈 `A → B → C`：

1. 线程 T1 准备弹出栈顶 A：读到栈顶是 A、下一个节点是 B，还没执行 CAS 就被切走。
2. 线程 T2 依次弹出 A 和 B，再把 A 压回栈顶，此时栈变成 `A → C`。
3. 线程 T1 恢复执行，做 CAS（预期栈顶是 A，则改成 B），居然成功了——结果栈顶指向了早已被 T2 移走的 B。

[演示 · AtomicReference 遇到 ABA：栈顶被偷偷改坏](https://erha1499.github.io/learn-juc/#demo-aba)

> - **只比引用** T2 弹走 A、B 再压回 A → T1 见栈顶仍是 A → 误把已被拿走的 B 放回栈顶

解决办法是给引用附带一个单调递增的版本号。JDK 的 `AtomicStampedReference` 每次 CAS 会同时比对引用和版本号（stamp），两者都一致才更新：

```java
// 每次修改让版本号加 1，值与版本号同时匹配才成功
int stamp = ref.getStamp();
ref.compareAndSet(oldNode, nextNode, stamp, stamp + 1);
```

[演示 · AtomicStampedReference：版本号抓出 ABA](https://erha1499.github.io/learn-juc/#demo-aba-stamp)

> - **加版本号** 版本号从 0 变成 3 → T1 首次 CAS 失败 → 重读后正确弹出 A，栈顶变 C

**自旋开销大**：竞争激烈时，大量线程反复 CAS 失败、原地空转，会把 CPU 打满（4.1 节的实验里失败次数已超过成功次数）。计数场景可以用 4.5 节的 `LongAdder` 分散热点；一般业务竞争激烈时直接换用锁。

**只能保证单个变量的原子性**：需要同时原子更新多个字段时，可以把它们封装成一个不可变对象，用 `AtomicReference` 整体替换引用，或者直接加锁。

**为什么不能所有锁都只用 CAS？** 一是竞争激烈时空转比挂起更费 CPU；二是临界区很长时，失败一次就得重跑整段逻辑；三是发网络请求、写文件这类有副作用的操作无法重做。因此下一单元的 `ReentrantLock` 把两者结合起来：先用 CAS 试抢一次，失败再排队挂起。

## 4.4 常用的原子类

**JUC 按保护的数据类型把常用原子类分为三类，高并发计数场景则单独提供 `LongAdder`。**

| 原子类 | 保护什么 | 典型用途 |
| --- | --- | --- |
| `AtomicInteger` / `AtomicLong` / `AtomicBoolean` | 基本类型 | 计数器、序列号、状态标志切换 |
| `AtomicReference` | 对象引用 | 把多个关联字段打包成不可变对象整体替换 |
| `AtomicStampedReference` | 引用 + 整型版本号 | 避免指针或状态反复横跳时的 ABA 问题 |
| `LongAdder` | 分段累加的长整型 | 高并发统计计数（见 4.5 节） |

## 4.5 LongAdder

既然已经有了 `AtomicLong`，高并发计数场景为什么还要再提供一个 `LongAdder`？**因为 `AtomicLong` 所有线程争抢同一个变量容易频繁重试，`LongAdder` 把争抢分散到了多个 `Cell` 上。**

具体做法是分段累加：

1. 内部维护一个基础值 `base` 和一个 `Cell[] cells` 数组。
2. 没有竞争时，直接 CAS 修改 `base`，开销与 `AtomicLong` 相同。
3. CAS `base` 失败（出现竞争）时初始化 `cells`，每个线程按自己的探针哈希值去 CAS 对应的 `Cell`；冲突增多时扩容 `cells`，上限为 CPU 核数。
4. 读取总数时调用 `sum()`，把 `base` 和所有 `Cell` 的值累加返回。

CPU 缓存按“缓存行”（x86 常见为 64 字节）整块搬运。如果两个不同线程修改的 `Cell` 恰好挤在同一个缓存行里，一个核写完会让另一个核整行缓存失效，这种互相拖慢的现象叫**伪共享**。`LongAdder` 在 `Cell` 类上加了 `@Contended` 注解做内存填充，让每个 `Cell` 独占一行。

分散热点带来两个代价：`sum()` 不加锁，边求和边有线程在累加，返回的不是某一时刻的精确快照；同时 `Cell` 数组和缓存行填充占用更多内存。

**怎么选**：需要精确实时值或 CAS 语义（如生成递增 ID）用 `AtomicLong`；高并发统计计数（如每秒查询数 QPS、接口调用次数）用 `LongAdder`。

## 4.6 悲观锁与乐观锁

**悲观锁假设冲突一定会发生、操作前先上锁；乐观锁假设冲突较少、不加锁操作，提交时再校验数据是否被别人改过。**

学完 `synchronized` 和 CAS 后，可以把这两类并发思想放在一起对比：

| 对比项 | 悲观锁 | 乐观锁 |
| --- | --- | --- |
| 基本假设 | 一定会有人并发修改，先加锁占住 | 一般没人同时改，提交时再校验 |
| 典型实现 | `synchronized`、数据库 `select ... for update` | CAS、数据库版本号机制 |
| 冲突时处理 | 阻塞等待锁释放 | 重试或放弃 |
| 适用场景 | 写多、竞争激烈、临界区长 | 读多写少、竞争小、操作短 |

数据库里常用**版本号机制**实现乐观锁：`update t set balance = ?, version = version + 1 where id = ? and version = ?`。如果影响行数为 0，说明这期间已有别的事务改过版本号，当前更新放弃或重试。

Java 里实现乐观锁，常用原子类（CAS）、`AtomicStampedReference`（带版本号的 CAS），或自己在业务对象里维护版本字段。

## 面试这样说

**问：CAS 你知道吗？有什么问题？**

> CAS 是 Compare And Swap，比较并交换，有三个参数：内存位置、预期值和新值，只有内存里的值等于预期值时才改成新值，否则失败。它是乐观锁的思想，不加锁，失败就自旋重试。原子性由 CPU 的 cmpxchg 指令保证，Java 里通过 Unsafe 调用，AtomicInteger 就是 volatile 的 value 加上 CAS 自旋实现的。它有三个问题：ABA 问题，用 AtomicStampedReference 加版本号解决；竞争激烈时自旋开销大，可以用 LongAdder 分散热点；只能保证一个变量的原子操作，多个变量要封装成 AtomicReference 或直接加锁。

**问：乐观锁和悲观锁有什么区别？**

> 悲观锁认为一定会有人来改，先加锁再操作，比如 synchronized 和 ReentrantLock，适合写多、竞争激烈的场景。乐观锁认为一般没人改，操作时不加锁，提交时再检查有没有被改过，用 CAS 或数据库版本号实现，适合读多写少。

## 自测

- [ ] CAS 的原子性由谁保证？Java 层面调的是什么？
- [ ] 4.1 节的实验里 CAS 失败了几十万次，结果为什么还是对的？
- [ ] 举一个 ABA 真的会出问题的例子。
- [ ] LongAdder 为什么比 AtomicLong 快？代价是什么？
- [ ] 为什么不能所有锁都用 CAS？
