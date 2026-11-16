import java.util.concurrent.locks.AbstractQueuedSynchronizer;
import java.util.concurrent.locks.Condition;

// 单元五的练习答案：在 MiniLock 的基础上加上“可重入”和“公平”
public class MyFairLock {
    private final Sync sync = new Sync();

    private static class Sync extends AbstractQueuedSynchronizer {
        @Override
        protected boolean tryAcquire(int arg) {
            Thread current = Thread.currentThread();
            int c = getState();
            if (c == 0) {
                // 公平：队列里有人比我先来，我就不抢
                if (!hasQueuedPredecessors() && compareAndSetState(0, arg)) {
                    setExclusiveOwnerThread(current);
                    return true;
                }
            } else if (current == getExclusiveOwnerThread()) {
                setState(c + arg);   // 重入：只有持有者能走到这，不用 CAS
                return true;
            }
            return false;
        }

        @Override
        protected boolean tryRelease(int arg) {
            if (Thread.currentThread() != getExclusiveOwnerThread())
                throw new IllegalMonitorStateException();
            int c = getState() - arg;
            boolean free = (c == 0);
            if (free) setExclusiveOwnerThread(null);
            setState(c);             // volatile 写，保证临界区修改对下一个线程可见
            return free;             // 重入了几次就要释放几次，减到 0 才算真正释放
        }

        @Override
        protected boolean isHeldExclusively() {   // Condition 要用它判断“调用 await 的线程是否持有锁”
            return getExclusiveOwnerThread() == Thread.currentThread();
        }

        Condition newCondition() { return new ConditionObject(); }
    }

    public void lock()   { sync.acquire(1); }
    public void unlock() { sync.release(1); }
    public Condition newCondition() { return sync.newCondition(); }

    // ---------------- 下面是测试 ----------------

    static int tickets = 10000;

    public static void main(String[] args) throws Exception {
        MyFairLock lock = new MyFairLock();

        lock.lock();
        lock.lock();                                  // MiniLock 在这里会把自己锁死
        System.out.println("同一线程第二次 lock 成功");
        lock.unlock();
        lock.unlock();

        Thread[] ts = new Thread[4];
        for (int i = 0; i < 4; i++) {
            ts[i] = new Thread(() -> {
                for (int j = 0; j < 5000; j++) {
                    lock.lock();
                    try {
                        if (tickets > 0) tickets--;
                    } finally {
                        lock.unlock();
                    }
                }
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        System.out.println("剩余票数 " + tickets);
    }
}
