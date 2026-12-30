package ide;

import com.sun.source.util.JavacTask;

import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.PrintStream;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.security.Permission;
import java.util.Arrays;
import java.util.Base64;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 常驻桥接进程：页面加载 Java 语言时由 JS 通过 cheerpjRunMain 启动一次，
 * 通过 CheerpJ 的 JS natives（见 src/runtimes/java.js）接收命令并回传事件。
 *
 * 命令协议（以控制字符 0x01 分隔）：
 *   compile|buildDir|fileName|base64(source)|...  ->  事件 compiled
 *   run|classDir|mainClass                    ->  事件 exited
 */
public final class Bridge {

    /** 命令分隔符（控制字符，正常源码与输入中不会出现）。 */
    static final String SEPARATOR = "\u0001";

    /** 标准输入结束标记（JS 端发送）。 */
    static final String EOF_TOKEN = "\u0000__EOF__";

    /** 停止标记（JS 端发送）。 */
    static final String STOP_TOKEN = "\u0000__STOP__";

    // 以下四个方法由 JS 通过 cheerpjInit({ natives: {...} }) 实现。
    static native String nextCommand();

    static native int write(String stream, String text);

    static native void emit(String type, String json);

    static native String readLine();

    private static JavaCompiler javac;
    private static volatile boolean trapExit;

    private Bridge() {
    }

    public static void main(String[] args) {
        installExitTrap();
        emit("ready", Json.object("javaVersion", Json.quote(System.getProperty("java.version"))));
        while (true) {
            String command = nextCommand();
            if (command == null || command.isEmpty()) {
                continue;
            }
            String[] parts = command.split(SEPARATOR, -1);
            try {
                if (parts.length >= 4 && parts.length % 2 == 0 && "compile".equals(parts[0])) {
                    compile(parts);
                } else if (parts.length == 3 && "run".equals(parts[0])) {
                    run(parts[1], parts[2]);
                } else {
                    emit("failed", Json.object("message", Json.quote("Invalid bridge command")));
                }
            } catch (Throwable t) {
                emit("failed", Json.object("message", Json.quote("Internal bridge error: " + describeShort(t))));
            }
        }
    }

    // --------------------------------------------------------------- compile

    static void compile(String[] parts) throws Exception {
        long start = System.currentTimeMillis();
        File build = new File(parts[1]);
        deleteSiblings(build);
        File src = new File(build, "src");
        File out = new File(build, "classes");
        src.mkdirs();
        out.mkdirs();
        List<File> sources = new ArrayList<File>();
        for (int i = 2; i < parts.length; i += 2) {
            String name = parts[i];
            if (!name.endsWith(".java") || name.contains("/") || name.contains("\\") || name.indexOf(0) >= 0) {
                throw new IllegalArgumentException("Invalid Java filename");
            }
            File source = new File(src, name);
            try (FileOutputStream stream = new FileOutputStream(source)) {
                stream.write(Base64.getDecoder().decode(parts[i + 1]));
            }
            sources.add(source);
        }

        if (javac == null) {
            // javac 来自 tools.jar，反射加载以避免桥接源码的编译期依赖
            javac = (JavaCompiler) Class.forName("com.sun.tools.javac.api.JavacTool").getMethod("create").invoke(null);
        }
        DiagnosticCollector<JavaFileObject> collector = new DiagnosticCollector<JavaFileObject>();
        StandardJavaFileManager fileManager =
                javac.getStandardFileManager(collector, Locale.ENGLISH, StandardCharsets.UTF_8);
        List<String> options = Arrays.asList(
                "-d", out.getPath(), "-g", "-encoding", "UTF-8", "-proc:none",
                // CheerpJ 运行时只有 JRE 没有 JDK 的 ct.sym 符号文件，
                // 让 javac 直接使用运行时的 rt.jar 作为平台类
                "-XDignore.symbol.file");

        boolean success;
        try {
            JavacTask task = (JavacTask) javac.getTask(null, fileManager, collector, options, null,
                    fileManager.getJavaFileObjectsFromFiles(sources));
            try {
                LoopGuard.install(task);
            } catch (Throwable ignored) {
                // 循环守护不可用时退化为普通编译
            }
            success = task.call();
        } finally {
            fileManager.close();
        }

        StringBuilder diagnostics = new StringBuilder("[");
        for (Diagnostic<? extends JavaFileObject> d : collector.getDiagnostics()) {
            if (diagnostics.length() > 1) {
                diagnostics.append(',');
            }
            long column = Math.max(1, d.getColumnNumber());
            long length = 1;
            if (d.getStartPosition() != Diagnostic.NOPOS && d.getEndPosition() != Diagnostic.NOPOS) {
                length = Math.max(1, d.getEndPosition() - d.getStartPosition());
            }
            String file = d.getSource() == null ? "" : new File(d.getSource().getName()).getName();
            diagnostics.append(Json.object(
                    "severity", Json.quote(d.getKind().name()),
                    "file", Json.quote(file),
                    "line", String.valueOf(Math.max(1, d.getLineNumber())),
                    "column", String.valueOf(column),
                    "endColumn", String.valueOf(column + length),
                    "message", Json.quote(d.getMessage(Locale.ENGLISH))));
        }
        diagnostics.append(']');

        emit("compiled", Json.object(
                "success", String.valueOf(success),
                "classDir", Json.quote(out.getPath()),
                "millis", String.valueOf(System.currentTimeMillis() - start),
                "diagnostics", diagnostics.toString()));
    }

    /** 删除同目录下上一次构建的产物，避免旧类泄漏到新一轮运行。 */
    private static void deleteSiblings(File dir) {
        File parent = dir.getParentFile();
        File[] children = parent == null ? null : parent.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            if (!child.getName().equals(dir.getName())) {
                deleteRecursively(child);
            }
        }
    }

    private static void deleteRecursively(File file) {
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                deleteRecursively(child);
            }
        }
        file.delete();
    }

    // ------------------------------------------------------------------ run

    static void run(String classDir, String mainClass) throws Exception {
        PrintStream originalOut = System.out;
        PrintStream originalErr = System.err;
        InputStream originalIn = System.in;

        PrintStream out = new PrintStream(new ConsoleOutputStream("stdout"), true, "UTF-8");
        PrintStream err = new PrintStream(new ConsoleOutputStream("stderr"), true, "UTF-8");
        System.setOut(out);
        System.setErr(err);
        System.setIn(new ConsoleInputStream());

        String status = "completed";
        int exitCode = 0;
        String exceptionJson = "null";
        long start = System.currentTimeMillis();
        try {
            // 每次运行使用全新类加载器，编辑过的类不会命中旧缓存
            URL classes = new URL("file:" + classDir + "/");
            URLClassLoader loader = new URLClassLoader(new URL[] { classes }, Bridge.class.getClassLoader());
            Method main = findMain(loader, mainClass);
            if (main != null) {
                trapExit = true;
                main.invoke(null, (Object) new String[0]);
            } else {
                status = "error";
                exitCode = 1;
            }
        } catch (InvocationTargetException e) {
            Throwable cause = e.getCause();
            if (cause instanceof ExceptionInInitializerError && cause.getCause() != null) {
                cause = cause.getCause();
            }
            if (cause instanceof StopSignal) {
                status = "stopped";
                exitCode = 130;
            } else if (cause instanceof ExitSignal) {
                status = "exit";
                exitCode = ((ExitSignal) cause).status;
            } else {
                status = "exception";
                exitCode = 1;
                exceptionJson = describe(cause);
            }
        } catch (StopSignal e) {
            status = "stopped";
            exitCode = 130;
        } catch (ExitSignal e) {
            status = "exit";
            exitCode = e.status;
        } catch (Throwable t) {
            status = "exception";
            exitCode = 1;
            exceptionJson = describe(t);
        } finally {
            trapExit = false;
            try {
                out.flush();
                err.flush();
            } catch (StopSignal ignored) {
                // 停止后丢弃剩余输出
            }
            System.setOut(originalOut);
            System.setErr(originalErr);
            System.setIn(originalIn);
        }
        emit("exited", Json.object(
                "status", Json.quote(status),
                "code", String.valueOf(exitCode),
                "millis", String.valueOf(System.currentTimeMillis() - start),
                "exception", exceptionJson));
    }

    private static Method findMain(ClassLoader loader, String mainClass) {
        Class<?> type;
        try {
            type = Class.forName(mainClass, false, loader);
        } catch (ClassNotFoundException e) {
            emit("error", Json.object("message", Json.quote("Could not find class '" + mainClass + "'")));
            return null;
        } catch (LinkageError e) {
            emit("error", Json.object("message", Json.quote("Failed to load class '" + mainClass + "': " + describeShort(e))));
            return null;
        }
        try {
            Method main = type.getMethod("main", String[].class);
            if (Modifier.isStatic(main.getModifiers())) {
                main.setAccessible(true);
                return main;
            }
        } catch (NoSuchMethodException ignored) {
            // 统一在下方报错
        }
        emit("error", Json.object("message",
                Json.quote("Class '" + mainClass + "' has no method: public static void main(String[] args)")));
        return null;
    }

    /** 程序运行期间，System.exit(n) 抛 ExitSignal 而不是终止整个 JVM。 */
    private static void installExitTrap() {
        try {
            System.setSecurityManager(new SecurityManager() {
                @Override
                public void checkExit(int status) {
                    if (trapExit) {
                        throw new ExitSignal(status);
                    }
                }

                @Override
                public void checkPermission(Permission perm) {
                    // 放行其余权限检查
                }

                @Override
                public void checkPermission(Permission perm, Object context) {
                    // 放行其余权限检查
                }
            });
        } catch (Throwable ignored) {
            // 无法安装时，System.exit 会终止运行时，由 JS 端提示刷新页面
        }
    }

    // ------------------------------------------------------------ exceptions

    static String describe(Throwable t) {
        StringBuilder frames = new StringBuilder("[");
        for (StackTraceElement frame : t.getStackTrace()) {
            String cls = frame.getClassName();
            // 用户 main 以下的反射与桥接框架栈帧不再展示
            if (cls.startsWith("sun.reflect.") || cls.startsWith("java.lang.reflect.") || cls.startsWith("ide.")) {
                break;
            }
            if (frames.length() > 1) {
                frames.append(',');
            }
            frames.append(Json.object(
                    "className", Json.quote(cls),
                    "method", Json.quote(frame.getMethodName()),
                    "file", Json.quote(frame.getFileName() == null ? "" : frame.getFileName()),
                    "line", String.valueOf(frame.getLineNumber())));
        }
        frames.append(']');

        Throwable cause = t.getCause();
        return Json.object(
                "type", Json.quote(t.getClass().getName()),
                "message", Json.quote(t.getMessage() == null ? "" : t.getMessage()),
                "frames", frames.toString(),
                "cause", cause == null || cause == t ? "null" : describe(cause));
    }

    private static String describeShort(Throwable t) {
        String message = t.getMessage();
        return t.getClass().getName() + (message == null ? "" : ": " + message);
    }

    /** 用户点击“停止”时抛入用户代码。 */
    public static final class StopSignal extends Error {
        public StopSignal() {
            super("Program stopped by user", null, false, false);
        }
    }

    /** 用户代码调用 System.exit 时抛出。 */
    public static final class ExitSignal extends SecurityException {
        final int status;

        ExitSignal(int status) {
            super("System.exit(" + status + ")");
            this.status = status;
        }
    }
}
