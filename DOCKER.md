# Docker 生产运行

Node 26 的升级验证及旧镜像回退步骤见 [运行环境记录](./docs/runtime-upgrade.md)。

本镜像把前端生产产物、TinyMCE 中文资源和 Egg 后端放在一起，由同一个端口提供页面与 API。运行时不需要 Webpack 开发服务、TypeScript 加载器或另一个前端容器。

## 构建与启动

在项目根目录执行，首次构建需要访问 Docker 官方镜像与 npm registry：

```sh
mkdir -p ./data
docker compose up --detach --build
```

[compose.yaml](./compose.yaml) 默认构建 `wechat-article-frame:node26`，将 `./data` 绑定到容器 `/app/data`，即 `./data:/app/data`，并固定 `DATA_DIR=/app/data`。宿主目录必须预先存在，避免 Docker 在 Linux 上悄悄创建 root 所有的目录。已有数据可以直接使用，不需要重新导入或填充示例数据。Linux 首次运行前，先按下方“目录和权限”设置运行用户。

打开 [http://127.0.0.1:8088](http://127.0.0.1:8088)。这里使用 8088，以便与本项目默认的 8080 开发前端同时存在；容器内默认端口为 7001。主机端口只映射到本机地址。

```sh
docker compose ps
docker compose logs --tail 40 app
docker compose stop app
docker compose up --detach
```

首次启动后健康状态会先显示 `starting`，随后变为 `healthy`。健康检查每 30 秒访问容器自身的 `/api/health`，校验 HTTP 状态、服务名和业务状态；单次超时 2 秒，Docker 检查超时 3 秒，启动宽限 20 秒、连续失败 3 次视为不健康。

停止时 SIGTERM 直接发给 Node 主进程，Egg 随后停止一个应用 worker 和 agent；没有后台守护模式或 npm 包装层。应用与 agent 各保留最多 4 秒退出窗口，Compose 总共等待 15 秒。`docker compose down` 删除容器后，绑定目录中的文件仍然保留；再次 `up` 读取原文件。

**一个数据目录只供一个写入实例使用。** 单 worker 只约束当前容器，不是跨容器锁。不要扩大 Compose 副本数量，也不要让另一套 Compose、另一台机器上的实例或宿主开发后端同时写这个目录。多用户并发和网络文件系统不在此部署方案范围内。

## 运行配置

| 项目 | 默认值与用途 |
| --- | --- |
| `HOST` | 容器内 `0.0.0.0`；主机访问范围由 `-p` 决定 |
| `PORT` | 容器内 `7001`，健康检查使用相同端口；改动后同时调整端口映射 |
| `DATA_DIR` | `/app/data`，文章、草稿、模板、图片以及运行日志/状态写在此目录 |
| `APP_KEYS` | 未提供时在每次生产启动生成随机签名密钥；可从运行环境注入至少 32 个字符的稳定随机值 |
| 运行用户 | 镜像默认 `node`（UID/GID 1000）；Compose 可用 `APP_UID`/`APP_GID` 匹配宿主目录所有者 |
| worker | 固定 1 个 Egg 应用 worker；不会随 CPU 数自动增加 |

生产启动只读取进程环境，不加载开发用的 `backend/.env`。镜像和构建上下文排除用户 `data/`、日志、`.env*`、私钥、Git 记录以及本机依赖和构建产物；没有内置开发签名密钥。需要在容器重建后沿用会话签名时，通过运行环境提供 `APP_KEYS`，不要把它写入 Dockerfile。

Compose 还支持 `HOST_PORT`（默认 8088）、`DATA_PATH`（默认 `./data`）和 `APP_IMAGE`（默认 `wechat-article-frame:node26`）。可以在项目根目录的私有 `.env` 中持久设置这些 Compose 参数，以及可选的 `APP_KEYS`。不要把 `.env`、备份和恢复后的目录加入版本控制或镜像上下文；`backups/` 和 `data-restored*/` 已默认排除，其他自定义数据/备份路径应放在项目目录之外。

Dockerfile 仍声明 `/app/data` 数据卷，也可沿用 C25 的命名卷方式。文章、服务器草稿、模板和图片都保存在**Docker 后端所在机器的磁盘**。浏览器在另一台电脑上访问时，服务器文件仍写到 Docker 主机；浏览器下载的 ZIP 与 IndexedDB 本机恢复快照则在浏览器所在机器。

## 目录和权限

macOS 的 Docker Desktop 通常可直接使用当前用户创建的 `./data`，镜像仍以 UID/GID 1000 运行。若 Docker Desktop 报目录未共享，需在其文件共享设置中允许该项目目录。

Linux 的绑定挂载按数字 UID/GID 判断权限。推荐让 Compose 使用宿主数据所有者的身份：

```sh
export APP_UID="$(id -u)"
export APP_GID="$(id -g)"
mkdir -p ./data
docker compose up --detach --build
```

把打印出的 UID/GID 数字填入项目根 `.env` 的 `APP_UID=...`、`APP_GID=...`，让新终端重启时也使用同一身份。不要以 root 运行这些命令。若目录由其他账号创建或从别的机器恢复，应先确认所有者，再由管理员仅调整这份数据目录的所有权/权限；不要对整个项目递归改权或使用 `chmod 777`。

每次生产启动会检查数据根目录和 `articles/`、`drafts/`、`templates/`、`images/`、`logs/`、`run/`。只补建缺失目录，检查运行用户的读取/写入/进入权限，并用临时文件验证创建、硬链接发布、改名和读取能力，完成后清理探针。已有文档、格式版本、修订号、文件权限和所有者均不改动，也不运行覆盖用户文件的初始化脚本。文件或符号链接不能代替数据根目录/命名空间。

只读挂载、权限不足或文件系统不支持写入时，启动会失败；`docker compose logs app` 会显示 `DATA_DIR 无法使用`、具体路径、UID/GID 和系统错误原因。修复挂载/目录权限后再次 `docker compose up --detach`。不通过自动改权、清空数据或重新初始化来绕过问题。

## 停机备份整个数据目录

先保存编辑器中的内容，并停止所有使用该目录的后端写入进程。下面示例使用默认 `./data`；若设置了 `DATA_PATH`，必须把 `-C ./data` 换为实际目录。备份存放在数据目录之外，不能只复制 `articles/` 或只导出文章 ZIP。

```sh
(
  set -eu
  docker compose down
  mkdir -p ./backups
  backup_file="./backups/data-$(date +%Y%m%d-%H%M%S).tar.gz"
  test ! -e "$backup_file"
  tar -czf "$backup_file" -C ./data .
  tar -tzf "$backup_file"
  docker compose up --detach
)
```

仅把 `tar` 成功退出并可完整列出目录的文件视为有效备份。停机后备份整个目录包含正常及软删除的文章、`drafts/` 服务器草稿（含来源文章 ID/修订）、模板、统一 `images/` 中的原始图片及 JSON 资源描述、各自的 `formatVersion`/样式版本/修订和删除时间。隐藏文件、未来新增的根目录配置以及日志/运行状态也随目录保留；恢复后运行状态由新实例更新。另行保留部署版本和私有运行配置（例如 APP_KEYS），不要把密钥加入文档包。

**服务器备份不包含浏览器 IndexedDB 本机恢复快照、尚未保存的编辑内容或尚未上传的本机图片。** 文章/模板导出的 ZIP 适合单文档交换，不能代替包含草稿和已删除记录的整目录备份。

## 恢复到新目录和新容器

使用自己可信的停机备份，先列出包内文件，确认没有绝对路径或 `..` 路径。只恢复到新建目录；不向现有 `data/` 解压覆盖。以下文件名需换成实际备份名：

```sh
(
  set -eu
  docker compose down
  tar -tzf ./backups/data-20261019-120000.tar.gz
  mkdir ./data-restored-20261019
  tar -xzf ./backups/data-20261019-120000.tar.gz -C ./data-restored-20261019
)
export DATA_PATH=./data-restored-20261019
docker compose up --detach
docker compose ps
```

启动前核对恢复目录的所有者与运行 UID/GID。将新 `DATA_PATH` 写入私有 `.env`，否则新终端可能重新使用默认旧目录。首次恢复使用备份时相同的镜像/文档格式版本，跨版本升级前另做备份。原目录保留用于核对；恢复完成后检查文章、草稿、模板的正常列表和“已删除”列表，打开含图文档，并实际恢复一条已删除记录。

要回到原目录，先 `docker compose down`，将 `.env`/环境中的 `DATA_PATH` 指回原路径，再 `up`；不要让两份容器同时写同一目录。恢复到新目录不会把浏览器本机快照迁移到另一台电脑或另一个浏览器来源。

## 页面与资源

- `/`、`/editor`、`/articles`、`/drafts`、`/templates`、`/preview` 和 `/preview/<id>` 可直接访问或刷新，返回前端入口；HTML 不缓存，避免旧入口引用过期构建文件。
- `/assets/` 和图标只从前端构建目录提供；TinyMCE 的脚本、插件、皮肤和中文语言文件均包含在镜像中。资源通过 ETag/修改时间重新验证。
- `/api` 下的未知地址始终返回 JSON 404，不会返回前端 HTML；缺失静态文件、非页面路径以及不接受 HTML 的页面请求也不会被伪装成成功页面。
- 图片继续由 `/api/images/<id>` 读取，页面、预览、编辑器和 API 都使用同源地址，无需开发代理。

## 可重复验收

需要先安装本地开发依赖并启动 Docker Desktop：

```sh
npm run test:docker
# 已构建镜像时跳过构建：
npm run test:docker -- --skip-build
# 检查指定镜像：
npm run test:docker -- --skip-build --image wechat-article-frame:node26
# 实际 Compose 数据挂载、停机备份与新目录恢复：
npm run test:docker-data
npm run test:docker-data -- --skip-build
```

验收脚本创建独立临时容器、自动分配本机端口并使用匿名测试卷。它检查 Docker 健康状态、页面刷新、全部前端/TinyMCE 资源、API 404、运行用户、单应用 worker、运行依赖、真实 PNG 上传及文章保存读取；最后检查 SIGTERM 正常退出。成功或失败后均删除本次容器及测试卷，构建镜像保留。

`test:docker-data` 使用唯一 Compose 项目和独立临时宿主目录，不使用项目真实 `data/`。通过 API 创建含图的正常/软删除文章、服务器草稿和模板，删除并重建容器后逐条读取及恢复；随后停机生成整目录 tar 包，恢复到另一新目录并由新容器重复读取和恢复。核对全部备份文件的 SHA-256、图片字节与资源描述、来源关系和版本字段，并验证只读挂载及无权限用户明确拒绝启动。结束后清理本次容器、网络和临时数据，保留构建镜像。测试需要本机 Node/npm 依赖、Docker Compose 和 `tar`。

基础镜像固定 Node `26.15.0` 的 Bookworm slim 版本及其摘要，安装遵循现有 `package-lock.json` 和 npm `11.21.3`。构建阶段安装完整构建依赖，运行依赖阶段仅安装后端生产依赖，排除仅作为前端对等依赖引入的构建工具；保留根目录和后端工作区各自的依赖布局。运行阶段只复制编译后端、前端产物、生产依赖和启动/健康脚本。实现采用 Docker 官方的[多阶段构建](https://docs.docker.com/build/building/multi-stage/)和[执行形式启动、健康检查及停止信号](https://docs.docker.com/reference/dockerfile/)机制。
