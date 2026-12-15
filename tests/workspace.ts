import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

// Small, original documents with stable Markdown line numbers for selection tests.
export async function seedWorkspace(root: string) {
  async function put(file: string, data: string | Buffer) {
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  const bookId = `sha256:${"a".repeat(64)}`;
  const toc = [
    { title: "潮汐记录", file: "source/tides.md", line: 45, children: [] },
    { title: "观测方法", file: "source/method.md", line: 3, children: [] },
    { title: "绘制曲线", file: "source/plot.md", line: 1, children: [] },
  ];
  await put("book.json", JSON.stringify({
    version: 1, bookId, toc, units: toc,
    metadata: { title: "海湾观测手册", creator: "测试编辑部", language: "zh" },
    assets: { "cover.png": "assets/chart.png" },
  }));
  await put("source/assets/chart.png", Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  ));

  const logs = (count: number) => Array.from({ length: count }, (_, i) =>
    `第 ${i + 1} 次记录：清晨沿海岸线向东行走，在堤坝标尺处记录水位和风向。\n\n`,
  ).join("");
  await put("overview.md", "# 海湾观测导览\n\n观测前的准备\n\n" +
    "一名观测员在码头架好标尺，记下了潮位。\n\n" + logs(30) +
    "详情参见[观测方法](source/method.md#L3)。\n\n" + logs(6));
  await put("source/method.md", "# 基本工具\n\n## 观测方法\n\n" + logs(24));
  await put("source/tides.md", logs(22) + "# 潮汐记录\n\n" +
    "每天校准一次测量仪。\n\n" + logs(30) +
    Array.from({ length: 11 }, (_, i) => `观测记录第 ${i + 1} 行。`).join("\n") + "\n");
  // Keep the lazy image below the restored position so decoding cannot shift the anchor.
  await put("source/plot.md", "# 绘制曲线\n\n" + logs(20) + "![示意图](assets/chart.png)\n\n" +
    logs(18) + "```js\nconst a = 1;\nconst b = 2;\nconst sum = a + b;\n```\n\n" + logs(20));
  await put("personal/interview.md", "# 观测前访谈\n\n准备问题\n\n" +
    Array.from({ length: 6 }, (_, i) => `${i + 1}. 你想从第 ${i + 1} 个测量点了解什么？`).join("\n") + "\n");

  const stations = ["校准标尺", "记录时间", "测量水位", "比较风向", "绘制曲线", "分析误差", "复查数据"]
    .map((title, index) => {
      const id = String(index + 1).padStart(2, "0");
      return {
        id, title, summary: `学习如何${title}。`, guide: `guides/${id}.md`,
        note: `notes/topics/${id}.md`,
        sources: [{ path: "source/tides.md", line: 45, label: "潮汐记录" }],
        next: index === 0 ? [{id: "02", reason: "先记录时间"}, {id: "03", reason: "直接测量"}] : [],
      };
    });
  await put("map.json", JSON.stringify({
    version: 1, bookId, title: "怎样记录海湾潮汐？", intro: ["从码头出发，熟悉测量步骤。"],
    recommended: "01", reason: "先熟悉工具。", stations,
  }));
  await put("guides/01.md", "# 校准标尺\n\n在码头检查标尺零点，参见[潮汐记录](../source/tides.md#L45)。\n");
  await put("guides/02.md", "# 记录时间\n\n使用同一时区。\n");
}
