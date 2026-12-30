<div align="center">
  <img src="public/orange.svg" width="72" alt="大橘的IDE 标志">
  <h1>大橘的IDE</h1>
  <p><strong>打开浏览器，写下第一行代码，在交互式终端里看到结果。</strong></p>
  <p><img src="docs/images/stack.svg" width="670" alt="Python、Java、C++、C、Vue 3 和 Vuetify"></p>
  <p>CodeMirror 6 · WebAssembly · Vite 7 · Nginx</p>
  <p>
    <a href="#preview">界面预览</a> ·
    <a href="#build">打包 dist</a> ·
    <a href="#bt">宝塔部署</a> ·
    <a href="#nginx">Nginx 配置</a> ·
    <a href="#check">上线检查</a> ·
    <a href="#license">开源协议</a>
  </p>
</div>

<a id="preview"></a>
## 🍊 从选择语言到运行程序

痛点：服务器开ssh remote vscode online写代码，占用服务器资源，用户一多，就吃不消，尤其是对于个人开发者而言。

现状：在gh搜索online ide，想要寻找类似菜鸟编程中那种开箱即用的online编辑器，能轻松找到的每个用户连接数都吃服务器资源，费力找到的却已早就不维护

亮点：面向第一次编程不想陷入环境安装噩耗的小白用户，达到开箱即用体验。以及面向不想提供高配置服务器的个人编程教程博客，而又想给用户提供编程教学服务的用户。本项目依靠webassembly技术，以及轻量化压缩打包，实现用户浏览器本地构建运行环境。

选择语言或打开本地文件，编辑器会加载对应的示例和语法提示。点击「运行」时，浏览器才会从本站下载所需的运行环境。程序在访客设备上执行，服务器只负责提供静态文件。

| 选择语言或打开本地文件 | 在编辑器里写代码，右侧终端实时交互 |
| :---: | :---: |
| [![语言选择首页](docs/images/home.png)](docs/images/home.png) | [![Python 终端依次输入 22 和 23，输出 45](docs/images/editor.png)](docs/images/editor.png) |

| 语言 | 浏览器运行环境 | 直接访问 |
| --- | --- | --- |
| Python | Python 3.12 · Pyodide | `/#/ide/python` |
| Java | OpenJDK 8 · CheerpJ 3 | `/#/ide/java` |
| C++ / C | Clang 21 · WebAssembly | `/#/ide/c` |

- **编辑**　代码补全、字号调整、明暗主题、分语言保存草稿。
- **运行**　逐行输入、停止程序、复制或清空终端输出。
- **文件**　打开和下载源文件，支持 Java 多文件项目与 ZIP 导入导出。发布包面向控制台程序，未包含 CheerpJ 的图形字体目录。

<a id="build"></a>
## 📦 从源码打包 dist

手上已有完整部署包 `dist.zip`？可以直接跳到[宝塔部署](#bt)。

### 1. 准备构建环境

在本机安装 **Node.js 22.12+ 或 24 LTS**、npm 和带有 `javac`、`jar` 的完整 JDK（建议 JDK 21）。在项目根目录执行下面的命令检查环境。

```bash
node -v
npm -v
javac -version
jar --version
```

> [!IMPORTANT]
> **完整构建需要额外的 Java 文件。** 源码仓库不包含 CheerpJ 和精简版 `tools.jar`，npm 也不会下载它们。请向项目维护者获取配套运行包，或自行准备有权使用和部署的 CheerpJ 3 自托管发行版及匹配的 OpenJDK 8 编译器文件。只安装本机 JDK 仍会缺少这两项。

将文件按下列结构放好。保留 CheerpJ 的完整目录结构，尤其是 Java 8 运行库。

```text
public/
├── orange.svg
├── cheerpj/
│   ├── loader.js
│   ├── 8/jre/lib/rt.jar
│   └── … 其他配套文件
└── java/
    └── tools.jar
```

如果配套文件保存在项目同级的 `online-ide-local/`，可在 macOS 或 Linux 上执行以下命令。只复制这两项。

```bash
mkdir -p public/cheerpj public/java
cp -R ../online-ide-local/cheerpj/. public/cheerpj/
cp ../online-ide-local/java/tools.jar public/java/
```

### 2. 安装依赖并构建

```bash
npm ci
npm run build
npm run serve
```

安装时会复制 Pyodide 和 Clang。完整构建会编译 Java 桥接程序、打包前端，并按内容生成带版本号的运行环境目录。打开 [http://localhost:4173](http://localhost:4173) 预览，按 Ctrl+C 停止。直接双击 HTML 无法加载完整环境。

```text
dist/
├── index.html
├── orange.svg
├── assets/                  # 页面脚本与样式
└── runtimes/
    ├── versions.json        # 当前前端引用的版本
    ├── python-…/            # Brotli 预压缩
    ├── clang-…/             # Brotli 预压缩
    └── java-…/              # 原始文件，支持 Range
```

在 macOS 或 Linux 上可用以下命令生成部署包。Windows 用户可进入 `dist`，选中上图的四项并压缩为 ZIP。

```bash
(cd dist && zip -r -X ../dist.zip index.html orange.svg assets runtimes)
```

每次打包请使用新 ZIP 文件名或先移走旧包，以免保留过期文件。开发时首次执行 `npm run build:bridge`，再用 `npm run dev` 启动热更新。

<a id="bt"></a>
## 🚀 宝塔面板部署

> [!IMPORTANT]
> 完整部署包包含 CheerpJ。使用自己的服务器托管它之前，请确认你的授权涵盖自托管。详见 [CheerpJ 官方许可说明](https://cheerpj.com/licensing/)。

以下示例把 IDE 部署在独立域名 `ide.example.com` 的根路径。请替换成自己的域名。服务器只需要 Nginx，无需安装 Node.js、JDK、PHP 或数据库。

1. **准备域名**　将域名解析到服务器，在安全组和防火墙放行 TCP 80、443。
2. **创建站点**　在宝塔「软件商店」安装 Nginx，进入「网站 → 添加站点」，填写域名，选择纯静态，记下根目录，例如 `/www/wwwroot/ide.example.com/`。
3. **上传解压**　在「文件」进入站点根目录，备份原首页，上传并解压 `dist.zip`。确认 `index.html` 和 `runtimes/` 直接位于根目录。移走 ZIP，默认文档将 `index.html` 排在首位。
4. **启用 HTTPS**　在站点「SSL」申请或导入有效证书，确认 HTTPS 可访问后开启强制 HTTPS。公网访问需要安全上下文才能使用交互输入所依赖的共享内存。
5. **合并下面的 Nginx 配置**，保存、检查并重载。项目采用 Hash 路由，伪静态留空，无需给 `/ide/` 添加重写规则。

<a id="nginx"></a>
## ⚙️ 宝塔 Nginx 配置

进入「网站 → 对应站点 → 设置 → 配置文件」，将下方片段放入处理 **HTTPS 的 `server { ... }` 内部**，与其他 `location` 同级。保留宝塔生成的域名、根目录、证书、HSTS、验证和日志配置。已有同名响应头或相同路径规则时先合并，避免重复。

也可将 [nginx-ide.conf](deploy/nginx-ide.conf) 放在站点根目录之外，在同一位置写入 `include /www/server/nginx/conf/nginx-ide.conf;`，路径按实际存放位置修改。两种方式选一种。

```nginx
# 放在现有 HTTPS server 内，保留原 root、证书和 HSTS。
# 如果已有这两个响应头，请替换旧设置，确保各自只有一份。
add_header Cross-Origin-Opener-Policy same-origin always;
add_header Cross-Origin-Embedder-Policy require-corp always;

# 在 server 层设置，避免 location 的 add_header 覆盖上面的隔离头。
set $ide_encoding "";
if ($uri ~ ^/runtimes/(python|clang)-[0-9a-f]+/) { set $ide_encoding br; }
add_header Content-Encoding $ide_encoding;

location = /index.html {
    expires -1;
    try_files $uri =404;
}
location ^~ /assets/ {
    expires 1y;
    try_files $uri =404;
}
location = /runtimes/versions.json {
    expires -1;
    try_files $uri =404;
}
location ^~ /runtimes/ {
    expires 1y;
    gzip off;
    try_files $uri =404;

    # Java 保留未压缩文件和 Range。Python 与 Clang 只有 Brotli 版本。
    location ~ ^/runtimes/(python|clang)-[0-9a-f]+/ {
        max_ranges 0;
        types { }
        default_type application/octet-stream;
        try_files $uri.br =404;

        location ~ \.js$   { default_type application/javascript; try_files $uri.br =404; }
        location ~ \.wasm$ { default_type application/wasm;       try_files $uri.br =404; }
        location ~ \.json$ { default_type application/json;       try_files $uri.br =404; }
        location ~ \.zip$  { default_type application/zip;        try_files $uri.br =404; }
    }
}
```

**为什么需要这段配置？** Python 和 Clang 在磁盘上只有 `.br` 文件，浏览器请求的路径却没有 `.br`。上面的规则会找到压缩文件，并按原始扩展名返回 MIME 类型和 `Content-Encoding: br`，无需额外安装 Brotli 模块。Java 保持原样，以便浏览器分段读取 JAR。请保留 Nginx 全局的 `mime.types`，避免对整个网站统一添加 `br`。

在宝塔终端检查配置，只有检查通过才重载。若安装路径不同，请改为实际的 Nginx 可执行文件路径。

```bash
/www/server/nginx/sbin/nginx -t && /www/server/nginx/sbin/nginx -s reload
```

<a id="check"></a>
## ✅ 上线检查与排错

打开 HTTPS 首页，按 F12 查看控制台和网络请求。分别运行三种语言的示例，确认能够输入、输出和停止。

| 检查项 | 正常结果 | 异常时先检查 |
| --- | --- | --- |
| 首页与编辑器 | 刷新 `/#/ide/python` 后仍在编辑器 | 网站根目录是否多套了一层 `dist/` |
| 控制台执行 `window.crossOriginIsolated` | `true` | HTTPS 是否有效，首页和 Worker 的 COOP、COEP 响应头是否各有一份 |
| Python / Clang 的 WASM | 状态 200，类型 `application/wasm`，编码 `br` | `.br` 文件是否齐全，CDN 是否改写响应头 |
| Java 的 JAR | 带 `Range` 的有效分段请求返回 206 | 核对 Java 文件，确认代理允许分段请求且没有误加 `br` |
| 运行环境返回 404 | 前端引用的版本目录存在 | 对照 `runtimes/versions.json` 检查是否混用了新旧包 |

### 只更新页面

只改 Vue 页面、主题或样式时，保留上次完整构建的 `dist/runtimes/versions.json`。换电脑后，可将线上同版本清单下载到这个位置。安装依赖后执行以下命令。

```bash
npm run build:web
```

将 `dist-web/` 的内容覆盖到站点根目录，保留线上 `runtimes/`。修改 Worker、Java 桥接源码或运行库时需要重新完整构建。原地更新时先上传新版运行库和静态资源，最后替换 `index.html`，给仍在使用旧页面的访客留出切换时间。

<a id="license"></a>
## 📄 开源协议

本项目的原创代码采用 [MIT License](LICENSE)，允许个人和企业免费使用、修改、分发和商用。分发软件副本或其中的实质性部分时，必须保留原始版权声明和许可声明。

第三方依赖、图标及运行环境遵循各自的许可协议。本项目的 MIT 许可不授予 CheerpJ 的自托管或再分发权。

Copyright © 2026 大橘

---

<div align="center">
  <a href="#preview">回到界面预览</a> · <a href="deploy/nginx-ide.conf">查看 Nginx 原文件</a> · <a href="docs/images/MDI-LICENSE.txt">图标许可</a>
</div>
