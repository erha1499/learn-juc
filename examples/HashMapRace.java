import java.util.*;
import java.util.concurrent.*;

/**
 * 单元十 10.1：4 个线程同时往一个 HashMap 里放不同的 key，结果对不对。
 * 每个线程放 10 万个，正确结果是 400000。跑 10 轮，最后用 ConcurrentHashMap 做对照。
 * 某一轮等了 5 秒还没写完，就采样一个未结束线程的堆栈。一次采样无法证明死循环。
 */
public class HashMapRace {
    static final int THREADS = 4, N = 100_000, ROUNDS = 10;

    public static void main(String[] args) throws Exception {
        for (int round = 1; round <= ROUNDS; round++) {
            Map<Integer, Integer> map = new HashMap<>();
            Thread[] ts = start(t -> { for (int i = 0; i < N; i++) map.put(t * N + i, i); });
            List<Thread> pending = waitAll(ts, 5);
            if (!pending.isEmpty()) {
                Thread sample = pending.get(0);
                StackTraceElement[] trace = sample.getStackTrace();
                // 等待超时与实际采样之间，线程仍可能结束。
                String where = trace.length == 0 ? "未取到栈帧" : trace[0].toString();
                System.out.printf("第 %2d 轮：等待 5 秒后有 %d 个线程未结束。抽查 %s：%s%n",
                        round, pending.size(), sample.getName(), where);
                continue;
            }
            int entries = 0;
            // 即使损坏的链接导致重复遍历，也不让观察程序一直走下去。
            for (Map.Entry<Integer, Integer> ignored : map.entrySet()) {
                if (++entries > THREADS * N) break;
            }
            if (entries > THREADS * N) {
                System.out.printf("第 %2d 轮：遍历数超过写入上限，停止统计%n", round);
                continue;
            }
            System.out.printf("第 %2d 轮：数一遍 %d 个，size() 报 %d%n", round, entries, map.size());
        }

        Map<Integer, Integer> chm = new ConcurrentHashMap<>();
        Thread[] control = start(t -> { for (int i = 0; i < N; i++) chm.put(t * N + i, i); });
        if (waitAll(control, 60).isEmpty()) {
            System.out.printf("对照 ConcurrentHashMap：%d%n", chm.size());
        } else {
            System.out.println("对照 ConcurrentHashMap：等待超时，未统计最终条目数");
        }
    }

    interface Job { void run(int t); }

    /** 4 个线程等同一个开始信号。使用守护线程，让超时的实验不阻止 JVM 退出。 */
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
        for (Thread t : ts) {
            long left = deadline - System.nanoTime();
            if (left <= 0) break;
            // 无参 join 或 join(0) 会无限期等待，剩余不足一毫秒也要传正数。
            t.join(Math.max(1, TimeUnit.NANOSECONDS.toMillis(left)));
        }
        List<Thread> alive = new ArrayList<>();
        for (Thread t : ts) {
            if (t.isAlive()) alive.add(t);
        }
        return alive;
    }
}
