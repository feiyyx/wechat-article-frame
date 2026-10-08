# 微信公众号文章编辑器

用于富文本编辑、模板复用、文章本地读写和手机阅读预览。需求见 [REQUIREMENTS.md](./REQUIREMENTS.md)，技术方案见 [Wechat-article-frame 技术方案.md](<./Wechat-article-frame 技术方案.md>)，实施顺序见 [TODO.md](./TODO.md)。

## 当前阶段

C01 建立前后端工作区与环境约定，尚未提供可运行的编辑器页面或 API。Vue 前端在 C02 接入，Egg 后端在 C03 接入，完整检查与测试工具在 C04 补齐。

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

| 命令 | 作用 | C01 状态 |
| --- | --- | --- |
| `npm run check:env` | 校验 Node 和 npm 的精确版本 | 可运行，版本不符会失败 |
| `npm run typecheck` | 校验环境并检查两个工作区的 TypeScript | 可运行，目前检查环境声明 |
| `npm run check` | 统一检查入口 | 当前执行环境和类型检查；C04 增加 Lint 与测试 |
| `npm run dev` | 同时启动前后端 | 入口已建立，C02/C03 配置服务后启用 |
| `npm run dev:frontend` / `npm run dev:backend` | 单独启动指定工作区 | 对应开发脚本接入后启用 |
| `npm run build` | 按顺序构建前后端 | 入口已建立，C02/C03 配置构建后启用 |
| `npm run build:frontend` / `npm run build:backend` | 单独构建指定工作区 | 对应构建脚本接入后启用 |

尚未配置的开发或构建脚本会明确返回失败并提示对应任务；不会跳过未实现能力后报告成功。后续在子项目 `package.json` 添加 `dev`、`build` 即可接入现有入口。直接运行子项目脚本时可使用 `npm run <script> --workspace frontend` 或 `backend`。

## 工作区结构与代码约定

```text
frontend/              前端工作区，Vue 3 / TSX / SCSS / Webpack 5
  src/env.d.ts         前端环境声明
backend/               后端工作区，Egg / TypeScript
  src/env.d.ts         后端环境声明，C03 按 Egg 布局接入
scripts/               环境检查与根目录命令调度
tsconfig.base.json     前后端公共严格类型约定
package-lock.json      整个工作区共用的依赖锁文件
data/                  后续文章、模板和资源数据，已忽略
```

前端后续按 `store`、`page`、`component`、`router` 组织，页面拆为 `.tsx`、`.store.ts`、`.scss`；管理框架已确定为 `vue3-element-admin`。后端使用 Controller → Business → Service 分层，框架实际目录和类型设置在 C03 验证后落定。

文件使用 UTF-8、LF、两空格缩进。`.editorconfig` 与 `.prettierrc.json` 提供编辑器格式约定；命令行格式检查在 C04 接入。TypeScript 默认严格检查，前端使用浏览器库，后端不带入 DOM 类型；后端框架所需的 Node 类型、编译和装饰器配置在 C03 补充。

仓库原有 `endfront/` 经核查为空，不作为工作区；统一使用 `backend/`。

## 环境变量与本地数据

`frontend/.env.example`、`backend/.env.example` 是后续配置契约，C01 尚不读取它们。接入环境变量加载后，可分别复制为相同目录下的 `.env`。当前约定：

- 前端：`FRONTEND_HOST=127.0.0.1`、`FRONTEND_PORT=8080`、`BACKEND_URL=http://127.0.0.1:7001`。
- 后端：`NODE_ENV=development`、`HOST=127.0.0.1`、`PORT=7001`、`DATA_DIR=../data`。
- 后续相对 `DATA_DIR` 统一按 `backend/` 解析，默认落到根目录 `data/`；生产环境可设置绝对路径并挂载 Docker 数据卷。

本地 `.env`、私钥、依赖缓存、构建产物、运行日志和用户数据均被 Git 忽略；示例配置保留在版本库。npm 下载缓存位于根目录 `.npm-cache/`，便于本机安装和隔离环境验证。
