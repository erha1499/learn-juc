# 单元九 ThreadLocal

**数据不在 ThreadLocal 里，而在 Thread 里**：每个线程身上挂着一张 Map，ThreadLocal 对象只是这张 Map 的 key。顺着这条引用链，内存泄漏的原因能自己推出来。

前面的单元都在解决“多个线程改同一份数据”。还有一条路是干脆不共享：每个线程各用各的一份，自然不用加锁。ThreadLocal 走的就是这条路。

## 9.1 用来做什么

ThreadLocal 让每个线程持有自己的一份变量。常见用法：

- 请求上下文：登录拦截器里放入用户信息，后续 Service 层直接取，不用层层传参。
- 线程不安全的对象：每个线程一个 `SimpleDateFormat`。
- 框架内部：Spring 的事务管理（把数据库连接绑定到当前线程）、日志的 MDC（traceId）。

```java
public class UserContext {
    private static final ThreadLocal<User> HOLDER = new ThreadLocal<>();
    public static void set(User u) { HOLDER.set(u); }
    public static User get()       { return HOLDER.get(); }
    public static void clear()     { HOLDER.remove(); }
}

// 拦截器里
try {
    UserContext.set(user);
    chain.doFilter(req, resp);
} finally {
    UserContext.clear();   // 必须清理，原因见 9.3
}
```

## 9.2 数据存在哪

可以把它想成：每个线程身上背着自己的储物柜（ThreadLocalMap）；ThreadLocal 对象是一把钥匙，大家用同一把钥匙，开的却是各自的柜子。源码是这样的：

```java
public class Thread {
    ThreadLocal.ThreadLocalMap threadLocals;             // 普通 ThreadLocal 的数据
    ThreadLocal.ThreadLocalMap inheritableThreadLocals;  // 可继承的，见 9.4
}

public T get() {
    Thread t = Thread.currentThread();
    ThreadLocalMap map = t.threadLocals;           // ① 取当前线程自己的 Map
    if (map != null) {
        ThreadLocalMap.Entry e = map.getEntry(this); // ② 用 ThreadLocal 自己当 key
        if (e != null) return (T) e.value;
    }
    return setInitialValue();                      // ③ 没有就用 initialValue() 初始化
}

static class Entry extends WeakReference<ThreadLocal<?>> {
    Object value;                                  // value 是强引用
    Entry(ThreadLocal<?> k, Object v) { super(k); value = v; }  // key 是弱引用
}
```

- **key 是什么**：ThreadLocal 对象本身，而且是**弱引用**。**value 是什么**：你 set 进去的值，**强引用**。
- 为什么 Map 放在 Thread 里，而不是 ThreadLocal 里放一个 `Map<Thread, T>`？这样线程结束时它的 Map 自然随之回收；且每个线程只访问自己的 Map，天然无竞争，不用加锁。
- **哈希冲突怎么解决**：ThreadLocalMap 不是 HashMap，没有链表，用的是**开放地址法（线性探测）**，冲突了就往后找下一个空位。

## 9.3 内存泄漏

从一个仍在运行的线程出发，如果沿着**强引用**能找到某个对象，GC 就不能回收它。只剩**弱引用**（`WeakReference`）指向的对象则可以被回收。

引用链有两条。`Thread → ThreadLocalMap → Entry → value`，全是强引用；Entry 指向 ThreadLocal 对象（也就是 key）的那一条，是弱引用。

1. 假设局部变量离开作用域后，ThreadLocal 对象只剩弱引用。一次 GC 回收了它，Entry 变成 `key = null, value = 大对象`。
2. 只要线程还活着、这个 Entry 还没清掉，value 就仍然能从线程访问到，GC 无法回收它。
3. 线程池会复用工作线程。即使请求已经结束，线程也可能继续存活很久，导致旧值滞留。

**为什么 key 要用弱引用**：如果 key 是强引用，外部不用这个 ThreadLocal 了，它也因为被 Entry 强引用着而回收不了，key 和 value 一起泄漏。

用弱引用，至少 key 能被回收。ThreadLocalMap 在 get、set、remove 时，还会顺手清理 key 为 null 的条目。但这是被动清理，不再调用就不会发生，所以弱引用只是**降低**了泄漏，没有消除。

**线程池场景的另一个风险：脏数据**。线程被复用，上一个请求 set 的用户信息没清掉，下一个请求 get 到的就是别人的数据。这在线上是安全事故，比泄漏更严重。

**解决办法只有一个：用完在 finally 里 `remove()`**。

[演示 · ThreadLocal 的 key 被回收后，谁还引用着 value？](https://erha1499.github.io/learn-juc/#demo-tlref)

> - **忘记清理** 局部变量离开作用域 → GC 回收弱引用指向的 key → Entry 仍引用 value
> - **finally 清理** 调用 remove → 从线程的 Map 删掉 Entry → 切断这条强引用链

ThreadLocal 一般声明为 `static final`，避免重复创建。这时 static 字段一直强引用着它，key 永远不会被 GC，弱引用的自动清理也就不生效了，所以更要手动 remove。

## 9.4 父子线程传递

- **InheritableThreadLocal**：在 `new Thread()` 时，把父线程的 `inheritableThreadLocals` 复制一份给子线程。
- 它的问题：**只在创建线程时复制一次**。线程池里的线程是早就创建好的，后续提交任务时不会再复制，任务拿到的是创建线程那一刻的旧值。
- **TransmittableThreadLocal（TTL）**：把“复制”的时机从创建线程改到**提交任务**。用 `TtlRunnable` 包装任务后，提交时抓取父线程当前的值，任务执行前设到工作线程上，执行完再恢复工作线程原来的值。
- 应用：全链路追踪的 traceId、多租户的租户 ID 在异步线程中传递。

## 面试这样说

**问：谈谈你对 ThreadLocal 的理解。**

> ThreadLocal 让每个线程有自己的变量副本，用来做线程隔离，比如在拦截器里存当前登录用户，后面的 Service 直接取。原理是每个 Thread 对象里有一个 ThreadLocalMap，key 是 ThreadLocal 对象本身，value 是存的值；调用 get 时，先拿当前线程的 Map，再用 ThreadLocal 当 key 去查。它的问题是内存泄漏：Entry 的 key 是弱引用、value 是强引用，ThreadLocal 没有外部引用后 key 会被 GC 回收，但 value 还被线程引用着；线程池的线程不会结束，value 就一直回收不了，还可能让下一个请求读到上一个请求的数据。解决办法是用完在 finally 里调用 remove。

## 自测

- [ ] ThreadLocal 的数据存在哪里？key 和 value 分别是什么？
- [ ] 画出引用链，说明泄漏的是 key 还是 value。
- [ ] key 为什么设计成弱引用？有了弱引用为什么还要 remove？
- [ ] 为什么 InheritableThreadLocal 在线程池里不好用？TTL 怎么解决？
