import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Compass,
  PanelLeft,
  NotebookPen,
  Highlighter,
  MessageSquarePlus,
  Copy,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Pencil,
  Save,
  RefreshCw,
  X,
  Trash2,
  Check,
  Type,
  Plus,
  Minus,
  PenLine,
  Eye,
  FilePlus2,
} from "lucide-react";
import Article from "./Article";
import Library from "./Library";
import { MapView, StationPanel } from "./MapView";
import { capture, locate, lineTarget } from "./anchors";
import {
  api,
  getPage,
  pageKind,
  unitLabel,
  serialize,
  home,
  MAP,
  stationFor,
  belongs,
  RequestError,
  type Annotation,
  type Book,
  type Page,
} from "./data";
import "./style.css";

const errorText = (e: unknown) =>
  e instanceof RequestError ? e.message : "无法连接本地工作区，请检查服务。";
type Place = {
  path: string;
  stationId?: string;
  fragment?: string;
  scroll?: number;
  item?: Annotation;
};
async function loadPage(book: Book, path: string): Promise<Page> {
  const s = stationFor(book, path);
  if ((path === MAP && book.map) || (s && !s.ready))
    return { path, text: "", revision: "virtual", anchors: {} };
  return getPage(path);
}
type Draft = {
  path: string;
  revision: string | null;
  text: string;
  initial: string;
};
type Pop = { a: Annotation; x: number; y: number };
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="panelHead">
        <strong id="modal-title">{title}</strong>
        <button aria-label="关闭" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Reader() {
  const [book, setBook] = useState<Book>();
  const [page, setPage] = useState<Page>();
  const [origin, setOrigin] = useState<string>();
  const [left, L] = useState(false),
    [right, R] = useState(false),
    [settings, S] = useState(false);
  const [size, setSize] = useState(
    Number(localStorage.getItem("dr-size")) || 19,
  );
  const [lineNumbers, setLineNumbers] = useState(
    () => localStorage.getItem("dr-lines") === "on",
  );
  const [error, fail] = useState(""),
    [notice, say] = useState("");
  const [editor, edit] = useState<Draft | null>(null),
    [preview, show] = useState(false),
    [conflict, changed] = useState(false);
  const [saving, busy] = useState(false),
    [newName, name] = useState<string | null>(null),
    [group, category] = useState("topics");
  const [pop, pick] = useState<Pop | null>(null),
    [form, annotate] = useState<Annotation | null>(null);
  const [selected, choose] = useState<string[]>([]),
    [clip, compose] = useState<string | null>(null);
  const [bad, setBad] = useState<string[]>([]),
    [focusId, highlight] = useState("");
  const [mobile, narrow] = useState(matchMedia("(max-width: 850px)").matches);
  const article = useRef<HTMLElement>(null),
    scroller = useRef<HTMLElement>(null),
    history = useRef<Place[]>([]);
  const jump = useRef<Place | null>(null),
    generation = useRef(0),
    active = useRef(false),
    last = useRef<Place | null>(null);
  const clipboard = useRef<HTMLTextAreaElement>(null);
  const dirty = editor && editor.initial !== editor.text;
  const initial = useRef(true);
  const path = page?.path || "";
  const onMap = path === MAP;
  const isSource = path.startsWith("source/");
  const station = book && stationFor(book, path);
  const context =
    station ||
    book?.map?.stations.find(
      (s) =>
        s.note === path ||
        ((isSource || path.startsWith("companion/")) && s.id === origin),
    );
  const chapter = context && book?.map?.chapters?.includes(context.id) ? context : undefined;
  const indexTitle = book?.map?.chapters ? "全书目录" : "阅读地图";
  const title = onMap
    ? indexTitle
    : station?.title || book?.files.find((f) => f.path === path)?.title || path;
  const isNote = path.startsWith("notes/");
  const sourceFiles =
    book?.files.filter((f) => f.path.startsWith("source/")) || [];
  const position = sourceFiles.findIndex((f) => f.path === path);
  const allMarks = book?.annotations || [];
  const items = chapter ? allMarks.filter(a => belongs(a, chapter)) : allMarks;
  const chosen = selected.flatMap((id) => items.filter((a) => a.id === id));

  function dismiss() {
    pick(null);
    window.getSelection()?.removeAllRanges();
  }
  function leave() {
    return !dirty || window.confirm("放弃尚未保存的笔记修改？");
  }
  function exitEditor() {
    edit(null);
    changed(false);
    show(false);
  }
  async function open(place: Place, remember = true, catalog = book) {
    if (!catalog) return;
    if (!leave()) return;
    const id = ++generation.current;
    try {
      const doc = await loadPage(catalog, place.path);
      if (id !== generation.current) return;
      if (remember && page)
        history.current.push({
          path,
          stationId: context?.id,
          scroll: scroller.current?.scrollTop || 0,
        });
      if (!remember && !initial.current) history.current.pop();
      initial.current = false;
      if (mobile) {
        L(false);
        R(false);
      }
      active.current = false;
      jump.current = place;
      dismiss();
      exitEditor();
      fail("");
      S(false);
      highlight(place.item?.id || "");
      setOrigin(place.stationId ?? place.item?.stationId);
      setPage(doc);
    } catch (e) {
      fail(errorText(e));
    }
  }
  function go(path: string, fragment = "", stationId?: string) {
    void open({ path, fragment, stationId });
  }
  async function refresh(manual = false) {
    try {
      const id = generation.current;
      const b = await api<Book>("book");
      if (generation.current !== id || saving) return;
      setBook(b);
      fail("");
      if (!page) {
        last.current = b.reading?.path
          ? {
              path: b.reading.path,
              scroll: b.reading.scroll,
              stationId: b.reading.stationId,
            }
          : null;
        const query = new URLSearchParams(location.search).get("file");
        const start =
          b.files.find((f) => f.path === query)?.path ||
          stationFor(b, query || "")?.guide ||
          home(b);
        const saved =
          query === b.reading?.path && !location.hash
            ? b.reading.scroll
            : undefined;
        await open(
          {
            path: start,
            fragment: location.hash.slice(1),
            scroll: saved,
            stationId:
              new URLSearchParams(location.search).get("station") || undefined,
          },
          false,
          b,
        );
      } else {
        if (onMap && !b.map) {
          await open({ path: home(b) }, true, b);
          return;
        }
        const fresh = await loadPage(b, path);
        if (generation.current !== id) return;
        if (fresh.revision !== page.revision) {
          if (editor) {
            changed(true);
            return;
          }
          jump.current = {
            path,
            stationId: context?.id,
            scroll:
              page.revision === "virtual" ? 0 : scroller.current?.scrollTop,
          };
          setPage(fresh);
          pick(null);
          say("已载入外部修改");
        } else if (manual) say("已同步本地文件");
      }
    } catch (e) {
      fail(errorText(e));
    }
  }
  useEffect(() => {
    void refresh();
    const m = matchMedia("(max-width: 850px)");
    const update = () => {
      narrow(m.matches);
      if (m.matches) {
        L(false);
        R(false);
      }
    };
    m.addEventListener("change", update);
    return () => m.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const focus = () => {
      if (!form && !saving) void refresh();
    };
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        S(false);
        dismiss();
        L(false);
        R(false);
      }
    };
    window.addEventListener("focus", focus);
    window.addEventListener("beforeunload", guard);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("keydown", escape);
    };
  });
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => say(""), 2700);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    document.title = `${title || "阅读"} · Deep Read`;
  }, [title]);
  useLayoutEffect(() => {
    const root = article.current,
      box = scroller.current,
      to = jump.current;
    if (!page || !box || !to) return;
    jump.current = null;
    const frag = to.fragment || "";
    const line = frag.match(/^L(\d+)/)?.[1] || page.anchors?.[frag];
    const target = root && to.item ? locate(root, to.item, page.text) : null;
    let top = to.scroll || 0;
    if (to.item && !target) say("原句位置已变化，请重新定位。");
    if (frag && !line) say("未找到原文锚点，已打开文件。");
    const rect =
      target?.getBoundingClientRect() ||
      (root && line
        ? lineTarget(root, Number(line))?.getBoundingClientRect()
        : null);
    if (rect)
      top = rect.top - box.getBoundingClientRect().top + box.scrollTop - 80;
    box.scrollTop = top;
    box.focus({ preventScroll: true });
    window.history.replaceState(
      null,
      "",
      onMap
        ? "/"
        : "?file=" +
            encodeURIComponent(page.path) +
            (origin && !station
              ? "&station=" + encodeURIComponent(origin)
              : "") +
            (frag ? "#" + encodeURIComponent(frag) : ""),
    );
    requestAnimationFrame(() => {
      active.current = true;
    });
  }, [page, editor]);
  useEffect(() => {
    if (!page || editor || page.revision === "virtual") return;
    const box = scroller.current!;
    let timer: number | undefined;
    const flush = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
        const p = last.current;
        if (p)
          void api("reading", "PUT", p).catch(() => fail("未能保存阅读位置"));
      }
    };
    const scroll = () => {
      if (!active.current) return;
      last.current = { path, scroll: box.scrollTop, stationId: context?.id };
      clearTimeout(timer);
      timer = window.setTimeout(flush, 450);
    };
    box.addEventListener("scroll", scroll);
    window.addEventListener("pagehide", flush);
    return () => {
      box.removeEventListener("scroll", scroll);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [page, editor, context?.id]);
  useLayoutEffect(() => {
    const root = article.current;
    if (!root || !page || editor) return;
    const missing: string[] = [],
      ranges: Range[] = [];
    let selectedRange: Range | undefined;
    for (const a of allMarks.filter((a) => a.path === path)) {
      const r = locate(root, a, page.text);
      if (!r) missing.push(a.id);
      else {
        ranges.push(r);
        if (focusId === a.id) selectedRange = r;
      }
    }
    setBad(missing);
    if (!CSS.highlights || typeof Highlight === "undefined") return;
    CSS.highlights.delete("saved");
    CSS.highlights.delete("active");
    CSS.highlights.set("saved", new Highlight(...ranges));
    if (selectedRange)
      CSS.highlights.set("active", new Highlight(selectedRange));
    return () => {
      CSS.highlights.delete("saved");
      CSS.highlights.delete("active");
    };
  }, [book, page, editor, focusId]);
  useEffect(() => {
    if (editor || !page || !book) return;
    let dragging = false,
      timer = 0;
    function inspect() {
      const root = article.current,
        s = window.getSelection();
      if (!root || !s?.rangeCount || s.isCollapsed) {
        pick(null);
        return;
      }
      const range = s.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) {
        pick(null);
        return;
      }
      const anchor = capture(root, range, page!.text);
      if (!anchor || !anchor.exact.trim()) {
        pick(null);
        return;
      }
      const rect = range.getBoundingClientRect();
      pick({
        x: Math.max(96, Math.min(innerWidth - 96, rect.left + rect.width / 2)),
        y:
          rect.top < 117
            ? Math.min(innerHeight - 58, rect.bottom + 8)
            : rect.top - 55,
        a: {
          ...anchor,
          stationId: context?.id,
          bookId: book!.bookId,
          kind: isNote
            ? "note"
            : isSource
              ? "source"
              : path.endsWith(".py")
                ? "code"
                : "guide",
          id: crypto.randomUUID(),
          path,
          revision: page!.revision,
          updatedAt: new Date().toISOString(),
          comment: "",
        },
      });
    }
    const update = () => {
      clearTimeout(timer);
      if (!dragging) timer = window.setTimeout(inspect, 80);
    };
    const start = () => {
      dragging = true;
      clearTimeout(timer);
    };
    const stop = () => {
      dragging = false;
      update();
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("pointerdown", start);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerdown", start);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
    };
  }, [page, editor, book]);

  async function saveAnnotation(a: Annotation) {
    busy(true);
    try {
      const fresh = await api<Annotation>("annotations", "POST", {
        ...a,
        updatedAt: new Date().toISOString(),
      });
      setBook(
        (b) =>
          b && {
            ...b,
            annotations: [fresh, ...b.annotations.filter((x) => x.id !== a.id)],
          },
      );
      annotate(null);
      dismiss();
      say(a.comment ? "批注已保存" : "划线已保存");
      fail("");
    } catch (e) {
      fail(errorText(e));
    } finally {
      busy(false);
    }
  }
  async function remove(a: Annotation) {
    if (!confirm("删除这条划线和批注？")) return;
    try {
      await api("annotations/" + a.id, "DELETE");
      setBook(
        (b) =>
          b && {
            ...b,
            annotations: b.annotations.filter((x) => x.id !== a.id),
          },
      );
      choose((ids) => ids.filter((x) => x !== a.id));
      say("已删除");
    } catch (e) {
      fail(errorText(e));
    }
  }
  async function saveNote() {
    if (!editor || saving) return;
    busy(true);
    try {
      const doc = await api<Page>("file", "PUT", {
        path: editor.path,
        text: editor.text,
        revision: editor.revision,
      });
      exitEditor();
      fail("");
      jump.current = { path: doc.path };
      setOrigin(undefined);
      setPage(doc);
      say("笔记已保存");
      setBook(await api<Book>("book"));
    } catch (e) {
      if (e instanceof RequestError && e.code === 409) changed(true);
      else fail(errorText(e));
    } finally {
      busy(false);
    }
  }
  const [copied, setCopied] = useState("");
  const copy = useCallback(async () => {
    if (!clipboard.current) return;
    try {
      await navigator.clipboard.writeText(clipboard.current.value);
      setCopied("已复制到剪贴板");
    } catch {
      clipboard.current.select();
      setCopied("无法自动复制，已选中文本，请手动复制。");
    }
  }, []);
  useEffect(() => {
    if (clip === null) return;
    setCopied("");
    const target = clipboard.current!;
    target.addEventListener("command", copy);
    return () => target.removeEventListener("command", copy);
  }, [clip, copy]);
  const [disk, compare] = useState("");
  if (!book || !page)
    return (
      <main className="loading">
        {error || "正在打开书稿…"}
        {error && <button onClick={() => refresh()}>重新加载</button>}
      </main>
    );
  const showLeft = () => {
    if (mobile) R(false);
    L(!left);
    S(false);
  };
  const showRight = () => {
    if (mobile) L(false);
    R(!right);
    S(false);
  };
  async function review(batch: Annotation[] = chosen, prompt='') {
    const docs = new Map<string, Page>();
    const checked = [];
    for (const a of batch) {
      try {
        const fresh = docs.get(a.path) ?? (await getPage(a.path));
        docs.set(a.path, fresh);
        if (fresh.revision === a.revision) {
          checked.push(a);
          continue;
        }
        if (
          article.current &&
          !editor &&
          fresh.path === path &&
          fresh.revision === page?.revision
        ) {
          const r = locate(article.current, a, fresh.text);
          const updated = r && capture(article.current, r, fresh.text);
          if (updated) {
            checked.push({ ...a, ...updated, revision: fresh.revision });
            continue;
          }
        }
      } catch {
        /* Keep the quote even if the file is no longer available. */
      }
      checked.push({ ...a, stale: true });
    }
    compose([prompt,checked.length?serialize(book!, checked, docs):''].filter(Boolean).join('\n\n'));
  }
  function resume() {
    const dest = last.current || book!.reading;
    if (dest.path)
      void open({
        path: dest.path,
        scroll: dest.scroll,
        stationId: dest.stationId,
      });
  }
  async function toggleStation() {
    if (!station) return;
    try {
      const { finished } = await api<{ finished: string[] }>("station", "PUT", {
        id: station.id,
        finished: !book!.finished?.includes(station.id),
      });
      setBook((b) => b && { ...b, finished });
      say(finished.includes(station.id) ? "已标为读完" : "已撤销已读");
    } catch (e) {
      fail(errorText(e));
    }
  }
  return (
    <div className="app">
      <header className="top">
        <div className="sideActions">
          <button
            title="目录"
            aria-label="目录"
            aria-expanded={left}
            onClick={showLeft}
          >
            <PanelLeft size={20} />
            <span>目录</span>
          </button>
          {history.current.length > 0 && (
            <button
              aria-label="返回阅读位置"
              title="返回阅读位置"
              onClick={() => open(history.current.at(-1)!, false)}
            >
              <ArrowLeft size={18} />
            </button>
          )}
        </div>
        <button
          className="bookName"
          title={book.map ? indexTitle : "全书导览"}
          onClick={() => go(home(book))}
        >
          <BookOpen size={18} />
          {book.title}
        </button>
        <div className="sideActions end">
          <button
            title="刷新本地文件"
            aria-label="刷新本地文件"
            onClick={() => refresh(true)}
          >
            <RefreshCw size={16} />
          </button>
          <button
            title="字号与行号"
            aria-label="字号与行号"
            aria-expanded={settings}
            onClick={() => S(!settings)}
          >
            <Type size={18} />
          </button>
          <button
            title="批注"
            aria-expanded={right}
            aria-label={items.length ? `批注 ${items.length}` : '批注'}
            onClick={showRight}
          >
            <NotebookPen size={19} />
            <span>批注</span>
            {items.length > 0 && <small>{items.length}</small>}
          </button>
        </div>
      </header>
      {settings && (
        <div className="typeTools">
          <button
            aria-label="减小字号"
            disabled={size <= 15}
            onClick={() => {
              setSize(size - 1);
              localStorage.setItem("dr-size", String(size - 1));
            }}
          >
            <Minus size={16} />
          </button>
          {size}px
          <button
            aria-label="增大字号"
            disabled={size >= 26}
            onClick={() => {
              setSize(size + 1);
              localStorage.setItem("dr-size", String(size + 1));
            }}
          >
            <Plus size={16} />
          </button>
          <label className="lineSetting">
            <input
              type="checkbox"
              checked={lineNumbers}
              onChange={(event) => {
                const enabled = event.target.checked;
                setLineNumbers(enabled);
                localStorage.setItem("dr-lines", enabled ? "on" : "off");
              }}
            />
            显示行号
          </label>
        </div>
      )}
      {book.mapError && (
        <div className="banner" role="status">
          {book.mapError}
        </div>
      )}
      {error && !form && (
        <div className="banner" role="alert">
          {error}
          <button onClick={() => fail("")} aria-label="关闭提示">
            <X size={15} />
          </button>
        </div>
      )}
      <div className="body">
        {left && (
          <Library
            book={last.current ? {...book, reading: last.current} : book}
            path={path}
            close={() => L(false)}
            go={go}
            resume={resume}
            create={() => {
              name("");
              category("topics");
            }}
          />
        )}
        {mobile && (left || right) && (
          <button
            aria-label="关闭侧栏"
            className="shade"
            onClick={() => {
              L(false);
              R(false);
            }}
          />
        )}
        <main
          ref={scroller}
          tabIndex={-1}
          inert={mobile && (left || right)}
          onScroll={() => {
            pick(null);
            S(false);
          }}
        >
          {onMap && book.map && !editor ? (
            <div className="paper" style={{ fontSize: size }}>
              <MapView book={last.current ? {...book, reading: last.current} : book} go={go} resume={resume} compose={compose} />
            </div>
          ) : (
            <div className="paper" style={{ fontSize: size }}>
              {book.map && !editor && (
                <div className="stationBar">
                  <button onClick={() => go(MAP)}>
                    <Compass size={16} />
                    {indexTitle}
                  </button>
                  {context && (
                    <>
                      <ChevronRight size={14} />
                      <button onClick={() => go(context.guide)}>
                        {unitLabel(book, context.id)}
                        {!station ? " · " + context.title : ""}
                      </button>
                    </>
                  )}
                </div>
              )}
              <div className="folio">
                <span>{editor ? "编辑笔记" : pageKind(book, path)}</span>
                <i />{" "}
                {isSource
                  ? `${position + 1} / ${sourceFiles.length}`
                  : book.author}
                {isNote && !editor && (
                  <button
                    onClick={() => {
                      compare("");
                      edit({
                        path,
                        revision: page.revision,
                        text: page.text,
                        initial: page.text,
                      });
                    }}
                  >
                    <Pencil size={14} />
                    编辑笔记
                  </button>
                )}
              </div>
              {editor && (
                <div className="editor">
                  <strong>{editor.path}</strong>
                  <div className="actions">
                    <button onClick={() => show(!preview)}>
                      {preview ? <Pencil size={16} /> : <Eye size={16} />}
                      {preview ? "编辑" : "预览"}
                    </button>
                    <button
                      onClick={() => {
                        if (leave()) exitEditor();
                      }}
                    >
                      取消
                    </button>
                    <button
                      className="primary"
                      onClick={saveNote}
                      disabled={saving || conflict}
                    >
                      <Save size={16} />
                      保存笔记
                    </button>
                  </div>
                  {conflict && (
                    <div className="conflict" role="alert">
                      磁盘已有新版本，未覆盖。你的草稿仍保留。
                      <button
                        onClick={async () => {
                          try {
                            compare(
                              (await getPage(editor.path)).text || "（空文件）",
                            );
                          } catch (e) {
                            fail(errorText(e));
                          }
                        }}
                      >
                        查看磁盘版本
                      </button>
                      {disk && <pre>{disk}</pre>}
                    </div>
                  )}
                  <textarea
                    hidden={preview}
                    aria-label="Markdown 笔记正文"
                    autoFocus
                    value={editor.text}
                    onChange={(e) => edit({ ...editor, text: e.target.value })}
                    readOnly={saving}
                  />
                </div>
              )}
              {(!editor || preview) &&
                (!station || station.ready || editor) && (
                  <article
                    ref={article}
                    className={lineNumbers ? "numbered" : undefined}
                    key={(editor?.path || path) + page.revision}
                    lang={isSource && !editor ? book.language : "zh-CN"}
                  >
                    <Article
                      path={editor?.path || path}
                      text={editor?.text ?? page.text}
                      onOpen={(p, f) =>
                        go(
                          p,
                          f,
                          p.startsWith("source/") || p.startsWith("companion/")
                            ? context?.id
                            : undefined,
                        )
                      }
                    />
                  </article>
                )}
              {!editor && station && (
                <StationPanel
                  s={station}
                  book={book}
                  go={go}
                  compose={compose}
                  toggle={toggleStation}
                  discuss={(all,prompt) => {
                    const picked = chosen.filter((a) => belongs(a, station));
                    const local = picked.length
                      ? picked
                      : all;
                    void review(local,prompt);
                  }}
                />
              )}
              {!editor && !station && (
                <footer>
                  {chapter ? <button onClick={() => go(chapter.guide)}><ArrowLeft size={16} />返回本章精读</button> : isSource ? (
                    <>
                      {position > 0 && (
                        <button
                          onClick={() =>
                            go(sourceFiles[position - 1].path, "", context?.id)
                          }
                        >
                          <ArrowLeft size={16} />
                          上一节
                        </button>
                      )}
                      {position + 1 < sourceFiles.length && (
                        <button
                          onClick={() =>
                            go(sourceFiles[position + 1].path, "", context?.id)
                          }
                        >
                          下一节
                          <ArrowRight size={16} />
                        </button>
                      )}
                    </>
                  ) : (
                    <button onClick={showLeft}>
                      <PanelLeft size={16} />
                      阅读目录
                    </button>
                  )}
                  {!book.map?.chapters && (isSource || path === "overview.md") && (
                    <button
                      onClick={() =>
                        compose(
                          `请读取单书目录下的 START.md。基于 @${path} 对应的问题与原文，按 deep-read 方法生成一篇以动机和取舍为主的深度导读。已有导读先复用，不覆盖原文。`,
                        )
                      }
                    >
                      <Copy size={15} />
                      复制导读请求
                    </button>
                  )}
                </footer>
              )}
            </div>
          )}
        </main>
        {right && (
          <aside className="margin">
            <div className="panelHead">
              <strong>{chapter ? "本章批注" : "划线与批注"} · {items.length}</strong>
              <button aria-label="收起批注" onClick={() => R(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="navScroll">
              {items.length === 0 && (
                <div className="empty">
                  <PenLine size={26} />
                  <p>还没有批注</p>
                </div>
              )}
              {items.map((a, i) => (
                <section className="annotation" key={a.id}>
                  <div className="row">
                    <input
                      aria-label={`选择第 ${i + 1} 条批注`}
                      type="checkbox"
                      checked={selected.includes(a.id)}
                      onChange={(e) =>
                        choose(
                          e.target.checked
                            ? [...selected, a.id]
                            : selected.filter((v) => v !== a.id),
                        )
                      }
                    />
                    <span>
                      {a.stationId ? `${unitLabel(book, a.stationId)} · ` : ""}
                      {pageKind(book, a.path)} · {a.start[0]}:{a.start[1]}{" "}
                      {a.precision === "block" ? "(块级)" : ""}
                    </span>
                    <button
                      aria-label={`编辑第 ${i + 1} 条批注`}
                      title="编辑批注"
                      onClick={() => {
                        fail("");
                        annotate(a);
                      }}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      aria-label={`删除第 ${i + 1} 条批注`}
                      title="删除批注"
                      onClick={() => remove(a)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <button
                    className="quote"
                    onClick={() => open({ path: a.path, item: a })}
                  >
                    <mark>{a.exact}</mark>
                  </button>
                  {bad.includes(a.id) && <small>待重新定位</small>}
                  <p>{a.comment}</p>
                  <small>{a.path}</small>
                </section>
              ))}
            </div>
            {!!items.length && (
              <div className="batch">
                <button
                  onClick={() =>
                    choose(
                      chosen.length === items.length
                        ? []
                        : items.map((a) => a.id),
                    )
                  }
                >
                  {chosen.length === items.length ? "取消全选" : "全选"}
                </button>
                <button
                  className="primary"
                  disabled={!chosen.length}
                  onClick={() => review()}
                >
                  <Copy size={15} />
                  预览并复制 ({chosen.length})
                </button>
              </div>
            )}
          </aside>
        )}
      </div>
      {pop && !editor && (
        <div
          className="selectionTools"
          style={{ left: pop.x, top: pop.y }}
          onPointerDown={(e) => e.preventDefault()}
        >
          <button disabled={saving} onClick={() => saveAnnotation(pop.a)}>
            <Highlighter size={16} />
            划线
          </button>
          <button
            onClick={() => {
              fail("");
              annotate(pop.a);
              dismiss();
            }}
          >
            <MessageSquarePlus size={16} />
            写批注
          </button>
        </div>
      )}
      {form && (
        <Modal title="写批注" close={() => annotate(null)}>
          <blockquote>{form.exact}</blockquote>
          <label>
            我的批注
            <textarea
              value={form.comment}
              autoFocus
              onChange={(e) => annotate({ ...form, comment: e.target.value })}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button
              className="primary"
              disabled={saving}
              onClick={() => saveAnnotation(form)}
            >
              <Check size={16} />
              保存批注
            </button>
          </div>
        </Modal>
      )}
      {clip !== null && (
        <Modal title="复制预览" close={() => compose(null)}>
          <textarea
            id="clip"
            ref={clipboard}
            aria-label="待复制的 Markdown"
            className="clip"
            defaultValue={clip}
            onChange={() => setCopied("")}
          />
          <div className="actions">
            <span role="status">{copied}</span>
            <button
              type="button"
              className="primary"
              {...{ command: "--copy", commandfor: "clip" }}
              onClick={"CommandEvent" in window ? undefined : copy}
            >
              <Copy size={16} />
              复制 Markdown
            </button>
          </div>
        </Modal>
      )}
      {newName !== null && (
        <Modal title="新建笔记" close={() => name(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!leave()) return;
              const file =
                group === "book"
                  ? "notes/book.md"
                  : `notes/${group}/${newName.trim()}.md`;
              if (book.files.some((f) => f.path === file)) {
                name(null);
                go(file);
                return;
              }
              compare("");
              exitEditor();
              edit({
                path: file,
                revision: null,
                text: "# " + (newName.trim() || book.title) + "\n\n",
                initial: "",
              });
              name(null);
              L(false);
              scroller.current?.scrollTo(0, 0);
            }}
          >
            <label>
              类型
              <select value={group} onChange={(e) => category(e.target.value)}>
                <option value="topics">主题笔记</option>
                <option value="atoms">原子笔记</option>
                <option value="book">全书笔记</option>
              </select>
            </label>
            {group !== "book" && (
              <label>
                笔记标题
                <input
                  autoFocus
                  value={newName}
                  maxLength={60}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
            )}
            <div className="actions">
              <button
                className="primary"
                disabled={
                  group !== "book" &&
                  (!newName.trim() || /^[.]|[/\\:#?]/.test(newName.trim()))
                }
              >
                <FilePlus2 size={16} />
                打开编辑器
              </button>
            </div>
          </form>
        </Modal>
      )}
      <div className="notice" role="status">
        {notice}
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Reader />);
