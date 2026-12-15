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
import { type Station, type Book, type Annotation, belongs, newMaterial, MAP, getPage, discussionCoverage } from "./data";
import "./map.css";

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
export function MapView({ book, go, resume }: Shared & { resume: () => void }) {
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
    if(!s.updates?.length)return;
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
  },[s]);
  const checking=updates.length>0&&coverage?.station!==s;
  const pending=local.filter(a=>a.comment.trim()&&!coverage?.ids.has(`${a.id}@${a.updatedAt}`));
  const askFirst=!updates.length||!!pending.length||coverage?.failed;
  const needsNote=!askFirst&&(!s.hasNote||newMaterial(s));
  const base = `请在当前单书工作区读取 START.md 和 map.json，核对书籍 ${book.bookId}。按 deep-read-v2 协议处理站点 ${s.id}「${s.title}」。`;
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
