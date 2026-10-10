# 微信公众号文章编辑器

用于富文本编辑、模板复用、文章本地读写和手机阅读预览。需求见 [REQUIREMENTS.md](./REQUIREMENTS.md)，技术方案见 [Wechat-article-frame 技术方案.md](<./Wechat-article-frame 技术方案.md>)，实施顺序见 [TODO.md](./TODO.md)。

## 当前阶段

C01～C09 已完成，并按验收反馈增加整卡快捷入口与即时手机预览。文章与模板编辑页支持日常排版、撤销重做、安全 HTML 粘贴、纯文本模式、可解释降级及带格式正文复制；编辑器和预览共用 v1 正文样式，复制时图片原位变成 `[图片]`。两类草稿分别在当前会话中保留，列表、正式保存与图片持久化仍待接入。下一项为 C10 的文章 JSON 新建、保存与重新打开。

2026-10-10 计划调整：M1 扩展为 C07～C13，加入每篇文章独立目录的 JSON 保存、读取、列表管理及保存保护；M2 的 C14～C17 接入独立图片文件与完整文档包交换。C09 已完成正文/选区复制的逐图占位；存储与交换文件仍待后续任务，详细契约见 [TODO.md 1.4](./TODO.md#14-个人文章的文件存储契约)。

## 环境安装

固定使用 Node **20.20.2**、npm **10.8.2**。在根目录执行；如果使用 nvm：

```sh
nvm install
nvm use
node --version
npm --version
```

若 npm 版本不是 `10.8.2`，在当前 Node 环境中安装指定版本：

```sh
npm install --global npm@10.8.2
```

首次安装或依照锁文件恢复干净环境：

```sh
npm ci
npm run check
```

日常添加依赖时，在根目录指定所属工作区，例如 `npm install <package> --workspace frontend`；公共开发工具安装在根目录。项目配置会保存精确版本，依赖变更后提交根目录的 `package-lock.json`。不要在子目录另建锁文件。

## 根目录命令

| 命令 | 作用 | 当前状态 |
| --- | --- | --- |
| `npm run check:env` | 校验 Node 和 npm 的精确版本 | 可运行，版本不符会失败 |
| `npm run typecheck` | 校验环境并检查两个工作区的 TypeScript | 包含前端源码和测试代码的类型检查 |
| `npm run check` | 统一检查入口 | 环境 → 格式 → Lint → 类型 → 前后端测试 |
| `npm run format:check` | 检查源码与配置格式 | Prettier + ESLint，格式不符返回失败 |
| `npm run format` | 格式化源码与配置 | 按项目约定统一格式 |
| `npm run lint` | 检查代码问题 | ESLint，警告也会导致失败 |
| `npm run dev` | 同时启动前后端 | 已验证并行启动和停止后的端口释放 |
| `npm run dev:frontend` | 启动前端开发服务 | 可运行，默认端口 8080 |
| `npm run dev:backend` | 启动后端开发服务 | 已验证，默认端口 7001 |
| `npm run build` | 按顺序构建前后端 | 已通过构建与干净环境复现 |
| `npm run build:frontend` | 构建前端生产产物 | 可运行，输出到 `frontend/dist/` |
| `npm run build:backend` | 构建后端生产产物 | 可运行，输出到 `backend/dist/` |
| `npm test` | 顺序执行前后端测试 | 已通过，共 137 项 |
| `npm run test:frontend` | 前端单元测试 | 已通过，118 项 |
| `npm run test:backend` | 后端单元与接口测试 | 已通过，14 项单元与 5 项接口检查 |

尚未配置的开发或构建脚本会明确返回失败并提示对应任务；不会跳过未实现能力后报告成功。后续在子项目 `package.json` 添加 `dev`、`build` 即可接入现有入口。直接运行子项目脚本时可使用 `npm run <script> --workspace frontend` 或 `backend`。

## 前端开发与构建

```sh
npm run dev:frontend
```

打开 `http://127.0.0.1:8080/`。修改页面 `.tsx`、页面 `.scss` 或工作区 store 后支持热更新；视图更新保留 Pinia 状态。构建时 Babel 转换 Vue JSX 和 TypeScript，类型检查由 `npm run check` 独立执行。

```sh
npm run check
npm run build:frontend
```

生产构建输出带内容哈希的 JS/CSS、首页 HTML 与图标，资源路径以 `/` 为基准，按站点根路径部署。开发环境将 `/api` 请求代理到 `BACKEND_URL`，其余前端页面通过 history 路由回退到首页 HTML；不存在的页面由前端显示 404。后端现在提供 `/api/health`，需要单独启动或通过双端命令一起启动。

生产环境由 C25 的后端提供静态文件及前端路由回退，不能把 C02 的开发服务当作生产部署方式。C05 按用户补充实现轻量顶部导航，管理模板为可选项。

## 工作区结构与代码约定

```text
frontend/              前端工作区，Vue 3 / TSX / SCSS / Webpack 5
  public/              HTML 入口模板与图标
  src/main.ts          应用启动与 TSX/Pinia 热更新
  src/app.tsx          根页面框架
  src/component/       通用页面组件
  src/page/home/       首页 .tsx / .store.ts / .scss
  src/router/          页面路由
  src/store/           Pinia 共享状态
  webpack.config.cjs   开发、代理与生产构建配置
backend/               后端工作区，Egg / TypeScript
  app/controller/      路由处理与参数校验
  app/business/        业务编排，通过 customLoader 请求级注入
  app/service/         运行环境等外部能力适配
  app/middleware/      API 错误与响应处理
  config/              Egg 配置和注入注册
  typings/             框架对象的类型声明
  scripts/             环境加载、开发启动与生产构建
  test/                健康接口及真实注入链检查
scripts/               环境检查与根目录命令调度
tsconfig.base.json     前后端公共严格类型约定
package-lock.json      整个工作区共用的依赖锁文件
data/                  后续文章、模板和资源数据，已忽略
```

前端按 `store`、`page`、`component`、`router` 组织，页面拆为 `.tsx`、`.store.ts`、`.scss`；2026-10-09 用户明确导航重点是快捷入口，管理模板不作硬性要求。后端使用 Controller → Business → Service 分层。

文件使用 UTF-8、LF、Tab 缩进，每个 Tab 显示为 4 列宽度。`.editorconfig` 与 `.prettierrc.json` 统一基础格式；ESLint 使用 `@stylistic/eslint-plugin` 检查 Tab 缩进和下列阅读约定：

- 对象、对象解构、命名 import/export、TypeScript 类型和接口的大括号中，超过三项（四项及以上）时每项独占一行；三项及以内允许单行，已有多行排版也可保留。数组与函数参数不使用这条数量规则。
- 所有函数体都使用大括号并换行，包括箭头函数、简短回调和空函数；有返回值时显式写 `return`，例如 `(value) => { return value + 1; }` 会自动展开为多行。条件与循环体也统一使用大括号。

执行 `npm run format` 自动修正格式，`npm run format:check` 只检查、不写入文件。两者由 `scripts/format.mjs` 使用同一流程：先由 ESLint 补齐函数体和结构换行，再由 Prettier 排版，最后由 ESLint 保留按数量要求的换行；重复执行保持稳定。请使用项目格式命令，单独运行 Prettier 可能将短 import、解构或空函数重新合并。`npm run lint -- --fix` 也可修正 ESLint 覆盖文件中的缩进和阅读规则。原 `eslint-plugin-prettier` 集成已移除，避免自动修复之间相互覆盖。

TypeScript 默认严格检查，前端使用浏览器库，后端使用 Node 类型并编译为 CommonJS；后端原生请求级注入不需要装饰器。

仓库原有 `endfront/` 经核查为空，不作为工作区；统一使用 `backend/`。

## 环境变量与本地数据

前后端分别读取各自目录中的 `.env`，可从相应 `.env.example` 复制并按需修改；修改配置后重启服务，已有进程环境变量优先。前端只将明确用于开发服务的配置用于服务器设置，不把整个环境变量注入浏览器。当前约定：

- 前端：`FRONTEND_HOST=127.0.0.1`、`FRONTEND_PORT=8080`、`BACKEND_URL=http://127.0.0.1:7001`。
- 后端：`NODE_ENV=development`、`HOST=127.0.0.1`、`PORT=7001`、`DATA_DIR=../data`。
- 后端可配置稳定的 `APP_KEYS`；未配置时使用进程级随机签名密钥。
- 后续相对 `DATA_DIR` 统一按 `backend/` 解析，默认落到根目录 `data/`；生产环境可设置绝对路径并挂载 Docker 数据卷。

计划中的正式文章存放在 `DATA_DIR/articles/<uuid>/article.json`，图片归属于同目录的 `images/`；模板对应 `templates/<uuid>/template.json` 与 `images/`。进入列表时扫描各文档文件，不建立数据库或持久化索引。Docker 交付将配置 `DATA_DIR=/app/data` 与 `./data:/app/data`；相关存储和挂载分别在 C10 起与 C25/C26 实现。

本地 `.env`、私钥、依赖缓存、构建产物、运行日志和用户数据均被 Git 忽略；示例配置保留在版本库。npm 下载缓存位于根目录 `.npm-cache/`，便于本机安装和隔离环境验证。

## 已验证结果与已知限制

C02 已通过类型检查、生产构建及独立目录按锁文件重新安装验证；本机 Chrome 已验证名称交互、TSX/SCSS/store 热更新及状态保留、开发代理、嵌套路由回退、静态资源、窄屏布局与生产产物运行。代理验证使用临时测试服务，不代表 C03 后端已经实现。

2026-10-08 完成 C04 后，运行依赖审计为 12 项（9 high、3 moderate），涉及 Egg 的 `urllib`、`undici`、`braces`、`uuid` 等间接依赖；最终锁文件的完整审计为 41 项（17 high、24 moderate）。Node 20 兼容约束下的修复仍待处理，不能沿用 C02 的“运行依赖 0 项”结论。框架及工具升级、修复后的兼容性验证需要在正式部署前完成。

## C03 后端方案与接口

后端固定 Egg `3.34.0`，开发工具为 `egg-bin 6.13.0` 与 `ts-node 10.9.2`，参数校验使用 Zod 4，接口检查使用 Egg Mock 5 与 Mocha 10。Egg 4 要求 Node ≥22.18.0，当前按既定 Node `20.20.2` 使用 Egg 3。[Egg 3 TypeScript 文档](https://v3.eggjs.org/tutorials/typescript/)

Controller 调用 `ctx.business.health`，Business 调用框架注入的 `service.runtime`。`customLoader.business` 注册 `app/business`，注入位置为 `ctx`，同一请求内复用实例，不同请求相互独立。`typings` 仅提供类型，实际对象由 Egg Loader 创建；检查项会替换实际使用的 Runtime Service，并核对返回值。[Egg Loader 文档](https://v3.eggjs.org/advanced/loader/)

`GET /api/health` 返回基本连接状态；可选 `detail=full` 增加 Node 版本与进程运行时长。其余参数或不合法的 `detail` 返回 HTTP 400。成功响应为 `{ success: true, data }`，参数错误、服务异常和不存在的 API 返回 `{ success: false, error: { code, message, details? } }`；意外错误记录到日志，客户端收到通用错误消息。

首页首次进入会检查连接，之后每 10 秒自动检查，也可点击“重新检查”；单次请求超时为 3 秒。关闭后端后，最迟约 13 秒应显示未连接。后端日志位于 `DATA_DIR/logs/`，接口不返回本机数据目录路径。

生产构建将 TypeScript 编译到 `backend/dist/`，同时生成不启用 TypeScript 加载的运行元信息。生产启动为 `NODE_ENV=production npm start --workspace backend`，需要先完成构建；静态站点合并部署在 C25 实现。

## C03 开发与验收复现

从根目录运行：

```sh
npm ci
npm run check
npm run build
```

后端可单独执行 `npm run test:backend`，当前预期为 `19 passing`，包括 2 项业务单元检查、12 项共享内容安全检查及 5 项接口检查。接口覆盖健康响应、真实请求级注入与替换 Service、非法参数、服务异常及 API 404。异常检查会故意抛出 `private-service-error`，对应错误日志属于该测试场景。检查使用独立临时数据目录，结束后关闭应用、恢复环境变量并清理该目录；Mocha 的 `--exit` 用于结束 Egg 测试工具残留的后台定时器，应用关闭与 HTTP 监听已停止仍须通过断言。

为检查连接中断，分别在两个终端启动前后端：

```sh
# 终端 A
npm run dev:frontend
```

```sh
# 终端 B
npm run dev:backend
```

打开 `http://127.0.0.1:8080/`，应显示“本地服务已连接”。在终端 B 按 Ctrl+C，首页应自动变为“本地服务未连接”，重新启动后应恢复。接口还可以直接检查：

```sh
curl http://127.0.0.1:7001/api/health
curl 'http://127.0.0.1:7001/api/health?detail=full'
curl -i 'http://127.0.0.1:7001/api/health?detail=invalid'
```

日常同时启动可以使用 `npm run dev`。结束后在两个终端分别按 Ctrl+C，并复查监听；以下命令应不再输出对应服务的监听进程：

```sh
lsof -nP -iTCP:8080 -sTCP:LISTEN
lsof -nP -iTCP:7001 -sTCP:LISTEN
```

以上步骤已实际验收通过，包括最终 Mocha 入口、独立目录按锁文件安装与构建、首页连接中断/恢复、双端并行启动以及编译后生产启动。停止命令先向自身创建的进程组发送 SIGTERM，保留 5 秒退出窗口后清理残留进程；重复的停止信号不会中断这段清理流程。

协作约定：实现和验收完成后关闭本次启动的服务，并复查监听端口。服务预览在用户选择开启后再启动。C03 验收结束时，8080 和 7001 均无残留监听进程。

## C04 质量检查与测试约定

固定使用 ESLint `10.12.0`、typescript-eslint `8.71.1`、Prettier `3.9.9`、Jest `30.5.2`、Vue Test Utils `2.4.6`。Vue Test Utils 2.5 的间接依赖要求较新的 Node，当前按 Node `20.20.2` 选择 2.4.6；项目仍使用 Webpack 5 构建，Webpack 与 Jest 复用 Vue JSX/TypeScript 的 Babel 配置。

`npm run check` 执行真实检查，任一阶段失败时返回非零状态并停止后续阶段。ESLint 只检查源码、配置及测试，忽略依赖、构建产物与运行数据。格式检查覆盖 TS/TSX、JS、JSON、SCSS、HTML；文档、锁文件、SVG 资源和用户数据不属于该格式命令的处理范围。

前端单元测试在 jsdom 中运行，覆盖名称编辑/重置、连接失败与重试、定时检查停止、请求取消，以及健康响应校验。每次挂载使用独立 Pinia 实例，请求边界使用替身；测试完成后恢复请求函数、清理组件与定时器。前端测试代码也纳入 TypeScript 检查，Babel 转换本身不替代类型检查。

后端业务单元测试只验证公开响应与异常传递，不启动应用。接口测试启动 Egg Mock 应用，进入独立的临时数据目录；套件结束后断言 HTTP 监听关闭、恢复原 `DATA_DIR` 并删除临时目录。可分别执行：

```sh
npm run test:unit --workspace backend
npm run test:interface --workspace backend
```

C04 已通过统一检查、双端生产构建，以及临时引入格式错误、Lint 错误、类型错误和前后端失败断言的检查；这些临时文件已删除。数据隔离验收向原 `DATA_DIR` 放入文章样例，检查后文件内容与目录列表均保持不变，接口测试也没有留下新增的临时数据目录。

C04 复查时清理了旧验收遗留的后端进程组，7001 已释放；按用户明确选择保留已有的 8080 前端预览。后续验收继续遵循“结束后关闭本次测试服务、预览由用户选择”的约定。

## C05 页面导航

| 路径 | 页面 |
| --- | --- |
| `/` | 首页及三个功能快捷入口 |
| `/articles` | 文章列表 |
| `/editor` | 文章编辑入口 |
| `/preview` | 文章预览入口，只读 |
| `/templates` | 模板列表 |
| `/editor?kind=template` | 模板编辑入口 |
| `/preview?kind=template` | 模板预览入口，只读 |

顶部导航依据当前路由高亮，文章/模板模式同步页面标题与浏览器标题。跳转使用 Vue Router，前进后退保留当前会话的创作空间名称；刷新页面按地址恢复页面入口，尚未持久化的名称会恢复默认值。

C05 建立的 `page/workspace` 待开放页面目前用于列表；编辑和预览已有独立页面。正式保存仍暂时禁用。`component/ui` 统一按钮、信息提示，以及加载、空内容、错误和待开放状态。

按 2026-10-09 的用户补充，C05 采用原生 Vue 3 TSX + SCSS 的顶部导航，没有增加管理模板或 UI 库依赖。已通过统一检查、25 项测试及双端构建；本机 Chrome 验证菜单高亮、快捷入口、前进后退、深链接刷新、文章/模板切换、404 和窄屏导航。本次 8081 测试服务已关闭，8080 预览按此前选择保留。

## C06 富文本编辑器

启动前端后，进入 `/editor` 写文章，或 `/editor?kind=template` 编辑模板。C07 已补齐标题、文字格式、字号、颜色、对齐、行距、段间距、列表、引用、链接、分隔线、清除格式与撤销重做入口；图片地址和表格入口继续保留。点击“即时预览”展开左右各半的编辑与手机阅读面板，窄屏改为上下布局；再次点击可收起。编辑期间不重新创建 TinyMCE，页面切换会销毁旧实例，返回编辑页恢复当前会话的对应草稿。刷新页面会重置草稿，正式读写后续接入。

`/dev/editor-compatibility` 提供五类 HTML 样例，可读取快照、重新载入、切换只读及验证格式复制。版本、授权配置、支持范围、验收方法与长文章性能目标见 [EDITOR_COMPATIBILITY.md](./EDITOR_COMPATIBILITY.md)。验证复制也使用 C09 的安全输出与图片占位规则；图片持久化仍待后续任务。

TinyMCE `8.9.3`、Vue 适配包 `6.3.0` 与中文资源包 `26.9.28` 已固定版本。Webpack 将所需脚本、插件、皮肤、图标、语言和授权说明复制至 `assets/tinymce/`，开发及生产使用同源资源；无需 Tiny Cloud API key。当前选择 GPL 社区模式，具体说明见兼容性文档及 [TinyMCE 授权配置](https://www.tiny.cloud/docs/tinymce/latest/license-key/)。

2026-10-09 已通过统一检查、前端 22 项与后端 7 项测试及双端构建。开发版和生产产物均通过本机 Chrome 的 HTML 往返、样式粘贴与继续编辑检查，生产资源未出现外部请求或加载错误。此次 8081 测试服务已关闭；结束时 8080、8081、7001 均无监听。需要预览时在根目录运行 `npm run dev:frontend`，然后打开 `http://127.0.0.1:8080/editor`。

## C06 验收增补：快捷入口与即时预览

首页三个快捷入口整张卡片均可点击，支持悬停、按下及键盘焦点反馈，并尊重系统减少动态效果的设置。`/preview` 与 `/preview?kind=template` 复用编辑页的手机组件，展示当前会话草稿，支持返回编辑。机型选择在当前会话的编辑与独立预览页面间保留。

预览采用独立 iframe、DOMPurify `3.4.16` 清理、禁止脚本的 sandbox/CSP，并复用编辑器正文样式。文字与格式更新保留 iframe 和阅读滚动区；窄屏只缩放手机外框，不改变机型内部的排版宽度。机型尺寸、来源、操作及后续范围见 [PREVIEW.md](./PREVIEW.md)。

增补已通过统一检查、32 项测试及前后端构建；浏览器覆盖整卡鼠标/键盘跳转、实时输入、7 个机型切换、长文内部滚动、宽图片约束、独立预览返回与窄屏缩放。验收中修复了手机缩放的 ResizeObserver 循环，并检查错误遮罩不再出现。本次临时 8081 测试服务已关闭，已有的用户预览服务不由该测试启动或停止。

## C07 日常排版

编辑器工具栏按文字格式、段落布局、内容插入分为三组，在分栏和窄屏中自动换行。先选中文字再设置粗体、斜体、下划线、删除线、字号或颜色；通过“正文段落 / 一级标题～六级标题”调整正文结构。上方“文章名称 / 模板名称（预览标题）”输入框独立于正文，修改名称不会改写正文标题。

行距提供 1～3 倍常用值。“段前间距”和“段后间距”作用于光标所在段落或选中的多个段落，可选 0、4、8、12、16、24、32px，也可选择“自定义…”输入 0～200px 的数字，支持 12.5 等小数。“恢复默认”移除对应的内联边距，重新使用正文样式；0px 表示明确不留该侧边距。实际相邻段落距离还受 CSS 外边距合并影响。

撤销使用 Ctrl / ⌘ + Z，重做使用 Ctrl / ⌘ + Shift + Z，也可点击工具栏左侧按钮。自定义段间距与内置格式共用 TinyMCE 的撤销栈，格式变化实时同步到草稿和手机预览。加载状态、粘贴选项及清理逻辑位于组件的 `.store.ts`，页面业务与会话草稿继续由原有页面 store 和 Pinia 管理。

2026-10-10：统一检查及前后端构建通过，76 项测试通过。新增检查使用真实 TinyMCE 格式器、选区和撤销栈；浏览器验证自定义间距、选区格式、中文文本输入及预览同步，390px 窄屏无横向溢出。原生 macOS 输入法候选词仍待 C27 人工复测。验收结束后关闭本次 8081 服务，8080、8081、7001 均无监听。

## C08 HTML 粘贴与安全清理

普通粘贴保留支持的 HTML 排版；以文字复制的 HTML 源码直接显示为文字。点击工具栏“粘贴为文本”可切换后续粘贴模式。正文区会提示不支持的样式、布局、表格或图片地址发生了哪些变化；复杂表格改为逐行正文，不可用图片保留图片说明。

编辑器、预览与后端使用同一清理核心。后端 `sanitizeArticleHtml()` 使用独立 DOM 执行清理，关闭 DOM 后返回 HTML 和提示；后续保存和文件导入可调用该入口。剪贴板图片和 data/blob 临时地址已有识别与提醒，正式资源持久化在 C14/C15 接入。白名单、降级边界、共享样例及插入标记修复见 [EDITOR_COMPATIBILITY.md](./EDITOR_COMPATIBILITY.md)。

2026-10-10：115 项测试、统一检查与双端构建通过；浏览器通过工具驱动的系统粘贴验证 HTML、字面源码、纯文本模式、PNG 图片及预览同步。验收后关闭本次 8081 测试服务。

## C09 正文复制与图片占位

编辑器、即时手机预览和独立预览页均提供“复制正文”。按钮复制全部正文，正文选区中的 Ctrl / ⌘ + C 只复制选中内容；不会包含文档名称、作者/日期示意、手机外框或工具栏。HTML 与纯文本同时写入剪贴板，文字排版使用共用的 v1 默认样式并保留显式内联样式。

每张图片原位替换为字面文本 `[图片]`，本地、远程和临时图片使用同一规则；包裹图片的链接移除，普通文字链接保留。原文与手机预览继续显示图片，复制不会更改草稿或撤销历史。粘贴到公众号后请按占位位置重新添加图片。

“手动复制”可主动打开处理后的正文；自动复制遇到权限拒绝、不支持 API、非安全地址或写入失败时也会打开此入口。点击“选中全文”后按 Ctrl / ⌘ + C 可复制带格式内容，或点击“纯文本正文”复制文字。失败不显示已复制，也不回退到含原图的内容。HTTPS 和本机地址可尝试自动复制，具体授权取决于浏览器。[Clipboard API 规范](https://w3c.github.io/clipboard-apis/)

2026-10-10：137 项测试、统一检查及双端构建通过；内置浏览器实际验证按钮、编辑器/预览选区、手动富文本与纯文本复制，以及生产编辑器的格式接收。权限错误通过自动检查覆盖，真实 Chrome/Edge 权限弹窗及公众号效果仍留到 C27；验收结束后清理临时页面和 8081/8082 服务。
