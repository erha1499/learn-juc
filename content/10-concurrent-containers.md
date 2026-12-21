# 单元十 并发容器与死锁

并发容器是前面所有工具的综合应用：ConcurrentHashMap 用 CAS、synchronized 和 volatile，阻塞队列用 ReentrantLock 和 Condition。

工程里很少自己给 HashMap 加锁，而是直接用 JDK 写好的并发容器。本单元先看 HashMap 和 ArrayList 被多个线程同时写会坏成什么样，再看并发容器怎么用前面学过的工具防住这些问题，最后看用锁最常见的事故：死锁。

## 10.1 HashMap 哪里不安全

先回忆 HashMap 的结构：一个数组，每个格子叫一个**桶**；hash 落到同一个桶的元素串成链表，链表太长时转成红黑树。元素多到一定程度就**扩容**：建一个两倍大的新数组，把所有元素搬过去。

**4 个线程同时往一个 HashMap 里放不同的 key，最后有几个？** 每个线程放 10 万个，key 互不重复，正确答案是 400000。放完后用两种方式数：遍历一遍，数真正挂在桶里的元素；再看 `size()` 报多少。JDK 17 实测，一次运行的前 3 轮：

```text
第  1 轮：5 秒没写完，4 个线程卡在 java.util.HashMap$TreeNode.root 里空转
第  2 轮：数一遍 341095 个，size() 报 396243
第  3 轮：数一遍 311160 个，size() 报 312990
```

一共跑了 3 次、30 轮。线程安全的话，下面每一行都应该是 0：

| 现象 | 30 轮里出现几轮 |
| --- | --- |
| 数一遍不到 400000 | 28 |
| `size()` 和数一遍对不上 | 28 |
| 线程卡在 HashMap 里空转，永远写不完 | 2 |
| 抛出 `ClassCastException` | 1 |

跑完的 28 轮没有一轮是对的；换成 ConcurrentHashMap，每次都是 400000。

坏法有三种：

- **丢数据**：put 先看目标桶空不空，空就把新节点放进去。这是“先检查再写”两步，两个线程同时看到同一个桶是空的，后放的会把先放的覆盖掉。扩容时丢得更多：两个线程同时扩容，各建一个新数组搬家，最后只有一个新数组留下，另一个线程搬过去的元素全丢了。
- **size 不准**：`++size` 和单元二的 `count++` 一样，是读、加、写三步，两个线程同时加只算一次。所以 `size()` 和真正的元素个数对不上，有时多有时少。
- **结构被写坏**：红黑树的节点之间有好几根指针，几个线程同时改，可能把父指针改成一个环。线程在 `TreeNode.root` 里顺着父指针找根节点，绕着环永远找不到，CPU 一直 100%。节点的类型也可能被改乱，抛出 ClassCastException。

面试里常说的“HashMap 死循环”指的是 JDK 7：扩容时链表用头插法搬家，两个线程同时扩容可能把链表连成环，之后 get 这个桶就死循环。JDK 8 改成尾插法，链表不会再成环，但上面的实验说明，JDK 17 的红黑树照样能卡死。

所以 HashMap 只能在单线程里用，多个线程写就换成 ConcurrentHashMap。

代码：`examples/HashMapRace.java`

## 10.2 ConcurrentHashMap 怎么保证线程安全

10.1 节的三种坏法，ConcurrentHashMap 都得防住。

**JDK 7**：`Segment` 数组 + HashEntry 数组。Segment 继承 ReentrantLock，默认 16 个，不同 Segment 互不影响（分段锁），最多支持 16 个线程同时写。

**JDK 8**：去掉 Segment，结构和 HashMap 一样，**锁粒度细化到单个桶**。记住三点：

- **空桶用 CAS**：目标桶为空时，用 CAS 放入新节点，不加锁。
- **非空桶锁头节点**：桶里已有元素时，用 synchronized 锁住桶的头节点，再插入链表或红黑树。不同的桶互不影响。
- **读不加锁**：Node 的 `val` 和 `next` 是 volatile 的，get 总能读到最新值。

常被追问的几个细节：

- **JDK 8 为什么去掉 Segment**：Segment 的个数在创建时就定死了（默认 16），最多 16 个线程同时写，再多只能排队；JDK 8 锁的是单个桶，数组有多大，能同时写的线程就有多少，扩容后还会变多。
- **为什么用 synchronized 而不是 ReentrantLock**：锁粒度只是一个桶，竞争很小，大多停留在轻量级锁；不需要每个节点都继承 AQS，节省内存。
- **为什么不允许 null 的 key 和 value**：`get` 返回 null 时会有歧义，分不清是“不存在”还是“值就是 null”。HashMap 可以再调 `containsKey` 确认，但并发下两次调用之间数据可能已变，没法确认。
- **复合操作不是原子的**：`if (!map.containsKey(k)) map.put(k, v)` 仍然有竞态条件，要用 `putIfAbsent`、`computeIfAbsent`、`merge`。

### 深入一层（可跳过）：put 的完整流程

1. 计算 hash。数组未初始化就先初始化（用 CAS 修改 `sizeCtl` 保证只有一个线程初始化）。
2. 目标桶为空 → CAS 放入新节点，不加锁。
3. 桶头节点的 hash 为 `MOVED`（-1），说明正在扩容 → 当前线程先帮忙迁移数据，再重试。
4. 否则 → synchronized 锁住桶头节点，在链表或红黑树里插入。链表长度 ≥ 8 且数组长度 ≥ 64 时转红黑树。
5. `addCount` 统计元素个数：`baseCount` + `CounterCell[]`，就是单元四的 LongAdder 思路。超过阈值触发扩容。

## 10.3 ArrayList 和其他并发容器

HashMap 的问题，ArrayList 也有。**4 个线程同时往一个 ArrayList 里各 add 10 万次，最后有几个？** 正确答案还是 400000。JDK 17 实测：

```text
第 1 轮：size() = 146764，其中 null 13842 个，add 抛越界异常 0 次
第 2 轮：size() = 126582，其中 null 9469 个，add 抛越界异常 2 次
第 3 轮：size() = 431，其中 null 5 个，add 抛越界异常 399539 次，写完后读也越界
对照 synchronizedList：400000
```

`add` 做两件事：把元素写进 `elementData[size]` 这一格，再把 size 加一。几个线程同时做，就会出现三种结果：

- 两个线程读到同一个 size，写进同一格，size 只加了一次，元素丢了。
- 一个线程拿着扩容前的旧数组写，写进去时，别的线程已经把旧数组复制成新数组了。新数组里这一格是空的，size 却加上了，留下 null。
- 两个线程同时扩容，后完成的那个可能把一个更短的数组写回去，size 就比数组还长了。扩容只在 size 正好等于数组长度时才触发，从此每次 add 都越界。第 3 轮就是这样，剩下的 39 万多次 add 全部抛了异常。

代码：`examples/ArrayListRace.java`

要在多线程下用集合，有两条路：给普通集合套一层锁（下表第一行），或者直接换成并发容器（其余几行）。

| 容器 | 原理 | 适合 |
| --- | --- | --- |
| `Vector` / `Hashtable` / `Collections.synchronizedList`、`synchronizedMap` | 每个方法都锁整个对象；遍历时要自己在外面加锁 | 并发不高、图省事 |
| `CopyOnWriteArrayList` | 写时加锁，复制一份新数组修改后，再用 volatile 引用替换；读完全不加锁 | 读极多写极少，如监听器列表、白名单 |
| `ConcurrentLinkedQueue` | 链表 + CAS，非阻塞 | 高并发队列，不需要阻塞等待 |
| `ArrayBlockingQueue` | 一把 ReentrantLock + `notEmpty`/`notFull` 两个 Condition | 有界生产者-消费者 |
| `LinkedBlockingQueue` | 两把锁 `putLock`/`takeLock`，入队出队可以并行 | 吞吐更高，注意指定容量 |
| `ConcurrentSkipListMap` | 跳表 + CAS | 需要有序的并发 Map |

CopyOnWriteArrayList 的代价：每次写都复制整个数组，内存和 GC 压力大；读到的可能是旧数组（**弱一致性**），迭代器是快照，不会抛 `ConcurrentModificationException`。

**阻塞队列的四组方法**，区别在队列满了（放）或空了（取）时怎么办：

| 放 / 取 | 满了或空了时 |
| --- | --- |
| `add` / `remove` | 抛异常 |
| `offer` / `poll` | 返回 false / null |
| `put` / `take` | 一直阻塞 |
| `offer` / `poll` 带超时参数 | 等一会儿，还不行就返回 false / null |

线程池的 execute 用的是 `offer`，所以队列满了不会阻塞提交者。

## 10.4 死锁

**定义**：多个线程各自持有对方需要的资源并互相等待，谁都无法继续。

```java
Object a = new Object(), b = new Object();
new Thread(() -> {
    synchronized (a) {
        sleep(100);
        synchronized (b) { }   // 等 b
    }
}).start();
new Thread(() -> {
    synchronized (b) {
        sleep(100);
        synchronized (a) { }   // 等 a
    }
}).start();
```

**四个必要条件**（缺一不可）：

1. **互斥**：资源一次只能被一个线程占用。
2. **占有并等待**：拿着一个资源去等另一个，且不释放手上的。
3. **不可剥夺**：别人不能强行抢走已占有的资源。
4. **循环等待**：A 等 B，B 等 A，形成环。

**预防：破坏后三个条件之一**（互斥是锁的本意，破坏不了）：

- 破坏“占有并等待”：一次性申请所有资源（比如用一个全局管理员统一分配）。
- 破坏“不可剥夺”：拿不到就主动释放自己手上的。synchronized 做不到，要用 `ReentrantLock.tryLock(timeout)`。
- 破坏“循环等待”（最常用）：**所有线程按固定顺序加锁**。比如转账时不管谁转给谁，都先锁 ID 小的账户。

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

[演示 · 同样两把锁，怎样避免循环等待？](https://erha1499.github.io/learn-juc/#demo-deadlock)

> - **顺序相反** T1 持有 a，T2 持有 b → 各等对方手里的锁 → 形成死锁
> - **都先拿 a** T1 持有 a，T2 空手等待 → T1 可以拿到 b → T1 释放后 T2 继续

**排查**：

1. `jps` 找到进程 ID。
2. `jstack <pid>`，输出末尾会直接写 `Found one Java-level deadlock`，并列出每个线程持有和等待的锁。
3. 图形化工具：JConsole、VisualVM 的“检测死锁”按钮。
4. 代码里自检：`ManagementFactory.getThreadMXBean().findDeadlockedThreads()`。

## 面试这样说

**问：HashMap 为什么线程不安全？**

> 多个线程同时写 HashMap 会出三种问题。一是丢数据：put 先看桶是不是空的再放，两个线程同时看到空桶，后放的会覆盖先放的；两个线程同时扩容，各建一个新数组，最后只留下一个。二是 size 不准，++size 不是原子操作。三是结构被写坏：JDK 7 扩容用头插法，并发扩容可能把链表连成环，get 时死循环；JDK 8 改成尾插法，链表不再成环，但红黑树的指针仍可能被改乱，JDK 17 上也能复现线程卡在 TreeNode.root 里空转。所以多线程场景要用 ConcurrentHashMap。

**问：ConcurrentHashMap 怎么保证线程安全？**

> JDK 7 用分段锁，Segment 继承 ReentrantLock，默认 16 段，不同段之间可以并发写。JDK 8 改成和 HashMap 一样的数组加链表加红黑树，锁的粒度细化到每个桶：桶为空时用 CAS 插入，不为空时用 synchronized 锁住桶的头节点；读操作不加锁，靠 volatile 保证可见性；元素计数用类似 LongAdder 的 baseCount 加 CounterCell。扩容时其他线程还会帮忙迁移数据。

**问：线程安全的集合有哪些？ArrayList 怎么变成线程安全的？**

> 分两类。一类是每个方法都加 synchronized 的，比如 Vector、Hashtable，以及 Collections.synchronizedList、synchronizedMap 包出来的集合，简单，但所有操作排队，遍历时还要自己加锁。另一类是并发容器：ConcurrentHashMap 锁单个桶；CopyOnWriteArrayList 写时复制、读不加锁，适合读多写少；ConcurrentLinkedQueue 用 CAS；ArrayBlockingQueue、LinkedBlockingQueue 这些阻塞队列用 ReentrantLock 加 Condition。ArrayList 多线程 add 会丢元素、出现 null，甚至一直越界，要么包一层 synchronizedList，要么读多写少时换成 CopyOnWriteArrayList。

**问：死锁产生的条件是什么？怎么诊断？**

> 死锁是多个线程互相持有对方需要的锁并都在等待。产生需要四个条件：互斥、占有并等待、不可剥夺、循环等待。预防就是破坏后三个之一，最常用的是所有线程按固定顺序加锁，或者用 tryLock 加超时。排查时先用 jps 找到进程号，再用 jstack 看线程栈，它会直接打印 Found one Java-level deadlock，以及每个线程持有和等待的锁；也可以用 JConsole、VisualVM 的死锁检测。

## 自测

- [ ] HashMap 被多个线程同时写，会坏成哪几种样子？
- [ ] ArrayList 并发 add 之后，为什么会出现 null？
- [ ] JDK 8 的 ConcurrentHashMap put 时什么情况用 CAS，什么情况用 synchronized？
- [ ] JDK 8 的 ConcurrentHashMap 为什么去掉了 Segment？
- [ ] 为什么 ConcurrentHashMap 不允许 null？
- [ ] 死锁的四个条件是什么？工程上最常破坏哪个？
- [ ] 线上怀疑死锁，具体怎么查？
