type Point = [number, number];
export type Anchor = {
  start: Point;
  end: Point;
  exact: string;
  prefix: string;
  suffix: string;
  precision: "exact" | "block";
};

type Run = { node: Text; start: number; end: number };
type Index = { runs: Run[]; visible: string; observer: MutationObserver };
const indexes = new WeakMap<HTMLElement, Index>();

// Range.toString() and Text.data both use UTF-16; convert only at the source boundary.
function index(root: HTMLElement): Index {
  const previous = indexes.get(root);
  if (previous && previous.observer.takeRecords().length === 0) return previous;
  previous?.observer.disconnect();
  const runs: Run[] = [];
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
  );
  let visible = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    if (!node.length) continue;
    runs.push({
      node,
      start: visible.length,
      end: visible.length + node.length,
    });
    visible += node.data;
  }
  const observer = new MutationObserver(() => {
    observer.disconnect();
    indexes.delete(root);
  });
  observer.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  const result = { runs, visible, observer };
  indexes.set(root, result);
  return result;
}

function point(source: string, offset: number): Point {
  const before = source.slice(0, offset);
  return [
    before.split("\n").length,
    Array.from(before.slice(before.lastIndexOf("\n") + 1)).length + 1,
  ];
}

function sourceOffset(run: Run, at: number, source: string) {
  const element = run.node.parentElement?.closest<HTMLElement>("[data-offset]");
  if (!element) return null;
  const start = Number(element.dataset.offset);
  const length = Number(element.dataset.length);
  const before = run.node.ownerDocument.createRange();
  before.selectNodeContents(element);
  before.setEnd(run.node, at - run.start);
  const offset = before.toString().length;
  if (
    offset > length ||
    source.slice(start, start + length) !==
      element.textContent?.slice(0, length)
  )
    return null;
  return start + offset;
}

function endpoints(runs: Run[], start: number, end: number) {
  const first = runs.find((r) => r.end > start);
  const last = runs.find((r) => r.end >= end);
  return first && last ? { first, last } : null;
}

export function capture(
  root: HTMLElement,
  range: Range,
  text: string,
): Anchor | null {
  if (range.collapsed || !root.contains(range.commonAncestorContainer))
    return null;
  const { visible, runs } = index(root);
  const exact = range.toString();
  if (!exact.trim()) return null;
  const before = root.ownerDocument.createRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const end = start + exact.length;
  const pair = endpoints(runs, start, end);
  if (!pair || visible.slice(start, end) !== exact) return null;
  const source = text.replace(/\r\n?/g, "\n");
  const quote = {
    exact,
    prefix: Array.from(visible.slice(Math.max(0, start - 96), start))
      .slice(-48)
      .join(""),
    suffix: Array.from(visible.slice(end, end + 96))
      .slice(0, 48)
      .join(""),
  };
  const a = sourceOffset(pair.first, start, source);
  const b = sourceOffset(pair.last, end, source);
  if (a !== null && b !== null && b > a) {
    return {
      ...quote,
      start: point(source, a),
      end: point(source, b),
      precision: "exact",
    };
  }
  const from =
    pair.first.node.parentElement?.closest<HTMLElement>("[data-line]");
  const to = pair.last.node.parentElement?.closest<HTMLElement>("[data-line]");
  const firstLine = Number(from?.dataset.line);
  const lastLine = Number(to?.dataset.endLine ?? to?.dataset.line);
  const lines = source.split("\n");
  if (
    !firstLine ||
    !lastLine ||
    lastLine < firstLine ||
    lastLine > lines.length
  )
    return null;
  return {
    ...quote,
    start: [firstLine, 1],
    end: [lastLine, Array.from(lines[lastLine - 1]).length + 1],
    precision: "block",
  };
}

export function locate(
  root: HTMLElement,
  anchor: Anchor,
  text: string,
): Range | null {
  if (!anchor.exact || !text) return null;
  const { runs, visible } = index(root);
  const { exact, prefix, suffix } = anchor;
  let match = -1;
  let count = 0;
  for (
    let pos = visible.indexOf(exact);
    pos !== -1;
    pos = visible.indexOf(exact, pos + 1)
  ) {
    const end = pos + exact.length;
    if (visible.endsWith(prefix, pos) && visible.startsWith(suffix, end)) {
      match = pos;
      if (++count > 1) return null;
    }
  }
  // A unique quote can survive an edit immediately beside it. Never resolve a tie by line proximity.
  if (count === 0) {
    match = visible.indexOf(exact);
    if (match < 0 || visible.indexOf(exact, match + 1) !== -1) return null;
  }
  const end = match + exact.length;
  const pair = endpoints(runs, match, end);
  if (!pair) return null;
  const range = root.ownerDocument.createRange();
  range.setStart(pair.first.node, match - pair.first.start);
  range.setEnd(pair.last.node, end - pair.last.start);
  return range;
}

export function lineTarget(
  root: HTMLElement,
  line: number,
): HTMLElement | null {
  if (!Number.isInteger(line) || line < 1) return null;
  let best: HTMLElement | null = null;
  let span = Infinity;
  for (const element of root.querySelectorAll<HTMLElement>("[data-line]")) {
    const start = Number(element.dataset.line);
    const end = Number(element.dataset.endLine ?? start);
    if (start <= line && line <= end && end - start <= span) {
      best = element;
      span = end - start;
    }
  }
  return best;
}
