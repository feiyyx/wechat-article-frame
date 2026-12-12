# Node 26 升级验证与回退

2026-12-12 在 macOS arm64 的独立代码副本中选择 Node 26.15.0、npm 11.21.3。Docker 使用 `node:26.15.0-bookworm-slim`，镜像索引摘要为 `sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f`。本机二进制与官方 SHASUMS256 一致，容器内 npm 也是 11.21.3。未修改系统默认 Node。

## 兼容性结果

| 检查 | 独立检出实测结果 |
| --- | --- |
| 干净安装 | `npm ci --no-audit --no-fund` 按现有依赖锁定版本安装 1503 个包。npm 对部分间接依赖给出弃用和安装脚本提示，未扩大安装权限 |
| `npm run check` | 以 `64be17c` 为验证基线，更新运行版本配置、统一交稿结构声明格式和测试监听生命周期后，前端 556 项、后端 197 项通过 |
| `npm run build` | Webpack 和 Egg 构建成功。入口体积仍触发提示，单独测量首页和编辑器的可用时间 |
| 自建镜像 | `npm run test:docker -- --skip-build --image wechat-article-frame:roadmap-t01` 通过，涵盖同源资源、非 root、单进程写入、Sharp 上传、保存和正常停止 |
| 数据卷 | 对同一镜像运行 `npm run test:docker-data -- --skip-build --image wechat-article-frame:roadmap-t01`，Compose 重建、软删除及恢复、新目录恢复的 SHA-256 和权限失败路径通过 |
| 跨版本 | 用 Node 20 上的 `backend/test/helpers/archive.cjs` 生成 4234 字节 v1 ZIP。旧 `c26` 镜像导入，停机复制到另一目录，新镜像读回并重新导入原 ZIP，再用第三份副本回退到旧镜像。三轮读取正文、修订号和 874 字节 PNG 均匹配 |

首次运行出现 3 个 `ECONNRESET`，都发生在并发草稿、模板写入测试。Egg Mock 复用同一个 HTTP 服务，Supertest 在第一个请求完成时关闭了它。并发测试现在主动在回环地址的临时端口监听，等待所有并行请求结束再关闭。保留原来的并发调用和状态码、修订号断言，无需重试绕过。这项修改只作用于测试。

## 复测与回退

1. 在独立目录检出升级后的版本，按 `.nvmrc` 选择 Node，确认 npm 版本。运行 `npm ci`、`npm run check`、`npm run build`。用独立镜像标签运行 `npm run test:docker` 和 `npm run test:docker-data`。
2. 升级前记录旧提交、旧镜像 ID 和运行用户。按 [Docker 备份说明](../DOCKER.md)停止所有写入并备份整个目录。在新目录恢复副本，将 `DATA_PATH` 指向此副本，`APP_IMAGE` 指向新镜像，在不同的本机端口运行 `docker compose up --detach --no-build`。核对文章、草稿、模板、图片及旧文档包导入。
3. 若需回退，先 `docker compose down`，保留升级后产生的内容。把升级前备份解到另一个空目录，切回旧镜像 ID 对应的标签，重新设置 `DATA_PATH` 和 `APP_IMAGE` 后启动。开发环境另行检出旧提交，执行 `nvm install`、`nvm use` 和 `npm ci`，由旧提交的环境配置和锁文件恢复依赖。
4. 旧程序不展示新功能的交稿记录。回退前单独保留升级后的整目录备份和新文章 ZIP。勿将两套服务接到同一写入目录。
