import java.util.*;
import java.util.concurrent.*;

/**
 * 单元十 10.1：4 个线程同时往一个 HashMap 里放不同的 key，结果对不对。
 * 每个线程放 10 万个，正确结果是 400000。跑 10 轮，最后用 ConcurrentHashMap 做对照。
 * 某一轮 5 秒还没写完，就打印卡住的线程停在哪个方法里。
 */
public class HashMapRace {
    static final int THREADS = 4, N = 100_000, ROUNDS = 10;

    public static void main(String[] args) throws Exception {
        for (int round = 1; round <= ROUNDS; round++) {
            Map<Integer, Integer> map = new HashMap<>();
            Thread[] ts = start(t -> { for (int i = 0; i < N; i++) map.put(t * N + i, i); });
            List<Thread> stuck = waitAll(ts, 5);
            if (!stuck.isEmpty()) {
                StackTraceElement top = stuck.get(0).getStackTrace()[0];
                System.out.printf("第 %2d 轮：5 秒没写完，%d 个线程卡在 %s.%s 里空转%n",
                        round, stuck.size(), top.getClassName(), top.getMethodName());
                continue;   // 卡住的线程停不下来，留着它们，接着跑下一轮
            }
            int entries = 0;
            for (Map.Entry<Integer, Integer> e : map.entrySet()) entries++;   // 真正挂在桶里的条目
            System.out.printf("第 %2d 轮：数一遍 %d 个，size() 报 %d%n", round, entries, map.size());
        }

        Map<Integer, Integer> chm = new ConcurrentHashMap<>();
        waitAll(start(t -> { for (int i = 0; i < N; i++) chm.put(t * N + i, i); }), 60);
        System.out.printf("对照 ConcurrentHashMap：%d%n", chm.size());
        System.exit(0);   // 结束还在空转的线程
    }

    interface Job { void run(int t); }

    /** 4 个线程在同一时刻开始写。 */
    static Thread[] start(Job job) {
        CountDownLatch go = new CountDownLatch(1);
        Thread[] ts = new Thread[THREADS];
        for (int t = 0; t < THREADS; t++) {
            final int id = t;
            ts[t] = new Thread(() -> {
                try { go.await(); } catch (InterruptedException e) { return; }
                job.run(id);
            });
            ts[t].setDaemon(true);
            ts[t].start();
        }
        go.countDown();
        return ts;
    }

    /** 最多等 seconds 秒，返回还没结束的线程。 */
    static List<Thread> waitAll(Thread[] ts, int seconds) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds);
        List<Thread> alive = new ArrayList<>();
        for (Thread t : ts) {
            t.join(Math.max(1, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())));
            if (t.isAlive()) alive.add(t);
        }
        return alive;
    }
}
