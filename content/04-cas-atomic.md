# 单元四 CAS 与原子类

CAS 是一条 CPU 原子指令：先比较，相等才交换。它不让线程睡下，失败了就重来。

单元二的卖票程序靠 synchronized 修好了，代价是抢不到锁的线程要排队，竞争激烈时还要进内核睡下。本单元换一条路：不加锁，靠一条 CPU 指令保证“读、改、写”不被别的线程打断。

## 4.1 不加锁的 count++

**不加锁，count++ 能不能做对？** 4 个线程各对同一个计数器加 10 万次，结果应该是 400000。一组用普通的 `int`，另一组用 JDK 自带的 `AtomicInteger`。

AtomicInteger 这一组，每次加一是这样写的：

```java
while (true) {
    int v = atomic.get();                       // 读最新值
    if (atomic.compareAndSet(v, v + 1)) break;  // 值还是 v，才改成 v + 1
    // 走到这里，说明别的线程抢先改过了，重来
}
```

`compareAndSet(v, v + 1)` 就是 CAS：如果计数器现在的值还是刚才读到的 v，就改成 v + 1，返回 true；如果已经被别人改过了，什么都不做，返回 false。程序还顺便数了 CAS 失败、重来了多少次。

JDK 17 实测一次的输出：

```text
应为          400000
普通 int      375385
AtomicInteger 400000，CAS 失败重试 598251 次
```

连跑 3 次，普通 int 每次都比 400000 少两三万，AtomicInteger 每次都正好是 400000。

失败重试的次数，3 次都在 55 万次以上，比成功的 40 万次还多。没有一个线程被挡住，冲突了就重来，结果照样正确。代价是竞争激烈时，大量 CPU 花在了重试上（4.3 节）。

代码：`examples/AtomicCounter.java`

## 4.2 CAS 怎么做到原子的

CAS（Compare And Swap，比较并交换）有三个参数：一个内存位置、一个预期值、一个新值。如果内存位置上的值等于预期值，就把它改成新值，返回成功；否则什么都不做，返回失败。**比较和交换由一条指令完成**，中间不会被打断。

硬件上，它是 x86 的 `cmpxchg` 指令。多核时要加 `lock` 前缀，锁住这个变量所在的缓存行，这期间别的核改不了它。`lock` 前缀同时也是一道内存屏障（2.5 节），所以 CAS 还顺带有 volatile 读写的可见性效果。

Java 里，`Unsafe` 类的 native 方法 `compareAndSwapInt` 调用这条指令。它用“哪个对象 + 字段在对象里的位置（偏移量）”定位要改的那块内存。

4.1 节手写的那个循环，就是 `AtomicInteger` 自增的实现：

```java
public class AtomicInteger {
    private volatile int value;              // volatile 保证可见性
    private static final long valueOffset;   // value 字段在对象里的偏移量

    public final int getAndIncrement() {
        return unsafe.getAndAddInt(this, valueOffset, 1);
    }
}

// Unsafe
public final int getAndAddInt(Object o, long offset, int delta) {
    int v;
    do {
        v = getIntVolatile(o, offset);                   // 读最新值
    } while (!compareAndSwapInt(o, offset, v, v + delta)); // 失败就自旋重试
    return v;
}
```

[演示 · 两个线程都读到 5，CAS 怎样避免丢掉一次更新？](https://erha1499.github.io/learn-juc/#demo-cas)

> - **第一次** T1 把 5 改成 6 → T2 还以为是 5 → T2 更新失败
> - **重试** T2 重读得到 6 → 比较并写入 7 → 两次自增都生效

**记住这个组合：volatile（可见性）+ CAS（原子性）+ 自旋（失败重试）**。单元五的锁也是同一套。

## 4.3 CAS 的三个问题

**ABA 问题**：值从 A 变成 B 又变回 A，CAS 以为没变过。对纯数值通常无害，对链表这类指针结构就有害。例如一个无锁栈 A → B → C：

1. 线程 1 准备弹出 A：读到栈顶是 A、下一个是 B，还没 CAS 就被切走。
2. 线程 2 弹出 A，弹出 B，再把 A 压回去，栈变成 A → C。
3. 线程 1 回来执行 CAS（栈顶是 A 就改成 B），成功了。栈顶指向了早已被弹出的 B。

CAS 只比较“是不是 A”，看不出 A 中间离开过又回来了。

解决办法是加版本号。`AtomicStampedReference` 同时比较引用和版本号（stamp），两个都对才成功：

```java
AtomicStampedReference<Integer> ref = new AtomicStampedReference<>(100, 0);
int stamp = ref.getStamp();
ref.compareAndSet(100, 101, stamp, stamp + 1);  // 值和版本号都对才成功
```

[演示 · ABA 问题中，栈顶又变回 A，下一项还是 B 吗？](https://erha1499.github.io/learn-juc/#demo-aba)

> - **只比较引用** 栈顶又是 A → T1 沿用旧的下一项 B → 把已移走的 B 放回栈顶
> - **加上版本号** 版本从 0 变成 3 → T1 重读 A 的下一项 → 弹出 A 后栈顶是 C

**自旋开销大**：竞争激烈时，大量线程 CAS 失败、反复空转，CPU 飙高。4.1 节的实验里，失败的次数已经比成功还多。解决办法是分散热点（4.5 节的 LongAdder），或者竞争太激烈时干脆换成锁。

**只能保证一个变量的原子性**：要同时改两个变量，可以把它们封装成一个不可变对象，用 `AtomicReference` 整体替换；或者直接用锁。

**为什么不能所有锁都用 CAS？**

- 竞争激烈时，一直空转比睡下更浪费 CPU。
- 临界区长时，失败一次就要把整段逻辑重做。
- 发请求、写文件这类有副作用的操作，没法重做。

所以单元五的 ReentrantLock 把两者结合起来：先 CAS 试一次，失败了再排队睡下。

## 4.4 常用的原子类

常用的就三类：

- `AtomicInteger`、`AtomicLong`、`AtomicBoolean`：基本类型。
- `AtomicReference`：引用，4.3 节用它整体替换多个变量。
- `AtomicStampedReference`：带版本号的引用，解决 ABA。

高并发计数，用下一节的 LongAdder。

## 4.5 LongAdder

AtomicLong 的问题：所有线程抢同一个 value，高并发下 CAS 大量失败，就像 4.1 节看到的那样。

LongAdder 的做法是把热点分散开：

1. 维护一个 `base` 和一个 `Cell[] cells` 数组。
2. 没有竞争时，直接 CAS `base`，和 AtomicLong 一样。
3. CAS base 失败（说明有竞争），就创建 cells，每个线程按自己的哈希值去 CAS 对应的 Cell。冲突多了会扩容 cells，最大到 CPU 核数。
4. `sum()` = base + 所有 Cell 的值。

CPU 缓存不是一个变量一个变量地存，而是按“行”整块搬运，常见的一行是 64 字节。不同线程改的 Cell 如果挤在同一行里，会互相让对方的缓存失效，这叫**伪共享**。所以 Cell 用 `@Contended` 注解做了填充，让每个 Cell 独占一行。

代价有两个：`sum()` 不加锁，边算别人边加，所以不是精确的快照；内存占用也更大。

**AtomicLong 还是 LongAdder**：需要精确的实时值或 CAS 语义（如生成序列号）用 AtomicLong；高并发统计计数（QPS、调用次数）用 LongAdder。

## 4.6 悲观锁与乐观锁

synchronized 和 CAS 都学过了，可以放在一起对比。前者是悲观锁，后者是乐观锁：

| 对比项 | 悲观锁 | 乐观锁 |
| --- | --- | --- |
| 假设 | 一定会有人来改，先加锁 | 一般没人改，提交时再检查 |
| 实现 | synchronized、数据库 `select ... for update` | CAS、版本号机制 |
| 失败时 | 阻塞等待 | 重试或放弃 |
| 适合 | 写多、竞争激烈、临界区长 | 读多写少、竞争小、操作短 |

**版本号机制**（数据库常用）：`update t set balance = ?, version = version + 1 where id = ? and version = ?`，影响行数为 0，说明被别人改过了。

Java 里实现乐观锁，可以用原子类（CAS）、`AtomicStampedReference`（带版本号的 CAS），或者自己维护版本号。单元六的 StampedLock 会把这个思路用在读上。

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
