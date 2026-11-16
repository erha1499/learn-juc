import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;
import java.util.concurrent.locks.ReentrantReadWriteLock;

// 5 个线程同时读，每次读要 500 毫秒：用互斥锁要排队读，用读写锁可以一起读
public class ReadWriteDemo {
    public static void main(String[] args) throws Exception {
        System.out.println("ReentrantLock：      5 个读线程共耗时 " + readAll(new ReentrantLock()) + " ms");
        ReentrantReadWriteLock rw = new ReentrantReadWriteLock();
        System.out.println("读写锁的 readLock： 5 个读线程共耗时 " + readAll(rw.readLock()) + " ms");
    }

    static long readAll(Lock lock) throws InterruptedException {
        Thread[] ts = new Thread[5];
        long start = System.currentTimeMillis();
        for (int i = 0; i < 5; i++) {
            ts[i] = new Thread(() -> {
                lock.lock();
                try {
                    Thread.sleep(500);                 // 模拟一次耗时的读
                } catch (InterruptedException ignored) {
                } finally {
                    lock.unlock();
                }
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        return System.currentTimeMillis() - start;
    }
}
