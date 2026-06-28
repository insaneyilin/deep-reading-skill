# Deep Reading Skill

用 LLM 辅助深度阅读的 Claude Code skill。从 EPUB 一键创建阅读工作区，自动合并碎片章节，四阶段法（分诊→热身→伴读→快检）。

## 安装

```bash
git clone https://github.com/xxx/deep-reading-skill.git
cd deep-reading-skill
./install.sh                       # 安装到当前目录
./install.sh ~/my-project          # 或安装到指定项目
```

`install.sh` 将 skill 和命令文件复制到 `.claude/skills/` 和 `.claude/commands/`。重启 Claude Code 即可使用。

依赖：Python 3（无需额外包）。

## 快速开始

```
# 一键初始化：解包 + 合并 + 创建阅读工作区
/deep-reading:init-book ~/Downloads/my-book.epub
```

自动完成：解包 EPUB → 合并碎片为章节粒度 → LLM 审核分组 → 判断书型与子类型 → 输出阅读策略表。

**专业书（technical）** 会自动识别（教材、算法、框架、含大量代码/公式等），并在 init / warmup / ask / 笔记 / check 各阶段附加读法提示（依赖链、pipeline 重点、术 vs 道、今日现状等）。init 时也可直接说「这是专业书」。

然后：

```
开始读 02-chapter-one.md          # 章前 2 分钟热身
/deep-reading:ask                  # 读的过程中：卡住了问 AI，有想法跟 AI 讨论
/deep-reading:check 02-chapter-one.md  # 读完后 5 分钟快检
```

## 命令一览

| 命令 | 用途 |
|------|------|
| `/deep-reading:init-book <epub>` | 从 EPUB 创建阅读工作区 |
| `/deep-reading:init-book --book-dir <dir>` | 接入已解包的书 |
| `/deep-reading:warmup <文件名>` | 章前热身：前情提要 + 核心问题 + 术语预警 |
| `/deep-reading:ask` | 伴读：卡住了只翻译，主动讨论才审计 |
| `/deep-reading:check <文件名>` | 快检：2 道题，口头作答，只判过/不过 |
| `/deep-reading:deep-feynman <文件名>` | 深度费曼：仅 🔴 章，完整出题+批改 |

## 阅读工作区结构

```
books/my-book/
├── book.json                    # 元数据 + 原始章节目录
├── full.md                      # 全书合并文件（可全文搜索）
├── chapters/                    # 原始碎片（EPUB 内部粒度，保留备用）
├── reading-chapters/            # ★ 阅读用文件（合并后，一章一个文件）
│   ├── manifest.json            # 文件清单 + 来源映射
│   ├── 01-preface.md
│   ├── 02-chapter-one.md
│   └── ...
├── reading-state.json           # 阅读进度
└── notes/                       # 笔记 + AI 交互记录
```

## 设计理念

**AI 默认是扫雪车，不是审讯官。** 帮用户扫清阅读障碍，只在用户主动发起讨论时才挑战他的理解。每次介入必须让阅读比不用 AI 更快。

**摩擦不铺满全程，只打在要害上。** 🔴 基石章节有深度费曼选项，🟢 扫读章节直接跳过快检。一本书通常只有 20-30% 的章节需要深度磨砺。

**rechunk 做粗筛，LLM 做裁决。** 正则检测明确的章节边界，LLM 审核分组是否在语义上合理。不把判断力编码进 Python。

**专业书有专门模式。** `bookSubtype: technical` 写入 `reading-state.json`；策略表含「📘 专业书阅读提示」；笔记默认六段结构（含术 vs 道、今日现状）。详见 `skills/deep-reading/technical-books.md`。

## 文件说明

```
skills/
├── deep-reading/                # 主 skill
│   ├── SKILL.md
│   ├── technical-books.md       # 专业书模式参考（判定、各阶段提示、笔记模板）
│   └── scripts/
│       ├── unpack_epub.py       # EPUB → markdown + book.json
│       └── rechunk.py           # 碎片合并为章节粒度
├── deep-reading-init-book/      # 子命令（thin wrapper）
├── deep-reading-warmup/
├── deep-reading-ask/
├── deep-reading-check/
└── deep-reading-feynman/
commands/deep-reading/           # slash 命令（deep-reading:xxx 语法）
```
