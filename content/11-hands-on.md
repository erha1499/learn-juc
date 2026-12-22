# 单元十一 手写实操题

线程协作题都可以落到同一个骨架上：**共享状态 +“没轮到自己就等待，干完活更新状态并通知下一位”**，不同工具只是“等待”和“通知”的写法不同。

前十个单元学过的工具在这里合起来练手。建议先看题目自己动手跑通，再对照参考写法；卡壳时回到上面的骨架。以下示例均在 JDK 17 上编译运行过。

## 11.1 三个线程循环打印 ABC

题目：启动 A、B、C 三个线程，按顺序循环打印 `ABC` 10 遍。下面由基础到进阶看四种常见写法。

**写法一：`synchronized` + `wait` / `notifyAll`**

```java
public class PrintABCSync {
    private static final Object LOCK = new Object();
    private static int state = 0;          // 0 该 A，1 该 B，2 该 C
    private static final int TIMES = 10;

    public static void main(String[] args) {
        new Thread(() -> print('A', 0)).start();
        new Thread(() -> print('B', 1)).start();
        new Thread(() -> print('C', 2)).start();
    }

    private static void print(char ch, int myTurn) {
        for (int i = 0; i < TIMES; i++) {
            synchronized (LOCK) {
                while (state != myTurn) {          // 用 while 防止虚假唤醒或条件未成立
                    try { LOCK.wait(); } catch (InterruptedException e) { return; }
                }
                System.out.print(ch);
                state = (state + 1) % 3;
                LOCK.notifyAll();                  // 必须 notifyAll，notify 可能叫醒错的线程
            }
        }
    }
}
// 输出：ABCABCABCABCABCABCABCABCABCABC
```

[演示 · synchronized + notifyAll：打印 3 次，白醒 2 次](https://erha1499.github.io/learn-juc/#demo-abc)

> - **notifyAll** A 打印后全叫醒 → C 抢锁没轮到白醒 → B 打印再全叫醒，一轮白醒 2 次

**写法二：`ReentrantLock` + 三个 `Condition`（精准唤醒）**

```java
import java.util.concurrent.locks.*;

public class PrintABCCondition {
    private static final ReentrantLock lock = new ReentrantLock();
    private static final Condition[] conds = {lock.newCondition(), lock.newCondition(), lock.newCondition()};
    private static int state = 0;
    private static final int TIMES = 10;

    public static void main(String[] args) {
        for (int i = 0; i < 3; i++) {
            final int id = i;
            new Thread(() -> print((char) ('A' + id), id)).start();
        }
    }

    private static void print(char ch, int id) {
        for (int i = 0; i < TIMES; i++) {
            lock.lock();
            try {
                while (state != id) {
                    conds[id].await();             // 在自己的条件队列上等
                }
                System.out.print(ch);
                state = (id + 1) % 3;
                conds[state].signal();             // 只叫醒下一个
            } catch (InterruptedException e) {
                return;
            } finally {
                lock.unlock();
            }
        }
    }
}
```

[演示 · 三个 Condition：精准叫醒下一个，白醒 0 次](https://erha1499.github.io/learn-juc/#demo-abc-cond)

> - **三个 Condition** A 只 signal B → B 只 signal C → C 只 signal A，一轮白醒 0 次

**写法三：`Semaphore`（许可证接力，最简洁）**

每个线程配一个信号量，只有 A 的初始许可是 1，B 和 C 是 0。拿到自己的许可才能打印，打印完把许可发给下一个线程，不需要共享状态变量：

```java
mine.acquire();          // 拿到自己的许可才能打印（A 用 sA，B 用 sB，C 用 sC）
System.out.print(ch);
next.release();          // 把许可交给下一个（A 交给 sB，B 交给 sC，C 交给 sA）
```

完整代码见 `examples/PrintABCSemaphore.java`。

**写法四：`LockSupport.park` / `unpark`（无锁）**

思路与 `synchronized` 写法一致，只是把等待换成 `park()`、把唤醒换成 `unpark(下一个线程)`。因为没有锁兜底可见性，共享状态 `state` 必须加 `volatile`：

```java
while (state != myTurn) {
    LockSupport.park();              // 没轮到就睡；醒来后重新检查
}
System.out.print(ch);
state = (myTurn + 1) % 3;            // state 是 volatile，下一个线程一定看得见
LockSupport.unpark(next.get());      // next 是指向下一个线程的引用；先 unpark 后 park 也不丢通知
```

完整代码见 `examples/PrintABCPark.java`。

**常见变形**：N 个线程轮流打印，只需把 3 换成 N（用 Condition 数组形式最顺手）；若要求“A 打 1 次、B 打 2 次、C 打 3 次”，把 `System.out.print(ch)` 改为对应次数的循环即可。

四种写法横向对比，差异只在“怎么等”和“怎么叫醒”：

| 工具 | 怎么等 | 怎么叫醒 | 特点 |
| --- | --- | --- | --- |
| `synchronized` | `while (!轮到我) lock.wait()` | `notifyAll()` | 基础写法，必须用 `notifyAll` |
| `ReentrantLock` + `Condition` | `while (!轮到我) cond.await()` | `下一个的 cond.signal()` | 精准唤醒，无白醒 |
| `Semaphore` | `mine.acquire()` | `next.release()` | 代码最短，无需状态变量 |
| `LockSupport` | `while (!轮到我) park()` | `unpark(下一个线程)` | 不用锁，状态变量须加 `volatile` |

**三个常见错误**：

- 用 `if` 而不是 `while` 检查条件，醒来时没轮到自己却直接往下执行。
- 三个及以上线程时用 `notify()`，可能叫醒错的线程导致全员卡死。
- `ReentrantLock` 没在 `finally` 里释放锁。

## 11.2 两个线程交替打印奇偶数（1\~100）

两个线程按奇偶余数决定谁输出：轮到自己就打印并通知对方，没轮到就 `wait()`。留意下面代码循环外的最后一行 `notify()`：

```java
public class OddEven {
    private static final Object LOCK = new Object();
    private static int num = 1;
    private static final int MAX = 100;

    public static void main(String[] args) {
        new Thread(() -> print(1), "odd").start();   // 余数 1 打印奇数
        new Thread(() -> print(0), "even").start();  // 余数 0 打印偶数
    }

    private static void print(int remainder) {
        synchronized (LOCK) {
            while (num <= MAX) {
                if (num % 2 == remainder) {
                    System.out.println(Thread.currentThread().getName() + ": " + num++);
                    LOCK.notify();                 // 只有两个线程，notify 足够
                } else {
                    try { LOCK.wait(); } catch (InterruptedException e) { return; }
                }
            }
            LOCK.notify();                         // 退出前叫醒对方，否则它会一直 wait
        }
    }
}
```

每次 `wait()` 醒来都会回到 `while (num <= MAX)` 重新判断，符合“在循环里等待”的规则。循环外最后那一行 `LOCK.notify()` 如果删掉会怎样？**程序可能永远不会退出**——当 `num` 打印到 100 结束循环时，另一个线程往往正停在 `wait()` 里，不叫醒它就会一直等下去。

## 11.3 生产者-消费者

题目：实现一个有界缓冲区 `BoundedBuffer`，队列满时 `put` 阻塞，队列空时 `take` 阻塞。

**写法一：`synchronized` + `wait` / `notifyAll`**

```java
class BoundedBuffer<T> {
    private final Queue<T> queue = new LinkedList<>();
    private final int capacity;
    BoundedBuffer(int capacity) { this.capacity = capacity; }

    public synchronized void put(T item) throws InterruptedException {
        while (queue.size() == capacity) {     // 满了，生产者等
            wait();
        }
        queue.offer(item);
        notifyAll();                           // 叫醒等待线程
    }

    public synchronized T take() throws InterruptedException {
        while (queue.isEmpty()) {              // 空了，消费者等
            wait();
        }
        T item = queue.poll();
        notifyAll();                           // 叫醒等待线程
        return item;
    }
}
```

**写法二：`ReentrantLock` + `notFull` / `notEmpty` 两个 `Condition`（`ArrayBlockingQueue` 简化版）**

```java
class BoundedBuffer<T> {
    private final Object[] items;
    private int putIdx, takeIdx, count;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notFull = lock.newCondition();
    private final Condition notEmpty = lock.newCondition();
    BoundedBuffer(int capacity) { items = new Object[capacity]; }

    public void put(T x) throws InterruptedException {
        lock.lock();
        try {
            while (count == items.length) notFull.await();
            items[putIdx] = x;
            putIdx = (putIdx + 1) % items.length;
            count++;
            notEmpty.signal();                 // 只叫醒消费者
        } finally { lock.unlock(); }
    }

    @SuppressWarnings("unchecked")
    public T take() throws InterruptedException {
        lock.lock();
        try {
            while (count == 0) notEmpty.await();
            T x = (T) items[takeIdx];
            items[takeIdx] = null;
            takeIdx = (takeIdx + 1) % items.length;
            count--;
            notFull.signal();                  // 只叫醒生产者
            return x;
        } finally { lock.unlock(); }
    }
}
```

**工程实践**：直接使用 JUC 的 `BlockingQueue`（如 `ArrayBlockingQueue`），生产者调用 `queue.put(x)`、消费者调用 `queue.take()`，底层正是上面“一把锁 + 两个 Condition”的封装。

## 11.4 三个线程都执行完，第四个再执行

题目：启动 3 个工作线程并行执行，等它们全部完成后再执行第 4 步汇总。

```java
// 写法一：CountDownLatch
CountDownLatch latch = new CountDownLatch(3);
for (int i = 1; i <= 3; i++) {
    final int id = i;
    new Thread(() -> {
        try { System.out.println("worker " + id + " done"); }
        finally { latch.countDown(); }         // 放 finally，防止异常导致一直等
    }).start();
}
latch.await();
System.out.println("all done");

// 写法二：CompletableFuture.allOf（pool 为自定义线程池）
CompletableFuture<?>[] fs = new CompletableFuture<?>[3];
for (int i = 0; i < 3; i++) {
    final int id = i + 1;
    fs[i] = CompletableFuture.runAsync(() -> System.out.println("task " + id), pool);
}
CompletableFuture.allOf(fs).join();

// 其他写法：依次对三个线程调用 join()；或用 CyclicBarrier(3, 第四个任务) 在到齐回调中执行
```

**变形：新建 T1、T2、T3 三个线程，无论启动顺序如何都按 T1 → T2 → T3 顺序执行**

最直接的做法是在后一个线程里 `join()` 前一个线程。`join()` 底层是 `while (isAlive()) wait(0)`，前一个线程结束时 JVM 会自动 `notifyAll()`。实测 5 次输出均严格为 `t1 t2 t3`：

```java
public class OrderJoin {
    public static void main(String[] args) {
        Thread t1 = new Thread(() -> System.out.println("t1"));
        Thread t2 = new Thread(() -> {
            try { t1.join(); } catch (InterruptedException e) { return; }   // 等 t1 结束
            System.out.println("t2");
        });
        Thread t3 = new Thread(() -> {
            try { t2.join(); } catch (InterruptedException e) { return; }   // 等 t2 结束
            System.out.println("t3");
        });
        t3.start(); t2.start(); t1.start();   // 启动顺序打乱，输出仍是 t1 t2 t3
    }
}
```

其他写法：用单线程池依次提交三个任务；用 `CompletableFuture.runAsync(task1, pool).thenRun(task2).thenRun(task3)` 串联三个 `Runnable` 任务；或用两个 `CountDownLatch(1)` 接力放行。

## 11.5 手写一个简易线程池

**用 40 行代码把单元七“阻塞队列 + Worker 循环取任务”的核心机制跑起来。**

```java
public class MiniThreadPool {
    private final BlockingQueue<Runnable> queue;
    private final List<Worker> workers = new ArrayList<>();
    private volatile boolean running = true;

    public MiniThreadPool(int size, int queueCapacity) {
        queue = new ArrayBlockingQueue<>(queueCapacity);
        for (int i = 0; i < size; i++) {
            Worker w = new Worker("mini-pool-" + i);
            workers.add(w);
            w.start();
        }
    }

    public void execute(Runnable task) {
        if (!running) throw new IllegalStateException("pool is shut down");
        if (!queue.offer(task)) {                  // 队列满了，拒绝策略：抛异常
            throw new RejectedExecutionException("queue is full");
        }
    }

    public void shutdown() {
        running = false;
        for (Worker w : workers) w.interrupt();    // 叫醒阻塞在队列上的线程
    }

    private class Worker extends Thread {
        Worker(String name) { super(name); }
        @Override public void run() {
            // 线程复用：循环从队列取任务；关闭后把剩余任务做完再退出
            while (running || !queue.isEmpty()) {
                try {
                    Runnable task = queue.poll(100, TimeUnit.MILLISECONDS);
                    if (task != null) task.run();
                } catch (InterruptedException e) {
                    // 被 shutdown 中断，回到循环判断是否退出
                } catch (RuntimeException e) {
                    e.printStackTrace();           // 任务异常不能让 Worker 退出
                }
            }
        }
    }
}
```
