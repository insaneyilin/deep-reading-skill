import { useState } from "react";
import { Copy, Download, FileText } from "lucide-react";
import { chapterList, getPage, isBookNote, permanentDir, reflectionPath, type Book, type Entry } from "./data";

function volumes(count: number, cuts: string | null) {
  const ends = cuts === null ? [] : cuts.trim().split(/[,，、]/).map(s =>
    /^\d+$/.test(s.trim()) ? Number(s) : NaN);
  if (ends.some((n, i) => !Number.isInteger(n) || n <= (ends[i - 1] ?? 0) || n >= count))
    return [];
  return [...ends, count].map((end, i) => {
    const start = (ends[i - 1] ?? 0) + 1;
    const range = start === end ? `第${end}章` : `第${start}至${end}章`;
    const file = ends.length ? `第${String(i + 1).padStart(2, "0")}卷-${range}` : "全书";
    return { range, path: permanentDir + file + ".md" };
  });
}

function bookRequest(plan: ReturnType<typeof volumes>) {
  return [
    "请按 deep-read 的 BOOK.md 和跨章成文范例完成永久笔记。站在领域专家和技术作者的视角，不局限于我的笔记，结合原书、实际讨论、专业认知和必要的外部调研，写出综合全面、通俗易懂、有具体案例的独立技术读书笔记。",
    "按 map.json 的 chapters 顺序计数，每卷独立成篇，写入以下 Markdown 文件。\n" +
      plan.map(v => `- ${v.range} → ${v.path}`).join("\n"),
    "先对照原书目录与关键段落、精读稿、章节笔记、手改、批注和可取得的真实讨论，检查遗漏、误解和跨章联系。区分书稿与二手材料。优先用公开原始论文、作者勘误或官方资料核查影响结论的缺口与时代变化，附链接和核查日期，说明未核实项。不要上传私人材料。",
    "围绕核心问题重新组织正文。保留讲透的推理、追问和反例，允许取舍、去重和改写。让关键算例贯穿相关章节，解释动机、直觉、机制、适用条件和失效原因。区分原书、研究证据、个人观点和自拟算例。保留书内定位，去掉工作区路径。",
    "成稿后独立审阅并直接修正。检查若删去导言和结尾，主体是否仍是章节拼接。复算关键数字，检查覆盖、可读性、引用和新增的专业判断。交付时说明各卷的新见解、文件与材料缺口。",
  ].join("\n\n");
}

function reviewRequest(action: boolean) {
  return [
    `按 deep-read 的 BOOK.md 个人阅读回顾部分，结合真实阅读经历写入 ${reflectionPath}。`,
    "回看我的阅读目的、批注、追问、纠正和明确反馈。用具体例子说明原先怎么想，什么改变了理解，还有什么不确定。区分我的观点和 AI 的建议，缺少依据的地方留待补充，不虚构感受或实践。",
    "## 我为什么要读这本书\n## 这本书讲了什么？\n## 这本书对我来说有哪些“新”和“异”？\n## 读完我有什么感受和收获？" +
      (action ? "\n## 读完后，哪些具体判断或行动会改变？" : ""),
    "前两项简明，后两项结合具体阅读片段充分展开。仅生成个人回顾。",
  ].join("\n\n");
}

async function download(files: Entry[], title: string) {
  const pages = await Promise.all(files.map(f => getPage(f.path)));
  let blob: Blob;
  let name: string;
  if (pages.length === 1) {
    name = pages[0].path.split("/").pop()!;
    blob = new Blob([pages[0].text], { type: "text/markdown;charset=utf-8" });
  } else {
    const { strToU8, zipSync } = await import("fflate");
    const entries = pages.map(p => [p.path.slice("notes/".length), strToU8(p.text)]);
    blob = new Blob([new Uint8Array(zipSync(Object.fromEntries(entries)))], { type: "application/zip" });
    name = title + "-全书收尾.zip";
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

type Props = {
  book: Book;
  go: (path: string) => void;
  compose: (text: string) => void;
};

export function BookFinish({ book, go, compose }: Props) {
  const chapters = chapterList(book.map!);
  const count = chapters.length;
  const key = "dr-volumes:" + book.bookId + ":" + JSON.stringify(book.map!.chapters);
  const [cuts, setCuts] = useState<string | null>(() => localStorage.getItem(key));
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plan = volumes(count, cuts);
  const files = book.files.filter(f => isBookNote(f.path));
  function request(body: string) {
    compose(`请读取当前单书工作区 START.md、book.json 与 map.json，核对 ${book.bookId}。按 deep-read 处理《${book.map!.title}》的全书收尾。\n\n${body}\n\n只写上述目标文件，已有版本先核对并保护手改，冲突时另存候选。无需补齐未读章节，不改变章节笔记、已读、地图、批注或讨论。`);
  }
  function change(value: string | null) {
    setCuts(value);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  async function save(entries: Entry[]) {
    setBusy(true);
    setError("");
    try {
      await download(entries, book.title);
    } catch {
      setError("导出失败，请刷新文件列表后重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="book-finish" className="finish" tabIndex={-1} aria-labelledby="finish-title">
      <h2 id="finish-title">全书收尾</h2>
      <div className="finishStats">
        精读稿 {chapters.filter(s => s.ready).length} / {count}　·　章节笔记 {chapters.filter(s => s.hasNote).length} / {count}
      </div>
      <p>可随时整理。将请求粘贴给伴读 Agent，完成后刷新即可阅读和导出。</p>
      <h3>永久笔记</h3>
      <div className="finishOptions">
        <label><input type="radio" name="plan" checked={cuts === null} onChange={() => change(null)} />全书一篇</label>
        {count > 1 && <label><input type="radio" name="plan" checked={cuts !== null} onChange={() => change(String(Math.floor(count / 2)))} />自定义分卷</label>}
      </div>
      {cuts !== null && <>
        <label htmlFor="volume-ends">在哪些章后分卷？</label>
        <input id="volume-ends" type="text" value={cuts} onChange={e => change(e.target.value)}
          aria-invalid={!plan.length} aria-describedby="volume-help volume-list" />
        <small id="volume-help">用逗号分隔章号，最后一卷自动延伸到第 {count} 章。</small>
        <div id="volume-list" aria-live="polite">
          {plan.length ? plan.map((v, i) => <span key={v.path}>卷 {i + 1} · {v.range}</span>) :
            <strong>请按升序填写 1 到 {count - 1} 的整数，不能重复。</strong>}
        </div>
      </>}
      <button className="primary" disabled={!plan.length} onClick={() => request(bookRequest(plan))}>
        <Copy size={15} />复制永久笔记请求
      </button>
      <h3>个人阅读回顾</h3>
      <p>回顾阅读动机、全书主线、新认识与具体收获。</p>
      <label><input type="checkbox" checked={action} onChange={e => setAction(e.target.checked)} />补充今后会改变的判断或行动</label>
      <button onClick={() => request(reviewRequest(action))}><Copy size={15} />复制阅读回顾请求</button>
      {files.length > 0 && <>
        <h3>已保存的全书笔记与回顾</h3>
        {files.map(f => <div key={f.path} className="finishFile">
          <button onClick={() => go(f.path)}><FileText size={15} />{f.title}</button>
          <button disabled={busy} onClick={() => save([f])} aria-label={`导出 Markdown · ${f.title}`}>
            <Download size={15} />Markdown
          </button>
        </div>)}
        {files.length > 1 && <button disabled={busy} onClick={() => save(files)}>
          <Download size={15} />打包导出全部 {files.length} 份（ZIP）
        </button>}
        {error && <div role="alert">{error}</div>}
      </>}
    </section>
  );
}
