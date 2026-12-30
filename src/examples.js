// 各语言内置示例。所有语言均支持交互式输入：
// 程序执行到读取输入的位置时，直接在终端输入。
export const EXAMPLES = {
  python: [
    {
      title: 'Hello World',
      code: `print("Hello, World!")
print("Python 运行于 WebAssembly（Pyodide）")
`,
    },
    {
      title: '交互式输入',
      code: `# 程序运行到 input() 时会等待你在控制台输入，输入后继续执行
a = input("请输入第一个数: ")
b = input("请输入第二个数: ")
print("两数之和:", int(a) + int(b))
`,
    },
    {
      title: '斐波那契数列',
      code: `def fib(n):
    a, b = 0, 1
    for _ in range(n):
        a, b = b, a + b
    return a

for i in range(1, 21):
    print(i, fib(i))
`,
    },
  ],
  java: [
    {
      title: '继承与多态（多文件）',
      code: `public class Main {
    public static void main(String[] args) {
        Animal[] animals = { new Dog(), new Cat() };
        for (Animal animal : animals) {
            System.out.println(animal.speak());
        }
    }
}
`,
      files: [
        { name: 'Animal.java', text: `public abstract class Animal {
    public abstract String speak();
}
` },
        { name: 'Dog.java', text: `public class Dog extends Animal {
    @Override
    public String speak() {
        return "汪汪！";
    }
}
` },
        { name: 'Cat.java', text: `public class Cat extends Animal {
    @Override
    public String speak() {
        return "喵喵！";
    }
}
` },
      ],
    },
    {
      title: 'Hello World',
      code: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
        System.out.println("Java 运行于 WebAssembly（CheerpJ + OpenJDK 8）");
    }
}
`,
    },
    {
      title: '交互式输入',
      code: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);
        System.out.print("请输入姓名: ");
        String name = scanner.nextLine();
        System.out.print("请输入年龄: ");
        int age = scanner.nextInt();
        System.out.println(name + "，" + age + " 岁，你好！");
    }
}
`,
    },
    {
      title: '斐波那契数列',
      code: `public class Main {
    public static void main(String[] args) {
        for (int i = 1; i <= 20; i++) {
            System.out.println(i + ": " + fib(i));
        }
    }

    static long fib(int n) {
        long a = 0, b = 1;
        for (int i = 0; i < n; i++) {
            long next = a + b;
            a = b;
            b = next;
        }
        return a;
    }
}
`,
    },
  ],
  c: [
    {
      title: 'Hello World',
      code: `#include <iostream>

int main() {
    std::cout << "Hello, World!" << std::endl;
    return 0;
}
`,
    },
    {
      title: 'cin / cout 交互式输入',
      code: `#include <iostream>
using namespace std;

int main() {
    int a, b;
    cout << "请输入两个整数: ";
    cin >> a >> b;
    cout << "两数之和: " << a + b << endl;
    return 0;
}
`,
    },
    {
      title: 'C · Hello World',
      standard: 'c17',
      code: `#include <stdio.h>

int main(void) {
    printf("Hello, World!\\n");
    printf("C 由 Clang 编译为 wasm32-wasi 后在浏览器内运行\\n");
    return 0;
}
`,
    },
    {
      title: 'C · scanf 交互式输入',
      standard: 'c17',
      code: `#include <stdio.h>

int main(void) {
    char name[64];
    int a, b;
    printf("请输入姓名: ");
    scanf("%63s", name);
    printf("请输入两个整数: ");
    scanf("%d %d", &a, &b);
    printf("%s, %d + %d = %d\\n", name, a, b, a + b);
    return 0;
}
`,
    },
    {
      title: '斐波那契数列',
      code: `#include <stdio.h>

long fib(int n) {
    long a = 0, b = 1;
    for (int i = 0; i < n; i++) {
        long next = a + b;
        a = b;
        b = next;
    }
    return a;
}

int main(void) {
    for (int i = 1; i <= 20; i++) {
        printf("%d: %ld\\n", i, fib(i));
    }
    return 0;
}
`,
    },
  ],
}
