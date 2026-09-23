# Deep Reading Skill

用 LLM 辅助深度阅读的 Claude Code / Codex skill。**笔记驱动**：读完一个单元写完笔记，它就算读过——没有单独的进度字段需要维护。

从 EPUB 一键建阅读工作区，自动合并碎片章节，四阶段按需调用（热身 → 伴读 → 笔记 → 考我）。

## 安装

```bash
git clone <repo> deep-reading-skill
cd deep-reading-skill

./install.sh                # 全局：装到 ~/.agents/skills/ + ~/.claude/skills/
./install.sh ~/my-reading   # 项目级：装到指定目录内
```

两种模式都装成同一种结构：

```
.agents/skills/deep-reading/          # 实体（Codex 的发现根）
.claude/skills/deep-reading -> ../../.agents/skills/deep-reading   # 相对软链（Claude Code 的发现根）
```

一份文件服务两个工具——两边都跟随软链，所以改 skill 只需要改一处。重复运行幂等。

依赖：Python 3（无需额外包）。

## 入口

命令层已删掉。你只需要说这几个词：

| 你说 | 发生什么 |
|------|----------|
| `开始读 <文件名>` | 章前热身 |
| `继续读` | 三行重建集：我在哪 / 我的洞在哪 / 我欠什么 |
| `整理笔记` | 写单元笔记 → **末尾必问一个问题** |
| `考我` | 2 题快检；说「深潜 / 费曼」则 3 道大题 + 严苛批改 |
| 直接贴一段书中原文 | 伴读答疑（只有原文 → 只翻译；带批注 → 翻译 + 缝合 + 审计） |
| 给一个 `.epub` 路径 | 建阅读工作区 |

skill 是**自动触发**的（描述匹配这几个词），但你也可以显式点名：Claude Code 里 `/deep-reading`，Codex 里 `$deep-reading`。

第一次用：给一个 epub 路径即可建区。

## 工作区结构

```
books/<slug>/
├── reading-chapters/          # ★ 阅读单元（rechunk 合并后）+ manifest.json
├── notes/                     # ★ 笔记 + strategy.md
│   ├── strategy.md            #   书型 / 子类型 / 等级表 / 阅读顺序 / 读书目的
│   ├── 02-chapter-one-notes.md
│   └── 09-13-数据篇-notes.md   #   一篇笔记可以覆盖一段单元
├── chapters/                  # EPUB 原始碎片（保留备用）
└── <书名>.md                  # 全书合并文件，供搜索
reading-notes/current-book.json # 指向当前书
```

## 进度模型

**进度 = 笔记。** 看一本书读到哪了：

```bash
python3 .agents/skills/deep-reading/scripts/status.py --text
```

```
📖 《什么是数学》· 16/23 已读
▶︎ 下一个：22-appendix-problems.md
🕳 未解决：1 条（最近：「为什么康托对角线法不能用于有理数？」← 07-ch01-natural-numbers-notes.md）
↩︎ 上次追问：已答 ·「…」
```

加分 `--text` 去掉则输出 JSON（`nextUnit`、`openQuestions`、`readButUnnoted` 等），供 skill 程序化使用。

没有 `reading-state.json` 要维护——早先版本的手工进度字段会漂（实测有一本停在 00/01 而笔记写到 ch09），所以那个源被删掉了。老工作区里若还留着该文件，`status.py` 会读它并与笔记**取并集**，不需要迁移。

## 笔记规格

- 命名 `notes/<单元 stem>-notes.md`；一篇覆盖多单元时用 `NN-MM-<篇名>-notes.md`
- 头部必有一行锚点：`> 对应文件：reading-chapters/07-ch01-natural-numbers.md`（合并笔记用 `> - ` 逐条列出）
- 三级深度：🔴 全套六段 / 🟡 精简四段 / 🟢 只写「带走 N 句话」
- 固定节 `## 还没搞懂的`（`- [ ]` 未解决 / `- [x]` 已解决）——**卡点的落点**
- 每次写完笔记末尾必问一个问题；答上来的勾选并附答案，答不上来的留 `- [ ]`

完整规格见 `skills/deep-reading/notes.md`。

## 设计理念

**默认是扫雪车，不是审讯官。** 帮用户扫清障碍，不主动追问。唯一例外：每次整理笔记收尾必问一个问题——一次低成本、必然发生的挑战，而不是一个可能永远不触发的阶段。

**等级只服务两件事**：阅读顺序（依赖链）、笔记深度。没有门禁——🔴 不等于「必须做深潜」。

**深潜是按需的。** 它曾经是「🔴 章节必经的第四阶段」，但那个自动触发器和真实需求不符（觉得这章读虚了才该考我）。触发器删了，出题 + 严苛批改的能力一字未删。

**rechunk 做粗筛，LLM 做裁决。** 正则检测章节边界，LLM 审核分组是否语义合理。不把判断力编码进 Python。

**专业书有专门模式。** init 判定子类型 `technical` 后各阶段附加专门提示（数据流优先、术 vs 道、今日现状等）。详见 `skills/deep-reading/technical-books.md`。

## 文件说明

```
skills/deep-reading/
├── SKILL.md              # 闸门 + 共享规则 + 路由
├── stages.md             # 阶段细节：初始化 / 热身 / 伴读 / 快检 / 深潜 / 重启
├── notes.md              # 笔记规格
├── technical-books.md    # 专业书模式参考
└── scripts/
    ├── unpack_epub.py    # EPUB → markdown + book.json
    ├── rechunk.py        # 碎片合并为章节粒度
    └── status.py         # 进度与卡点报告（「继续读」的引擎）
install.sh
```
