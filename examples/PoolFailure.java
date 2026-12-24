import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** 7.7 每轮只用一个工作线程，让同一个任务失败，再看下一次由谁执行。 */
public class PoolFailure {
    public static void main(String[] args) throws Exception {
        observe("execute");
        observe("submit");
        observe("execute + FutureTask");
    }

    static void observe(String mode) throws Exception {
        AtomicInteger sequence = new AtomicInteger();
        CountDownLatch uncaught = new CountDownLatch(1);
        ThreadFactory factory = job -> {
            Thread t = new Thread(job, "W" + sequence.incrementAndGet());
            t.setUncaughtExceptionHandler((thread, error) -> {
                System.out.println("未捕获异常处理器收到 " + error);
                uncaught.countDown();
            });
            return t;
        };
        ExecutorService pool = Executors.newFixedThreadPool(1, factory);
        Runnable fail = () -> {
            System.out.println(mode + " 失败任务由 " + Thread.currentThread().getName() + " 执行");
            throw new IllegalStateException("导入失败");
        };
        try {
            if (mode.equals("execute")) {
                pool.execute(fail);
                if (!uncaught.await(5, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("未收到预期的未捕获异常");
                }
            } else {
                Future<?> result;
                if (mode.equals("submit")) {
                    result = pool.submit(fail);
                } else {
                    FutureTask<Void> wrapped = new FutureTask<>(fail, null);
                    pool.execute(wrapped);
                    result = wrapped;
                }
                try {
                    result.get(5, TimeUnit.SECONDS);
                    throw new AssertionError("预期任务失败");
                } catch (ExecutionException e) {
                    System.out.println("get 取得失败原因 " + e.getCause());
                }
            }
            Future<String> next = pool.submit(() -> Thread.currentThread().getName());
            System.out.println("下一项任务由 " + next.get(5, TimeUnit.SECONDS) + " 执行");
        } finally {
            pool.shutdown();
        }
    }
}
