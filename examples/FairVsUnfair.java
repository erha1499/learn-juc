import java.util.concurrent.locks.ReentrantLock;

// 4 个线程各加锁 10 万次，对比公平锁和非公平锁的耗时，以及“锁换了几次主人”
public class FairVsUnfair {
    static final int THREADS = 4, TIMES = 100_000;

    public static void main(String[] args) throws Exception {
        run(new ReentrantLock(false));   // 预热，结果不看
        run(new ReentrantLock(true));
        for (int round = 1; round <= 3; round++) {
            System.out.println("第 " + round + " 轮");
            report("  非公平", run(new ReentrantLock(false)));
            report("  公平  ", run(new ReentrantLock(true)));
        }
    }

    static long[] run(ReentrantLock lock) throws InterruptedException {
        long[] last = {-1}, switches = {0};
        Thread[] ts = new Thread[THREADS];
        long start = System.nanoTime();
        for (int i = 0; i < THREADS; i++) {
            final long id = i;
            ts[i] = new Thread(() -> {
                for (int j = 0; j < TIMES; j++) {
                    lock.lock();
                    try {
                        if (last[0] != id) {          // 这次拿到锁的和上次不是同一个线程
                            switches[0]++;
                            last[0] = id;
                        }
                    } finally {
                        lock.unlock();
                    }
                }
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        return new long[]{(System.nanoTime() - start) / 1_000_000, switches[0]};
    }

    static void report(String name, long[] r) {
        System.out.printf("%s：耗时 %5d ms，锁换主人 %6d 次（共加锁 %d 次）%n", name, r[0], r[1], THREADS * TIMES);
    }
}
