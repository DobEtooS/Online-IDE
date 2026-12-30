package ide;

/**
 * 循环守护：LoopGuard 在编译期向用户程序的每个循环体开头注入 tick() 调用，
 * 使长时间运行的循环仍能周期性让出浏览器主线程，并支持“停止”按钮。
 */
public final class Guard {

    /** JS 实现：短暂让出浏览器主线程；用户点击“停止”时返回 1。 */
    static native int pause();

    private static int ticks;

    /** 由注入代码在每个循环迭代开始时调用。 */
    public static void tick() {
        if ((++ticks & 4095) == 0 && pause() == 1) {
            throw new Bridge.StopSignal();
        }
    }

    private Guard() {
    }
}
