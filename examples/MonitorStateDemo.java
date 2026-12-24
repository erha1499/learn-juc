public class MonitorStateDemo {
    static final Object lock = new Object();
    static boolean ready = false;      // 只在同一把锁的保护下读写

    public static void main(String[] args) throws Exception {
        Thread waiter = new Thread(() -> {
            synchronized (lock) {
                while (!ready) {
                    try {
                        lock.wait();  // 释放锁，返回前重新拿锁
                    } catch (InterruptedException e) {
                        return;
                    }
                }
                System.out.println("waiter 被唤醒并重新拿到了锁");
            }
        }, "waiter");

        Thread owner = new Thread(() -> {
            synchronized (lock) {
                sleep(3000);        // 拿着锁睡觉：sleep 不释放锁
                ready = true;
                lock.notify();      // 此时只有 waiter 会等这个通知，owner 仍持锁
                sleep(3000);        // 仍然拿着锁
            }
        }, "owner");

        Thread blocked = new Thread(() -> {
            synchronized (lock) { }  // 抢不到锁，进 EntryList
        }, "blocked");

        // 错开启动和采样时间只是为了方便观察。线程调度不同，快照也可能不同。
        waiter.start();  Thread.sleep(100);
        owner.start();   Thread.sleep(100);
        blocked.start(); Thread.sleep(300);
        System.out.println("第一次采样  owner=" + owner.getState()
                + "  blocked=" + blocked.getState() + "  waiter=" + waiter.getState());

        Thread.sleep(3000);  // 通常 owner 已经 notify，但还没释放锁
        System.out.println("第二次采样  owner=" + owner.getState()
                + "  blocked=" + blocked.getState() + "  waiter=" + waiter.getState());

        owner.join(); blocked.join(); waiter.join();
    }

    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException ignored) { }
    }
}
