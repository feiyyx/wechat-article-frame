# 微信公众号文章编辑器

本地运行的富文本文章与模板工作台。使用 TinyMCE 编辑排版，管理文章、服务器草稿及模板，预览手机阅读效果，复制逐图 `[图片]` 占位的正文，或通过完整 ZIP 文档包迁移正文和图片。

[下一阶段路线图](./ROADMAP.md) · [开发与验收清单](./ROADMAP_TODO.md) · [Node 26 升级与回退](./docs/runtime-upgrade.md)

当前为**待人工验收的候选版本**。C01～C26 已完成，C27 的实际结果和剩余检查见 [发布验收记录](./RELEASE_ACCEPTANCE.md)。真实公众号编辑器的粘贴效果按用户要求留待人工确认；未完成项不会记为通过，也尚未标记首版全部 P0 交付完成。

- [使用指南](./USER_GUIDE.md)：写文章、草稿恢复、模板、预览、复制及导入导出。
- [Docker 部署与备份恢复](./DOCKER.md)：单镜像、目录权限、停机备份和新目录恢复。
- [发布验收记录与人工清单](./RELEASE_ACCEPTANCE.md)：验证证据、性能测法、浏览器范围和公众号待办。
- [兼容性细则](./EDITOR_COMPATIBILITY.md)、[预览说明](./PREVIEW.md)：支持格式、降级与历史复测记录。
- [需求](./REQUIREMENTS.md)、[技术方案](<./Wechat-article-frame 技术方案.md>)、[进度清单](./TODO.md)、[实施历史](./IMPLEMENTATION_HISTORY.md)。

## 快速启动：Docker

需要 Docker 与 Docker Compose。在项目根目录运行：

```sh
mkdir -p ./data
docker compose up --detach --build
```

打开 [http://127.0.0.1:8088](http://127.0.0.1:8088)。Linux 需要先配置数据所有者的数字 UID/GID，完整步骤见 [目录和权限](./DOCKER.md#目录和权限)。默认将 `./data` 绑定到容器 `/app/data`，仅开放本机访问；前端、TinyMCE、图片和 API 由同一容器提供。

```sh
docker compose ps
docker compose logs --tail 40 app
docker compose down
docker compose up --detach
```

停止并删除容器后，宿主 `data/` 仍保留。一个数据目录只供一个写入实例使用；不要让开发后端、多个容器或多台机器同时写同一目录。备份必须先停止全部写入，恢复到新目录，详见 [DOCKER.md](./DOCKER.md)。

## 本地开发

固定 Node **26.15.0**、npm **11.21.3**，版本写在 `.nvmrc`、`package.json`、`.npmrc` 和锁文件中。使用 nvm 时：

```sh
nvm install
nvm use
node --version
npm --version
```

若 npm 版本不同，在当前 Node 环境安装 `npm install --global npm@11.21.3`。首次安装或从干净检出恢复依赖：

```sh
npm ci
npm run check
npm run dev
```

打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)，后端默认 `127.0.0.1:7001`。停止时在启动终端按 Ctrl+C。端口冲突应先确认占用者，不要不断换端口或结束无关进程。

前后端分别从各自的 `.env.example` 复制到 `.env` 后按需修改；已有进程环境优先。前端开发地址由 `FRONTEND_HOST`、`FRONTEND_PORT`、`BACKEND_URL` 配置；后端使用 `HOST`、`PORT`、`DATA_DIR` 和可选的 `APP_KEYS`。相对 `DATA_DIR` 按 `backend/` 解析，默认 `../data`。生产入口只读取进程环境，不加载开发 `.env`；Compose 根目录 `.env` 用来解析部署参数。

## 检查和构建

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 精确环境 → 格式 → Lint → 类型 → 全部前后端测试 |
| `npm run format` / `npm run format:check` | 按统一规则格式化或只检查 |
| `npm run lint` / `npm run typecheck` | 独立代码和类型检查 |
| `npm run test:frontend` | 前端 Jest 测试 |
| `npm run test:backend` | 后端 Mocha 单元及接口测试 |
| `npm run build` | 生成 Webpack 前端与编译后的 Egg 后端 |
| `npm start` | 启动同源生产服务，默认 `127.0.0.1:7001`；需先完整构建 |
| `npm run dev:frontend` / `npm run dev:backend` | 单独启动开发服务 |
| `npm run test:browser` | 本机 Chrome 中执行三份样稿从粘贴到新目录导入的回归，先运行 `npm run build` |
| `npm run test:docker` | 实际镜像、全部静态资源、业务 API 及正常停止验收 |
| `npm run test:docker-data` | 实际 Compose 重建、整目录备份恢复及权限失败验收 |
| `npm run dev:release-check` | C27 独立临时数据、真实图片及浏览器性能测量台；先运行 `npm run build` |

Docker 两项验收默认构建 `wechat-article-frame:node26`，加 `-- --skip-build` 可复用本地镜像。浏览器测量台占用本机 8081/7002，使用独立临时数据，不连接项目 `data/`；结束后 Ctrl+C 关闭并清理。测试数量以本次运行输出为准。

```sh
npm run check
npm run build
npm start
```

生产构建输出到 `frontend/dist/` 与 `backend/dist/`。生产后端负责页面路由回退和 TinyMCE/图片/API 同源访问；开发服务器不用于生产部署。入口 HTML 不缓存，静态资源以内容哈希与 ETag 重新验证。缺失资产不会返回首页，未知 API 始终返回 JSON 404。

## 数据和恢复

```text
data/
  articles/<uuid>/article.json
  drafts/<uuid>/draft.json
  templates/<uuid>/template.json
  deliveries/<uuid>/delivery.json
  images/<uuid>.<扩展名>
  images/<uuid>.json
  logs/
  run/
```

文章、草稿和模板各自具有独立 UUID、格式/样式版本、修订号及 `deletedAt`。列表按文件扫描，不使用数据库。软删除保留 JSON 和图片；在“已删除”列表恢复，不永久清理。图片集中存储、不可变引用，文档副本可共用图片；替换图片生成新资源，首版不自动回收旧资源。

服务器草稿与浏览器本机恢复快照不同：前者在 `drafts/`，可以随服务器备份并换浏览器打开；后者在对应浏览器和来源的 IndexedDB，用于异常关闭恢复，不代表服务器保存成功，也不包含在服务器备份中。正式保存前等待图片上传完成。细节见 [使用指南](./USER_GUIDE.md#保存文章服务器草稿和本机快照)。

## 兼容范围

支持中文正文、标题、列表、引用、链接、常用文字样式、段落间距及简单表格。普通粘贴保留受支持格式，纯文本粘贴只取文字；复杂布局、合并/嵌套表格会降级并给出提示。脚本、事件、iframe 和危险地址被清理。详细规则见 [兼容性细则](./EDITOR_COMPATIBILITY.md)。

本地图支持 JPEG、PNG、WebP、GIF。选择文件不超过 20 MiB，上传结果不超过 10 MiB；普通静态图按宽度至多 1920px、质量 0.82 优化，透明图和保真模式采用无损编码，动画保留合规原字节。SVG、APNG、伪造类型、损坏或超限图片会被拒绝；手动输入的外链仍依赖原站。

手机预览模拟阅读宽度，复用同一正文样式并隔离外框；它不能保证公众号最终接收和展示完全一致。复制正文将每张图片替换为 `[图片]`，图片文件须到公众号重新添加。文档包版本 1，支持文章和模板 ZIP（最大 128 MiB）；未知版本拒绝导入，不覆盖现有文档。

## 开发约定

前端使用 Vue 3、TSX、Pinia、Vue Router、SCSS 和 Webpack 5，页面按 `.tsx`、`.store.ts`、`.scss` 拆分。后端为 Egg 3/TypeScript，通过 Controller → Business → Service 与请求级 `customLoader` 注入组织；TypeScript 严格检查，不依赖装饰器。

UTF-8、LF、Tab（显示宽度 4）；对象、解构和命名导入超过三项时逐项换行，函数体/条件/循环始终使用换行大括号。使用项目 `npm run format`，让 ESLint 结构规则和 Prettier 保持一致，不单独运行另一套格式规则。

依赖统一由根目录 `package-lock.json` 管理，新增包指定 `--workspace frontend` 或 `backend`，不创建子锁文件。用户数据、备份、密钥、环境文件、运行日志和本机构建产物不加入版本控制。实现过程及各次历史结果保留在 [IMPLEMENTATION_HISTORY.md](./IMPLEMENTATION_HISTORY.md) 和 [TODO.md](./TODO.md)。

## 图文浏览器回归

安装项目依赖和桌面 Chrome，运行 `npm run build` 后运行 `npm run test:browser`。脚本启动独立的无头浏览器、回环端口和临时数据目录，不会使用项目的 `data/`。三篇样稿分别覆盖占位文字混用、重复标题与相邻图片、约两万汉字配 30 张 JPEG。脚本检查实际粘贴、保存、重开、预览、双格式剪贴板、下载和通过文件选择入口导入，再按位置比对图片 SHA-256、链接、段落和元信息。结束时关闭自建服务并清理临时数据。

运行 `npm run test:browser -- --swap-images` 可做反例检查。此命令会专门交换导入校验中的前两张图像摘要，预期退出码为 1，提示“配图第 1 处不一致”。失败时控制台给出临时 `report.json` 路径，内含发生错误的阶段、已完成步骤和未核验步骤。通过此测试仅说明本地往返符合预期。

正文样式与图片引用规则的双端入口在 `backend/shared/`，只放与运行环境无关的计算和常量。浏览器直接从这里引用规则，通过 `import type` 引用资源描述。旧服务端模块继续转出相同规则以兼容既有调用。Webpack 构建检查同步和按需加载的依赖，避免引入文件系统、Sharp 或 jsdom。
