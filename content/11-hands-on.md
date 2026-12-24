# 单元十一 手写实操题

手写并发题可以先回答三个问题。**哪个条件允许我继续？条件不满足时在哪里等？谁改变条件，又由谁通知我？** 最后再检查所有线程能不能退出。

下面假设线程正常运行，没人中途取消。为讲清执行顺序，部分片段把 `InterruptedException` 交给调用方处理。如果允许某个线程提前退出，还要告诉其他等待者一起结束，否则它们可能一直等下去。

## 11.1 三个线程循环打印 ABC

**即使 C 最先启动，也要让 A 先打印。** 用一个共享变量 `state` 记录轮次，0、1、2 分别代表 A、B、C。三个线程各执行一次 `print`，参数依次是 `('A', 0)`、`('B', 1)`、`('C', 2)`。每个线程都要打印自己的字母 10 次。

```java
static final Object LOCK = new Object();
static int state = 0;

static void print(char ch, int myTurn)
        throws InterruptedException {
    for (int i = 0; i < 10; i++) {
        synchronized (LOCK) {
            while (state != myTurn) {
                LOCK.wait();
            }
            System.out.print(ch);
            state = (state + 1) % 3;
            LOCK.notifyAll();
        }
    }
}
```

C 先拿到锁，发现 `0 != 2`，就调用 `wait()`，释放锁并等待。A 打印后把 `state` 改成 1，再通知等待者。等 A 退出同步块，B 和 C 才能竞争锁。即使 C 先抢到，也会在 `while` 里再次检查，发现还得等。等 C 打印完，`(2 + 1) % 3` 又回到 0。

**只用 `notify()` 会怎样？** 假设 B 和 C 都在等，A 只通知到了 C。C 等的是 2，只好继续等。A 进入下一轮，等的是 0，也要等。轮到的 B 没收到通知，三个线程就可能都停下来。

[演示 · 同一个等待集合里，谁醒来后还得等](https://erha1499.github.io/learn-juc/#demo-abc)

> - **notifyAll** A 打印后通知 B 和 C → C 拿锁后还得等 → B 打印后通知 A 和 C → A 还得等，C 打印

**怎样精准只叫醒下一个该打印的线程，不做无谓唤醒？** 用同一把 `ReentrantLock` 创建三个 `Condition` 条件队列，放进数组 `conds[0..2]`，让 A、B、C 各自等在专属队列上。只替换上面循环里的同步块，参数沿用 `myTurn`：

```java
lock.lock();
try {
    while (state != myTurn) conds[myTurn].await();
    System.out.print(ch);
    state = (myTurn + 1) % 3;
    conds[state].signal();
} finally {
    lock.unlock();
}
```

A 打印完把 `state` 改成 1 后，精准调用 `conds[1].signal()`，只叫醒等在 1 号条件队列上的 B，C 全程继续安睡不会被误叫醒。**万一 A 调 `signal()` 时 B 还没启动到 `await()` 那一步，通知岂不是落空了？** 没关系：信号虽然不会存留，但 `state` 已经改成了 1；等 B 稍后拿到锁走到 `while (state != myTurn)` 时，发现 `1 == 1` 条件已经成立，根本不会进 `await()`，直接往下打印！

[演示 · 三个 Condition 分开等，A 只通知 B](https://erha1499.github.io/learn-juc/#demo-abc-cond)

> - **三个 Condition** A 通知 B → B 通知 C → C 通知 A，本轮没有线程因轮次不对而重新等待

**如果要求每轮打印 ABBCCC 呢？** 让 A 打印一次、B 两次、C 三次。每个线程打印完自己这一轮的全部字母后，再把轮次交给下一个线程。

换成 N 个线程，轮次就对 N 取余。使用第二种写法时，还要创建 N 个 `Condition`。完整循环见 `examples/PrintABCSync.java` 和 `examples/PrintABCCondition.java`。

### 深入一层（可跳过）：换成信号量或 LockSupport 怎么传递轮次

**用许可证表示轮次。** 给 A、B、C 各一个 `Semaphore`，初始许可数分别为 1、0、0。每次从自己的信号量取一个许可，打印后给下一个线程发一个许可。B 即使稍晚到达，也能取到 A 发给它的许可。这里不需要另存 `state`。

```java
mine.acquire();
System.out.print(ch);
next.release();
```

**直接唤醒下一个线程。** 用 `LockSupport` 时，`park()` 可能无故返回，所以还要检查轮次。这里没有共用的锁，用 `volatile int state` 让各线程看见轮次变化。`next.get()` 取出下一个线程对象。

```java
while (state != myTurn) {
    LockSupport.park();
}
System.out.print(ch);
state = (myTurn + 1) % 3;
LockSupport.unpark(next.get());
```

完整写法见 `examples/PrintABCSemaphore.java` 和 `examples/PrintABCPark.java`。

## 11.2 两个线程交替打印 1 到 100

这次不需要单独记轮次。**看下一个要打印的数 `num` 就知道该谁了。** 奇数线程调用 `print(1)`，偶数线程调用 `print(0)`。打印后把 `num` 加 1，就轮到另一个线程。

```java
static final Object LOCK = new Object();
static int num = 1;

static void print(int remainder)
        throws InterruptedException {
    synchronized (LOCK) {
        while (num <= 100) {
            if (num % 2 == remainder) {
                System.out.println(num++);
                LOCK.notify();
            } else {
                LOCK.wait();
            }
        }
    }
}
```

**前面一直强调 `wait()` 必须用 `while` 循环复查，这里为什么写了 `if` 也没出错？** 仔细看 `LOCK.wait()` 所在的位置：它写在 `else` 分支的末尾！线程从 `wait()` 醒来后，下面已经没有打印代码了，而是直接回到外层 `while (num <= 100)` 重新进入下一轮循环，再次经过 `num <= 100` 和 `if (num % 2 == remainder)` 双重检查——本质上外层 `while` 已经替它完成了复查。**千万注意**：如果你习惯把等待写在打印前面（即 `while (num % 2 != remainder) LOCK.wait();` 然后紧跟打印），那就绝对不能把 `while` 写成 `if`，否则遇到虚假唤醒，或者偶数线程打完 100 叫醒奇数线程时，奇数线程不复查往下走就会多打出 101！

**为什么 `notify()` 就够了？** 只有这两个线程在 `LOCK` 上等待。一个正在打印，等待集合里最多只有另一个，不会通知错人。

**最后一个等待者怎么退出？** 奇数线程打印 99 后可能在等。偶数线程打印 100，把 `num` 改成 101，照常通知一次，再退出循环并放锁。奇数线程拿回锁，发现 `101 > 100`，也退出了。如果打印完 100 就直接返回，漏掉这次通知，另一个线程可能一直等下去。

代码：`examples/OddEven.java`

## 11.3 生产者-消费者

**容量只有 1 时，谁应该等？** 队列里已经有一件商品，生产者再放就得等空位。消费者取走它，队列就空了。这时再来一个消费者，只能等新商品。

在缓冲区对象上加锁，让检查和修改队列的操作连在一起。下面的 `queue` 是一个初始为空的 `LinkedList<T>`。我们要把它限制在 `capacity` 个元素以内，假设这个上限大于 0。两个同步方法锁的都是同一个缓冲区对象。

```java
synchronized void put(T item)
        throws InterruptedException {
    while (queue.size() == capacity) {
        wait();
    }
    queue.offer(item);
    notifyAll();
}

synchronized T take()
        throws InterruptedException {
    while (queue.isEmpty()) {
        wait();
    }
    T item = queue.poll();
    notifyAll();
    return item;
}
```

**已经通知有货了，消费者还要检查吗？** 要。两个消费者都在等一件商品，先拿回锁的取走了它。后一个再拿到锁，队列已经空了，必须重新等待。

**怎样避免每次都通知所有人？** 用同一把 `ReentrantLock` 创建两个条件队列。`notFull` 让生产者等空位，`notEmpty` 让消费者等商品。下面分别是 `put` 和 `take` 拿到锁后执行的部分，两者都要在 `finally` 里解锁。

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

注意通知的方向。放入商品让“有货”成立，所以通知消费者。取走商品让“有空位”成立，所以通知生产者。

完整的两种写法见 `examples/ProducerConsumer.java` 和 `examples/ProducerConsumerCondition.java`。实际开发可以直接用 `ArrayBlockingQueue`，它的 `put` 和 `take` 已经用一把锁和两个条件队列实现了这套协作。

## 11.4 三个线程都执行完，第四个再执行

**如果要求三个线程都已经终止，就先全部启动，再逐个 `join()`。** 假设四个 `Thread` 对象都已创建，下面的代码由主线程执行。

```java
t1.start();
t2.start();
t3.start();

t1.join();
t2.join();
t3.join();
t4.start();
```

主线程在等 T1 时，T2、T3 也可以运行。假如 T3 最早结束，等主线程走到 `t3.join()` 时就会直接返回。只有启动 T4 这一件事必须放到最后。若每启动一个就立刻等它结束，前三个线程也只能依次执行了。

**如果前三个任务在线程池里跑呢？** 工作线程执行完任务还会继续接活，等它终止可能一直等不到。要等的是任务发出的完成信号。比如三个任务共用一个初值为 3 的 `CountDownLatch`。

```java
// 三个任务各执行一次
try {
    doWork();
} finally {
    latch.countDown();
}
```

提交完三个任务后，汇总方调用 `latch.await()`。计数归零只说明三个任务都走到了 `countDown()`。即使某个 `doWork()` 抛异常，`finally` 也会执行，所以还不能宣布全部成功。

如果三个任务分别返回 `CompletableFuture`，可以用 `CompletableFuture.allOf(f1, f2, f3).join()` 等齐。只要有一个仍以异常结束，`join()` 就会抛异常。

如果上游已经把异常转成了默认值，`join()` 也可能正常返回。这时还得另外检查业务结果。两种任务写法见 `examples/WaitForThree.java`。

**换个要求，启动顺序任意，必须依次打印 t1、t2、t3。**

让 T2 调 `t1.join()`，T3 调 `t2.join()`，再按 T3、T2、T1 启动，能保证吗？**不能。** 对尚未启动的平台线程调用无参 `join()` 会直接返回。下面就是一种可能的结果。

| 可能的时序 | 为什么能继续 | 输出 |
| --- | --- | --- |
| T3 先执行 `t2.join()` | T2 还是 NEW | t3 |
| T2 再执行 `t1.join()` | T1 还是 NEW | t2 |
| T1 最后启动 | 直接打印 | t1 |

能保证前一个线程已启动时，才可以这样用 `join()`。否则可以用两个初值为 1 的门闩。T2 要等 T1 打印完，T3 要等 T2 打印完。就算信号先到，门闩也会保持打开。两个门闩由三个线程共享，注释下的代码分别在对应线程中执行。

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

**两个工作线程怎么执行五个任务？** 让线程做完一件事就回队列再取一件。假设队列能放 10 个任务，两人先各取一个，其中一个先做完就能取第三个。谁做的任务多，取决于执行和调度的先后。

下面分三段写 `MiniThreadPool` 的成员。先创建有界队列，再启动固定数量的线程。每个线程执行同一个 `work` 方法。

```java
private final BlockingQueue<Runnable> queue;
private volatile boolean running = true;

public MiniThreadPool(int size, int capacity) {
    if (size < 1) {
        throw new IllegalArgumentException();
    }
    queue = new ArrayBlockingQueue<>(capacity);
    for (int i = 0; i < size; i++) {
        new Thread(this::work).start();
    }
}
```

**提交时要不要等空位？** 这道题采用立即拒绝的策略。队列满了，`offer` 就返回 `false`。关闭以后，连入队都不再尝试。

```java
public synchronized void execute(Runnable task) {
    if (!running || !queue.offer(task)) {
        throw new RejectedExecutionException();
    }
}

public synchronized void shutdown() {
    running = false;
}
```

**为什么队列已经线程安全了，提交和关闭还要用同一把锁？** 队列能保证一次 `offer` 正确，却管不了队列外面的 `running`。即使它是 `volatile`，也可能发生以下交错。

1. 提交者读到 `running == true`，还没入队就暂停。
2. 另一个线程关闭池子。工作线程看到队列为空，全部退出。
3. 提交者回来，`offer` 还会成功，可任务已经没人处理了。

像 2.1 节里卖票一样，要把检查和后续操作一起保护。提交与关闭共用一把锁，关闭就不能插在检查和入队之间。

**关闭后，已经在队列里的存量任务怎么办，空闲线程又怎么退出？** 看下面 `work()` 循环的 `while (running || !queue.isEmpty())`：只要池子还没关，**或者队列里还有没跑完的存量任务**，工作线程就继续取活干，保证已入队的任务不丢失。同时取任务不用无限死等的 `take()`，而是用最多等 100 毫秒的 `poll(100, MILLISECONDS)`——否则一旦空闲线程早就卡在 `take()` 上，后面 `shutdown()` 只把 `running` 改成 `false` 却没发中断，线程就会永远卡在 `take()` 退不出来；改成限时 `poll`（或者在 `shutdown()` 里遍历工作线程发 `interrupt()`），空闲线程最多 100 毫秒就能醒来检查 `while` 条件，发现池子已关且队列已空，干净退出。

```java
private void work() {
    while (running || !queue.isEmpty()) {
        try {
            Runnable task = queue.poll(
                100, TimeUnit.MILLISECONDS);
            if (task != null) task.run();
        } catch (InterruptedException e) {
            // 回到循环开头，重新检查关闭状态
        } catch (RuntimeException e) {
            // 记录这次失败，继续取下一个任务
            e.printStackTrace();
        }
    }
}
```

`shutdown()` 返回时，最后几个任务可能还在执行。这个练习只实现固定线程数、排队、拒绝和关闭，没有单元七讲过的动态扩容、异常退出后补线程和等待终止。完整代码见 `examples/MiniThreadPool.java`。
