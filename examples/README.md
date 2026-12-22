# 示例代码

手册里引用的示例和几个补充实验，都在 JDK 17（64 位 HotSpot）上编译运行过。每个文件都是独立的类，没有包名，进入本目录后直接编译运行：

```bash
cd examples
javac -encoding UTF-8 MarkWordDemo.java
java MarkWordDemo
```

用到 `sun.misc.Unsafe` 的程序编译时会提示“内部专用 API”，可以忽略。

## 底层观察（单元二到四）

| 文件 | 对应章节 | 看什么 |
| --- | --- | --- |
| `ForeverLoop.java` | 2.0 | 文件默认使用 volatile，对照时去掉它观察循环是否退出。普通字段可能一直循环，测试时请设超时 |
| `TicketDemo.java` | 2.0 | 4 个线程卖票，余票可能异常，偶尔也会是 0 |
| `SyncBytecode.java` | 2.2、3.1 | 用 `javap -c -v SyncBytecode` 查看 `count++` 的三条指令、`monitorenter`、两个 `monitorexit` 和异常表 |
| `MonitorStateDemo.java` | 3.2 | 三个线程分别待在 Owner、EntryList、WaitSet；运行期间用 `jstack <进程号>` 看线程栈 |
| `MarkWordDemo.java` | 3.4 | 读出对象头的 64 位，看无锁、轻量级锁、重量级锁的比特变化 |
| `AtomicCounter.java` | 4.1 | 4 个线程各加 10 万次：普通 int 可能少，AtomicInteger 每次都对，并统计 CAS 失败重试了几次 |

## 锁与同步器（单元五、六）

| 文件 | 对应章节 | 看什么 |
| --- | --- | --- |
| `LockStateDemo.java` | 5.2 | 和 `MonitorStateDemo` 对照：等 ReentrantLock 的线程是 WAITING；运行期间用 `jstack -l <进程号>` 看谁持有锁 |
| `MiniLock.java` | 5.3 | 借 AQS 写的最简单的锁：卖票不再出错，但同一线程加锁两次会把自己锁死 |
| `MyFairLock.java` | 5.3、5.5 | 单元五练习的答案：给 MiniLock 加上可重入和公平 |
| `FairVsUnfair.java` | 5.5 | 公平锁和非公平锁的耗时，以及锁换了几次主人 |
| `SemaphoreDemo.java` | 6.1 | 3 张许可证、6 个线程，任何时刻最多 3 个在里面 |
| `CyclicBarrierDemo.java` | 6.3 | 3 个线程分两轮，每轮到齐后一起继续 |
| `ReadWriteDemo.java` | 6.4 | 5 个线程同时读：互斥锁要排队，读锁可以一起读 |

## 并发容器（单元十）

| 文件 | 对应章节 | 看什么 |
| --- | --- | --- |
| `HashMapRace.java` | 10.1 | 4 个线程同时 put 不同的 key：可能丢数据、`size()` 对不上，偶尔有线程卡在红黑树里空转 |
| `ArrayListRace.java` | 10.3 | 4 个线程同时 add：丢元素、出现 null，坏掉之后每次 add 都越界 |

## 补充实验（正文没有展开）

| 文件 | 相关章节 | 看什么 |
| --- | --- | --- |
| `BiasDemo.java` | 3.5 | 偏向锁的 Mark Word。需要加参数运行：`java -XX:+UseBiasedLocking -XX:BiasedLockingStartupDelay=0 BiasDemo`（JDK 15 到 17 可用，JDK 18 起参数已移除） |
| `FieldOffsetDemo.java` | 4.2 | 字段在对象里的偏移量，以及 CAS 用到的 `AtomicInteger.value` 偏移量 12 |
| `agent/` | 无 | 用 `Instrumentation.getObjectSize` 测对象大小（`new Object()` 是 16 字节），运行方法见下 |

`agent/` 需要先打成 Java Agent：

```bash
cd examples/agent
javac SizeAgent.java SizeMain.java
printf "Premain-Class: SizeAgent\n" > manifest.txt
jar cfm agent.jar manifest.txt SizeAgent.class
java -javaagent:agent.jar SizeMain
```

## 手写题（单元十一）

| 文件 | 对应章节 | 内容 |
| --- | --- | --- |
| `PrintABCSync.java` | 11.1 | 三个线程循环打印 ABC：synchronized + wait/notifyAll |
| `PrintABCCondition.java` | 11.1 | ReentrantLock + 多个 Condition 精准唤醒 |
| `PrintABCSemaphore.java` | 11.1 | 三个 Semaphore 接力 |
| `PrintABCPark.java` | 11.1 | LockSupport.park / unpark |
| `OddEven.java` | 11.2 | 两个线程交替打印 1 到 100 |
| `ProducerConsumer.java` | 11.3 | 生产者-消费者：synchronized + wait/notifyAll |
| `ProducerConsumerCondition.java` | 11.3 | 生产者-消费者：ReentrantLock + 两个 Condition |
| `WaitForThree.java` | 11.4 | 三个线程都执行完，第四个再执行（CountDownLatch 等写法） |
| `OrderJoin.java` | 11.4 | 先演示 join 等待未启动线程的反例，再用两个门闩保证输出顺序 |
| `MiniThreadPool.java` | 11.5 | 固定线程数和有界队列，停止接收后处理完剩余任务 |
