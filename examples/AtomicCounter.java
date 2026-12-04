import java.util.concurrent.atomic.AtomicInteger;

/**
 * 单元四 4.1：不加锁的 count++。
 * 4 个线程各加 10 万次，分别用普通 int 和 AtomicInteger，
 * AtomicInteger 这一组手写“读最新值 + CAS + 失败重试”，并统计 CAS 失败了几次。
 */
public class AtomicCounter {
    static final int THREADS = 4;
    static final int TIMES = 100_000;

    static int plain = 0;
    static final AtomicInteger atomic = new AtomicInteger();
    static final long[] failures = new long[THREADS];   // 每个线程各记各的，不互相干扰

    public static void main(String[] args) throws InterruptedException {
        Thread[] ts = new Thread[THREADS];
        for (int t = 0; t < THREADS; t++) {
            final int id = t;
            ts[t] = new Thread(() -> {
                for (int i = 0; i < TIMES; i++) {
                    plain++;                                      // 读、加一、写回，三步之间可能被插队
                    while (true) {
                        int v = atomic.get();                     // 读最新值
                        if (atomic.compareAndSet(v, v + 1)) break; // 值没被别人改过才写入
                        failures[id]++;                           // 被别人抢先改了，重来
                    }
                }
            });
        }
        for (Thread t : ts) t.start();
        for (Thread t : ts) t.join();

        long fail = 0;
        for (long f : failures) fail += f;
        System.out.println("应为          " + THREADS * TIMES);
        System.out.println("普通 int      " + plain);
        System.out.println("AtomicInteger " + atomic.get() + "，CAS 失败重试 " + fail + " 次");
    }
}
