package ide;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 把程序输出转发给 JS natives 的输出流。JS 端返回 1 表示用户已请求停止。
 */
public final class ConsoleOutputStream extends OutputStream {

    private final String stream;

    public ConsoleOutputStream(String stream) {
        this.stream = stream;
    }

    @Override
    public void write(int b) {
        write(new byte[] { (byte) b }, 0, 1);
    }

    @Override
    public void write(byte[] buf, int off, int len) {
        if (len == 0) {
            return;
        }
        String text = new String(buf, off, len, StandardCharsets.UTF_8);
        if (Bridge.write(stream, text) == 1) {
            throw new Bridge.StopSignal();
        }
    }
}
