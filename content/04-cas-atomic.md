# 单元四 CAS 与原子类：乐观并发的地基

本单元的核心：CAS 是一条 CPU 原子指令，“先比较再交换”。它不阻塞线程，失败就重试。原子类、AQS、ConcurrentHashMap 的底层都是它。

**学完这个单元，你能：**

- 说清 CAS 是什么，为什么不加锁也能保证原子性。
- 说出 CAS 的三个问题和对应的解决办法。
- 知道什么时候用 AtomicLong、什么时候用 LongAdder。

## 4.1 悲观锁与乐观锁

| 对比项 | 悲观锁 | 乐观锁 |
| --- | --- | --- |
| 假设 | 一定会有人来改，先加锁 | 一般没人改，提交时再检查 |
| 实现 | synchronized、ReentrantLock、数据库 `select ... for update` | CAS、版本号机制 |
| 失败时 | 阻塞等待 | 重试或放弃 |
| 适合 | 写多、竞争激烈、临界区长 | 读多写少、竞争小、操作短 |

**版本号机制**（数据库常用）：`update t set balance = ?, version = version + 1 where id = ? and version = ?`，影响行数为 0 说明被别人改过了。

**Java 里实现乐观锁的方式**：Atomic 原子类（CAS）、`AtomicStampedReference`（带版本号的 CAS）、`StampedLock` 的乐观读、自己维护版本号。

## 4.2 CAS 怎么做到原子的

CAS(V, E, N)：如果内存位置 V 的值等于预期值 E，就把它更新为 N，返回成功；否则什么都不做，返回失败。**比较和交换是一条指令完成的**，中间不会被打断。

- 硬件：x86 的 `cmpxchg` 指令，多核下加 `lock` 前缀，锁住该缓存行（早期是锁总线）。`lock` 前缀同时起到内存屏障作用，所以 CAS 也有 volatile 读写的内存语义。
- Java：通过 `Unsafe` 类的 native 方法 `compareAndSwapInt` 调用这条指令，用“哪个对象 + 字段在对象里的位置”定位要改的那块内存。

`AtomicInteger` 的自增实现：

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

**记住这个组合：volatile（可见性）+ CAS（原子性）+ 自旋（失败重试）**。单元五的 AQS 也是同一套。

## 4.3 CAS 的三个问题及解决

**① ABA 问题**：值从 A 变成 B 又变回 A，CAS 以为没变过。对纯数值通常无害，但对指针结构有害。例如无锁栈：栈顶 A 被弹出、又压回一个新的 A，中间的节点已经变了。

- 解决：加版本号。`AtomicStampedReference` 同时比较引用和版本号（stamp）；`AtomicMarkableReference` 用一个 boolean 标记“是否改过”。

```java
AtomicStampedReference<Integer> ref = new AtomicStampedReference<>(100, 0);
int stamp = ref.getStamp();
ref.compareAndSet(100, 101, stamp, stamp + 1);  // 值和版本号都对才成功
```

**② 自旋开销大**：竞争激烈时大量线程 CAS 失败、反复空转，CPU 飙高。

- 解决：分散热点（`LongAdder`）；限制自旋次数后挂起（AQS 的做法）；竞争太激烈就换悲观锁。

**③ 只能保证一个变量的原子性**：

- 解决：把多个变量封装成一个不可变对象，用 `AtomicReference` 整体替换；或者直接用锁。

**为什么不能所有锁都用 CAS？** 竞争激烈时空转比挂起更浪费；临界区长时，重试的代价就是把整段逻辑重做；带副作用的操作（发请求、写文件）没法重试；多变量不好处理。所以 AQS 的做法是“CAS 快速路径 + 失败后排队挂起”，取两者之长。

## 4.4 原子类家族

最常用的是两类：**基本类型**的 `AtomicInteger`、`AtomicLong`、`AtomicBoolean`，以及带版本号、能解决 ABA 的**引用类型** `AtomicStampedReference`。此外还有按下标更新的数组版（如 `AtomicIntegerArray`）、给已有类的 volatile 字段做 CAS 的字段更新器（如 `AtomicIntegerFieldUpdater`），以及高并发计数用的 `LongAdder`（下一节）。

## 4.5 LongAdder：用“分散热点”解决自旋问题

AtomicLong 的问题：所有线程抢同一个 value，高并发下 CAS 大量失败。

LongAdder 的做法：

1. 维护一个 `base` 和一个 `Cell[] cells` 数组。
2. 没有竞争时，直接 CAS `base`，和 AtomicLong 一样。
3. CAS base 失败（说明有竞争），就创建 cells，每个线程按自己的哈希值（probe）去 CAS 对应的 Cell。冲突多了会扩容 cells，最大到 CPU 核数。
4. `sum()` = base + 所有 Cell 的值。

- 不同线程改的 Cell 如果挤在同一个缓存行里，会互相让对方的缓存失效，这叫**伪共享**（缓存行见 2.3 节）。所以 Cell 用 `@Contended` 注解做了填充，让每个 Cell 独占一个缓存行。
- 代价：`sum()` 不加锁，边计算别人边加，所以不是精确的快照；内存占用更大。

**AtomicLong vs LongAdder**：需要精确实时值或 CAS 语义（如生成序列号）用 AtomicLong；高并发统计计数（QPS、调用次数）用 LongAdder。这个“分段分散热点”的思路和 ConcurrentHashMap 的 size 统计（`CounterCell`）完全一样。

## 4.6 CAS 和 AQS 的关系

CAS 是工具，AQS 是用它搭的框架。AQS 里用 CAS 的地方：修改 `state` 抢锁、把新节点 CAS 到队尾、修改节点的 waitStatus。AQS 在 CAS 之上补上了 CAS 自己做不到的事：抢不到时怎么排队、怎么挂起、怎么唤醒。

## 面试这样说

**问：CAS 你知道吗？有什么问题？**

> CAS 是 Compare And Swap，比较并交换，有三个参数：内存值 V、预期值 E、新值 N，只有 V 等于 E 时才把 V 改成 N，否则失败。它是乐观锁的思想，不加锁，失败就自旋重试。原子性由 CPU 的 cmpxchg 指令保证，Java 里通过 Unsafe 调用，AtomicInteger 就是 volatile 的 value 加上 CAS 自旋实现的。它有三个问题：ABA 问题，用 AtomicStampedReference 加版本号解决；竞争激烈时自旋开销大，可以用 LongAdder 分散热点；只能保证一个变量的原子操作，多个变量要封装成 AtomicReference 或直接加锁。

**问：乐观锁和悲观锁有什么区别？**

> 悲观锁认为一定会有人来改，先加锁再操作，比如 synchronized 和 ReentrantLock，适合写多、竞争激烈的场景。乐观锁认为一般没人改，操作时不加锁，提交时再检查有没有被改过，用 CAS 或数据库版本号实现，适合读多写少。

## 自测

- [ ] CAS 的原子性由谁保证？Java 层面调的是什么？
- [ ] 举一个 ABA 真的会出问题的例子。
- [ ] LongAdder 为什么比 AtomicLong 快？代价是什么？
- [ ] 为什么不能所有锁都用 CAS？
