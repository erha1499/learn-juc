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

**`HOLDER` 明明是静态的，为什么小王和小李不会互相覆盖？** 看一次 `get()` 需要哪两条信息。第一条是当前线程，决定查哪张表。第二条是 `ThreadLocal` 对象，决定查表中的哪一项。

在 JDK 8 里，这张表叫 `ThreadLocalMap`，保存在 `Thread` 对象上。假设 W1 处理小王的请求，W2 处理小李的请求。它们用同一个 `HOLDER`，但各自在自己的表里记录用户。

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

**请求结束了，工作线程 W 还活着。忘记清理时，用户对象可能仍被 W 留着。** 要分清两种后果，先看表中存储用户信息的那一项。

- **值是强引用。** 从仍在使用的 W 出发，沿着 `W → ThreadLocalMap → Entry → User` 可以找到用户对象。只要这条强引用还在，垃圾回收器（GC）就不能回收它。
- **键是弱引用。** 如果程序其他地方都不再持有这个 `ThreadLocal` 对象，只剩 `Entry` 对它的弱引用，GC 就可以回收它。

**情况一，临时创建的键已经被回收，为什么值还在？** 先把静态的 `HOLDER` 换成方法里的局部变量 `tl`。方法返回后，如果再也没有人强引用 `tl` 指向的对象，GC 就可以清除这个键。

这时表里可能留下一个键为 `null`、值仍指向用户的条目。弱引用解决了表长期留住键的问题，却不会自动删掉整个条目。后续访问表时可能顺手清理它，但没有及时清理的保证。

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

**换成 `InheritableThreadLocal` 呢？** 它默认在创建子线程时继承父线程的值。假设 W 创建时继承了小王的值，后来小李提交任务，池里已有的 W 不会重新创建，也就不会自动换成小李的值。

如果要统一传递请求追踪号等上下文，可以在每次提交时记住当时的值，任务执行前把它设到工作线程里，结束后在 `finally` 恢复原来的值。`TransmittableThreadLocal`（TTL）配合任务包装就能完成这些动作。

**前面说要清理，这里为什么要恢复？** 想想 7.4 节的 `CallerRunsPolicy`。如果任务最后在提交线程里运行，执行前这个线程可能已经有外层请求的追踪号。内层任务结束时直接 `remove()`，外层继续写日志就找不到自己的追踪号了。有原值就恢复，原先没有才清理。

## 面试这样说

**问：谈谈你对 ThreadLocal 的理解。**

> 每个使用 ThreadLocal 的线程有自己的 ThreadLocalMap，ThreadLocal 实例当键，set 的对象当值。get 先找当前线程再按键查，所以同一个键在不同线程上可以查到不同的值。它适合同一线程中传递请求上下文，跨线程要显式传递或者在提交任务时捕获。

**问：key 已经是弱引用，为什么还需要 remove？**

> 弱引用只影响键。临时键被回收后，活着的线程仍可能通过条目保留值。静态键还在时，复用同一线程的下个请求甚至能读到旧用户。请求结束时在 finally 中清理当前线程的值，可以避免这两类问题。

**问：父线程设置了用户，线程池里的任务为什么取不到？**

> 普通 ThreadLocal 查的是工作线程自己的表。InheritableThreadLocal 在创建子线程时继承，复用线程不会重新复制。只需要一个用户 ID 就显式传参，需要统一传递上下文则在提交时捕获，执行前设置，执行后恢复。

## 自测

- [ ] ThreadLocal 的数据存在哪里？key 和 value 分别是什么？ <!-- q1 -->
- [ ] W 先服务小王再服务小李，什么条件下小李会读到小王的身份？ <!-- q5 -->
- [ ] 主线程用 Future.get() 等小王的任务结束，再调 HOLDER.remove()，能清掉工作线程里的小王吗？ <!-- q6 -->
- [ ] 画出引用链，说明泄漏的是 key 还是 value。 <!-- q2 -->
- [ ] key 为什么设计成弱引用？有了弱引用为什么还要 remove？ <!-- q3 -->
- [ ] 为什么 InheritableThreadLocal 在线程池里不好用？TTL 怎么解决？ <!-- q4 -->
