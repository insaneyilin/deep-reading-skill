import type { Anchor } from "./anchors";

export type Annotation = Anchor & {
  stationId?: string;
  id: string;
  path: string;
  bookId: string;
  kind: string;
  revision: string;
  comment: string;
  updatedAt: string;
};
export type Page = {
  path: string;
  text: string;
  revision: string;
  anchors: Record<string, number>;
};
export type Entry = { title: string; path: string };
export type Toc = {
  title: string;
  file?: string;
  line?: number;
  children: Toc[];
};
export type Station = {
  id: string;
  title: string;
  summary: string;
  guide: string;
  note: string;
  sources: { path: string; line: number; label: string }[];
  next: { id: string; reason: string }[];
  updates?: {
    id: string;
    text: string;
    discussion: string;
    question?: string;
  }[];
  notedUpdates?: string[];
  ready: boolean;
  hasNote: boolean;
};
export type ReadingMap = {
  title: string;
  intro: string[];
  recommended: string;
  reason: string;
  stations: Station[];
};
export const MAP = "@map";
export function home(book: Book) {
  return book.map
    ? MAP
    : book.files.some((f) => f.path === "overview.md")
      ? "overview.md"
      : "TOC.md";
}
export function stationFor(book: Book, path: string) {
  return book.map?.stations.find((s) => s.guide === path);
}
export function belongs(a: Annotation, s: Station) {
  return a.stationId === s.id || (!a.stationId && a.path === s.guide);
}
export function newMaterial(s: Station) {
  return s.hasNote && s.updates?.some((u) => !s.notedUpdates?.includes(u.id));
}
// Only a confirmed discussion can cover a particular revision of an annotation.
export function discussionCoverage(text: string, station: string) {
  const covered = new Set<string>();
  for (const row of text.split('\n')) {
    const match = row.match(/^<!-- deep-read:discussed (\S+) (\S+) (\S+) -->$/);
    if (match?.[1] === station) covered.add(`${match[2]}@${match[3]}`);
  }
  return covered;
}
export type Book = {
  map?: ReadingMap | null;
  mapError?: string;
  finished?: string[];
  title: string;
  language?: string;
  author: string;
  bookId: string;
  cover: string | null;
  toc: Toc[];
  files: Entry[];
  annotations: Annotation[];
  reading: { path?: string; scroll?: number; stationId?: string };
};
export class RequestError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  endpoint: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const r = await fetch("/api/" + endpoint, {
    cache: "no-store",
    keepalive: endpoint === "reading",
    method,
    headers: { "X-Deep-Read": "1", "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!r.ok)
    throw new RequestError(
      r.status,
      r.status === 409
        ? "磁盘内容已变化，请先对照最新版本。"
        : r.status === 404
          ? "找不到对应文件。"
          : `请求失败（${r.status}），请检查本地服务。`,
    );
  return r.json();
}
export const getPage = (path: string) =>
  api<Page>("file?path=" + encodeURIComponent(path));
export function kind(path: string) {
  if (path === MAP) return "阅读地图";
  if (path === "personal/interview.md") return "读前访谈";
  if (path.startsWith("source/")) return "原书";
  if (path.startsWith("notes/")) return "个人笔记";
  if (path.endsWith(".py")) return "配套源码";
  if (path === "overview.md") return "全书导览";
  if (path.startsWith("personal/")) return "与我有关";
  if (path.startsWith("discussions/")) return "讨论纪要";
  return "AI 导读";
}
type Checked = Annotation & { stale?: boolean };

// A list selection ending in a newline may have been anchored to the whole list.
function refineListRange(a: Checked, doc?: Page): Checked {
  if (a.stale || !doc || a.precision !== "block") return a;
  const line = doc.text.split("\n")[a.start[0] - 1];
  const quote = a.exact.trimEnd();
  if (!quote || !line?.match(/^\s*\d+[.)、]\s+/u) || !line.endsWith(quote))
    return a;
  const at = line.length - quote.length;
  if (!/^\s*\d+[.)、]\s+$/u.test(line.slice(0, at))) return a;
  const col = Array.from(line.slice(0, at)).length + 1;
  return {
    ...a,
    exact: quote,
    start: [a.start[0], col],
    end: [a.start[0], col + Array.from(quote).length],
    precision: "exact",
  };
}

export function serialize(
  book: Book,
  items: Checked[],
  docs: Map<string, Page>,
) {
  const parts = items.map((item, i) => {
    const a = refineListRange(item, docs.get(item.path));
    const location = a.stale
      ? `来源版本已变或文件不可用，待核对位置：${a.path}`
      : `@${a.path}:${a.start.join(":")}-${a.end.join(":")}`;
    const id = a.stationId || stationFor(book, a.path)?.id;
    const station = id ? ` · 站点 ${id}` : "";
    return `## ${i + 1} · ${a.id} · ${kind(a.path)}${station}\n${/\s/.test(a.path) ? "`" + location + "`" : location}${a.precision === "block" ? "（块级定位）" : ""}\n${a.exact
      .split("\n")
      .map((row) => "> " + row)
      .join("\n")}\n\n我的批注：${a.comment || "（仅划线）"}`;
  });
  return `# 阅读讨论：《${book.title}》\n工作区：${book.bookId}\n\n${parts.join("\n\n")}`;
}
export function flatten(nodes: Toc[]): Toc[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}
