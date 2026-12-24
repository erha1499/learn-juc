import java.util.concurrent.Semaphore;

// 3 个许可证，6 个线程：同一时刻最多只有 3 个线程在“访问资源”
public class SemaphoreDemo {
    static final Semaphore sem = new Semaphore(3);
    static final long start = System.currentTimeMillis();

    public static void main(String[] args) throws Exception {
        Thread[] ts = new Thread[6];
        for (int i = 0; i < 6; i++) {
            ts[i] = new Thread(SemaphoreDemo::access, "t" + (i + 1));
            ts[i].start();
            Thread.sleep(10);                          // 错开启动时间方便观察，不保证到达顺序
        }
        for (Thread t : ts) t.join();
    }

    static void access() {
        try {
            sem.acquire();                             // 拿一个许可证，拿不到就排队
        } catch (InterruptedException e) {
            return;
        }
        try {
            log("进入，剩余许可 " + sem.availablePermits());
            Thread.sleep(1000);                        // 模拟访问资源 1 秒
        } catch (InterruptedException ignored) {
        } finally {
            log("离开");
            sem.release();                             // 还回许可证
        }
    }

    static void log(String msg) {
        long s = (System.currentTimeMillis() - start) / 100 * 100;   // 取整到 100 毫秒，方便看
        System.out.printf("%5d ms  %s %s%n", s, Thread.currentThread().getName(), msg);
    }
}
