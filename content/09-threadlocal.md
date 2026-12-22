# 单元九 ThreadLocal

**数据不在 `ThreadLocal` 对象里，而在每个 `Thread` 自己身上**：每个线程内部挂着一张 Map，`ThreadLocal` 只是用来查这张 Map 的 key。

前面单元都在解决“多个线程怎么安全修改同一份共享数据”。还有一条相反的思路——干脆不共享，让每个线程各持一份私有副本，天然省去加锁。`ThreadLocal` 走的就是这条路。

## 9.1 常见用途

**`ThreadLocal` 用来在同一线程的调用链中透传上下文，或为非线程安全对象提供线程独享的实例。**

- **请求上下文透传**：在请求入口的过滤器或拦截器里放入当前登录用户，后续业务层直接读取，不必层层传参。
- **隔离线程不安全对象**：例如给每个线程独享一个 `SimpleDateFormat` 实例（它内部共享 `Calendar` 字段保存状态，多线程共用会算错；JDK 8+ 新代码更推荐不可变的 `DateTimeFormatter`）。
- **框架底层**：Spring 事务管理把当前数据库连接绑定到线程上；日志框架的 MDC 把请求追踪号（`traceId`）绑定到线程上，方便整条链路打日志。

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

调用 `threadLocal.set(value)` 时，数据是存在 `ThreadLocal` 对象里的吗？

**不是。数据存在每个 `Thread` 线程自己内部的 `ThreadLocalMap` 里，`ThreadLocal` 只是用来查这张表的 key。**

可以这样类比：每个线程背着自己的储物柜（`ThreadLocalMap`），`ThreadLocal` 对象是一把共用钥匙，所有线程拿同一把钥匙，打开的却是各自的柜子。

核心源码分布在三个位置：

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

这里涉及一条 GC 规则：从一个存活线程出发，沿着**强引用**能找到的对象不会被垃圾回收；只剩**弱引用**（`WeakReference`）指向的对象，下次 GC 时会被回收。

- **为什么 Map 放在 `Thread` 里，而不是 `ThreadLocal` 里放一个 `Map<Thread, T>`？** 放在 `Thread` 里，线程销毁时它的 Map 自然跟着回收；而且每个线程只读写自己的 Map，天然无竞争、无需加锁。
- **哈希冲突怎么处理**：`ThreadLocalMap` 不是 `HashMap`，没有链表，采用**开放地址法（线性探测）**——冲突了就往后顺延找下一个空槽。

## 9.3 内存泄漏与脏数据

既然数据挂在线程自己的 Map 里，为什么用完必须在 `finally` 里调用 `remove()`？

**不清理会引发两个后果：内存泄漏，以及线程池复用时的脏数据。**

顺着引用链看：`Thread → ThreadLocalMap → Entry → value` 全是强引用；而 `Entry` 指向 `ThreadLocal`（key）那一条是弱引用。工程中常见的两种写法，忘了清理都会出问题：

- **局部变量写法（如下面演示）**：方法内临时 `new ThreadLocal<>()`，方法返回后外部引用消失，`ThreadLocal` 只剩弱引用，GC 回收它之后 `Entry` 变成 `key = null, value = 大对象`。只要线程池里的工作线程还活着，强引用链就不断，`value` 一直无法回收。
- **`static final` 写法（如 9.1 节的 `HOLDER`）**：静态字段一直强引用着 `ThreadLocal`，key 永远不会被 GC，弱引用机制根本不会触发；如果不清理，旧的 `value` 依然一直挂在工作线程上。

**为什么 key 要设计成弱引用？** 如果 key 也是强引用，那么局部 `ThreadLocal` 失去外部引用后连 key 都回收不了，key 和 value 一起泄漏。做成弱引用至少能先回收 key，`ThreadLocalMap` 在后续 `get`、`set`、`remove` 时也会顺手清理 `key == null` 的失效条目。但这只是被动清理，不再调用就不会触发，只能降低风险而不能根治：

[演示 · 忘了 remove()：key 被回收后，value 仍泄漏](https://erha1499.github.io/learn-juc/#demo-tlref)

> - **忘记清理** 局部变量离开作用域 → GC 回收弱引用 key → 工作线程仍经 Map 强引用 value

**线程池场景下比泄漏更严重的风险是脏数据**：工作线程被复用后，上一个请求存的用户信息没清掉，下一个请求调用 `get()` 读到的就是别人的身份信息，直接引发线上安全事故。

**唯一可靠的解法：用完在 `finally` 里调用 `remove()`**，从根源切断这条强引用链：

[演示 · finally 里 remove()：切断强引用，正常回收](https://erha1499.github.io/learn-juc/#demo-tlref-remove)

> - **finally 清理** 调用 remove 删掉 Entry → 切断强引用链 → GC 回收 ThreadLocal 与 value

## 9.4 父子线程传递

父线程里存的 `ThreadLocal` 数据，子线程能直接读到吗？**默认不能。** Java 提供了 `InheritableThreadLocal` 来支持继承，但在线程池场景下依然会失效，需要借助阿里开源的 `TransmittableThreadLocal`（TTL）。

- **`InheritableThreadLocal`**：在 `new Thread()` 时，把父线程的 `inheritableThreadLocals` 复制一份给新建的子线程。
- **在线程池里失效的原因**：它只在**创建线程**那一刻复制一次；线程池里的工作线程早就建好了，后续提交任务时不会重新复制，任务拿到的还是建线程时的旧值。
- **`TransmittableThreadLocal`（TTL）**：阿里开源的第三方库，把复制时机从“创建线程”改到“**提交任务**”。用 `TtlRunnable` 包装任务后，提交时抓取父线程当前的值，任务执行前写入工作线程，执行完再恢复工作线程原状。常用于异步链路中传递 `traceId` 或多租户 ID。

## 面试这样说

**问：谈谈你对 ThreadLocal 的理解。**

> ThreadLocal 让每个线程有自己的变量副本，用来做线程隔离，比如在拦截器里存当前登录用户，后面的 Service 直接取。原理是每个 Thread 对象里有一个 ThreadLocalMap，key 是 ThreadLocal 对象本身，value 是存的值；调用 get 时，先拿当前线程的 Map，再用 ThreadLocal 当 key 去查。它的问题是内存泄漏：Entry 的 key 是弱引用、value 是强引用，ThreadLocal 没有外部引用后 key 会被 GC 回收，但 value 还被线程引用着；线程池的线程不会结束，value 就一直回收不了，还可能让下一个请求读到上一个请求的数据。解决办法是用完在 finally 里调用 remove。

## 自测

- [ ] ThreadLocal 的数据存在哪里？key 和 value 分别是什么？
- [ ] 画出引用链，说明泄漏的是 key 还是 value。
- [ ] key 为什么设计成弱引用？有了弱引用为什么还要 remove？
- [ ] 为什么 InheritableThreadLocal 在线程池里不好用？TTL 怎么解决？
