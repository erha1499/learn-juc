# learn-juc · Java 并发面试手册

**[在线阅读](https://erha1499.github.io/learn-juc/)**　·　[按问题选读](https://erha1499.github.io/learn-juc/#units)　·　[面试高频题速查](https://erha1499.github.io/learn-juc/#u12)

写过 Java、没系统学过 JUC，怎样快速回答并发面试题？这份手册从 47 道速查题涉及的原理出发，用 11 个单元讲清常见问法和追问。

**先答出结论，再解释原因，最后换一个条件试试。** 例如线程池第 6 个任务为什么能比第 3 个先执行？如果换成无界队列，结果还一样吗？实验结果和 41 张分步演示都在对应正文里，无需安装 JDK，也可以跳过操作和选读源码。

## 从哪开始

| 面试里可能怎么问 | 从这里读起 |
| --- | --- |
| 线程共享什么？等锁为什么会有不同的状态？ | [1 · 线程基础](https://erha1499.github.io/learn-juc/#u1) |
| volatile 为什么保不住自增？锁和 CAS 分别怎么解决？ | [2 · JMM](https://erha1499.github.io/learn-juc/#u2) · [3 · synchronized](https://erha1499.github.io/learn-juc/#u3) · [4 · CAS](https://erha1499.github.io/learn-juc/#u4) |
| AQS 唤醒后还要抢锁吗？几个任务都完成怎么等？ | [5 · AQS 排队](https://erha1499.github.io/learn-juc/#u5-4) · [6 · 同步工具](https://erha1499.github.io/learn-juc/#u6) |
| 线程池满了怎么办？多个结果怎么合并？ | [7 · 任务提交流程](https://erha1499.github.io/learn-juc/#u7-3) · [8 · 异步组合](https://erha1499.github.io/learn-juc/#u8-2) |
| 线程复用怎么防止串数据？并发容器能保证先查再写吗？ | [9 · ThreadLocal](https://erha1499.github.io/learn-juc/#u9-3) · [10 · 并发容器](https://erha1499.github.io/learn-juc/#u10-2) |

准备面试时，可以先看[高频题速查表](https://erha1499.github.io/learn-juc/#u12)，再回到对应单元，用「面试这样说」和自测题复习。想练习交替打印、生产者与消费者或手写线程池，直接看[单元 11 · 手写实操题](https://erha1499.github.io/learn-juc/#u11)。

## 两个线程各执行一次 `count++`，结果是什么？

假设 `count` 初值是 0，线程 T1 和 T2 各执行一次 `count++`，等两者结束后再读。**结果可能是 2，也可能是 1。**

因为 `count++` 会拆成“读、加 1、写回”三步。如果两个线程都在对方写回之前读到了 0，它们就会各自算出 1；T1 写回 1，T2 又写回 1，等于白加了一次。用同一把锁保护整个“读、加 1、写回”过程，后拿到锁的线程读到的是 1，结果就一定是 2。

[在第 2.2 节看分步过程与加锁对比](https://erha1499.github.io/learn-juc/#demo-race)

## 源码与维护

<details>
<summary>查看示例代码和运行环境</summary>

源码分析以 JDK 8 为基准，示例在 JDK 17（64 位 HotSpot）上运行过。线程调度会影响竞态实验的结果。编译方式、启动参数和观察方法见[示例说明](examples/README.md)。

| 想观察的现象 | 示例 |
| --- | --- |
| 多个线程同时修改余票 | [卖票程序](examples/TicketDemo.java) |
| 等待不同类型的锁时，线程处于什么状态 | [synchronized](examples/MonitorStateDemo.java) · [ReentrantLock](examples/LockStateDemo.java) |
| 怎么用 AQS 实现一把锁 | [简单互斥锁](examples/MiniLock.java) · [可重入公平锁](examples/MyFairLock.java) |
| 三个线程怎样轮流打印 ABC | [notifyAll](examples/PrintABCSync.java) · [Condition](examples/PrintABCCondition.java) · [Semaphore](examples/PrintABCSemaphore.java) · [park / unpark](examples/PrintABCPark.java) |

</details>

<details>
<summary>离线阅读、修改手册和构建网页</summary>

只需保存 [docs/index.html](docs/index.html)，用浏览器打开即可离线阅读。正文、演示、搜索和自测都在这个文件里。

- 正文和自测答案在 [content/](content/)。单元按 `NN-*.md` 的编号排序。新增单元时更新[导读](content/README.md)和构建脚本中的 `CN`。改自测题时同步修改 [answers.json](content/answers.json) 中的题目原文和答案。
- 单元名用一级标题，编号小节用二级标题。可选的源码细节放在 `### 深入一层（可跳过）：标题` 下，网页会默认折叠到下一个标题之前。
- 网页模板、样式和脚本在 [site/](site/)。在 [demos.js](site/demos.js) 的 `DEMOS` 中注册演示，在对应小节写入演示链接和总览。可以参考[第 5.5 节的 AQS 排队示例](content/05-aqs.md)。

修改后在仓库根目录运行以下命令，只需 Python 3 标准库。

```bash
python3 site/build.py
```

在浏览器中检查改动的小节和演示，随源码一起提交生成文件。GitHub Pages 从 `main` 分支的 `docs/` 发布，请勿直接修改生成文件。教学、交互和验收规范见 [AGENTS.md](AGENTS.md)。

</details>

<details>
<summary>参考资料</summary>

手册参考以下公开资料选取主题，并补充原理解释、实测示例和交互演示。

- [小林coding · Java 并发面试题](https://xiaolincoding.com/interview/juc.html)
- JavaGuide · Java 并发常见面试题总结 [上](https://javaguide.cn/java/concurrent/java-concurrent-questions-01.html) · [中](https://javaguide.cn/java/concurrent/java-concurrent-questions-02.html) · [下](https://javaguide.cn/java/concurrent/java-concurrent-questions-03.html)

</details>

## 系列手册

[learn-jvm · JVM](https://github.com/erha1499/learn-jvm)　·　[learn-agent · Agent](https://github.com/erha1499/learn-agent)
