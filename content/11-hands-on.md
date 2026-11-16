# 单元十一 手写实操题

本单元的核心：线程协作题只有一个模板——**共享状态 + “没轮到就等、干完改状态并叫醒别人”**。不同工具只是“等”和“叫醒”的实现不同。以下代码均已在 JDK 17 上编译运行通过。

**学完这个单元，你能：**

- 用“没轮到就等，干完改状态并叫醒别人”这个模板写出常见的线程协作题。
- 用 synchronized、ReentrantLock + Condition、Semaphore 各实现一遍循环打印。
- 避开 if 代替 while、错用 notify、忘记在 finally 里解锁这三个常见错误。

练习方法：先只看题目和下面的对比表，自己在 IDE 里写，跑通了再对照答案。写不出来时，回到本单元开头的模板“没轮到就等、干完改状态并叫醒别人”。

| 工具 | 怎么等 | 怎么叫醒 | 特点 |
| --- | --- | --- | --- |
| synchronized | `while (!轮到我) lock.wait()` | `notifyAll()` | 最基础，必须 notifyAll |
| ReentrantLock + Condition | `while (!轮到我) cond.await()` | `下一个的cond.signal()` | 精准唤醒 |
| Semaphore | `mine.acquire()` | `next.release()` | 代码最短，不需要状态变量 |
| LockSupport | `while (!轮到我) park()` | `unpark(下一个线程)` | 不用锁，状态变量要 volatile |

手撕时最容易错的三个点：用 `if` 而不是 `while`（虚假唤醒）；三个及以上线程时用 `notify`（可能叫醒错的人，全员卡住）；Lock 没有放在 `finally` 里释放。

## 11.1 三个线程循环打印 ABC（四种写法）

**写法一：synchronized + wait/notifyAll**（最基础，必须会）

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
                while (state != myTurn) {          // 用 while 防止虚假唤醒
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

**写法二：ReentrantLock + 三个 Condition**（精准唤醒）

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

**写法三：Semaphore**（最简洁：许可证像接力棒一样传递）

每个线程一个信号量，只有 A 的初始许可是 1，B、C 是 0。线程先拿自己的许可，打印完把许可交给下一个线程，不需要状态变量。每个线程循环执行的核心三行：

```java
mine.acquire();          // 拿到自己的许可才能打印（A 用 sA，B 用 sB，C 用 sC）
System.out.print(ch);
next.release();          // 把许可交给下一个（A 交给 sB，B 交给 sC，C 交给 sA）
```

完整代码见 `examples/PrintABCSemaphore.java`。

**写法四：LockSupport park/unpark**（不用锁）

思路和写法一相同，只是“等”换成 `park()`，“叫醒”换成 `unpark(下一个线程)`。因为没有锁保证可见性，状态变量必须是 volatile：

```java
while (state != myTurn) {
    LockSupport.park();              // 没轮到就睡；醒来后重新检查
}
System.out.print(ch);
state = (myTurn + 1) % 3;            // state 是 volatile，下一个线程一定看得到
LockSupport.unpark(next.get());      // 叫醒下一个线程；先 unpark 后 park 也不会丢唤醒
```

完整代码见 `examples/PrintABCPark.java`。

**变形**：N 个线程轮流打印，把 3 换成 N，用写法二的数组形式；“A 打 1 次、B 打 2 次、C 打 3 次”，把 `System.out.print(ch)` 换成循环打印即可。

## 11.2 两个线程交替打印奇偶数（1\~100）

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

这里的每次 wait 醒来后都会回到 `while (num <= MAX)` 重新判断，所以也是“在循环里 wait”。最后的 `notify` 很容易漏，漏了程序不会退出。

## 11.3 生产者-消费者

**写法一：synchronized + wait/notifyAll**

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
        notifyAll();                           // 叫醒消费者
    }

    public synchronized T take() throws InterruptedException {
        while (queue.isEmpty()) {              // 空了，消费者等
            wait();
        }
        T item = queue.poll();
        notifyAll();                           // 叫醒生产者
        return item;
    }
}
```

**写法二：ReentrantLock + notFull/notEmpty 两个 Condition**（就是 `ArrayBlockingQueue` 的简化版）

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

**写法三：直接用 BlockingQueue**（工程里的正确做法）：生产者 `queue.put(x)`，消费者 `queue.take()`，阻塞和唤醒全部由队列完成。面试时可以先写这个，再说“底层就是写法二”。

## 11.4 三个线程都执行完，第四个再执行

```java
// 方式一：CountDownLatch
CountDownLatch latch = new CountDownLatch(3);
for (int i = 1; i <= 3; i++) {
    final int id = i;
    new Thread(() -> {
        try { System.out.println("worker " + id + " done"); }
        finally { latch.countDown(); }         // 放 finally，防止异常导致永远等
    }).start();
}
latch.await();
System.out.println("all done");

// 方式二：CompletableFuture.allOf
CompletableFuture<?>[] fs = new CompletableFuture<?>[3];
for (int i = 0; i < 3; i++) {
    final int id = i + 1;
    fs[i] = CompletableFuture.runAsync(() -> System.out.println("task " + id), pool);
}
CompletableFuture.allOf(fs).join();

// 方式三：对三个线程分别 join()；方式四：CyclicBarrier(3, 第四个任务) 的 barrierAction
```

**变形：新建 T1、T2、T3 三个线程，如何保证它们按顺序执行**

最简单的做法是在后一个线程里 join 前一个。`join()` 底层是 `while (isAlive()) wait(0)`，前一个线程结束时 JVM 会 notifyAll。下面的代码实测 5 次，输出都是 t1 t2 t3。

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

其他做法：用单线程池按顺序提交三个任务；用 `CompletableFuture.runAsync(t1).thenRun(t2).thenRun(t3)`；用两个 `CountDownLatch(1)` 依次放行。

## 11.5 手写一个简易线程池

用来验证你是否真的理解单元七的“阻塞队列 + Worker 循环取任务”。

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
                    e.printStackTrace();           // 任务异常不能让 Worker 死掉
                }
            }
        }
    }
}
```
