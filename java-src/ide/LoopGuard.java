package ide;

import com.sun.source.util.JavacTask;
import com.sun.source.util.TaskEvent;
import com.sun.source.util.TaskListener;
import com.sun.tools.javac.api.BasicJavacTask;
import com.sun.tools.javac.tree.JCTree;
import com.sun.tools.javac.tree.TreeMaker;
import com.sun.tools.javac.tree.TreeTranslator;
import com.sun.tools.javac.util.Context;
import com.sun.tools.javac.util.List;
import com.sun.tools.javac.util.Names;

/**
 * javac TaskListener：在解析完成后（PARSE finished、属性分析之前），
 * 把每个 while / for / do-while / 增强 for 循环体就地改写为
 * { ide.Guard.tick(); 原循环体 }，使忙循环不会冻结浏览器页面，
 * 并让“停止”按钮有机会介入。
 *
 * 注意：本类面向精简 tools.jar（JDK 8 javac）的内部 API 编译，
 * 运行时由 CheerpJ 内同一份 tools.jar 提供。
 */
public final class LoopGuard implements TaskListener {

    private final TreeMaker make;
    private final Names names;
    private final Rewriter rewriter = new Rewriter();

    private LoopGuard(JavacTask task) {
        Context context = ((BasicJavacTask) task).getContext();
        make = TreeMaker.instance(context);
        names = Names.instance(context);
    }

    /** 向编译任务注册本监听器。 */
    public static void install(JavacTask task) {
        task.addTaskListener(new LoopGuard(task));
    }

    @Override
    public void started(TaskEvent event) {
        // 解析开始时尚无语法树，改写放在 finished(PARSE)
    }

    @Override
    public void finished(TaskEvent event) {
        if (event.getKind() != TaskEvent.Kind.PARSE) {
            return;
        }
        JCTree.JCCompilationUnit unit = (JCTree.JCCompilationUnit) event.getCompilationUnit();
        if (unit != null) {
            rewriter.translate(unit);
        }
    }

    private JCTree.JCStatement tickStatement() {
        JCTree.JCExpression method = make.Select(
                make.Select(make.Ident(names.fromString("ide")), names.fromString("Guard")),
                names.fromString("tick"));
        return make.Exec(make.Apply(List.<JCTree.JCExpression>nil(), method, List.<JCTree.JCExpression>nil()));
    }

    private JCTree.JCStatement tickBlock(JCTree.JCStatement body) {
        if (body == null) {
            body = make.Block(0L, List.<JCTree.JCStatement>nil());
        }
        return make.Block(0L, List.of(tickStatement(), body));
    }

    /** 就地改写循环体。 */
    private final class Rewriter extends TreeTranslator {

        @Override
        public void visitWhileLoop(JCTree.JCWhileLoop tree) {
            tree.cond = translate(tree.cond);
            tree.body = tickBlock(translate(tree.body));
            result = tree;
        }

        @Override
        public void visitForLoop(JCTree.JCForLoop tree) {
            tree.init = translate(tree.init);
            tree.cond = translate(tree.cond);
            tree.step = translate(tree.step);
            tree.body = tickBlock(translate(tree.body));
            result = tree;
        }

        @Override
        public void visitDoLoop(JCTree.JCDoWhileLoop tree) {
            tree.body = tickBlock(translate(tree.body));
            tree.cond = translate(tree.cond);
            result = tree;
        }

        @Override
        public void visitForeachLoop(JCTree.JCEnhancedForLoop tree) {
            tree.var = translate(tree.var);
            tree.expr = translate(tree.expr);
            tree.body = tickBlock(translate(tree.body));
            result = tree;
        }
    }
}
