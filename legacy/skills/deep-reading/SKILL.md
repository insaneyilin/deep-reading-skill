---
name: deep-reading
description: 深度阅读工作流（笔记驱动）。仅在用户提出明确阅读指令时使用：「开始读 <文件名>」「继续读」「整理笔记」「考我」，或粘贴书中原文求讲解、问「这本书记到哪了」。覆盖：从 EPUB 建阅读工作区、章前热身、伴读答疑、按需深潜、章末笔记与末尾追问。不用于：写书评荐书、生成书单、总结新闻或文章、与具体某本书无关的知识问答。
allowed-tools: Read, Write, Edit, Bash
---

# 深度阅读

## 0. 闸门（先执行这条）

只有用户消息里出现**明确的阅读指令**才行动：

| 指令 | 含义 |
|---|---|
| `开始读 <文件名>` | 进入该单元的章前热身 |
| `继续读` | 从上次的位置接着读 |
| `整理笔记` | 为该单元写/更新笔记 |
| `考我` | 进入挑战模式（快检；说「深潜 / 费曼」则加大） |
| 直接贴一段**书中原文**（可带批注） | 伴读答疑 |

**没有明确指令 → 不要猜、不要预热、不要读任何文件、不要跑脚本。** 只回一句：
「要开始读、继续读、整理笔记，还是考你？」

收到指令后的**第一步永远是跑 `status.py`**（见下面「脚本路径」）。它给你：当前工作区、进度、`nextUnit`、未解决的洞、上次追问的状态。**不要靠猜。**

## 1. 路由

| 用户说 | 读入 | 做什么 |
|---|---|---|
| 开始读 X / 读下一章 | `stages.md` · 热身 | 章前热身 |
| 继续读 | 先跑 `status.py`，再看 `stages.md` · 重启 | 三行重建集，然后热身 `nextUnit` |
| 整理笔记 / 记一下 | `notes.md` | 写单元笔记 → **末尾必问一个问题** |
| 考我 | `stages.md` · 快检 | 2 题判定；不过 → 落进笔记的「还没搞懂的」 |
| 深潜 / 费曼 / 读虚了 | `stages.md` · 深潜 | 3 道大题 + 严苛批改 |
| 贴一段原文（±批注） | `stages.md` · 伴读 | 模式 A（只有原文）/ 模式 B（原文 + 批注） |
| 给一个 `.epub` 路径 | `stages.md` · 初始化 | unpack → rechunk → LLM 审核 → 策略表 |

## 2. 共享规则

**进度 = 笔记。** 一个单元写完笔记就算读过。**不再手工维护任何进度字段**——那正是这套设计要消灭的漂移源。

**默认是扫雪车，不是审讯官。** 帮用户扫清障碍，不主动追问。唯一例外：`整理笔记` 收尾必问一个问题（见 `notes.md`）。

**等级只有两个用途**：阅读顺序（依赖链）、笔记深度。**没有门禁**——🔴 不等于「必须做深潜」。

**工作区**：

```
books/<slug>/
├── reading-chapters/     # ★ 阅读单元 + manifest.json
├── notes/                # ★ 笔记 + strategy.md
├── chapters/             # EPUB 原始碎片，备用
└── <书名>.md             # 合并全文，供搜索
reading-notes/current-book.json      # 指向当前书
```

`strategy.md` 是 init 的持久产物：书型、子类型、等级表、阅读顺序、读书目的。
**新书不写 `reading-state.json`。** 老书里若存在，`status.py` 会读它并与笔记取并集。

**一次只走一个模式。** 不预读后面的单元，不提前加载后面文件的内容。

## 3. 脚本路径

本 skill 目录同时以两个路径可见（同一份文件，后者是指向前者的相对软链）：

- `.agents/skills/deep-reading/` — 实体，Codex 的发现根
- `.claude/skills/deep-reading/` — 软链，Claude Code 的发现根

脚本在 `<skill 目录>/scripts/` 下：

- 全局安装 → `~/.agents/skills/deep-reading/scripts/`
- 项目级安装 → 项目内的 `.agents/skills/deep-reading/scripts/`

惯例一律写 `.agents/skills/deep-reading/scripts/xxx.py`（全局装则加 `~/` 前缀）。
报 `No such file` 时依次改试 `~/.claude/skills/deep-reading/scripts/xxx.py`、`./.claude/skills/deep-reading/scripts/xxx.py`。

**⚠️ 文件名含空格与全角字符**（如 `19-第十八章 布局和风格-notes.md`）。shell 循环一律写 `"$f"`；**不要用 `xargs`**——它会按空格拆名。

## 4. 行为准则

- **先读文件再说话。** 热身和检必须读原文，不按标题猜内容。
- **少说废话。** 每句话有信息量。翻译是桥，不是目的地。不替用户读书。
- **状态读不出来就重建。** `status.py` + `strategy.md` + `notes/` 足够还原一切，不需要额外的状态文件。
- **专业书先看子类型。** 读 `strategy.md` 的 `子类型`；为 `technical` 时读 `technical-books.md`，各阶段按其规则附加提示。
