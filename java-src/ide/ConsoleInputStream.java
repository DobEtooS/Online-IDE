package ide;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/**
 * 由 JS natives 提供数据的标准输入流：逐行向页面索取输入，
 * 支持交互式输入（如 Scanner 逐行读取）。
 */
public final class ConsoleInputStream extends InputStream {

    private byte[] buffer = new byte[0];
    private boolean eof;
    private int pos = 0;

    @Override
    public int read() {
        if (eof) return -1;
        if (pos >= buffer.length) {
            String line = Bridge.readLine();
            if (Bridge.EOF_TOKEN.equals(line)) {
                eof = true;
                return -1;
            }
            if (Bridge.STOP_TOKEN.equals(line)) {
                throw new Bridge.StopSignal();
            }
            buffer = (line + "\n").getBytes(StandardCharsets.UTF_8);
            pos = 0;
        }
        return buffer[pos++] & 0xff;
    }

    @Override
    public int read(byte[] buf, int off, int len) {
        if (len == 0) {
            return 0;
        }
        int c = read();
        if (c < 0) {
            return -1;
        }
        buf[off] = (byte) c;
        int extra = Math.min(len - 1, buffer.length - pos);
        System.arraycopy(buffer, pos, buf, off + 1, extra);
        pos += extra;
        return 1 + extra;
    }
}
