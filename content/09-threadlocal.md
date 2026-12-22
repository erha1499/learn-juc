# 单元九 ThreadLocal

**同一个 `static final ThreadLocal`，为什么小王和小李能查到不同的用户？** `get()` 先看当前在哪个线程，再拿这个 `ThreadLocal` 当键，查当前线程自己的表。

这个机制隔离的是线程。一个请求换了线程，用户信息可能读不到。两个请求复用同一线程，信息没清理就可能串到下一个请求。

## 9.1 常见用途

以订单页为例。请求入口已经查到当前用户，同一线程里的订单服务和日志代码都要用它。可以在入口存一次，业务里调用 `UserContext.get()`，最后清理。

```java
public class UserContext {
    private static final ThreadLocal<User> HOLDER = new ThreadLocal<>();
    public static void set(User u) { HOLDER.set(u); }
    public static User get()       { return HOLDER.get(); }
    public static void clear()     { HOLDER.remove(); }
}

// 过滤器里
try {
    UserContext.set(user);
    chain.doFilter(req, resp);  // 下游业务方法直接调用 UserContext.get() 取当前用户
} finally {
    UserContext.clear();   // 必须清理，原因见 9.3 节
}
```

## 9.2 底层存储结构

**一次 `get()` 要确定两件事，哪张表、哪个键。** JDK 8 的 `Thread` 对象有自己的 `ThreadLocalMap`，表中的条目叫 `Entry`。`HOLDER` 是各线程都能访问的同一个键，值由各线程分别设置。

| 当前线程 | 查哪张表 | 用哪个键 | 得到谁 |
| --- | --- | --- | --- |
| W1 | W1 的 Map | HOLDER | 小王 |
| W2 | W2 的 Map | HOLDER | 小李 |

调用 `HOLDER.set(user)` 时，先找当前线程的表，没有就建一张，再按键写入。调用 `HOLDER.get()` 时，同样先定位当前线程，再查键。第一次没有设置过，就使用初始值，9.1 节的写法默认返回 `null`。

**把同一个可变对象分别放进 W1 和 W2 的表里，修改它安全吗？** 两张表存的引用仍指向同一个对象。`ThreadLocal` 不会复制这个对象，修改共享字段依然要考虑同步。

### 深入一层（可跳过）：为什么把表放在 Thread 上

每个线程读写自己的表，避免争用一张全局表。线程结束后也更容易释放对应数据。下面是 JDK 8 的简化查找过程。

```java
// 1. Thread 类：数据实际挂在线程自己身上
public class Thread {
    ThreadLocal.ThreadLocalMap threadLocals;             // 普通 ThreadLocal 的数据
    ThreadLocal.ThreadLocalMap inheritableThreadLocals;  // 可继承的，见 9.4 节
}

// 2. ThreadLocal 类：先拿当前线程的 Map，再用自己当 key 去查
public T get() {
    Thread t = Thread.currentThread();
    ThreadLocalMap map = t.threadLocals;           // ① 取当前线程自己的 Map
    if (map != null) {
        ThreadLocalMap.Entry e = map.getEntry(this); // ② 用 ThreadLocal 自己当 key
        if (e != null) return (T) e.value;
    }
    return setInitialValue();                      // ③ 还没存过值就初始化默认值
}

// 3. ThreadLocalMap 内部的 Entry：key 是弱引用，value 是强引用
static class Entry extends WeakReference<ThreadLocal<?>> {
    Object value;                                  // value 是强引用
    Entry(ThreadLocal<?> k, Object v) { super(k); value = v; }  // super(k) 把 key 交给父类 WeakReference，因此 key 是弱引用
}
```

`ThreadLocalMap` 遇到哈希冲突会沿数组继续寻找，这叫线性探测。它用弱引用保存键，下面看这种设计能解决什么问题。

## 9.3 内存泄漏与脏数据

**忘了清理，要先区分键还在不在。** 从存活的工作线程 W 出发，沿 `W → ThreadLocalMap → Entry → value` 都是强引用，垃圾回收器（GC）不能回收这条路径仍能找到的值。Entry 对键的引用则是弱引用，不能单独让键一直存活。

**情况一，方法里临时创建 `ThreadLocal`。** 方法返回后，若外部不再强引用它，GC 可以清掉弱引用，留下 `key = null` 的条目。旧的值仍可能被 W 的表留住，直到失效条目被清理或线程结束。后续访问可能顺带清理这些条目，但没有及时清理的保证。

为什么不用强引用存键？那样连这个临时键也会被表留住。弱引用让键有机会回收，却不会自动删除整个条目。

[演示 · 忘了 remove()：key 被回收后，value 仍泄漏](https://erha1499.github.io/learn-juc/#demo-tlref)

> - **忘记清理** 局部变量离开作用域 → GC 回收弱引用 key → 工作线程仍经 Map 强引用 value

**情况二，继续用 9.1 节的静态 `HOLDER`。** 这个键还在。W 刚处理完小王的请求，没执行 `remove()`。接着 W 处理小李的请求，某条路径在设置用户之前就调用了 `HOLDER.get()`，读出的仍是小王。换一个新建的键无法这样查到旧值。

两种情况都应在设置值的线程里用 `finally` 清理。下面回到情况一，只增加 `remove()`，观察引用链在哪里断开。

[演示 · finally 里 remove()：切断强引用，正常回收](https://erha1499.github.io/learn-juc/#demo-tlref-remove)

> - **finally 清理** 调用 remove 删掉 Entry → 切断强引用链 → GC 回收 ThreadLocal 与 value

## 9.4 父子线程传递

**请求线程设置了当前用户，再用 `supplyAsync` 查订单，工作线程就能直接取到吗？** 普通 `ThreadLocal` 不会自动跨线程传递。只需要用户 ID 时，提交前取出 ID，显式交给任务最清楚。

- `InheritableThreadLocal` 默认在新建子线程时继承父线程的值。池里 W 创建时可能继承了小王的值，小李提交任务时复用 W，不会重新继承。
- 需要统一传递追踪号等上下文时，可在提交时捕获，执行前设置，结束后在 `finally` 中恢复工作线程原有的值。`TransmittableThreadLocal`（TTL）配合任务包装是这种做法的一种实现。

## 面试这样说

**问：谈谈你对 ThreadLocal 的理解。**

> 每个线程有自己的 ThreadLocalMap，ThreadLocal 实例当键，set 的对象当值。get 先找当前线程再按键查，所以同一把键在不同线程上可以查到不同的值。它适合同一线程中传递请求上下文，跨线程要显式传递或者在提交任务时捕获。

**问：key 已经是弱引用，为什么还需要 remove？**

> 弱引用只影响键。临时键被回收后，活着的线程仍可能通过条目保留值。静态键还在时，复用同一线程的下个请求甚至能读到旧用户。请求结束时在 finally 中清理当前线程的值，可以避免这两类问题。

**问：父线程设置了用户，线程池里的任务为什么取不到？**

> 普通 ThreadLocal 查的是工作线程自己的表。InheritableThreadLocal 在创建子线程时继承，复用线程不会重新复制。只需要一个用户 ID 就显式传参，需要统一传递上下文则在提交时捕获，执行前设置，执行后恢复。

## 自测

- [ ] ThreadLocal 的数据存在哪里？key 和 value 分别是什么？
- [ ] 画出引用链，说明泄漏的是 key 还是 value。
- [ ] key 为什么设计成弱引用？有了弱引用为什么还要 remove？
- [ ] 为什么 InheritableThreadLocal 在线程池里不好用？TTL 怎么解决？
- [ ] W 先服务小王再服务小李，什么条件下小李会读到小王的身份？
