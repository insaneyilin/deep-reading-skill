# 读写约定 · map.json v1

以工作区根目录为基准，UTF-8 JSON。以下是字段范例，示例文字和空路径需替换，不能当作真实记录。每个站点可有多个来源和去向。`id` 是稳定字符串，不复用、不随推荐顺序改变。

```json
{
  "version": 1,
  "bookId": "复制 book.json 中的完整 bookId",
  "title": "整本书提出的问题",
  "intro": ["全书的动机", "贯穿各章的取舍"],
  "recommended": "01",
  "reason": "这一站与访谈或讨论中的具体问题有什么关系",
  "stations": [{
    "id": "01", "title": "本站的问题", "summary": "为什么值得读",
    "guide": "guides/01-topic.md", "note": "notes/topics/01-topic.md",
    "sources": [{"path":"source/001-topic.md", "line":1, "label":"章名与可见小标题"}],
    "next": [], "updates": [], "notedUpdates": []
  }]
}
```

- `next` 项：`{"id":"02","reason":"要检验上一步的哪项假设"}`。目标必须存在，前项优先；允许回访，无门禁。
- `updates` 按时间追加：`{"id":"q07-close1","text":"讨论后补充的区别与依据","question":"仍然未决的问题","discussion":"discussions/q07.md"}`。仅未决时写 question，先确保纪要已落盘。续谈解决后更新旧条目的未决状态，另记新 ID，不抹去纪要。未完成的检查点不是确认立场。
- 读者回应并确认收尾后，在关联的讨论 Markdown 末尾，每条实际谈过的批注单独写一行 `<!-- deep-read:discussed 站点ID 批注ID updatedAt -->`。将三个占位符替换为实际值，时间原样取自本次讨论对应的 annotations/<批注ID>.json；核对评论内容未在讨论期间变化。只复制、仅提到或仍未展开的不标。读者明确保留异议也算讨论过，不表示认同。旧版本标记保留，后改的批注重新提示。无批注但有实质讨论时，写确认纪要与 updates，不编造 ID。无需为转录标记修改原书或批注。
- `notedUpdates` 是已用于个人笔记的更新 ID 列表。永远不把运行时 `ready`、`hasNote`、已读或其他自造字段写回地图。guide、note 路径各自唯一。未生成站点保留 guide 路径，不写假正文。首次发布时推荐站应可读；讨论后的新推荐可以指向待展开站点。
- 普通阅读与讨论只用正文段落标题指路。Markdown 引用示例：`[第 1 章 · 小标题](../source/001-topic.md#L12)`；锚点从真实文件取。个人笔记下的相对链接需多返回一层。旧页面与已批注的文章不可静默覆盖。
- 校验失败不替换地图；保留草稿，修复后重试。原文、网页手改与既有批注优先，不根据会话中记忆覆盖较新的磁盘内容。
