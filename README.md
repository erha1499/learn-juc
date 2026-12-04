# learn-juc

用“看得见”的方式学 Java 并发（JUC）。

**在线阅读**：[交互学习手册](https://erha1499.github.io/learn-juc/) · [可视化实验室](https://erha1499.github.io/learn-juc/lab/index.html) · [完整文字版](content/)

这是一份按单元组织的 Java 并发学习手册，配有可以一步一步执行的交互演示：高亮的代码行是这一步正在执行的代码，旁边是这一刻对象头、CPU 缓存、等待队列里发生的变化。并发问题大多发生在“两个线程交错执行的那一刻”，只读文字很难在脑子里还原，所以关键机制都尽量做成能动手的演示。

目标是理解原理，而不是背题。文中的结论尽量附上可运行的代码和真实输出，示例都在 JDK 17 上实际跑过。

## 怎么读

| 入口 | 内容 | 状态 |
| --- | --- | --- |
| [交互学习手册](https://erha1499.github.io/learn-juc/)（`docs/index.html`） | 完整正文 + 嵌入式演示 + 可展开的面试回答 + 带答案的自测题 | 11 个单元和速查表附录，含 23 个演示 |
| [可视化实验室](https://erha1499.github.io/learn-juc/lab/index.html)（`docs/lab/index.html`） | 手册里的 23 个演示，按单元分组，一个演示一页，每页链回它在手册里的小节 | 可用 |
| [完整文字版](content/)（`content/`） | 11 个单元的全部正文，每个单元一个文件，GitHub 上可直接阅读 | 完成 |

网站由 GitHub Pages 从 `main` 分支的 `/docs` 目录发布，推送后一两分钟自动更新。它是纯静态网页，克隆仓库后直接用浏览器打开 `docs/index.html` 也能离线看：样式、脚本和图标都内联在页面里，不加载任何外部资源。

## 学习路线

| 单元 | 主题 | 一句话 | 演示 |
| --- | --- | --- | --- |
| 一 | 线程基础 | Java 线程就是内核线程，创建、切换、阻塞都有成本 | 线程状态机、中断标志 |
| 二 | JMM 与 volatile | 写进了自己的缓存，不等于别人看得见 | count++ 竞态、可见性、happens-before、DCL 等 5 个 |
| 三 | synchronized | 锁记在对象头里，能不进内核就不进内核 | Monitor、notify、Mark Word、锁升级等 6 个 |
| 四 | CAS 与原子类 | 先比较再交换，失败了就重来 | CAS 自旋、ABA |
| 五 | ReentrantLock 与 AQS | AQS 只管排队，抢锁的规则交给子类 | AQS 排队、Condition 两条队列 |
| 六 | Semaphore、CountDownLatch 与读写锁 | 换一种 state 的算法，就是一个新的同步器 | 共享模式的传播 |
| 七 | 线程池 | 先核心，再排队，排满了加线程，线程满了就拒绝 | 线程池模拟器 |
| 八 | CompletableFuture | 别干等结果，先登记结果出来后要做什么 | Future 与 CompletableFuture 时间线 |
| 九 | ThreadLocal | 数据挂在线程身上，ThreadLocal 只是钥匙 | 引用链与 GC |
| 十 | 并发容器与死锁 | 锁越细并发越高，加锁顺序一乱就会死锁 | 死锁的环形等待 |
| 十一 | 手写实操题 | 没轮到就等，干完改状态并叫醒别人 | notifyAll 与 Condition 精准唤醒 |

每个单元按同一个节奏组织：先看现象（能复现的代码和真实结果），再讲原理，然后动手操作演示，最后用“面试这样说”和自测题检验。

## 仓库结构

```text
content/     正文和数据，文字内容只改这里
  README.md      书名和导读，也是各单元的目录
  NN-*.md        各单元和附录，一个单元一个文件，按编号排序
  answers.json   自测题答案（键是题目原文）
  img/           文字版用到的配图
site/        网页源码，构建时拼成两个单文件页面
  build.py       构建脚本：把 content/ 的正文转成交互网页，插入演示，并生成实验室
  page.html      手册和实验室共用的页面骨架
  style.css      页面样式（配色、排版、侧栏、自测、深浅色）
  demo.css       演示的样式
  engine.js      演示引擎：分步播放、代码高亮、分段控件、键盘操作
  demos.js       全部演示和注册表 DEMOS
  shell.js       两个页面共用的脚本：深浅色、目录抽屉、视图切换
  app.js         手册的脚本：阅读进度、搜索、代码复制、自测
  lab.js         实验室的脚本
  icons.svg      图标
scripts/     handbook.py 把各单元拼回整本（构建和飞书同步共用），sync_feishu.py 同步飞书
docs/        构建产物，用浏览器直接打开，或用 GitHub Pages 发布（不要手改）
examples/    文中所有可运行的示例代码，见 examples/README.md
```

## 修改与构建

只依赖 Python 3 标准库：

```bash
python3 site/build.py
```

改了 `content/` 或 `site/` 下的文件后运行一次，会重新生成 `docs/index.html` 和 `docs/lab/index.html`。

交互版的正文直接取自 `content/`，单元按文件顺序自动收录，正文里的“N.M 节”会变成站内链接。要加一个演示：

1. 在 `site/demos.js` 里实现演示，并在末尾的 `DEMOS` 里注册标题和简介。分步演示只需给出 `steps` 和 `stage`，交给 `stepLab` 播放；自己管交互的写成 `run(root, cfg)`。
2. 在 `site/build.py` 的 `RULES` 里登记它插在正文的哪一段之后（按段落开头、代码或列表的文字匹配）。

实验室不用单独登记：每个插进正文的演示都会自动在实验室里占一页。注册表和 `RULES` 对不上时构建会报错。

新增单元时，还要在 `MOTTO`、`CN` 里加上这个单元，并在 `content/answers.json` 里补上自测题的答案（键是题目原文），缺了构建会报错。

## 内容维护

正文只有一个来源：`content/` 下的 Markdown，改哪个单元就改对应的 `NN-*.md`。单元文件里单元名是一级标题、小节是二级标题；构建和同步时会拼回整本。新增单元时按编号命名，并在 `content/README.md` 的单元表里加上链接。其他地方都是从这里单向生成或同步的副本，不要在副本里直接修改。

源码细节、底层实现这类第一遍可以跳过的内容，写在 `### 深入一层（可跳过）：标题` 下面，范围到下一个标题为止。GitHub 上它是普通的小标题，网页版会渲染成默认收起的折叠块。

| 副本 | 怎么更新 |
| --- | --- |
| 在线网站（`docs/`） | 运行 `python3 site/build.py`，提交并推送到 `main`，GitHub Pages 自动发布 |
| 飞书文档（可选） | 运行 `FEISHU_DOC=<飞书文档链接或 token> python3 scripts/sync_feishu.py`，整篇覆盖。需要已登录的飞书命令行工具 `lark-cli`；加 `--dry-run` 只生成转换结果，不上传 |

## 示例代码

`examples/` 里是手册中引用的全部示例，包括借 AQS 手写的锁、循环打印 ABC 的四种写法、生产者消费者、手写线程池，以及用 `Unsafe` 打印 Mark Word、用 jstack 观察 Monitor 区域、用 `javap` 查看 `monitorenter` 的演示程序。运行方法见 [examples/README.md](examples/README.md)。

## 内容来源

手册以下列资料为线索重新组织和改写，并补充了原理解释、交互演示和实测代码：

- [小林coding · Java 并发面试题](https://xiaolincoding.com/interview/juc.html)
- [JavaGuide · Java 并发常见面试题总结（上）](https://javaguide.cn/java/concurrent/java-concurrent-questions-01.html)
- [JavaGuide · Java 并发常见面试题总结（中）](https://javaguide.cn/java/concurrent/java-concurrent-questions-02.html)
- [JavaGuide · Java 并发常见面试题总结（下）](https://javaguide.cn/java/concurrent/java-concurrent-questions-03.html)

## 路线图

- [x] 单元一到三的交互版（13 个嵌入式演示）
- [x] 单元四到十一和附录迁移到交互版，新增 10 个演示：CAS 自旋、ABA、AQS 排队、Condition、CountDownLatch 传播、线程池、CompletableFuture 时间线、ThreadLocal 引用链与 GC、死锁的环形等待、ABC 打印的 Condition 精准唤醒
