import java.util.concurrent.locks.AbstractQueuedSynchronizer;

// 借 AQS 写一把最简单的锁：只回答“state 怎么改算抢到、怎么改算释放”，排队和唤醒全交给 AQS
public class MiniLock {
    private final Sync sync = new Sync();

    private static class Sync extends AbstractQueuedSynchronizer {
        @Override
        protected boolean tryAcquire(int arg) {
            if (compareAndSetState(0, 1)) {               // 灯从“空闲”拨到“有人”，只有一个线程能成功
                setExclusiveOwnerThread(Thread.currentThread());
                return true;
            }
            return false;                                 // 失败就返回 false，排队的事 AQS 来做
        }

        @Override
        protected boolean tryRelease(int arg) {
            if (getExclusiveOwnerThread() != Thread.currentThread()) {
                throw new IllegalMonitorStateException();
            }
            setExclusiveOwnerThread(null);
            setState(0);                                  // volatile 写：临界区里的修改对下一个线程可见
            return true;                                  // 返回 true，AQS 就去叫醒排在最前面的线程
        }
    }

    public void lock()   { sync.acquire(1); }
    public void unlock() { sync.release(1); }

    // ---------------- 下面是测试 ----------------

    // 和单元二的 TicketDemo 一样：4 个线程各卖 5000 次，共 10000 张票
    static class Ticket {
        final MiniLock lock = new MiniLock();
        int tickets = 10000;

        void sellUnsafe() {
            if (tickets > 0) tickets--;
        }

        void sell() {
            lock.lock();
            try {
                if (tickets > 0) tickets--;
            } finally {
                lock.unlock();
            }
        }
    }

    public static void main(String[] args) throws Exception {
        Ticket a = new Ticket();
        run(a::sellUnsafe);
        System.out.println("不加锁：剩余票数 " + a.tickets);

        Ticket b = new Ticket();
        run(b::sell);
        System.out.println("加 MiniLock：剩余票数 " + b.tickets);

        MiniLock lock = new MiniLock();
        Thread t = new Thread(() -> {
            lock.lock();
            lock.lock();                                  // 同一个线程第二次加锁
            System.out.println("第二次 lock 成功");          // 永远走不到这里
        });
        t.setDaemon(true);
        t.start();
        Thread.sleep(500);
        System.out.println("同一线程第二次 lock 后的状态：" + t.getState());
    }

    static void run(Runnable sellOnce) throws InterruptedException {
        Thread[] ts = new Thread[4];
        for (int i = 0; i < 4; i++) {
            ts[i] = new Thread(() -> { for (int j = 0; j < 5000; j++) sellOnce.run(); });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
    }
}
