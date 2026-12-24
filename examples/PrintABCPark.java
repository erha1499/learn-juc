import java.util.concurrent.locks.LockSupport;

public class PrintABCPark {
    private static Thread tA, tB, tC;
    private static volatile int state = 0;
    private static final int TIMES = 10;

    public static void main(String[] args) {
        tA = new Thread(() -> print('A', 0, () -> tB));
        tB = new Thread(() -> print('B', 1, () -> tC));
        tC = new Thread(() -> print('C', 2, () -> tA));
        tA.start(); tB.start(); tC.start();
    }

    private static void print(char ch, int myTurn, java.util.function.Supplier<Thread> next) {
        for (int i = 0; i < TIMES; i++) {
            while (state != myTurn) {
                LockSupport.park();                // 返回后重新检查轮次，不能假定已经轮到自己
            }
            System.out.print(ch);
            state = (myTurn + 1) % 3;              // 用 volatile 写入下一轮的编号
            LockSupport.unpark(next.get());        // 若后继尚未启动，它启动后会先检查 state
        }
    }
}
