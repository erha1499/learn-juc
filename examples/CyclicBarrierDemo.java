import java.util.concurrent.CyclicBarrier;

// 3 个线程分两轮干活：每一轮都要等 3 个人都到齐，才一起进入下一轮
public class CyclicBarrierDemo {
    public static void main(String[] args) {
        CyclicBarrier barrier = new CyclicBarrier(3,
                () -> System.out.println("—— 3 个都到了，最后到的 " + Thread.currentThread().getName() + " 执行汇总 ——"));

        for (int i = 1; i <= 3; i++) {
            final int id = i;
            new Thread(() -> {
                try {
                    for (int round = 1; round <= 2; round++) {
                        Thread.sleep(id * 300L);       // 每个线程干活快慢不同
                        System.out.println("t" + id + " 完成第 " + round + " 轮，等其他人");
                        barrier.await();               // 没到齐就等；到齐后屏障自动重置，下一轮接着用
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }, "t" + id).start();
        }
    }
}
