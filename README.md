# Deep Read v2

本地 EPUB 阅读工作台。保留原书目录和段落定位，支持划线、批注、阅读地图、讨论交接和 Markdown 笔记。网页不内置模型；生成导读与整理笔记需要能访问同一工作区的外部 Agent。

## 快速启动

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

1. 让外部 Agent 读取 [伴读 Skill](skills/deep-read-v2/SKILL.md) 和单书目录中的 `START.md`，核对书籍后生成全书导览和读前访谈。
2. 在网页中批注访谈问题，勾选后预览并复制给 Agent，生成阅读地图和首站。待展开的站点可按需复制生成请求。返回网页时自动刷新，也可手动刷新。
3. 从站点进入原文，批注保留站点归属。将讨论请求粘贴给 Agent，按需说「保存进度」或「结束讨论」。确认后的纪要与笔记分开保存；已读状态由读者独立标记。
4. 明确要求整理时才写入个人笔记。网页编辑需手动保存；若磁盘版本变化，先保留草稿，再合并修改。

Agent 更新地图时使用 [地图约定](skills/deep-read-v2/MAP.md)。校验现有地图：

```bash
uv run --locked python check_map.py workspaces/demo
```

## 项目结构

| 路径 | 内容 |
|---|---|
| `src/` | React + TypeScript 阅读界面、选段定位与地图 |
| `import_book.py` | EPUB 转换、资源和目录索引 |
| `server.py` | FastAPI 本机服务与文件读写 |
| `check_map.py` | 地图校验与候选版本发布 |
| `skills/deep-read-v2/` | 伴读、讨论交接、导读和笔记写作规范 |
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

可选的 PCI 原书回归测试仅在指定 `DEEP_READ_PCI_DIR` 时运行。该目录需包含 `pci_book.epub` 和 `PCI_Code/`，可选 `workspace/` 用于对照历史导入结果。

## 数据与版本管理

Git 管理程序、依赖锁文件、测试、文档和 Skill。请将书稿、导入结果和个人笔记保存在仓库外或已忽略的 `workspaces/` 下。自定义输出目录不会自动被 Git 忽略。**单书工作区需独立备份**，包括原书、批注、讨论、笔记和阅读状态。不要提交私人书库或凭据。
