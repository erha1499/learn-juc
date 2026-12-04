# 单元十 并发容器与死锁

并发容器是前面所有工具的综合应用：ConcurrentHashMap 用 CAS、synchronized 和 volatile，阻塞队列用 ReentrantLock 和 Condition。

工程里很少自己给 HashMap 加锁，而是直接用 JDK 写好的并发容器。本单元看它们怎么用前面学过的工具，最后看用锁最常见的事故：死锁。

## 10.1 ConcurrentHashMap 怎么保证线程安全

先回忆 HashMap 的结构：一个数组，每个格子叫一个**桶**；hash 落到同一个桶的元素串成链表，链表太长时转成红黑树。HashMap 不是线程安全的，多个线程同时 put 可能丢数据。

**JDK 7**：`Segment` 数组 + HashEntry 数组。Segment 继承 ReentrantLock，默认 16 个，不同 Segment 互不影响（分段锁），最多支持 16 个线程同时写。

**JDK 8**：去掉 Segment，结构和 HashMap 一样，**锁粒度细化到单个桶**。记住三点：

- **空桶用 CAS**：目标桶为空时，用 CAS 放入新节点，不加锁。
- **非空桶锁头节点**：桶里已有元素时，用 synchronized 锁住桶的头节点，再插入链表或红黑树。不同的桶互不影响。
- **读不加锁**：Node 的 `val` 和 `next` 是 volatile 的，get 总能读到最新值。

常被追问的几个细节：

- **为什么用 synchronized 而不是 ReentrantLock**：锁粒度只是一个桶，竞争很小，大多停留在轻量级锁；不需要每个节点都继承 AQS，节省内存。
- **为什么不允许 null 的 key 和 value**：`get` 返回 null 时会有歧义，分不清是“不存在”还是“值就是 null”。HashMap 可以再调 `containsKey` 确认，但并发下两次调用之间数据可能已变，没法确认。
- **复合操作不是原子的**：`if (!map.containsKey(k)) map.put(k, v)` 仍然有竞态条件，要用 `putIfAbsent`、`computeIfAbsent`、`merge`。

### 深入一层（可跳过）：put 的完整流程

1. 计算 hash。数组未初始化就先初始化（用 CAS 修改 `sizeCtl` 保证只有一个线程初始化）。
2. 目标桶为空 → CAS 放入新节点，不加锁。
3. 桶头节点的 hash 为 `MOVED`（-1），说明正在扩容 → 当前线程先帮忙迁移数据，再重试。
4. 否则 → synchronized 锁住桶头节点，在链表或红黑树里插入。链表长度 ≥ 8 且数组长度 ≥ 64 时转红黑树。
5. `addCount` 统计元素个数：`baseCount` + `CounterCell[]`，就是单元四的 LongAdder 思路。超过阈值触发扩容。

## 10.2 其他常用并发容器

| 容器 | 原理 | 适合 |
| --- | --- | --- |
| `Hashtable` / `Collections.synchronizedMap` | 每个方法都锁整个对象 | 基本淘汰 |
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

## 10.3 死锁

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

**排查**：

1. `jps` 找到进程 ID。
2. `jstack <pid>`，输出末尾会直接写 `Found one Java-level deadlock`，并列出每个线程持有和等待的锁。
3. 图形化工具：JConsole、VisualVM 的“检测死锁”按钮。
4. 代码里自检：`ManagementFactory.getThreadMXBean().findDeadlockedThreads()`。

## 面试这样说

**问：ConcurrentHashMap 怎么保证线程安全？**

> JDK 7 用分段锁，Segment 继承 ReentrantLock，默认 16 段，不同段之间可以并发写。JDK 8 改成和 HashMap 一样的数组加链表加红黑树，锁的粒度细化到每个桶：桶为空时用 CAS 插入，不为空时用 synchronized 锁住桶的头节点；读操作不加锁，靠 volatile 保证可见性；元素计数用类似 LongAdder 的 baseCount 加 CounterCell。扩容时其他线程还会帮忙迁移数据。

**问：死锁产生的条件是什么？怎么诊断？**

> 死锁是多个线程互相持有对方需要的锁并都在等待。产生需要四个条件：互斥、占有并等待、不可剥夺、循环等待。预防就是破坏后三个之一，最常用的是所有线程按固定顺序加锁，或者用 tryLock 加超时。排查时先用 jps 找到进程号，再用 jstack 看线程栈，它会直接打印 Found one Java-level deadlock，以及每个线程持有和等待的锁；也可以用 JConsole、VisualVM 的死锁检测。

## 自测

- [ ] JDK 8 的 ConcurrentHashMap put 时什么情况用 CAS，什么情况用 synchronized？
- [ ] 为什么 ConcurrentHashMap 不允许 null？
- [ ] 死锁的四个条件是什么？工程上最常破坏哪个？
- [ ] 线上怀疑死锁，具体怎么查？
