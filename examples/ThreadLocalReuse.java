import java.util.concurrent.*;

/** 9.3 两个请求依次交给同一个工作线程，只改变清理 User 的位置。 */
public class ThreadLocalReuse {
    static final ThreadLocal<String> HOLDER = new ThreadLocal<>();

    public static void main(String[] args) throws Exception {
        observe("不清理");
        observe("主线程清理");
        observe("工作线程清理");
    }

    static void observe(String mode) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor(job -> new Thread(job, "W"));
        try {
            // 第一次请求在 W 上设置用户。
            pool.submit(() -> {
                try {
                    HOLDER.set("小王");
                } finally {
                    if (mode.equals("工作线程清理")) HOLDER.remove();
                }
            }).get(5, TimeUnit.SECONDS);
            if (mode.equals("主线程清理")) HOLDER.remove();

            // 第二次请求还没设置小李的身份，先读取日志所用的上下文。
            Future<String> log = pool.submit(() -> {
                try {
                    return HOLDER.get();
                } finally {
                    HOLDER.remove();
                }
            });
            System.out.println(mode + "，第二次请求先读到 " + log.get(5, TimeUnit.SECONDS));
        } finally {
            pool.shutdown();
        }
    }
}
