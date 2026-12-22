# 单元十一 手写实操题

**先说清楚谁能继续、谁要等、什么时候退出，再写代码。** 交替打印看轮次，生产和消费看队列，任务汇总看完成信号。

下面的协作题假设各线程正常运行且不被外部取消。若一个线程提前退出，还要一起处理其他等待者的取消。只读原理时看每题的判断和关键代码即可。

## 11.1 三个线程循环打印 ABC

三个线程按顺序循环打印 `ABC` 10 遍。用 `state` 的 0、1、2 分别表示轮到 A、B、C。即使 C 先启动，它也只能等。打印和更新轮次必须一起完成。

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

**把 `notifyAll()` 改成 `notify()` 行吗？** 可能卡住。A 打印后轮到 B，若只通知了 C，C 发现条件不满足就会重新等待，B 可能一直等不到通知。通知全部能让 B 也有机会竞争。下面这一轮，C 和 A 各有一次醒来后需要重新等待，次数取决于调度。

[演示 · 本轮 notifyAll 打印 3 次，白醒 2 次](https://erha1499.github.io/learn-juc/#demo-abc)

> - **notifyAll** A 打印后全叫醒 → C 抢锁没轮到白醒 → B 打印再全叫醒，一轮白醒 2 次

**写法二：`ReentrantLock` + 三个 `Condition`（精准唤醒）**

一把锁创建三个条件队列，每个线程只等自己的轮次。A 改完轮次只通知 B。即使 B 此时还没开始等，后来拿锁时也会发现轮到自己。决定能不能打印的是 `state`。

```java
// conds 中的三个 Condition 均由同一把 lock 创建
lock.lock();
try {
    while (state != id) conds[id].await();
    System.out.print(ch);
    state = (id + 1) % 3;
    conds[state].signal();
} finally {
    lock.unlock();
}
```

完整循环和中断处理见 `examples/PrintABCCondition.java`。

[演示 · 三个 Condition 分开等，本轮没有叫错人](https://erha1499.github.io/learn-juc/#demo-abc-cond)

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
LockSupport.unpark(next.get());      // 通知后继，轮次仍由 state 判断
```

完整代码见 `examples/PrintABCPark.java`。

**常见变形**：N 个线程轮流打印，只需把 3 换成 N（用 Condition 数组形式最顺手）；若要求“A 打 1 次、B 打 2 次、C 打 3 次”，把 `System.out.print(ch)` 改为对应次数的循环即可。

**怎样选写法？** 先掌握第一种，再根据追问解释另外三种如何传递轮次。

| 工具 | 怎么等 | 怎么叫醒 | 特点 |
| --- | --- | --- | --- |
| `synchronized` | `while (!轮到我) lock.wait()` | `notifyAll()` | 基础写法，必须用 `notifyAll` |
| `ReentrantLock` + `Condition` | `while (!轮到我) cond.await()` | `下一个的 cond.signal()` | 按条件通知，仍要复查 |
| `Semaphore` | `mine.acquire()` | `next.release()` | 代码最短，无需状态变量 |
| `LockSupport` | `while (!轮到我) park()` | `unpark(下一个线程)` | 不用锁，状态变量须加 `volatile` |

**三个常见错误**：

- 用 `if` 而不是 `while` 检查条件，醒来时没轮到自己却直接往下执行。
- 多个线程在同一等待集合里等不同的条件，却只用 `notify()`，可能叫醒条件不满足的人。
- `ReentrantLock` 没在 `finally` 里释放锁。

## 11.2 两个线程交替打印奇偶数（1\~100）

**这次为什么可以用 `notify()`？** 只有奇、偶两个线程，当一个线程正在打印时，等待集合里最多只有另一个。让 `num` 同时表示要打印的值和下一次该谁打印。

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
        }
    }
}
```

**循环外还要补一次 `notify()` 吗？** 这段代码不用。奇数线程打印 99 后，轮到偶数线程。偶数线程打印 100，把 `num` 改成 101，在循环内已经通知过一次。奇数线程若正在等，会被叫醒，重新拿锁时发现 `101 > MAX` 就退出。若没在等，下一次检查同样会退出。

反过来，如果先判断已经到 100 就直接返回，漏掉打印 100 后的那次通知，才可能留下一个永远等不到通知的线程。完整代码见 `examples/OddEven.java`。

## 11.3 生产者-消费者

实现容量有限的队列。**先写出两个必须等待的条件**，队列满时不能继续放，空时不能继续取。用容量 1 想一遍。消费者取走唯一的元素，接下来该通知的是等空位的生产者。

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

**写法二，按等待条件拆开。** 如果追问怎样避免叫醒同类线程，就把一组等待者分为 `notFull` 和 `notEmpty`。下列两段逻辑都在同一把 `ReentrantLock` 保护下执行。

```java
// put：等空位，放完后通知消费者
while (queue.size() == capacity) notFull.await();
queue.offer(item);
notEmpty.signal();

// take：等数据，取完后通知生产者
while (queue.isEmpty()) notEmpty.await();
T result = queue.poll();
notFull.signal();
return result;
```

完整的环形数组写法见 `examples/ProducerConsumerCondition.java`。

**工程实践**：直接使用 JUC 的 `BlockingQueue`（如 `ArrayBlockingQueue`），生产者调用 `queue.put(x)`、消费者调用 `queue.take()`，底层正是上面“一把锁 + 两个 Condition”的封装。

## 11.4 三个线程都执行完，第四个再执行

**先区分“等三个都结束”和“让三个依次执行”。** 汇总只约束最后一步，不要求三个工作线程之间有顺序。用门闩等待 3 个完成信号，或用 `allOf` 组合 3 个异步任务。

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
System.out.println("all done");
```

**如果其中一个任务抛异常呢？** 门闩在 `finally` 里减数，主线程仍可能打印完成。`allOf` 等齐后会异常完成，`join()` 会抛异常。想报告业务成功，还得确认没有把失败转成正常的兜底结果。

**变形，允许任意启动顺序，要求依次打印 t1、t2、t3。**

让 T2 调 `t1.join()`，T3 调 `t2.join()`，再按 T3、T2、T1 启动，能保证吗？**不能。** 无参 `join()` 等一个还没启动的线程，会直接返回。

| 可能的时序 | 为什么能继续 | 输出 |
| --- | --- | --- |
| T3 先执行 `t2.join()` | T2 还是 NEW | t3 |
| T2 再执行 `t1.join()` | T1 还是 NEW | t2 |
| T1 最后启动 | 直接打印 | t1 |

若能保证前驱先启动，可以使用 `join()`。若启动顺序不受控制，用两个初值为 1 的门闩接力。先到的等待者会阻塞，先发出的完成信号也能保留。下面每一行分别在对应线程里执行。

```java
CountDownLatch first = new CountDownLatch(1);
CountDownLatch second = new CountDownLatch(1);

// T1
System.out.println("t1");
first.countDown();

// T2
first.await();
System.out.println("t2");
second.countDown();

// T3
second.await();
System.out.println("t3");
```

`examples/OrderJoin.java` 让 T3 跑完后才启动 T2，T2 跑完后才启动 T1，稳定演示反例，再用两个门闩得到有序输出。

## 11.5 手写一个简易线程池

手写题先说明只实现固定数量的工作线程、有界队列和拒绝。每个工作线程循环取任务，任务结束后回到循环，所以同一线程能处理多个任务。完整运行入口见 `examples/MiniThreadPool.java`。

```java
public class MiniThreadPool {
    private final BlockingQueue<Runnable> queue;
    private volatile boolean running = true;

    public MiniThreadPool(int size, int capacity) {
        if (size < 1) throw new IllegalArgumentException();
        queue = new ArrayBlockingQueue<>(capacity);
        for (int i = 0; i < size; i++) {
            new Thread(this::work, "mini-pool-" + i).start();
        }
    }

    public synchronized void execute(Runnable task) {
        if (!running || !queue.offer(task)) {
            throw new RejectedExecutionException();
        }
    }

    public synchronized void shutdown() {
        running = false;
    }

    private void work() {
        while (running || !queue.isEmpty()) {
            try {
                Runnable task = queue.poll(100, TimeUnit.MILLISECONDS);
                if (task != null) task.run();
            } catch (InterruptedException e) {
                // 重新检查关闭状态和队列
            } catch (RuntimeException e) {
                e.printStackTrace();  // 单个任务失败后继续取任务
            }
        }
    }
}
```

**为什么 `running` 已经是 `volatile`，提交和关闭还要用同一把锁？** 如果只检查标志，提交者可能读到 `true` 后暂停。关闭线程把标志改成 `false`，所有工作线程看见空队列并退出。此时提交者再把任务放进去，就没人处理了。把“检查并入队”和“关闭”互斥，才能避免这个空当。

这版关闭只停止接收，已接收的任务继续跑，空闲线程最多等一轮限时取任务再检查。它省略了单元七的动态扩容、异常退出后补线程和等待终止等功能。
