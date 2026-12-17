import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  Compass,
  Copy,
  FileText,
  History,
  MessagesSquare,
} from "lucide-react";
import { useEffect, useState } from 'react';
import { type Station, type Book, type Annotation, chapterList, lastChapter, unitLabel, belongs, newMaterial, MAP, getPage, discussionCoverage } from "./data";
import "./map.css";
import { BookFinish } from "./BookFinish";

type Shared = {
  book: Book;
  go: (path: string, fragment?: string, stationId?: string) => void;
};
function Sources({ s, go }: { s: Station; go: Shared["go"] }) {
  return (
    <div className="origins">
      {s.sources.map((ref) => (
        <button
          key={`${ref.path}:${ref.line}`}
          onClick={() => go(ref.path, "L" + ref.line, s.id)}
        >
          <BookOpen size={14} />
          {ref.label}
          <ArrowUpRight size={13} />
        </button>
      ))}
    </div>
  );
}
function chapterNoteRequest(s: Station) {
  if (!s.hasNote) {
    return (
      `请以我们对本章的实际讨论为底稿，按原书小节顺序整理一篇可独立阅读的技术笔记，写入 ${s.note}。\n\n` +
      `先回看当前对话、已存讨论和我的批注。优先保留讨论中讲得透的段落，尤其是我追问、纠正或明确说有启发的地方。准确清楚的讲解可以直接沿用，保留从疑问到结论的关键推理、例子、对比和适用条件，别把它们压缩成几条结论。删去寒暄、重复和问答痕迹。\n\n` +
      `对照 ${s.guide} 和本章材料核实、纠错、补足必要背景。讨论深入的地方充分展开，未讨论的小节简明交代主干。随文链接原段，区分原书内容与讨论补充，保留分歧和未决问题，不替我表态。\n\n` +
      `若找不到本章讨论，先说明缺少的上下文，暂不写笔记。已有笔记请局部更新，保留手改。不改变已读状态或章序。`
    );
  }
  return (
    `请以我们对本章的全部实际讨论为底稿，按原书小节顺序局部更新 ${s.note}。保留我的手改和已有的有效内容，补回上次整理时遗漏或过度压缩的细节，并纳入后续讨论。即使没有新讨论，也要回查旧稿的遗漏。\n\n` +
    `更新前，逐轮回看当前对话中本章的全部问答、已存讨论和每条批注，对照现有笔记逐项查漏。包括没有批注的后续追问、联想、纠正和你主动补充的解释。不要只看最后一轮，也不要把已有笔记或讨论摘要当作完整对话。若找不到本章讨论，先说明缺少的上下文，暂不改写。\n\n` +
    `完整保留讨论中的实质细节。讲得清楚的段落可以整段沿用，尤其是我追问、纠正或说有启发的地方。保留疑问的由来、直觉、逐步推理、公式推导、算例的输入和中间计算、类比、反例、对比表、实验设计、适用条件和局限。同一结论下解释不同侧面的例子都要保留。观点有修正时，交代原来的判断、改变判断的依据和修正后的结论。\n\n` +
    `只删寒暄、问答外壳和确实重复的信息。篇幅服从讨论深度，不要为了精简或章节均衡把完整讲解改成结论提纲，也不要用链接替代正文。对照 ${s.guide} 和本章材料核实、纠错，随文链接原段。区分原书内容、讨论补充和我的观点，保留分歧和未决问题，不替我表态。\n\n` +
    `写完后再逐轮、逐条批注核对正文，确认读者脱离聊天仍能复现每段推理和算例。发现遗漏直接补齐。若部分讨论无法取得或核实，在回复中明确说明缺口，不自行补造。不改变已读状态或章序。`
  );
}

type IndexProps = Shared & { resume: () => void; compose: (text: string) => void };

function ChapterIndex({ book, go, resume, compose }: IndexProps) {
  const map = book.map!;
  const chapters = chapterList(map);
  const read = (s: Station) => book.finished?.includes(s.id);
  const last = lastChapter(book);
  const current = last && !read(last)
    ? last
    : chapters.slice(last ? chapters.indexOf(last) + 1 : 0).find((s) => !read(s))
      ?? chapters.find((s) => !read(s));
  const resumeGuide = current && current === last && book.reading?.path === current.guide;
  return (
    <div className="atlas">
      <div className="atlasHead">
        <div>
          {book.cover && <img alt="" src={"/api/asset?path=" + encodeURIComponent(book.cover)} />}
          <div>
            <span>章节精读 · 已读 {chapters.filter(read).length} / {chapters.length} 章</span>
            <h1>{map.title}</h1>
            <small>{book.author}</small>
          </div>
        </div>
        {map.intro.map((t, i) => <p key={i}>{t}</p>)}
        {current && <button className="enter" onClick={resumeGuide ? resume : () => go(current.guide)}>
          {current === last ? "继续阅读" : current.ready ? "开始阅读" : "准备精读"} · {unitLabel(book, current.id)} {current.title}
          <ArrowRight size={17} />
        </button>}
        <button onClick={() => {
          const finish = document.getElementById("book-finish");
          finish?.focus({ preventScroll: true });
          finish?.scrollIntoView({ block: "start" });
        }}><FileText size={16} />全书收尾</button>
      </div>
      <ol className="chapters" aria-label="全书目录">
        {chapters.map((s) => (
          <li key={s.id}>
            <button onClick={() => go(s.guide)}>
              <span>{unitLabel(book, s.id)}</span>
              <div><b>{s.title}</b><small>{s.summary}</small></div>
              <span>{read(s) ? "已读" : s.ready ? "精读" : "待生成"}</span>
            </button>
            {s.hasNote && <button onClick={() => go(s.note)}><FileText size={14} />章节笔记{newMaterial(s) && " · 有新讨论"}</button>}
          </li>
        ))}
      </ol>
      <BookFinish key={book.bookId} book={book} go={go} compose={compose} />
    </div>
  );
}

export function MapView({ book, go, resume, compose }: IndexProps) {
  if (book.map?.chapters) return <ChapterIndex book={book} go={go} resume={resume} compose={compose} />;
  const map = book.map!,
    rec = map.stations.find((s) => s.id === map.recommended)!;
  return (
    <div className="atlas">
      <div className="atlasHead">
        <div>
          {book.cover && (
            <img
              alt=""
              src={"/api/asset?path=" + encodeURIComponent(book.cover)}
            />
          )}
          <div>
            <span>阅读地图 · {map.stations.length} 站</span>
            <h1>{map.title}</h1>
            <small>
              {book.author} · {book.title}
            </small>
          </div>
        </div>
        {map.intro.map((t, i) => (
          <p key={i}>{t}</p>
        ))}
      </div>
      <section className="recommend">
        <h2>
          <Compass size={18} />
          建议从 {rec.id} 出发
        </h2>
        <p>{map.reason}</p>
        <button className="enter" onClick={() => go(rec.guide)}>
          {rec.title}
          <ArrowRight size={17} />
        </button>
      </section>
      <div className="mapActions">
        {book.reading?.path && (
          <button onClick={resume}>
            <History size={15} />
            继续上次阅读
          </button>
        )}
        {book.files.some((f) => f.path === "overview.md") && (
          <button onClick={() => go("overview.md")}>
            <BookOpen size={15} />
            全书导览
          </button>
        )}
        {book.files.some((f) => f.path === "personal/interview.md") && (
          <button onClick={() => go("personal/interview.md")}>
            <MessagesSquare size={15} />
            读前访谈
          </button>
        )}
      </div>
      <h2 className="routeHeading">全书路线</h2>
      <ol className="routeList">
        {map.stations.map((s) => {
          const latest = s.updates?.at(-1);
          return (
            <li key={s.id} data-station={s.id}>
              <div className="stopNumber">{s.id}</div>
              <div className="stopBody">
                <h3>
                  <button onClick={() => go(s.guide)}>
                    {s.title}
                    <ArrowUpRight size={18} />
                  </button>
                </h3>
                <p>{s.summary}</p>
                <div className="mapActions">
                  <button onClick={() => go(s.guide)}>
                    {s.ready ? "阅读本站" : "待展开"}
                    <ArrowRight size={14} />
                  </button>
                  {book.finished?.includes(s.id) && (
                    <span>
                      <Check size={14} />
                      已读
                    </span>
                  )}
                  {s.hasNote && (
                    <button onClick={() => go(s.note)}>
                      <FileText size={14} />
                      个人笔记{newMaterial(s) ? " · 有新材料" : ""}
                    </button>
                  )}
                </div>
                {latest && (
                  <button
                    className="update"
                    onClick={() => go(latest.discussion)}
                  >
                    {latest.question ? "未决：" + latest.question : latest.text}
                    <ArrowUpRight size={14} />
                  </button>
                )}
                <Sources s={s} go={go} />
                {s.next.length > 0 && (
                  <details>
                    <summary>从这里可以去哪里？</summary>
                    <Routes s={s} book={book} go={go} />
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Routes({ s, book, go }: Shared & { s: Station }) {
  return (
    <div className="routes">
      {s.next.map((n) => {
        const dest = book.map?.stations.find((x) => x.id === n.id);
        return (
          dest && (
            <button key={n.id} onClick={() => go(dest.guide)}>
              <span>
                {dest.id} · {dest.title}
                <ArrowRight size={16} />
              </span>
              <small>{n.reason}</small>
            </button>
          )
        );
      })}
    </div>
  );
}

export function StationPanel({
  s,
  book,
  go,
  compose,
  toggle,
  discuss,
}: Shared & {
  s: Station;
  compose: (text: string) => void;
  toggle: () => void;
  discuss: (items:Annotation[],prompt:string) => void;
}) {
  const done = book.finished?.includes(s.id);
  const local=book.annotations.filter(a=>belongs(a,s));
  const updates=s.updates??[];
  const [coverage, setCoverage]=useState<{station:Station;ids:Set<string>;failed:boolean}>();
  useEffect(()=>{
    if(!s.updates?.length || book.map?.chapters?.includes(s.id))return;
    let ignore=false;
    const paths=[...new Set(s.updates.map(u=>u.discussion))];
    Promise.allSettled(paths.map(getPage)).then(results=>{
      if(ignore)return;
      const ids=new Set<string>();
      for(const r of results)if(r.status==='fulfilled'){
        for(const key of discussionCoverage(r.value.text,s.id))ids.add(key);
      }
      setCoverage({station:s,ids,failed:results.some(r=>r.status==='rejected')});
    });
    return ()=>{ignore=true};
  },[s, book.map?.chapters]);
  const checking=updates.length>0&&coverage?.station!==s;
  const pending=local.filter(a=>a.comment.trim()&&!coverage?.ids.has(`${a.id}@${a.updatedAt}`));
  const askFirst=!updates.length||!!pending.length||coverage?.failed;
  const needsNote=!askFirst&&(!s.hasNote||newMaterial(s));
  const chapters = chapterList(book.map!);
  const index = chapters.indexOf(s);
  if (index >= 0) {
    const prev = chapters[index - 1], next = chapters[index + 1];
    const chapter = unitLabel(book, s.id);
    const request = `请读取当前单书工作区 START.md 和 map.json，核对 ${book.bookId}。按 deep-read 的章节模式处理${chapter}《${s.title}》（${s.id}）。\n`;
    const sync = `\n\n如有本章实际讨论，整理时同步将尚未入档的追问、推理、例证、修正和未决项保存到 discussions/${s.id}.md。按 MAP.md 核对批注版本，去重追加 updates，合并实际收录的 notedUpdates，校验后发布。只记录能核实的对话，不从笔记反推。没有真实讨论时不建空纪要。`;
    return (
      <section className="station">
        {!s.ready && <>
          <h1>{chapter}　{s.title}</h1>
          <p>{s.summary}</p>
          <p>本章精读稿待生成。将请求粘贴给伴读 Agent，生成后回到这里阅读。</p>
          <button className="primary" onClick={() => compose(request +
            `核对本章全部材料，按原书小节顺序写结构化精读稿到 ${s.guide}。解释概念、方法和例子，随文链接到材料原段，注明缺失及补充。复用已有稿，不改原文，不做访谈或跨章推荐。`)}>
            <Copy size={15} />复制本章生成请求
          </button>
        </>}
        <h2>本章材料</h2>
        <Sources s={s} go={go} />
        {s.ready && <>
          <div className="discussionPrompt">
            <h2>批注与笔记</h2>
            <p>在同一会话里讨论和整理笔记。整理时一并保存实际讨论。</p>
            <button className="primary" onClick={() => discuss(local, request +
              `请对照 ${s.guide}、本章材料和已有讨论，直接回答我的批注和问题。仅划线时解释选段，无批注时简述本章要点。围绕本章交流，不预设我的观点，不生成笔记。`)}>
              <MessagesSquare size={16} />复制本章讨论请求
            </button>
            <button onClick={() => compose(request + chapterNoteRequest(s) + sync)}>
              <Copy size={15} />复制{s.hasNote ? "更新" : "整理"}笔记请求
            </button>
          </div>
          {updates.map((u) => <button key={u.id} onClick={() => go(u.discussion)}>
            <MessagesSquare size={14} />{u.text}
          </button>)}
          <div className="mapActions">
            {s.hasNote && <button onClick={() => go(s.note)}><FileText size={15} />查看章节笔记</button>}
            <button aria-pressed={!!done} onClick={toggle}><Check size={15} />{done ? "已读 · 撤销" : "标为读完"}</button>
          </div>
        </>}
        {!s.hasNote && <button onClick={() => compose(request +
          `这章我已熟悉，请直接整理可独立阅读的技术笔记到 ${s.note}。按原书小节顺序核对材料与已有精读稿，解释有特色的方法、例子和局限，随文链接原段。无需先生成精读稿、访谈或等待讨论。保留已有讨论和手改，不虚构我的观点，不改已读或章序。` + sync)}>
          <FileText size={15} />跳过讨论，直接整理本章
        </button>}
        {!s.ready && s.hasNote && <button onClick={() => go(s.note)}>查看章节笔记</button>}
        <div className="chapterNav">
          {prev && <button onClick={() => go(prev.guide)}>上一章 · {prev.title}</button>}
          <button onClick={() => go(MAP)}>全书目录</button>
          {next && <button onClick={() => go(next.guide)}>下一章 · {next.title}<ArrowRight size={15} /></button>}
        </div>
      </section>
    );
  }
  const base = `请在当前单书工作区读取 START.md 和 map.json，核对书籍 ${book.bookId}。按 deep-read 协议处理站点 ${s.id}「${s.title}」。`;
  const generate = () =>
    compose(
      `${base}\n请核对本站来源和相关访谈、已保存讨论，生成独立可读的深度导读到 ${s.guide}。从动机和取舍展开，保留可跳转的相对路径与原段引用。区分作者观点和延伸，不改原书；若正文已存在先复用。`,
    );
  const startDiscussion=()=>{
    const prompt=`${base}\n请主动发起讨论，不要生成笔记。先核对原文与已保存的讨论，简单问题简答；从我仍未展开的疑问或联想中挑一个最有价值的切入点，给出具体的解释、反例或思想实验，再只问一个能推进思考的问题，等我回应。若没有文字批注，就从选段或本站核心矛盾切入，不替我表态。`;
    discuss(local,prompt);
  };
  const notes = () =>
    compose(
      `${base}\n请整理本站个人笔记到 ${s.note}。读 ${s.guide}、本站批注、已保存纪要及现有笔记。若尚未实质讨论或有未展开的新疑问，先主动给出一个具体辨析和一个追问，等我回应，不能直接写笔记。已有讨论未收尾时先确认。保留异议与未验证项，不替我认同观点；局部更新、保护手改、回链原段与纪要，完成后同步 notedUpdates。不要改变已读声明。`,
    );
  return (
    <section className="station">
      {!s.ready && (
        <>
          <h1>{s.title}</h1>
          <p>{s.summary}</p>
          <button className="primary" onClick={generate}>
            <Copy size={15} />
            复制生成请求
          </button>
        </>
      )}
      <h2>原书出处</h2>
      <Sources s={s} go={go} />
      {!!s.updates?.length && (
        <>
          <h2>讨论之后</h2>
          {s.updates.map((u) => (
            <details key={u.id}>
              <summary>{u.question ? "未决：" + u.question : u.text}</summary>
              {u.question && <p>{u.text}</p>}
              <button onClick={() => go(u.discussion)}>
                <MessagesSquare size={14} />
                回顾讨论
              </button>
            </details>
          ))}
        </>
      )}
      {s.ready && (
        <>
          {checking?<p role="status">正在核对本站讨论…</p>:<div className="discussionPrompt">
            {askFirst ? <>
              <h2>{coverage?.failed?'讨论纪要暂时不可用':pending.length?`${pending.length} 条批注还没有对应的讨论记录`:'先聊聊这一站'}</h2>
              {pending.length>0&&<details><summary>回看待讨论的批注</summary><ul>{pending.map(a=><li key={a.id}>{a.comment}</li>)}</ul></details>}
              <button className="primary" onClick={startDiscussion}><MessagesSquare size={16}/>{updates.length?'复制批注，继续讨论':local.length?'复制批注，开始讨论':'复制讨论请求'}</button>
            </>:<>
              {needsNote&&<h2>{s.hasNote?'有新的讨论可以整理':'讨论已记录，可以整理笔记'}</h2>}
              {needsNote&&<button className="primary" onClick={notes}><Copy size={15}/>复制本站笔记请求</button>}
              {!needsNote&&s.hasNote&&<button className="primary" onClick={()=>go(s.note)}><FileText size={15}/>查看本站笔记</button>}
              <button onClick={startDiscussion}><MessagesSquare size={15}/>继续讨论</button>
            </>}
          </div>}
          <div className="mapActions">
            {s.hasNote&&(checking||needsNote||askFirst)&&<button onClick={()=>go(s.note)}><FileText size={15}/>查看本站笔记{newMaterial(s)?' · 有新材料':''}</button>}
            <button aria-pressed={!!done} onClick={toggle}>
              <Check size={15} />
              {done ? "已读 · 撤销" : "标为读完"}
            </button>
          </div>
        </>
      )}
      {s.next.length > 0 && (
        <>
          <h2>沿着问题继续</h2>
          <Routes s={s} book={book} go={go} />
        </>
      )}
      <button onClick={() => go(MAP)}>
        <Compass size={15} />
        返回阅读地图
      </button>
    </section>
  );
}
