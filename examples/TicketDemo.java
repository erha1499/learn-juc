/** 2.0–2.1 四个窗口共用一份库存。既看还剩几张，也数有几次售票成功。 */
public class TicketDemo {
    private int tickets = 10000;

    public boolean sell() {
        if (tickets > 0) {
            tickets--;
            return true;
        }
        return false;
    }

    // 对照组调用这个入口。锁住同一个售票对象，检查和扣减都在锁内。
    public synchronized boolean sellWithLock() {
        return sell();
    }

    public static void main(String[] args) throws InterruptedException {
        observe(false);
        observe(true);
    }

    static void observe(boolean locked) throws InterruptedException {
        TicketDemo demo = new TicketDemo();
        Thread[] ts = new Thread[4];
        int[] sold = new int[ts.length];
        for (int i = 0; i < ts.length; i++) {
            int window = i;
            ts[i] = new Thread(() -> {
                int count = 0;
                for (int j = 0; j < 5000; j++) {
                    boolean success = locked ? demo.sellWithLock() : demo.sell();
                    if (success) count++;
                }
                // 每个窗口只写自己的格子，避免统计成功次数时又发生并发自增。
                sold[window] = count;
            });
            ts[i].start();
        }
        for (Thread t : ts) t.join();
        int total = 0;
        for (int count : sold) total += count;
        System.out.printf("%s，余票 %d，成功卖出 %d 张%n",
                locked ? "同一把锁" : "不加锁", demo.tickets, total);
    }
}
