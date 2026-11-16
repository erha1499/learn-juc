# 单元九 ThreadLocal：每个线程身上挂一张 Map

本单元的核心：**数据不在 ThreadLocal 里，而在 Thread 里**。每个 Thread 有一个 `ThreadLocalMap`，ThreadLocal 对象只是这张 Map 的 key。理解了这条引用链，内存泄漏问题就能自己推出来。

**学完这个单元，你能：**

- 说清 ThreadLocal 的数据存在哪里。
- 顺着引用链解释内存泄漏，养成用完就 remove 的习惯。
- 知道在线程池里怎么把父线程的值传给任务。

类比记忆：每个线程是一个人，身上背着自己的储物柜（ThreadLocalMap）；ThreadLocal 对象只是一把钥匙，大家用同一把钥匙，开的却是各自的柜子，所以互不干扰。

## 9.1 用来做什么

ThreadLocal 让每个线程持有自己的变量副本，不共享就不用加锁（属于单元二里的“无同步方案”）。常见用法：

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

## 9.2 原理：数据存在哪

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

## 9.3 内存泄漏：顺着引用链推

先补一个前置知识：Java 按“GC 时回不回收”把引用分成四种强度。

| 引用类型 | 写法 | GC 时会不会回收它指向的对象 | 典型用途 |
| --- | --- | --- | --- |
| 强引用 | `Object o = new Object()` | 只要还有强引用，就绝不回收 | 普通代码 |
| 软引用 | `SoftReference` | 内存不够时才回收 | 内存敏感的缓存 |
| 弱引用 | `WeakReference` | 只剩弱引用时，下一次 GC 就回收 | ThreadLocalMap 的 key、WeakHashMap |
| 虚引用 | `PhantomReference` | 随时可能回收，`get()` 永远返回 null，只用来收到“被回收了”的通知 | 堆外内存清理（Cleaner） |

引用链：`Thread → ThreadLocalMap → Entry → value`（全是强引用），以及 `Entry -.弱引用.-> ThreadLocal 对象`。

1. 外部对 ThreadLocal 的强引用没了（比如局部变量出了作用域），下次 GC 时 key 被回收，Entry 变成 `key = null, value = 大对象`。
2. 这个 value 还被 Thread 强引用着。只要线程不死，它就回收不了，而且再也没有 key 能访问到它。
3. 普通线程结束后整张 Map 会被回收，问题不大。但**线程池里的线程永远不死**，泄漏就一直累积。

**为什么 key 要用弱引用**：如果 key 是强引用，外部不用这个 ThreadLocal 了，它也因为被 Entry 强引用而回收不了，连 key 带 value 一起泄漏。用弱引用至少 key 能被回收，而且 ThreadLocalMap 在 `get/set/remove` 时会顺手清理 key 为 null 的过期条目（`expungeStaleEntry`）。但这是被动清理，不再调用就不会发生，所以弱引用只是**降低**了泄漏，没有消除。

**线程池场景的另一个风险：脏数据**。线程被复用，上一个请求 set 的用户信息没清掉，下一个请求 get 到的就是别人的数据。这在线上是安全事故，比泄漏更严重。

**解决办法只有一个：用完在 finally 里 `remove()`**。另外，ThreadLocal 一般声明为 `static final`，避免重复创建。注意：static 字段一直强引用着它，key 永远不会被 GC，弱引用的自动清理也就不生效了，所以更必须手动 remove。

## 9.4 父子线程传递

- **InheritableThreadLocal**：在 `new Thread()` 时，把父线程的 `inheritableThreadLocals` 复制一份给子线程（默认是浅拷贝，可重写 `childValue` 定制）。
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
