import { mdiLanguageCpp, mdiLanguageJava, mdiLanguagePython } from '@mdi/js'
// 支持的语言元数据。新增语言时在此登记即可。

export const LANGUAGES = [
  {
    id: 'python',
    name: 'Python',
    color: '#3983bb',
    icon: mdiLanguagePython,
    summary: 'Python 3.12 · Pyodide',
    fileName: 'main.py',
  },
  {
    id: 'java',
    name: 'Java',
    color: '#eb6b15',
    icon: mdiLanguageJava,
    summary: 'OpenJDK 8 · CheerpJ',
    fileName: 'Main.java',
  },
  {
    // 保留原路由和草稿键，C 与 C++ 共用 Clang。
    id: 'c',
    name: 'C++',
    color: '#6775cb',
    icon: mdiLanguageCpp,
    summary: 'Clang 21 · 兼容 C 语言',
    fileName: 'main.cpp',
    extensions: ['.cpp', '.cc', '.cxx', '.c'],
  },
]

export const DEFAULT_CODE = {
  python: `# 在终端查看输出；程序执行到 input() 时会等待你输入
print("Hello, World!")
print("Python 运行于 WebAssembly（Pyodide）")

name = input("请输入你的名字: ")
print("你好,", name)
`,
  java: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
        System.out.println("Java 运行于 WebAssembly（CheerpJ + OpenJDK 8）");
    }
}
`,
  c: `#include <iostream>
#include <string>

int main() {
    std::cout << "Hello, World!\\n";
    std::cout << "请输入你的名字: ";
    std::string name;
    std::getline(std::cin, name);
    std::cout << "你好, " << name << '\\n';
    return 0;
}
`,
}

export function getLanguage(id) {
  return LANGUAGES.find((language) => language.id === id) || null
}
