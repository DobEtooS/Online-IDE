package ide;

/**
 * 极简 JSON 构造工具：桥接与 JS 之间的协议负载全部手工拼接，避免额外依赖。
 * object() 的 key 自动加引号，value 由调用方决定是否用 quote() 包裹。
 */
public final class Json {

    private Json() {
    }

    /** 构造对象：参数为 key1, value1, key2, value2 ...（value 为原始 JSON 片段）。 */
    public static String object(String... pairs) {
        StringBuilder sb = new StringBuilder("{");
        for (int i = 0; i < pairs.length; i += 2) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append(quote(pairs[i])).append(':').append(pairs[i + 1]);
        }
        return sb.append('}').toString();
    }

    /** 转义并包裹 JSON 字符串。 */
    public static String quote(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 16).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':
                    sb.append("\\\"");
                    break;
                case '\\':
                    sb.append("\\\\");
                    break;
                case '\b':
                    sb.append("\\b");
                    break;
                case '\f':
                    sb.append("\\f");
                    break;
                case '\n':
                    sb.append("\\n");
                    break;
                case '\r':
                    sb.append("\\r");
                    break;
                case '\t':
                    sb.append("\\t");
                    break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.append('"').toString();
    }
}
