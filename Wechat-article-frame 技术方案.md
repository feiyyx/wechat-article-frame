# Wechat\-article\-frame 技术方案



# 背景

现有公众号助手虽然能够接收带格式的 HTML 内容，但日常编辑操作不够顺手，预览还需要下发到微信公众号并使用手机查看，导致排版、修改和检查之间的反馈周期过长。

本项目希望提供一个面向公众号文章创作的可视化富文本编辑器，让用户在同一界面完成内容编辑、模板复用、文章保存与读取，以及接近公众号阅读体验的手机预览。 

# 目标

首版完成后，用户应当能够走通以下流程：

> 新建或打开文章 → 粘贴带格式的内容 → 编辑与排版 → 应用或保存模板 → 手机预览 → 保存文章 → 复制带格式的正文到公众号编辑器。
> 
> 



# 方案

## 整体架构

- 分为 frontend/ 与 backend/ 文件夹

- 其中：

    - Node 版本在 v20\.20\.2

    1. Frontend 用 typescript \+ vue3 \+ pinia \+ vue router \+ scss \+ webpack5 \+ TinyMCE（富文本编辑器）

    2. backend 用 typescript \+ eggts

    3. 最后要能使用docker部署成一个镜像，并且文章可以保存在本地



## 前端架构

- 可以使用webpack5打包到 backend/dist/ 目录下

- 使用 \<page\>\.tsx来承载页面，并且使用 \<page\>\.store\.ts 来存储hook和业务代码，用来处理页面里的业务逻辑，使用\<page\>\.scss来写样式代码，最后可以import通过引入tsx（整体类似React写法）

- src/下的架构分为 store、page、component和router

- component下分为如下组件模块：

    1. 页面通用UI框架

        1. 使用 `vue3-element-admin` 框架（Vue 3 版本，2026-10-08 确认）

    2. 富文本编辑

    3. 预览组件（可以适配不同机型）

- page下目前可以分为如下页面，同时也放入框架的左边tab里可以切换：

    - 主页（可在这里选择是进入文章list页面/模板list页面/写文章）

    - 文章list页面

        - 增删改查功能

    - 编辑页面（兼容模板）

        - 读写功能

    - 预览页面（兼容模板）

        - 只读功能

    - 模板list页面

        - 增删改查功能



## 后端架构

- Eggts 要使用注入依赖，以及参数校验，方便开发与输入

- 根据 eggts 的结构，采用传统的 CBS 层，其中

    - Controller 层作为路由层，负责接受数据，并将数据传入 Business层进行处理，保留一个main.ts来渲染前端页面

    - Business 层作为业务层，负责处理从Controller层以及Service层来的数据

    - Service层作为接口层，负责后端对外部接口的接入

- Controller 层根据前端需求来分配接口与路由还有数据

- Business 层根据需求来处理业务数据





# 测试计划

- 前端：

    - 单元测试

- 后端：

    - 单元测试

    - 接口测试



# 




