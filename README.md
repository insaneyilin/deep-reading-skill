# Deep Read

旧版 Skill、安装脚本及使用说明已归档到 [legacy/](legacy/README.md)。当前版本入口为 [deep-read](skills/deep-read/SKILL.md)。

Deep Read 是一个本地优先的 AI 深度阅读工作台。围绕一份或一组材料，读者可以按原书目录阅读生成的章节精读稿，随时回查原段，划线批注，与外部 Agent 讨论，再将收获整理成可回溯的 Markdown 笔记。网页本身不调用模型。

deep-reading-skill 的定位可以分为三个阶段：

第一阶段，生成式阅读。 AI 帮助我更高效地理解一本书。

第二阶段，讨论式学习。 AI 围绕我的疑问、经验和联想，帮助我深化理解，形成个人认知。

第三阶段，研究式写作。 AI 站在专业作者的视角，将原书、个人认知和外部知识重新组织，沉淀为具有长期价值的技术文章。

## 材料来源与 Adapter

一次阅读可以围绕一本电子书、一份 PDF、一个 GitHub 仓库，或一组相关文档展开。每种来源由对应的适配器（Adapter）转换为[统一阅读工作区](docs/WORKSPACE.md)，保留材料结构和原文位置。工作台与伴读 Agent 都基于这个工作区开展阅读，不必为每种格式重新设计批注、讨论和笔记流程。

**当前内置 EPUB Adapter**，可附带配套 Python 源码。PDF、GitHub 仓库和文档集是可扩展的输入来源，尚未内置对应的导入器。

## 快速启动（以 EPUB 为例）

在项目根目录运行。需要 Node.js 22.12+、npm、Python 3.11+ 和 uv。服务依赖 POSIX 文件接口，当前在 macOS 验证。

```bash
npm ci
npm run build
uv run --locked import_book.py "$HOME/Books/example.epub" workspaces/demo
uv run --locked server.py workspaces/demo --port 5218
```

将 EPUB 路径替换成自己的书。导入仅执行一次，目标目录必须不存在；可以追加 `--code /path/to/code` 保存配套 Python 源码快照。日常使用只运行最后一条命令。前端有改动时重新构建。

浏览器打开 <http://127.0.0.1:5218/>。没有阅读地图时可以直接读原书。服务只监听本机，请勿公开部署含私人资料的工作区。

## 伴读流程

1. 让外部 Agent 读取 [伴读 Skill](skills/deep-read/SKILL.md) 和工作区 `START.md`，按原书目录建立全书章目，生成第一章精读稿。
2. 从全书目录进入精读稿，按小节阅读和批注。点击出处可查原始材料。后续章节按需复制生成请求，交给 Agent 后返回网页刷新。
3. 章末复制本章讨论请求到聊天。默认附上本章批注，已勾选时只附本章选中项。只讨论时不写文件。
4. 在同一会话里复制整理或更新笔记请求。Agent 整理章节笔记时一并保存实际讨论，按版本关联已讨论的批注。熟悉的章节可跳过精读和讨论，直接整理。已读仍由读者标记。
5. 随时可从全书目录进入「全书收尾」，不要求读完全部章节。旧专题工作区可继续使用，按章迁移后原有专题放在「旧专题归档」。

### 全书收尾

- **永久笔记**。选「全书一篇」或「自定义分卷」，按目录序号填写各卷结束章，省去末章。例如 16 章的书填写 `3,7,10`，对应 1～3、4～7、8～10、11～16 章。分卷设置只保存在当前浏览器，按书和章序区分。预览并复制请求给 Agent，按 [全书规范](skills/deep-read/BOOK.md) 核查资料、跨章重写、审稿，保存至 `notes/永久笔记/`。
- **个人阅读回顾**。单独复制回顾请求，围绕阅读动机、主线、新认识与具体收获写入 `notes/阅读回顾.md`。可选加上今后的判断和行动。
- **导出**。Agent 写完后刷新网页。已保存的永久笔记、个人回顾及旧版 `notes/book.md` 可直接阅读、单篇下载或在浏览器本地打包为 ZIP。导出使用磁盘现有内容，不重新生成。切换分卷不会清理旧文件，批量导出包含列表中的全部版本。

Agent 更新地图时使用 [地图约定](skills/deep-read/MAP.md)。校验现有地图：

```bash
uv run --locked python check_map.py workspaces/demo
```

## 项目结构

| 路径 | 内容 |
|---|---|
| `src/` | React + TypeScript 阅读界面、选段定位与地图 |
| `import_book.py` | EPUB Adapter：生成阅读单元、资源、目录与来源映射 |
| `server.py` | FastAPI 本机服务与文件读写 |
| `check_map.py` | 地图校验与候选版本发布 |
| `skills/deep-read/` | 伴读、讨论交接、导读和笔记写作规范 |
| `test_*.py`、`tests/` | Python 单元测试与 Playwright 浏览器测试 |
| `docs/` | 产品设计、工作区协议与试读记录 |

历史资料：[产品设计](docs/PRODUCT.md) · [阅读地图](docs/READING-MAP.md) · [工作区协议](docs/WORKSPACE.md) · [试读样例](docs/PILOT.md)。若历史设计与现状不同，当前操作以本页与 Skill 为准。

## 测试

首次运行浏览器测试前先安装项目依赖和 Chromium。浏览器测试使用临时工作区和本机端口 `5228`，无需个人书库。

```bash
uv run --locked python -m unittest -v
npm run build
npx playwright install chromium
npm test
```

## 数据与版本管理

Git 管理程序、依赖锁文件、测试、文档和 Skill。请将原始材料、导入结果和个人笔记保存在仓库外或已忽略的 `workspaces/` 下。自定义输出目录不会自动被 Git 忽略。**阅读工作区需独立备份**，包括原始材料、批注、讨论、笔记和阅读状态。不要提交私人资料或凭据。
