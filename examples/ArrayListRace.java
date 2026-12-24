import java.util.*;
import java.util.concurrent.*;

/**
 * 单元十 10.3：4 个线程同时往一个 ArrayList 里 add，结果对不对。
 * 每个线程 add 10 万次，正确结果是 400000。跑 3 轮，最后用 Collections.synchronizedList 做对照。
 */
public class ArrayListRace {
    static final int THREADS = 4, N = 100_000;

    public static void main(String[] args) throws Exception {
        for (int round = 1; round <= 3; round++) {
            List<Integer> list = new ArrayList<>();
            int[] thrown = new int[1];
            run(t -> {
                for (int i = 0; i < N; i++) {
                    try {
                        list.add(i);
                    } catch (ArrayIndexOutOfBoundsException e) {
                        synchronized (thrown) { thrown[0]++; }
                    }
                }
            });
            int nulls = 0;
            String broken = "";
            try {
                for (int i = 0; i < list.size(); i++) if (list.get(i) == null) nulls++;
            } catch (ArrayIndexOutOfBoundsException e) {
                broken = "，写完后读也越界";   // size 比底层数组还长
            }
            System.out.printf("第 %d 轮：size() = %d，其中 null %d 个，add 抛越界异常 %d 次%s%n",
                    round, list.size(), nulls, thrown[0], broken);
        }

        List<Integer> safe = Collections.synchronizedList(new ArrayList<>());
        run(t -> { for (int i = 0; i < N; i++) safe.add(i); });
        System.out.printf("对照 synchronizedList：%d%n", safe.size());
    }

    interface Job { void run(int t); }

    /** 4 个线程等同一个开始信号，全部结束后再返回。 */
    static void run(Job job) throws InterruptedException {
        CountDownLatch go = new CountDownLatch(1);
        Thread[] ts = new Thread[THREADS];
        for (int t = 0; t < THREADS; t++) {
            final int id = t;
            ts[t] = new Thread(() -> {
                try { go.await(); } catch (InterruptedException e) { return; }
                job.run(id);
            });
            ts[t].start();
        }
        go.countDown();
        for (Thread t : ts) t.join();
    }
}
