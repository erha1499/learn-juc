import java.util.concurrent.*;

public class MiniThreadPool {
    private final BlockingQueue<Runnable> queue;
    private volatile boolean running = true;

    public MiniThreadPool(int size, int capacity) {
        if (size < 1) throw new IllegalArgumentException();
        queue = new ArrayBlockingQueue<>(capacity);
        for (int i = 0; i < size; i++) {
            new Thread(this::work, "mini-pool-" + i).start();
        }
    }

    public synchronized void execute(Runnable task) {
        if (!running || !queue.offer(task)) {
            throw new RejectedExecutionException();
        }
    }

    public synchronized void shutdown() {
        running = false;
    }

    private void work() {
        while (running || !queue.isEmpty()) {
            try {
                Runnable task = queue.poll(100, TimeUnit.MILLISECONDS);
                if (task != null) task.run();
            } catch (InterruptedException e) {
                // 重新检查关闭状态和队列
            } catch (RuntimeException e) {
                e.printStackTrace();  // 单个任务失败后继续取任务
            }
        }
    }

    public static void main(String[] args) {
        MiniThreadPool pool = new MiniThreadPool(2, 10);
        try {
            for (int i = 1; i <= 5; i++) {
                final int id = i;
                pool.execute(() -> System.out.println(Thread.currentThread().getName() + " run task " + id));
            }
        } finally {
            pool.shutdown();
        }
    }
}
