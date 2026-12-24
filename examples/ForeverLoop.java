public class ForeverLoop {
    static volatile boolean stop = false;            // 写入 true 后，循环再次读取就能看到

    public static void main(String[] args) throws InterruptedException {
        new Thread(() -> {
            try { Thread.sleep(100); } catch (InterruptedException ignored) {}
            stop = true;
            System.out.println("已把 stop 改为 true");
        }).start();

        int i = 0;
        while (!stop) {                     // 去掉 volatile 后，循环可能重复使用旧值
            i++;
        }
        System.out.println("循环结束，i = " + i);
    }
}
