import java.util.concurrent.CountDownLatch;

public class OrderJoin {
    // 反例：让后继先跑完，保证它调用 join 时前驱仍未启动。
    static void beforeStart() throws InterruptedException {
        Thread t1 = new Thread(() -> System.out.println("t1"));
        Thread t2 = new Thread(() -> printAfterJoin(t1, "t2"));
        Thread t3 = new Thread(() -> printAfterJoin(t2, "t3"));
        t3.start();
        t3.join();
        t2.start();
        t2.join();
        t1.start();
        t1.join();
    }

    static void printAfterJoin(Thread previous, String name) {
        try {
            previous.join();
            System.out.println(name);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    // 门闩记住的是前一步已完成，即使后一步先启动也会等。
    static void ordered() throws InterruptedException {
        CountDownLatch first = new CountDownLatch(1);
        CountDownLatch second = new CountDownLatch(1);
        Thread t1 = new Thread(() -> {
            System.out.println("t1");
            first.countDown();
        });
        Thread t2 = new Thread(() -> {
            try {
                first.await();
                System.out.println("t2");
                second.countDown();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        Thread t3 = new Thread(() -> {
            try {
                second.await();
                System.out.println("t3");
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        t3.start();
        t2.start();
        t1.start();
        t1.join();
        t2.join();
        t3.join();
    }

    public static void main(String[] args) throws InterruptedException {
        System.out.println("先等未启动的线程");
        beforeStart();
        System.out.println("用两个门闩接力");
        ordered();
    }
}
