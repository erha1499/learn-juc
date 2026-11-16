import java.util.concurrent.locks.ReentrantLock;

// 和 MonitorStateDemo 对照：同样是一个线程拿着锁，两个线程来抢，换成 ReentrantLock 后它们是什么状态
public class LockStateDemo {
    static final ReentrantLock lock = new ReentrantLock();

    public static void main(String[] args) throws Exception {
        Thread owner = new Thread(() -> {
            lock.lock();
            try {
                sleep(3000);                 // 拿着锁睡 3 秒
            } finally {
                lock.unlock();
            }
        }, "owner");
        Thread t2 = new Thread(LockStateDemo::grab, "t2");
        Thread t3 = new Thread(LockStateDemo::grab, "t3");

        owner.start(); Thread.sleep(100);
        t2.start();    Thread.sleep(100);
        t3.start();    Thread.sleep(300);

        System.out.println(lock);
        System.out.println("排队线程数=" + lock.getQueueLength());
        System.out.println("owner=" + owner.getState() + "  t2=" + t2.getState() + "  t3=" + t3.getState());

        owner.join(); t2.join(); t3.join();
    }

    static void grab() {
        lock.lock();                          // 抢不到就排队
        try {
            System.out.println(Thread.currentThread().getName() + " 拿到了锁");
        } finally {
            lock.unlock();
        }
    }

    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException ignored) { }
    }
}
