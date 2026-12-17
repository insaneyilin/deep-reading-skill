import { useState } from "react";
import {
  BookOpen,
  ChevronRight,
  FilePenLine,
  Plus,
  Search,
  X,
  Compass,
  History,
  MessagesSquare,
} from "lucide-react";
import { chapterList, lastChapter, unitLabel, flatten, MAP, newMaterial, isBookNote, type Book, type Toc } from "./data";

type Props = {
  book: Book;
  path: string;
  close: () => void;
  go: (path: string, fragment?: string) => void;
  resume: () => void;
  create: () => void;
};
export default function Library({
  book,
  path,
  close,
  go,
  resume,
  create,
}: Props) {
  const [search, setSearch] = useState("");
  const files = book.files;
  const map = book.map;
  const chapters = map && chapterList(map);
  const archived = map?.stations.filter((s) => !chapters?.includes(s)) ?? [];
  function entry(p: string, label: string, fragment = "") {
    return (
      <button
        key={p + fragment + label}
        className={"entry " + (path === p ? "here" : "")}
        onClick={() => go(p, fragment)}
      >
        {label}
      </button>
    );
  }
  function tree(nodes: Toc[]) {
    return nodes.map((n, i) => (
      <div className="branch" key={i}>
        {n.children.length ? (
          <details open={n.children.some((c) => c.file === path)}>
            <summary>
              <ChevronRight size={14} />
              {n.title}
            </summary>
            {n.file && entry(n.file, "阅读本节", `L${n.line || 1}`)}
            {tree(n.children)}
          </details>
        ) : n.file ? (
          entry(n.file, n.title, `L${n.line || 1}`)
        ) : (
          n.title
        )}
      </div>
    ));
  }
  const filtered = files.filter(
    (f) =>
      f.path !== "overview.md" && f.path !== "TOC.md" && f.path !== "START.md",
  );
  const visible = !map?.chapters ? filtered : filtered.filter(f => !archived.some(s =>
    s.note === f.path || s.updates?.some(u => u.discussion === f.path)));
  const bookNotes = map?.chapters ? visible.filter(f => isBookNote(f.path)) : [];
  const notes = visible.filter(f => f.path.startsWith("notes/") && !bookNotes.includes(f));
  const rows = filtered
    .filter((f) => !f.path.startsWith("source/"))
    .map((f) => ({ file: f.path, title: f.title, line: 1 }))
    .concat(
      flatten(book.toc).flatMap((t) =>
        t.file ? [{ file: t.file, title: t.title, line: t.line || 1 }] : [],
      ),
    );
  const matches = rows.filter((f) =>
    (f.title + " " + f.file)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <nav className="library" aria-label="阅读目录">
      <div className="panelHead">
        <strong>目录</strong>
        <button aria-label="收起目录" title="收起目录" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className="navScroll">
        <div className="identity">
          {book.cover && (
            <img
              src={"/api/asset?path=" + encodeURIComponent(book.cover)}
              alt=""
            />
          )}
          <div>
            <b>{book.title}</b>
            <small>{book.author}</small>
          </div>
        </div>
        <label className="search">
          <Search size={16} />
          <input
            aria-label="搜索目录和文件"
            type="search"
            placeholder="搜索目录和文件"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {search.trim() ? (
          <>
            {!matches.length && <p>未找到匹配项</p>}
            {matches.map((f, i) => (
              <div key={i}>{entry(f.file, f.title, "L" + f.line)}</div>
            ))}
          </>
        ) : (
          <>
            {book.reading?.path && (!map?.chapters || lastChapter(book)) && (
              <button className="resume" onClick={resume}>
                <History size={15} />
                继续上次阅读
              </button>
            )}
            {map?.chapters && chapters ? <>
              <h2><BookOpen size={15} />章节精读</h2>
              <div className="mapIndex">
                {entry(MAP, "全书目录")}
                {chapters.map((s) => entry(s.guide, `${unitLabel(book, s.id)}　${s.title}`))}
              </div>
              <details>
                <summary><ChevronRight size={14} />原始材料</summary>
                {tree(book.toc)}
              </details>
              {!!archived.length && <details>
                <summary><ChevronRight size={14} />旧专题归档</summary>
                {files.some((f) => f.path === "overview.md") && entry("overview.md", "旧版导览")}
                {filtered.filter(f => f.path.startsWith("personal/")).map(f => entry(f.path, f.title))}
                {archived.map(s => entry(s.guide, s.id + " · " + s.title))}
                {filtered.filter(f => archived.some(s => s.note === f.path ||
                  s.updates?.some(u => u.discussion === f.path))).map(f => entry(f.path, f.title))}
              </details>}
            </> : <>
            <h2>
              <Compass size={15} />
              阅读地图
            </h2>
            {map && (
              <div className="mapIndex">
                {entry(MAP, "全书路线")}
                {map.stations.map((s) =>
                  entry(
                    s.guide,
                    `${s.id} · ${s.title}${s.ready ? "" : " · 待展开"}`,
                  ),
                )}
              </div>
            )}
            {files.some((f) => f.path === "personal/interview.md") &&
              entry("personal/interview.md", "读前访谈")}
            <details open={!map}>
              <summary>
                <ChevronRight size={14} />
                全部阅读材料
              </summary>
              {files.some((f) => f.path === "overview.md") &&
                entry("overview.md", "全书导览")}
              {filtered
                .filter(
                  (f) =>
                    (f.path.startsWith("personal/") &&
                      f.path !== "personal/interview.md") ||
                    (f.path.startsWith("guides/") &&
                      !map?.stations.some((s) => s.guide === f.path)),
                )
                .map((f) => entry(f.path, f.title))}
            </details>
            <h2>
              <BookOpen size={15} />
              原书目录
            </h2>
            {tree(
              book.toc.length === 1 && book.toc[0].children.length
                ? book.toc[0].children
                : book.toc,
            )}
            </>}
            {filtered.some((f) => f.path.startsWith("companion/")) && (
              <details>
                <summary>
                  <ChevronRight size={14} />
                  配套源码
                </summary>
                {filtered
                  .filter((f) => f.path.startsWith("companion/"))
                  .map((f) => entry(f.path, f.path.slice(10)))}
              </details>
            )}
            {bookNotes.length > 0 && <>
              <h2><BookOpen size={15} />全书笔记与回顾</h2>
              {bookNotes.map(f => entry(f.path, f.title))}
            </>}
            <h2>
              <FilePenLine size={15} />
              {map?.chapters ? "章节笔记" : "个人笔记"}
              <button onClick={create} aria-label="新建笔记" title="新建笔记">
                <Plus size={16} />
              </button>
            </h2>
            {notes.map((f) => {
                const s = map?.stations.find((x) => x.note === f.path);
                return entry(
                  f.path,
                  s
                    ? `${unitLabel(book, s.id)} · ${f.title}${newMaterial(s) ? " · 有新材料" : ""}`
                    : f.title,
                );
              })}
            {!notes.length && (
              <small>暂无已整理的笔记</small>
            )}
            {visible.some((f) => f.path.startsWith("discussions/")) && (
              <h2>
                <MessagesSquare size={15} />
                讨论纪要
              </h2>
            )}
            {visible
              .filter((f) => f.path.startsWith("discussions/"))
              .map((f) => entry(f.path, f.title))}
          </>
        )}
      </div>
    </nav>
  );
}
