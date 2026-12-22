# 单元十 并发容器与死锁

并发容器是前面各类同步工具的综合应用：`ConcurrentHashMap` 组合了 CAS、`synchronized` 与 `volatile`，阻塞队列则基于 `ReentrantLock` 与 `Condition`。

工程里很少手动给 `HashMap` 或 `ArrayList` 加锁，而是直接使用 JUC 提供的并发容器。本单元先实测普通容器在多线程写下的损坏现象，再看并发容器如何防住这些问题，最后看用锁最常见的事故——死锁。

## 10.1 HashMap 哪里不安全

先回忆 `HashMap` 的结构：底层是一个数组，每个格子叫一个**桶**；哈希值落到同一个桶里的元素串成链表，链表过长时转为红黑树；元素数量超过阈值就**扩容**——建一个两倍大的新数组，把所有元素搬过去。

4 个线程同时往同一个 `HashMap` 里各放 10 万个互不重复的 key，最后会是 400000 个吗？

**不会。不仅数量每次都少，还可能出现 `size()` 对不上、抛异常，甚至线程永远卡死。**

放完后一边遍历统计桶里实际挂着多少元素，一边看 `size()` 返回多少。JDK 17 实测前 3 轮输出：

```text
第  1 轮：5 秒没写完，4 个线程卡在 java.util.HashMap$TreeNode.root 里空转
第  2 轮：数一遍 341095 个，size() 报 396243
第  3 轮：数一遍 311160 个，size() 报 312990
```

连续测试 30 轮，线程安全的话每一项都应是 0：

| 现象 | 30 轮里出现几轮 |
| --- | --- |
| 遍历计数不到 400000 | 28 |
| `size()` 与实际遍历数量对不上 | 28 |
| 线程卡在 `HashMap` 里空转，写不完 | 2 |
| 抛出 `ClassCastException` | 1 |

跑完的 28 轮没有一轮是对的；换成 `ConcurrentHashMap`，每次都准确得到 400000。

`HashMap` 被并发写坏，主要出在三个地方：

- **丢数据**：`put` 先判断目标桶是否为空，为空再写入。两个线程同时看到同一个空桶，后写会覆盖先写。并发扩容时丢得更严重：两个线程各自新建数组搬家，最终只留下一份，另一份搬过去的元素全丢了。
- **`size()` 不准**：`++size` 与单元二的 `count++` 一样，拆成读、加、写三步，并发自增丢失更新，导致 `size()` 与实际元素数对不上。
- **结构损坏**：红黑树节点间有多根父子指针，并发修改可能把父指针绕成环，线程在 `TreeNode.root` 里向上找根节点永远找不到，CPU 飙到 100%；并发树化时链表节点（`Node`）和红黑树节点（`TreeNode`）也可能混写错乱，强转时抛出 `ClassCastException`。

JDK 7 还有一种经典的链表死循环：扩容时链表采用头插法（把节点插在链表开头，会倒转节点顺序），两个线程同时扩容可能把链表连成环，后续 `get` 该桶就会死循环。JDK 8 改为尾插法后链表不再成环，但上面的实验说明，JDK 17 的红黑树依然会被并发写坏卡死。因此多线程读写 Map 必须换用 `ConcurrentHashMap`。

代码：`examples/HashMapRace.java`

## 10.2 ConcurrentHashMap 怎么保证线程安全

面对 10.1 节的三种损坏，`ConcurrentHashMap` 怎么做到既线程安全又尽量不拖慢并发？

**JDK 7 按段加锁，JDK 8 进一步把锁细化到了单个桶：空桶用 CAS，非空桶只锁桶头，读操作完全不加锁。**

- **JDK 7**：由 `Segment` 数组 + `HashEntry` 数组组成。每个 `Segment` 继承 `ReentrantLock`，相当于自带一把锁的小 `HashMap`（默认 16 段），不同段之间可以并发写，最多支持 16 个线程同时写。
- **JDK 8**：底层与 `HashMap` 一样是数组 + 链表 + 红黑树，锁粒度直接细化到**单个桶**：
  - **空桶用 CAS**：目标桶为空时，用 CAS 放入新节点，不加锁。
  - **非空桶锁头节点**：桶里已有元素时，用 `synchronized` 锁住该桶的头节点再插入链表或红黑树，不同的桶互不干扰。
  - **读不加锁**：节点的 `val` 和 `next` 字段均用 `volatile` 修饰，`get` 直接读到最新值。

**几个关键设计取舍**：

- **为什么 JDK 8 去掉 `Segment`**：`Segment` 数量在创建时就固定了（默认 16），并发写上限卡死在 16；JDK 8 锁单个桶，数组有多少桶就能支持多高的并发写，扩容后并发度还会继续提高。
- **为什么锁桶头用 `synchronized` 而不是 `ReentrantLock`**：锁粒度缩到单个桶后竞争很小，`synchronized` 大多停留在轻量级锁，开销极低；若给每个桶头维护一个基于 AQS 的 `ReentrantLock` 对象，内存占用会大得多。
- **为什么不允许 `null` 作为 key 或 value**：`get(key)` 返回 `null` 时会产生歧义——分不清是“键不存在”还是“值本来就是 `null`”。单线程 `HashMap` 可以再调 `containsKey` 确认，但并发场景下两次调用之间数据可能已变，无法确认。
- **复合操作仍非原子**：`if (!map.containsKey(k)) map.put(k, v)` 分两步执行，中间仍可能被其他线程插队；应改用原子的 `putIfAbsent`、`computeIfAbsent` 或 `merge`。

### 深入一层（可跳过）：put 的完整流程

1. 计算 hash；若数组尚未初始化，先通过 CAS 修改状态控制字段 `sizeCtl` 保证只有一个线程完成初始化。
2. 目标桶为空 → CAS 放入新节点，不加锁。
3. 若桶头节点的 hash 值为 `MOVED`（-1），说明正在扩容 → 当前线程先协助迁移部分桶，再重试插入。
4. 否则 → `synchronized` 锁住桶头节点，插入链表或红黑树（链表长度 ≥ 8 且数组长度 ≥ 64 时转红黑树）。
5. 调用 `addCount` 维护元素总数：采用 `baseCount` + `CounterCell[]`，思路与单元四的 `LongAdder` 一致；总数超过阈值则触发扩容。

## 10.3 ArrayList 并发问题与其他并发容器

**实测：`ArrayList` 并发 `add` 会怎样**

4 个线程同时往同一个 `ArrayList` 各 `add` 10 万次，最后会得到 400000 个元素吗？

**不会。除了丢元素，还会冒出大量 `null`，甚至触发持续越界异常。** JDK 17 实测 3 轮：

```text
第 1 轮：size() = 146764，其中 null 13842 个，add 抛越界异常 0 次
第 2 轮：size() = 126582，其中 null 9469 个，add 抛越界异常 2 次
第 3 轮：size() = 431，其中 null 5 个，add 抛越界异常 399539 次，写完后读也越界
对照 synchronizedList：400000
```

`add` 实际分两步——把元素放进 `elementData[size]`，再把 `size` 加 1。并发执行时会出现三种故障：

- **丢元素**：两个线程读到同一个 `size`，写进同一格，`size` 只加了一次，其中一个元素被覆盖。
- **出现 `null`**：一个线程拿着扩容前的旧数组写入，写入时其他线程已把旧数组复制成新数组；新数组里那一格是空的，`size` 却加上了，于是留下 `null`。
- **持续越界**：两个线程同时扩容，后完成的把更短的数组写回，导致 `size` 超过数组长度；由于扩容只在 `size` 恰好等于数组长度时触发，之后每一次 `add` 都抛越界异常（第 3 轮剩下的 39 万多次全部报错）。

代码：`examples/ArrayListRace.java`

**线程安全集合选型**

多线程下使用集合有两条路：给普通集合方法统一套一层锁（下表第 1 行），或换用专门的 JUC 并发容器（其余各行）：

| 容器 | 核心机制 | 适用场景 |
| --- | --- | --- |
| `Vector` / `Hashtable` / `Collections.synchronizedList`、`synchronizedMap` | 每个方法锁整个集合对象；遍历时仍需外部手动加锁（迭代器由多次 `hasNext()` + `next()` 组成，期间其他线程增删会抛并发修改异常） | 并发度低、图省事 |
| `CopyOnWriteArrayList` | 写时加锁并复制整份新数组，修改后用 `volatile` 引用替换；读完全不加锁 | 读极多、写极少（如监听器列表、白名单） |
| `ConcurrentLinkedQueue` | 链表 + CAS，无锁非阻塞 | 高并发队列，不需要阻塞等待 |
| `ArrayBlockingQueue` | 一把 `ReentrantLock` + `notEmpty`/`notFull` 两个 `Condition` | 有界生产者-消费者 |
| `LinkedBlockingQueue` | 读写两把锁 `putLock`/`takeLock`，入队出队可并行 | 吞吐更高，注意显式指定容量 |
| `ConcurrentSkipListMap` | 跳表 + CAS | 需要按键有序的并发 Map |

使用 `CopyOnWriteArrayList` 要留意两个代价：每次写入都会复制整个数组，数据量大或写频次高时内存和 GC 压力大；读线程看到的可能是旧数组快照（**弱一致性**），好处是遍历期间不会抛出 `ConcurrentModificationException`（普通集合边遍历边修改时抛出的并发修改异常）。阻塞队列的四组存取方法（`add`/`offer`/`put`/带超时）见 7.5 节。

## 10.4 死锁

两个线程各占着一把锁，又都在等对方手里那把锁，谁都推进不了——这就是**死锁**。下面是一段最简的死锁代码：

```java
Object a = new Object(), b = new Object();
new Thread(() -> {
    synchronized (a) {
        Thread.sleep(100);     // 省略 try-catch
        synchronized (b) { }   // 等 b
    }
}).start();
new Thread(() -> {
    synchronized (b) {
        Thread.sleep(100);     // 省略 try-catch
        synchronized (a) { }   // 等 a
    }
}).start();
```

[演示 · 加锁顺序相反：互相等待形成死锁](https://erha1499.github.io/learn-juc/#demo-deadlock)

> - **顺序相反** T1 拿 a，T2 拿 b → 各等对方手里的锁 → 形成循环等待死锁

**产生的四个必要条件**（同时满足才会死锁）：

1. **互斥**：一把锁同一时刻只能被一个线程持有。
2. **占有并等待**：线程拿着一把锁去等另一把，且不释放手上的。
3. **不可剥夺**：别的线程不能强行夺走已持有的锁。
4. **循环等待**：线程之间形成等待环（A 等 B，B 等 A）。

**预防：破坏后三个条件之一**（互斥是锁的本意，无法破坏）：

- 破坏“占有并等待”：一次性申请所需的全部资源（例如通过统一管理员分配）。
- 破坏“不可剥夺”：等不到另一把锁时主动放开手里的锁——`synchronized` 做不到，改用 `ReentrantLock.tryLock(timeout)`。
- 破坏“循环等待”（工程最常用）：**所有线程按统一顺序加锁**。例如账户转账，无论谁转给谁，都先锁 ID 较小的账户：

```java
void transfer(Account from, Account to, int amount) {
    Account first  = from.id < to.id ? from : to;
    Account second = from.id < to.id ? to : from;
    synchronized (first) {
        synchronized (second) {
            from.balance -= amount;
            to.balance += amount;
        }
    }
}
```

[演示 · 固定加锁顺序：都先拿 a，打破循环等待](https://erha1499.github.io/learn-juc/#demo-deadlock-order)

> - **都先拿 a** T1 拿 a，T2 空手排队 → T1 拿到 b 并依次释放 → T2 顺利完成

**线上排查步骤**：

1. 用 `jps` 查出 Java 进程号（pid）。
2. 执行 `jstack -l <pid>`，输出末尾会直接打印 `Found one Java-level deadlock`，并列出每个线程持有和等待的锁（加上 `-l` 可同时显示 `ReentrantLock` 持有者，见 5.2 节）。
3. 图形化工具：JConsole 或 VisualVM 提供的“检测死锁”功能。
4. 程序内定期自检：`ManagementFactory.getThreadMXBean().findDeadlockedThreads()`。

## 面试这样说

**问：HashMap 为什么线程不安全？**

> 多个线程同时写 HashMap 会出三种问题。一是丢数据：put 先看桶是不是空的再放，两个线程同时看到空桶，后放的会覆盖先放的；两个线程同时扩容，各建一个新数组，最后只留下一个。二是 size 不准，++size 不是原子操作。三是结构被写坏：JDK 7 扩容用头插法，并发扩容可能把链表连成环，get 时死循环；JDK 8 改成尾插法，链表不再成环，但红黑树的指针仍可能被改乱，JDK 17 上也能复现线程卡在 TreeNode.root 里空转。所以多线程场景要用 ConcurrentHashMap。

**问：ConcurrentHashMap 怎么保证线程安全？**

> JDK 7 用分段锁，Segment 继承 ReentrantLock，默认 16 段，不同段之间可以并发写。JDK 8 改成和 HashMap 一样的数组加链表加红黑树，锁的粒度细化到每个桶：桶为空时用 CAS 插入，不为空时用 synchronized 锁住桶的头节点；读操作不加锁，靠 volatile 保证可见性；元素计数用类似 LongAdder 的 baseCount 加 CounterCell。扩容时其他线程还会帮忙迁移数据。

**问：线程安全的集合有哪些？ArrayList 怎么变成线程安全的？**

> 分两类。一类是每个方法都加 synchronized 的，比如 Vector、Hashtable，以及 Collections.synchronizedList、synchronizedMap 包出来的集合，简单，但所有操作排队，遍历时还要自己加锁。另一类是并发容器：ConcurrentHashMap 锁单个桶；CopyOnWriteArrayList 写时复制、读不加锁，适合读多写少；ConcurrentLinkedQueue 用 CAS；ArrayBlockingQueue、LinkedBlockingQueue 这些阻塞队列用 ReentrantLock 加 Condition。ArrayList 多线程 add 会丢元素、出现 null，甚至一直越界，要么包一层 synchronizedList，要么读多写少时换成 CopyOnWriteArrayList。

**问：死锁产生的条件是什么？怎么诊断？**

> 死锁是多个线程互相持有对方需要的锁并都在等待。产生需要四个条件：互斥、占有并等待、不可剥夺、循环等待。预防就是破坏后三个之一，最常用的是所有线程按固定顺序加锁，或者用 tryLock 加超时。排查时先用 jps 找到进程号，再用 jstack -l 看线程栈（加 -l 可同时查出 ReentrantLock 引起的死锁），它会直接打印 Found one Java-level deadlock，以及每个线程持有和等待的锁；也可以用 JConsole、VisualVM 的死锁检测。

## 自测

- [ ] HashMap 被多个线程同时写，会坏成哪几种样子？
- [ ] ArrayList 并发 add 之后，为什么会出现 null？
- [ ] JDK 8 的 ConcurrentHashMap put 时什么情况用 CAS，什么情况用 synchronized？
- [ ] JDK 8 的 ConcurrentHashMap 为什么去掉了 Segment？
- [ ] 为什么 ConcurrentHashMap 不允许 null？
- [ ] 死锁的四个条件是什么？工程上最常破坏哪个？
- [ ] 线上怀疑死锁，具体怎么查？
