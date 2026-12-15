import { memo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { visit } from "unist-util-visit";
import type { Element, Root } from "hast";

type Props = {
  path: string;
  text: string;
  onOpen: (path: string, fragment: string) => void;
};

// Always resolve against the current document, never the origin of the web app.
function localTarget(path: string, href: string) {
  try {
    const split = href.indexOf("#");
    const fragment = split < 0 ? "" : decodeURIComponent(href.slice(split + 1));
    const file = decodeURIComponent(
      (split < 0 ? href : href.slice(0, split)).split("?")[0],
    );
    if (!file) return href.startsWith("#") ? { path, fragment } : null;
    if (/^\/\/|[:\\\x00-\x1f]/.test(file)) return null;
    const pieces = file.startsWith("/") ? [] : path.split("/").slice(0, -1);
    for (const piece of file.split("/")) {
      if (piece === "..") {
        if (!pieces.length) return null;
        pieces.pop();
      } else if (piece && piece !== ".") pieces.push(piece);
    }
    return pieces.length ? { path: pieces.join("/"), fragment } : null;
  } catch {
    return null;
  }
}

const blocks =
  /^(p|h[1-6]|pre|hr|blockquote|ul|ol|li|table|thead|tbody|tr|td|th|section)$/;

// Source offsets are UTF-16 until the selection is persisted by capture().
function positions(source: string) {
  return () => (tree: Root) => {
    visit(tree, "element", (node, _, parent) => {
      const pos = node.position;
      if (pos && blocks.test(node.tagName)) {
        node.properties["data-line"] = pos.start.line;
        node.properties["data-end-line"] = pos.end.line;
      } else if (!pos && blocks.test(node.tagName)) {
        const children = node.children.filter((child) => child.position);
        node.properties["data-line"] = children[0]?.position?.start.line;
        node.properties["data-end-line"] = children.at(-1)?.position?.end.line;
      }
      if (pos && /^(p|h[1-6]|li|blockquote|table)$/.test(node.tagName)) {
        const from = pos.start.line, to = pos.end.line;
        node.properties["data-lines"] = from === to ? String(from) : `${from}–${to}`;
      }
      for (const [index, child] of node.children.entries()) {
        if (child.type !== "text" || !child.value) continue;
        const code = node.tagName === "code";
        const range = child.position ?? (code ? pos : undefined);
        const start = range?.start.offset,
          end = range?.end.offset;
        if (!range || start === undefined || end === undefined) continue;
        const raw = source.slice(start, end);
        let value = child.value;
        let offset = start;
        if (code && raw !== value) {
          const opening = raw.match(/^ {0,3}(?:`{3,}|~{3,})[^\n]*\n/);
          const content = opening ? raw.slice(opening[0].length) : raw;
          if (opening && value.endsWith("\n")) value = value.slice(0, -1);
          const at = content.indexOf(value);
          if (at < 0 || (!opening && at !== content.lastIndexOf(value)))
            continue;
          offset += (opening?.[0].length ?? 0) + at;
        } else if (raw !== value) continue; // entities and escapes: use block precision
        const properties = {
          "data-offset": offset,
          "data-length": value.length,
        };
        if (code && parent?.type === "element" && parent.tagName === "pre") {
          const line =
            range.start.line +
            (source.slice(start, offset).match(/\n/g)?.length ?? 0);
          node.children = child.value
            .split(/(?<=\n)/)
            .map((part, i): Element => {
              const at = offset;
              offset += part.length;
              return {
                type: "element",
                tagName: "span",
                properties: {
                  "data-line": line + i,
                  "data-offset": at,
                  "data-length": part.length,
                },
                children: [{ type: "text", value: part }],
              };
            });
          return "skip";
        }
        if (node.children.length === 1)
          Object.assign(node.properties, properties);
        else {
          const wrapper: Element = {
            type: "element",
            tagName: "span",
            properties,
            children: [child],
          };
          node.children[index] = wrapper;
        }
      }
      // A wrapping span is already mapped; don't visit its text again.
      if (node.properties["data-offset"] !== undefined) return "skip";
    });
  };
}

function Article({ path, text, onOpen }: Props) {
  const source = text.replace(/\r\n?/g, "\n");
  if (/\.py$/i.test(path)) {
    const lines = source.split(/(?<=\n)/);
    return (
      <pre data-line="1" data-end-line={lines.length}>
        <code data-offset="0" data-length={source.length}>
          {lines.map((line, i) => (
            <span key={i} data-line={i + 1}>
              {line}
            </span>
          ))}
        </code>
      </pre>
    );
  }
  return (
    <Markdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[positions(source)]}
      components={{
        a({ node: _, href, children, ...attrs }) {
          if (!href) return <span {...attrs}>{children}</span>;
          if (/^(?:https?:\/\/|mailto:)/i.test(href)) {
            return (
              <a
                {...attrs}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            );
          }
          const target = localTarget(path, href);
          if (!target) return <span {...attrs}>{children}</span>;
          const original = target.path.startsWith("source/");
          return (
            <a
              {...attrs}
              href={href}
              data-path={target.path}
              data-fragment={target.fragment}
              className={original ? "source-link" : attrs.className}
              title={
                attrs.title ||
                (original ? `原文 · ${target.path}` : target.path)
              }
              onClick={(event) => {
                event.preventDefault();
                onOpen(target.path, target.fragment);
              }}
            >
              {children}
            </a>
          );
        },
        img({ node: _, src, alt, title }) {
          const asset = typeof src === "string" && localTarget(path, src);
          if (!asset || !/\.(?:png|jpe?g|gif|webp)$/i.test(asset.path))
            return alt ? <span>{alt}</span> : null;
          return (
            <img
              alt={alt ?? ""}
              title={title}
              loading="lazy"
              decoding="async"
              src={`/api/asset?path=${encodeURIComponent(asset.path)}`}
            />
          );
        },
      }}
    >
      {source}
    </Markdown>
  );
}

export default memo(Article);
