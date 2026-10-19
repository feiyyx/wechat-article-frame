# Docker 生产运行

本镜像把前端生产产物、TinyMCE 中文资源和 Egg 后端放在一起，由同一个端口提供页面与 API。运行时不需要 Webpack 开发服务、TypeScript 加载器或另一个前端容器。

## 构建与启动

在项目根目录执行，首次构建需要访问 Docker 官方镜像与 npm registry：

```sh
docker build -t wechat-article-frame:c25 .
docker volume create wechat-article-data
docker run -d --name wechat-article-frame \
  -p 127.0.0.1:8088:7001 \
  -v wechat-article-data:/app/data \
  wechat-article-frame:c25
```

打开 [http://127.0.0.1:8088](http://127.0.0.1:8088)。这里使用 8088，以便与本项目默认的 8080 开发前端同时存在；容器内默认端口为 7001。主机端口只映射到本机地址。

```sh
docker inspect --format '{{.State.Health.Status}}' wechat-article-frame
docker logs --tail 40 wechat-article-frame
docker stop --time 15 wechat-article-frame
docker start wechat-article-frame
```

首次启动后健康状态会先显示 `starting`，随后变为 `healthy`。健康检查每 30 秒访问容器自身的 `/api/health`，校验 HTTP 状态、服务名和业务状态；单次超时 2 秒，Docker 检查超时 3 秒，启动宽限 20 秒、连续失败 3 次视为不健康。

`docker stop` 把 SIGTERM 直接发给 Node 主进程，Egg 随后停止一个应用 worker 和 agent；没有后台守护模式或 npm 包装层。应用与 agent 各保留最多 4 秒退出窗口。一个数据目录只供一个写入实例使用。

## 运行配置

| 项目 | 默认值与用途 |
| --- | --- |
| `HOST` | 容器内 `0.0.0.0`；主机访问范围由 `-p` 决定 |
| `PORT` | 容器内 `7001`，健康检查使用相同端口；改动后同时调整端口映射 |
| `DATA_DIR` | `/app/data`，文章、草稿、模板、图片以及运行日志/状态写在此目录 |
| `APP_KEYS` | 未提供时在每次生产启动生成随机签名密钥；可从运行环境注入至少 32 个字符的稳定随机值 |
| 运行用户 | `node`，UID/GID 1000；应用文件保持只读，数据目录归该用户所有 |
| worker | 固定 1 个 Egg 应用 worker；不会随 CPU 数自动增加 |

生产启动只读取进程环境，不加载开发用的 `backend/.env`。镜像和构建上下文排除用户 `data/`、日志、`.env*`、私钥、Git 记录以及本机依赖和构建产物；没有内置开发签名密钥。需要在容器重建后沿用会话签名时，通过运行环境提供 `APP_KEYS`，不要把它写入 Dockerfile。

Dockerfile 声明了 `/app/data` 数据卷，示例使用显式命名卷，避免数据只留在容器可写层。文档保存在**后端所在机器**；浏览器本机恢复快照仍在相应浏览器中。Compose、绑定目录权限以及完整备份/恢复流程由 C26 补齐，不把基本镜像启动等同于完整恢复验收。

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
npm run test:docker -- --skip-build --image wechat-article-frame:c25
```

验收脚本创建独立临时容器、自动分配本机端口并使用匿名测试卷。它检查 Docker 健康状态、页面刷新、全部前端/TinyMCE 资源、API 404、运行用户、单应用 worker、运行依赖、真实 PNG 上传及文章保存读取；最后检查 SIGTERM 正常退出。成功或失败后均删除本次容器及测试卷，构建镜像保留。

基础镜像固定 Node `20.20.2` 的 Bookworm slim 版本及其摘要，安装遵循现有 `package-lock.json` 和 npm `10.8.2`。构建阶段安装完整构建依赖，运行依赖阶段仅安装后端生产依赖，排除仅作为前端对等依赖引入的构建工具；保留根目录和后端工作区各自的依赖布局。运行阶段只复制编译后端、前端产物、生产依赖和启动/健康脚本。实现采用 Docker 官方的[多阶段构建](https://docs.docker.com/build/building/multi-stage/)和[执行形式启动、健康检查及停止信号](https://docs.docker.com/reference/dockerfile/)机制。
