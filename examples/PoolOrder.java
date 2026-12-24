import java.util.concurrent.*;

/** 7.3 同时观察执行中、排队中和被拒绝的任务。只改变队列容量。 */
public class PoolOrder {
    public static void main(String[] args) throws InterruptedException {
        observe(3);
        observe(6);
    }

    static class Task implements Runnable {
        final CountDownLatch started = new CountDownLatch(1);
        final CountDownLatch release;

        Task(CountDownLatch release) {
            this.release = release;
        }

        public void run() {
            started.countDown();
            try {
                // 观察结束前不完成任务，工作线程就不会去取下一件。
                release.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    static void observe(int capacity) throws InterruptedException {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 4, 3, TimeUnit.SECONDS, new ArrayBlockingQueue<>(capacity));
        CountDownLatch release = new CountDownLatch(1);
        Task[] tasks = new Task[9]; // 直接按 1 到 8 的编号访问
        boolean[] rejected = new boolean[9];
        try {
            for (int i = 1; i <= 8; i++) {
                tasks[i] = new Task(release);
                try {
                    pool.execute(tasks[i]);
                } catch (RejectedExecutionException e) {
                    rejected[i] = true;
                }
            }
            System.out.println("队列容量 " + capacity + "，实际排队 " + pool.getQueue().size());
            for (int i = 1; i <= 8; i++) {
                String state;
                if (rejected[i]) state = "被拒绝";
                else if (pool.getQueue().contains(tasks[i])) state = "排队";
                else if (tasks[i].started.await(5, TimeUnit.SECONDS)) state = "已开始";
                else throw new IllegalStateException("未确认任务 " + i + " 的状态");
                System.out.println("任务 " + i + " " + state);
            }
        } finally {
            release.countDown();
            pool.shutdown();
        }
    }
}
