# 单元九 ThreadLocal

**`ThreadLocal` 让不同线程各自保存一份值。** 在同一个线程里，多个方法可以用它读到当前用户，不必一层层传参。换个线程处理同一请求，可能取不到用户。反过来，两个请求复用同一线程，后一个请求反而可能读到前一个用户。

## 9.1 让同一线程里的方法读到当前用户

接着看订单页。请求进来时已经知道当前用户。处理订单和记录日志的代码都需要这个用户，而且它们暂时在同一条线程里执行。

可以给它们一个共同入口 `UserContext`。这里的 `HOLDER` 只有一个，所有线程都能用它存取各自的用户。

```java
class UserContext {
    private static final ThreadLocal<User>
        HOLDER = new ThreadLocal<>();

    static void set(User user) {
        HOLDER.set(user);
    }

    static User get() {
        return HOLDER.get();
    }

    static void clear() {
        HOLDER.remove();
    }
}
```

在请求入口设置用户。下面的 `handleOrder()` 和写日志的方法只需调用 `UserContext.get()`，就能拿到刚才存进去的用户。

```java
try {
    UserContext.set(user);
    handleOrder();
    writeLog();
} finally {
    UserContext.clear();
}
```

`clear()` 要放在 `finally`。即使订单处理抛了异常，也要在工作线程接到下一个请求之前清掉本次用户信息。

## 9.2 同一个 ThreadLocal 怎样保存不同的值

**`HOLDER` 明明是全局唯一的 `static` 变量，为什么小王和小李同时读写它却不会互相覆盖？** 先纠正最常见的直觉误区：**用户数据并不是存放在 `HOLDER` 这个 `ThreadLocal` 对象里面，而是存放在每个 `Thread` 线程对象自己身上的成员变量 `threadLocals`（类型是 `ThreadLocalMap`）里。**

可以把每个线程想象成自己随身背着一个专属储物柜（`ThreadLocalMap`），而静态变量 `HOLDER` 只是一把大家共用的“编号钥匙”（Map 里的 `key`）。一次 `HOLDER.get()` 要走两步：

1. 先调 `Thread.currentThread()` 找到**当前正在跑的线程是谁**，打开它自己身上的 `ThreadLocalMap`；
2. 再拿 `HOLDER` 这把钥匙当 `key`，从它自己的表里取出对应的 `value`。

假设线程 W1 处理小王的请求、W2 处理小李的请求。两人虽然拿的是同一把 `HOLDER` 钥匙，开的却是各自线程身上的表，自然互不干扰。

| 当前线程 | 自己的表中存了什么 | 调用 `HOLDER.get()` |
| --- | --- | --- |
| W1 | HOLDER → 小王 | 得到小王 |
| W2 | HOLDER → 小李 | 得到小李 |

表中每一项叫作 `Entry`。调用 `HOLDER.set(user)` 时，先找当前线程的表，没有就新建。再用 `HOLDER` 作为键，写入 `user` 这个值。第一次直接调用 `get()`、还没设过值时，9.1 节的写法会得到默认值 `null`。

**把同一个可变对象分别放进 W1 和 W2 的表里，修改它安全吗？** 两张表存的引用仍指向同一个对象。`ThreadLocal` 不会复制这个对象，修改共享字段依然要考虑同步。

### 深入一层（可跳过）：为什么把表放在 Thread 上

如果只有一张全局表，多个线程写入时就要互相协调。表放在线程里，每个线程只需访问自己的表。线程结束时，也可以一并释放这些记录。

下面只看 JDK 8 中 `get()` 的查找过程。方法里的 `this` 就是发起调用的 `ThreadLocal` 对象。写成 `HOLDER.get()` 时，`this` 就是 `HOLDER`。

```java
public T get() {
    Thread t = Thread.currentThread();
    ThreadLocalMap map = t.threadLocals;
    if (map != null) {
        ThreadLocalMap.Entry entry =
            map.getEntry(this);
        if (entry != null) {
            return (T) entry.value;
        }
    }
    return setInitialValue();
}
```

两个不同的键算出同一个数组位置时，`ThreadLocalMap` 会继续检查后面的格子，直到找到匹配的键或空位。这叫线性探测。

## 9.3 忘记 remove，内存泄漏和读错用户有什么区别

**请求处理完了，线程池里的工作线程 W 却不会销毁，而是继续存活等下一个请求。如果忘记调 `remove()`，会引发“内存泄漏”和“串号读脏数据”两类不同的事故。**

先看 `ThreadLocalMap` 里每一项 `Entry` 的引用设计（没学过 JVM 引用类型也没关系，记住下面两句即可）：

- **`Entry` 对值（`value`，如 `User` 对象）是强引用**：强引用就是平时的普通赋值；只要顺着存活线程还能一路找到这个对象（`存活线程 W → ThreadLocalMap → Entry → User`），哪怕内存快满了，垃圾回收器（GC）也绝不会回收它。
- **`Entry` 对键（`key`，即 `ThreadLocal` 对象本身）是弱引用**（`Entry` 继承自 `WeakReference<ThreadLocal<?>>`）：弱引用不阻止 GC 回收；一旦外部没有任何强引用再指向这个 `ThreadLocal` 对象、只剩 `Entry` 里的弱引用指着它，下次 GC 就会直接把这个 `ThreadLocal` 对象回收掉，`Entry` 里的 `key` 随之变成 `null`。

**情况一：内存泄漏——临时创建的 `ThreadLocal` 键已经被 GC 回收了，为什么用户对象 `value` 还占着内存释放不掉？** 假设方法里临时局部创建了一个 `ThreadLocal<User> tl = new ThreadLocal<>()`，用完没调 `remove()` 方法就返回了。局部变量 `tl` 离开作用域后，外部强引用消失，下次 GC 会顺利用弱引用机制把 `ThreadLocal` 对象回收，让 `Entry` 的 `key` 变成 `null`。

**那 JDK 为什么要多此一举把 `key` 设计成弱引用？** 设想如果 `key` 也是强引用，那外部局部变量销毁后，`W → ThreadLocalMap → Entry → key` 就会连 `ThreadLocal` 对象本身也一起死死拽住；设成弱引用后，一来 `ThreadLocal` 对象自己能先被回收，二来 `key` 变成 `null` 相当于给这条废弃记录打上了“脏条目”标记——后续该线程再调用其他 `ThreadLocal` 的 `set` / `get` / `remove` 扫描经过这里时，就能认出 `key == null` 并顺手把对应的 `value` 也清掉。

但问题在于：**顺手清理只发生在后续恰好触发扫描的时候**。如果这条工作线程长期空闲或一直没扫到那格，`W → ThreadLocalMap → Entry(key=null) → value` 这条强引用链就会一直挂着大对象不放，造成内存泄漏。所以弱引用只是多做了一层兜底，绝不能代替主动 `remove()`。

[演示 · 临时键被回收后，谁还在引用用户对象？](https://erha1499.github.io/learn-juc/#demo-tlref)

> - **忘记清理** 局部变量离开作用域 → GC 回收弱引用 key → 工作线程仍经 Map 强引用 value

在同一个方法的 `finally` 中调用 `tl.remove()`，就会从 W 的表里删除这个条目。假设用户对象已经没有其他强引用，GC 以后就可以回收它。

[演示 · 加上 remove()，哪一段引用被切断了？](https://erha1499.github.io/learn-juc/#demo-tlref-remove)

> - **finally 清理** 调用 remove 删除条目 → 切断线程到用户的强引用 → 没有其他强引用时，用户对象可以被回收

**情况二，下一个请求为什么读到了上个用户？** 现在换回 9.1 节的静态 `HOLDER`。这个键还在，危险在于下一次还能用它查到旧值。

1. W 处理小王的请求，设了小王，结束时漏掉 `remove()`。
2. 线程池把小李的请求也交给 W。小李还没有完成身份检查，日志代码就调用了 `HOLDER.get()`。
3. 同一个线程查同一张表，用的还是同一个键，于是日志里出现了小王。

**主线程等小王的任务结束后，替 W 调一次 `remove()` 行吗？** 不行。`remove()` 和 `get()` 一样，第一步都是先找当前线程的表。主线程只能清理自己的表。

在 `examples/ThreadLocalReuse.java` 中，固定让两个请求依次使用同一个工作线程 W，只改变清理的位置。JDK 17 上每种做法都运行了 10 次。小李的请求在写入新身份前先读一次，结果如下。

| 小王的请求在哪里清理 | W 的表里还存着谁 | 小李的请求先读到什么 |
| --- | --- | --- |
| 没有清理 | 小王 | 小王 |
| 主线程调用 `remove()` | 小王 | 小王 |
| W 在 `finally` 里清理 | 旧记录已删除 | `null` |

这也解释了两种后果的区别。临时键被回收后，新建的键查不到那份旧值，内存却可能仍被占用。静态键一直可用时，旧值甚至能被下个请求读到。

## 9.4 换了线程，用户信息怎样传过去

**请求线程设置了用户，再用 `supplyAsync` 查订单，工作线程能直接取到吗？** 普通 `ThreadLocal` 不会自动跨线程传递。工作线程执行 `get()`，查的是自己的表。若只需要用户 ID，可以在提交前取出来，作为参数交给任务。

```java
long userId = UserContext.get().getId();
CompletableFuture.supplyAsync(
    () -> queryOrders(userId), pool);
```

**换成 JDK 自带的 `InheritableThreadLocal` 行不行？** 在使用线程池的 Web 服务里**千万别直接用**。`InheritableThreadLocal` 的原理只是在 **`new Thread()` 创建子线程那一刻**把父线程当时的表复制一份过去；而线程池里的工作线程 W 创建好以后会一直复用，根本不会为每个新请求重新创建线程。假如 W 当初是处理小王请求时顺带创建出来的，身上就继承了小王；等后来小李的请求把异步任务提交给池里现成的 W 时，W 不会重新复制小李，读出来的反而还是老早以前留下的小王！

要让全链路追踪号（TraceId）等上下文安全跨过线程池，业界标准做法是使用阿里巴巴开源的 `TransmittableThreadLocal`（TTL）配合线程池包装：在父线程**提交任务那一刻**先拍下当前上下文快照；工作线程开始执行任务前，先把工作线程原本的值备份起来、换上快照值；任务在 `finally` 结束时，再把工作线程**恢复**成跑任务前的备份值。

**前面一直强调任务结束要 `remove()` 清空，为什么 TTL 这里要写成“恢复原值”？** 回想一下 7.4 节的 `CallerRunsPolicy` 拒绝策略：当线程池满载时，子任务不会去工作线程跑，而是退回给**提交它的父线程自己当场执行**。此时父线程身上正装着外层请求自己的追踪号——如果内层子任务跑完无脑调 `remove()`，就会把父线程外层后续写日志还要用的追踪号直接抹掉！采用“先备份原值、跑完恢复原值”（原本为空自然就恢复为空），不管任务跑在工作线程还是退回给调用方线程，上下文都严丝合缝。

## 面试这样说

**问：谈谈你对 ThreadLocal 的理解。**

> 每个使用 ThreadLocal 的线程有自己的 ThreadLocalMap，ThreadLocal 实例当键，set 的对象当值。get 先找当前线程再按键查，所以同一个键在不同线程上可以查到不同的值。它适合同一线程中传递请求上下文，跨线程要显式传递或者在提交任务时捕获。

**问：key 已经是弱引用，为什么还需要 remove？**

> ThreadLocalMap 的 Entry 只对 key 用了弱引用，对 value 仍然是强引用。Web 服务里的线程池线程长期存活：就算局部创建的 ThreadLocal 被 GC 回收让 key 变成 null，只要后续没触发扫描清理，value 依然被工作线程强引用着释放不掉；而且项目里常把 ThreadLocal 声明为 static，连 key 都一直存活，线程复用时下一个请求还会直接读到上一个用户的数据。所以必须在 finally 里调 remove() 把条目删掉。

**问：父线程设置了用户，线程池里的任务为什么取不到？**

> 普通 ThreadLocal 查的是工作线程自己的表。InheritableThreadLocal 在创建子线程时继承，复用线程不会重新复制。只需要一个用户 ID 就显式传参，需要统一传递上下文则在提交时捕获，执行前设置，执行后恢复。

## 自测

- [ ] ThreadLocal 的数据存在哪里？key 和 value 分别是什么？ <!-- q1 -->
- [ ] W 先服务小王再服务小李，什么条件下小李会读到小王的身份？ <!-- q5 -->
- [ ] 主线程用 Future.get() 等小王的任务结束，再调 HOLDER.remove()，能清掉工作线程里的小王吗？ <!-- q6 -->
- [ ] 画出引用链，说明泄漏的是 key 还是 value。 <!-- q2 -->
- [ ] key 为什么设计成弱引用？有了弱引用为什么还要 remove？ <!-- q3 -->
- [ ] 为什么 InheritableThreadLocal 在线程池里不好用？TTL 怎么解决？ <!-- q4 -->
