import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";

const root = process.env.DEEP_READ_E2E_DIR!;
if (
  !root ||
  dirname(realpathSync(root)) !== realpathSync(tmpdir()) ||
  !/deep-read-e2e-\w+$/.test(root)
)
  throw new Error("Only a temporary test workspace is allowed");

const button = (page: Page, name: string) =>
  page.getByRole("button", { name: name==='批注'?/^批注(?: \d+)?$/:name, exact: true });
async function fits(page: Page) {
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector("main")!].map(
      (el) => el.scrollWidth - el.clientWidth,
    ),
  );
  expect(Math.max(...overflow)).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?file=overview.md");
  await expect(page.locator("article h1")).toContainText("海湾观测导览");
});

test("行号按源文件标记，开关持久且不混入选区", async ({ page }, info) => {
  await page.goto("/?file=source%2Ftides.md#L45");
  const heading = page.locator('article h1[data-line="45"]');
  const paragraph = page.locator('article p[data-line="109"]');
  const label = (el: typeof heading) =>
    el.evaluate((e) => getComputedStyle(e, "::before").content);
  await expect(heading).toBeInViewport();
  expect(await label(heading)).toBe("none");
  const text = await paragraph.textContent();
  await button(page, "字号与行号").click();
  await page.getByLabel("显示行号").check();
  expect(await label(heading)).toContain("45");
  expect(await label(paragraph)).toContain("109–119");
  expect(
    await paragraph.evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.toString();
    }),
  ).toBe(text);
  await fits(page);
  await page.screenshot({
    path: info.outputPath("numbered.png"),
    scale: "css",
  });
  await page.goto("/?file=source%2Fplot.md#L84");
  const code = page.locator('article pre code span[data-line="84"]').first();
  await expect(code).toBeInViewport();
  expect(await label(code)).toContain("84");
  await fits(page);
  await button(page, "字号与行号").click();
  await page.getByLabel("显示行号").uncheck();
  expect(await label(code)).toBe("none");
});

test("访谈只用通用批注复制，保留原文位置和勾选顺序", async ({ page }, info) => {
  const path = "personal/interview.md";
  const doc = await (await page.request.get("/api/file?path=" + path)).json();
  const book = await (await page.request.get("/api/book")).json();
  const headers = { "X-Deep-Read": "1", "Content-Type": "application/json" };
  const ids: string[] = [];
  try {
    for (const line of [7, 5, 6]) {
      const id = crypto.randomUUID();
      const exact = doc.text.split("\n")[line - 1].slice(3) + "\n";
      const result = await page.request.post("/api/annotations", {
        headers,
        data: {
          id,
          bookId: book.bookId,
          path,
          kind: "guide",
          exact,
          comment: line === 6 ? "" : `测试回答${line}`,
          prefix: "",
          suffix: "",
          start: [line, 1],
          end: [10, doc.text.split("\n")[9].length + 1],
          precision: "block",
          revision: doc.revision,
          updatedAt: new Date().toISOString(),
        },
      });
      expect(result.ok()).toBeTruthy();
      ids.push(id);
    }
    const other = await annotate(
      page,
      "一名观测员",
      "普通批注" + info.project.name,
    );
    ids.push(other.id);
    await page.goto("/?file=personal%2Finterview.md");
    await expect(page.locator("article h1")).toContainText("观测前访谈");
    await expect(
      page.locator("footer button").filter({ hasText: /复制/ }),
    ).toHaveCount(0);
    const clip = page.locator("#clip");
    await button(page, "批注").click();
    const check = (text: string) =>
      page
        .locator(".annotation")
        .filter({ hasText: text })
        .getByRole("checkbox")
        .check();
    await check("测试回答7");
    await button(page, "预览并复制 (1)").click();
    await expect(clip).toHaveValue(
      /读前访谈\n@personal\/interview.md:7:4-7:\d+[\s\S]*我的批注：测试回答7/,
    );
    expect(await clip.inputValue()).not.toMatch(
      /测试回答5|普通批注|个性化阅读建议|我的回答：/,
    );
    await clip.fill("修改后的批注");
    await button(page, "复制 Markdown").click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("修改后的批注");
    await page.keyboard.press("Escape");
    await check("普通批注" + info.project.name);
    await button(page, "预览并复制 (2)").click();
    await expect(clip).toHaveValue(
      /阅读讨论[\s\S]*我的批注：测试回答7[\s\S]*我的批注：普通批注/,
    );
    await fits(page);
  } finally {
    for (const id of ids)
      await page.request.delete("/api/annotations/" + id, { headers });
  }
});

test("首页可阅读，引用定位后返回原位置", async ({ page }, info) => {
  await fits(page);
  const article = page.locator("article");
  await expect(article.locator("h1")).toBeInViewport();
  await expect(button(page, "编辑笔记")).toHaveCount(0);
  const png = await page.screenshot({
    path: info.outputPath(`overview-${info.project.name}.png`),
    scale: "css",
  });
  const contrast = await article.evaluate(async (el, base64) => {
    const image = new Image();
    image.src = "data:image/png;base64," + base64;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const { x, y, width, height } = el.getBoundingClientRect();
    const pixels = ctx.getImageData(
      x,
      y,
      width,
      Math.min(height, image.height - y),
    ).data;
    let dark = 0,
      light = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 1] < 140) dark++;
      if (pixels[i + 1] > 210) light++;
    }
    return Math.min(dark, light);
  }, png.toString("base64"));
  expect(contrast).toBeGreaterThan(500);
  const link = article.getByRole("link", { name: "观测方法", exact: true });
  await link.scrollIntoViewIfNeeded();
  const before = await page.locator("main").evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await link.click();
  await expect(page).toHaveURL(/method\.md#L3$/);
  await expect(article.locator('[data-line="3"]').first()).toBeInViewport();
  await fits(page);
  await button(page, "返回阅读位置").click();
  await expect(link).toBeInViewport();
  await expect
    .poll(() => page.locator("main").evaluate((el) => el.scrollTop))
    .toBeCloseTo(before, 0);
});

async function annotate(
  page: Page,
  exact: string,
  comment: string,
  expectedPath = "overview.md",
) {
  const paragraph = page
    .locator("article p")
    .filter({ hasText: exact })
    .first();
  await paragraph.scrollIntoViewIfNeeded();
  await paragraph.evaluate((el, text) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text,
        offset = node.data.indexOf(text);
      if (offset === -1) continue;
      window
        .getSelection()!
        .setBaseAndExtent(node, offset, node, offset + text.length);
      return;
    }
    throw new Error("Cannot select " + text);
  }, exact);
  await button(page, "写批注").click();
  await page.getByLabel("我的批注").fill(comment);
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/annotations") && r.request().method() === "POST",
  );
  await button(page, "保存批注").click();
  const response = await saved;
  expect(response.status()).toBe(200);
  const a = await response.json();
  const file = join(root, "annotations", a.id + ".json");
  expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({
    exact,
    comment,
    precision: "exact",
    path: expectedPath,
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return { ...a, file };
}

test("地图、原文批注归属与站点已读相互独立", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.locator(".routeList li")).toHaveCount(7);
  await fits(page);
  await page
    .locator(".atlasHead img")
    .evaluate((img: HTMLImageElement) => img.decode());
  const image = await page.screenshot({
    path: info.outputPath("reading-map.png"),
    scale: "css",
  });
  const ink = await page.evaluate(async (encoded) => {
    const im = new Image();
    im.src = "data:image/png;base64," + encoded;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = im.width;
    c.height = im.height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(im, 0, 0);
    return ctx
      .getImageData(0, 0, im.width, im.height)
      .data.filter((v, i) => i % 4 === 1 && v < 130).length;
  }, image.toString("base64"));
  expect(ink).toBeGreaterThan(1000);
  const audit = await new AxeBuilder({ page }).analyze();
  expect(
    audit.violations
      .filter((v) => ["serious", "critical"].includes(v.impact || ""))
      .map((v) => v.id),
  ).toEqual([]);
  await page.locator(".recommend button").click();
  await expect(page.locator("article h1")).toContainText("校准标尺");
  const guide = await annotate(
    page,
    "标尺零点",
    "站内疑问",
    "guides/01.md",
  );
  expect(guide.stationId).toBe("01");
  await page.locator('article a[data-fragment="L45"]').first().click();
  await expect(page).toHaveURL(/station=01#L45/);
  const original = await annotate(
    page,
    "校准一次测量仪",
    "来自原书",
    "source/tides.md",
  );
  expect(original.stationId).toBe("01");
  await button(page, "返回阅读位置").click();
  await expect(button(page,'复制本站笔记请求')).toHaveCount(0);
  await button(page, "复制批注，开始讨论").click();
  const copied = await page.locator("#clip").inputValue();
  try {
  expect(copied.match(/^## \d+ · .* · 站点 01$/gm)).toHaveLength(2);
  expect(copied).toContain("来自原书");
  expect(copied).toContain("站内疑问");
  expect(copied).toContain('请主动发起讨论，不要生成笔记');
  await page.keyboard.press("Escape");
  await button(page, "标为读完").click();
  await expect(button(page, "已读 · 撤销")).toBeVisible();
  await page.reload();
  await expect(button(page, "已读 · 撤销")).toBeVisible();
  await expect(button(page,'复制批注，开始讨论')).toBeVisible();
  await button(page, "已读 · 撤销").click();
  await expect(button(page, "标为读完")).toBeVisible();
  } finally {
  for (const a of [guide, original])
    await page.request.delete("/api/annotations/" + a.id, {
      headers: { "X-Deep-Read": "1", "Content-Type": "application/json" },
    });
  }
});

test('旧笔记不跳过讨论，纪要只覆盖实际讨论过的批注版本',async({page},info)=>{
  const file=join(root,'map.json');
  const old=await readFile(file,'utf8');
  const map=JSON.parse(old),s=map.stations[0];
  const tag=info.project.name;
  s.note=`notes/topics/legacy-${tag}.md`;
  const discussion=`discussions/covered-${tag}.md`;
  await mkdir(join(root,'notes/topics'),{recursive:true});
  await mkdir(join(root,'discussions'),{recursive:true});
  await writeFile(join(root,s.note),'# 旧笔记\n\n保留手改');
  const headers={'X-Deep-Read':'1','Content-Type':'application/json'};
  let id='';
  try{
    await writeFile(file,JSON.stringify(map));
    await page.goto('/?file=guides%2F01.md');
    await expect(button(page,'复制讨论请求')).toBeVisible();
    await expect(button(page,'复制本站笔记请求')).toHaveCount(0);
    const a=await annotate(page,'标尺零点','如何检查？',s.guide);
    id=a.id;
    await expect(button(page,'复制批注，开始讨论')).toBeVisible();
    await expect(button(page,'查看本站笔记')).toBeVisible();
    await fits(page);
    await page.locator('.discussionPrompt').scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('discussion.png'),scale:'css'});
    s.updates=[{id:'u1',text:'暂时保留异议',discussion}];
    await writeFile(join(root,discussion),`# 讨论\n\n<!-- deep-read:discussed 01 ${id} ${a.updatedAt} -->\n`);
    await writeFile(file,JSON.stringify(map));
    await button(page,'刷新本地文件').click();
    await expect(button(page,'复制本站笔记请求')).toBeVisible();
    const revised=JSON.parse(await readFile(a.file,'utf8'));
    revised.comment='还有一个新的不同意见';
    revised.updatedAt=new Date(Date.parse(a.updatedAt)+1000).toISOString();
    expect((await page.request.post('/api/annotations',{headers,data:revised})).ok()).toBeTruthy();
    await button(page,'刷新本地文件').click();
    await expect(button(page,'复制批注，继续讨论')).toBeVisible();
    await expect(button(page,'复制本站笔记请求')).toHaveCount(0);
    expect(await readFile(join(root,s.note),'utf8')).toBe('# 旧笔记\n\n保留手改');
  }finally{
    await writeFile(file,old);
    if(id)await page.request.delete('/api/annotations/'+id,{headers});
  }
});

test("外部 Agent 写入模拟：调路线、展开站点、主动整理后回看笔记", async ({
  page,
}, info) => {
  const raw = await readFile(join(root, "map.json"), "utf8");
  const map = JSON.parse(raw);
  const s = map.stations[0],
    pending = map.stations[2];
  const suffix = info.project.name;
  pending.guide = `guides/test-${suffix}.md`;
  s.note = `notes/topics/pilot-${suffix}.md`;
  const update = {
    id: "q-fresh",
    text: "两次读数不同",
    question: "如何测量水位？",
    discussion: `discussions/test-${suffix}.md`,
  };
  await mkdir(join(root, "discussions"), { recursive: true });
  await mkdir(join(root, "notes/topics"), { recursive: true });
  try {
    await page.goto("/");
    await expect(page.locator(".recommend")).toContainText("01");
    await writeFile(
      join(root, update.discussion),
      "# 本次讨论\n\n先保留问题。",
    );
    s.updates = [update];
    map.recommended = "03";
    map.reason = "复查两次读数的差异";
    s.next.reverse();
    await writeFile(join(root, "map.json"), JSON.stringify(map));
    await button(page, "刷新本地文件").click();
    await expect(page.locator(".recommend")).toContainText(map.reason);
    await expect(page.locator('[data-station="01"]')).toContainText(
      update.question,
    );
    await expect(readFile(join(root, s.note))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await page.locator(".recommend button").click();
    await button(page, "复制生成请求").click();
    await expect(page.locator("#clip")).toHaveValue(/站点 03/);
    await page.keyboard.press("Escape");
    await writeFile(
      join(root, pending.guide),
      "# 新生成的第三站\n\n再次测量。",
    );
    await button(page, "刷新本地文件").click();
    await expect(page.locator("article h1")).toContainText("新生成的第三站");
    await fits(page);
    await button(page, "返回阅读地图").click();
    await page.locator('[data-station="01"] h3 button').click();
    await button(page, "复制本站笔记请求").click();
    await expect(page.locator("#clip")).toHaveValue(/整理本站个人笔记/);
    await page.keyboard.press("Escape");
    await expect(readFile(join(root, s.note))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await writeFile(join(root, s.note), "# 我的个人笔记\n\n仍有异议。");
    await button(page, "刷新本地文件").click();
    await expect(page.locator(".station")).toContainText("有新材料");
    s.notedUpdates = ["q-fresh"];
    await writeFile(join(root, "map.json"), JSON.stringify(map));
    await button(page, "刷新本地文件").click();
    await button(page, "查看本站笔记").click();
    await expect(page.locator("article")).toContainText("仍有异议");
    await expect(button(page, "编辑笔记")).toBeVisible();
  } finally {
    await writeFile(join(root, "map.json"), raw);
  }
});

test("批注落盘、重载、反序复制、编辑和删除", async ({ page }, info) => {
  const a = await annotate(page, "一名观测员", `第一条-${info.project.name}`);
  const b = await annotate(page, "记下了潮位", `第二条-${info.project.name}`);
  await page.reload();
  await button(page, "批注").click();
  const card = (comment: string) =>
    page.locator(".annotation").filter({ hasText: comment });
  await expect(card(a.comment)).toBeVisible();
  await expect(card(b.comment)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => CSS.highlights.get("saved")?.size ?? 0))
    .toBeGreaterThanOrEqual(2);
  const cards = await page.locator(".annotation p").allTextContents();
  const order =
    cards.indexOf(a.comment) < cards.indexOf(b.comment) ? [b, a] : [a, b];
  for (const item of order)
    await card(item.comment).getByRole("checkbox").check();
  await button(page, "预览并复制 (2)").click();
  const markdown = await page.getByLabel("待复制的 Markdown").inputValue();
  expect(markdown).toContain(
    "# 阅读讨论：《海湾观测手册》",
  );
  for (const [i, item] of order.entries()) {
    expect(markdown).toContain(`## ${i + 1} · ${item.id} · 全书导览`);
    const line = (await readFile(join(root, "overview.md"), "utf8")).split(
      "\n",
    )[4];
    expect(line).toContain(item.exact);
    const col = Array.from(line.slice(0, line.indexOf(item.exact))).length + 1;
    expect(markdown).toContain(
      `@overview.md:5:${col}-5:${col + Array.from(item.exact).length}\n> ${item.exact}\n\n我的批注：${item.comment}`,
    );
  }
  await button(page, "复制 Markdown").click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(markdown);
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  await card(a.comment)
    .getByRole("button", { name: /编辑第/ })
    .click();
  await page.getByLabel("我的批注").fill("修订后的批注");
  await button(page, "保存批注").click();
  await expect(card("修订后的批注")).toBeVisible();
  expect(JSON.parse(await readFile(a.file, "utf8")).comment).toBe(
    "修订后的批注",
  );
  for (const [comment, file] of [
    ["修订后的批注", a.file],
    [b.comment, b.file],
  ]) {
    page.once("dialog", (d) => d.accept());
    await card(comment)
      .getByRole("button", { name: /删除第/ })
      .click();
    await expect(card(comment)).toHaveCount(0);
    await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
  }
});

test("笔记预览与保存，磁盘并发修改返回 409 并保留草稿", async ({
  page,
}, info) => {
  const title = `试读-${info.project.name}-${Date.now()}`;
  const path = join(root, "notes/topics", title + ".md");
  await button(page, "目录").click();
  await button(page, "新建笔记").click();
  await page.getByLabel("笔记标题").fill(title);
  await button(page, "打开编辑器").click();
  const editor = page.getByLabel("Markdown 笔记正文");
  const text = `# ${title}\n\n**观点未定**`;
  await editor.fill(text);
  await button(page, "预览").click();
  await expect(page.locator("article strong")).toHaveText("观点未定");
  await fits(page);
  await button(page, "保存笔记").click();
  await button(page, "编辑笔记").click();
  expect(await readFile(path, "utf8")).toBe(text);
  await editor.fill("本地未保存草稿");
  await writeFile(path, "磁盘的新版本");
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/api/file") && r.request().method() === "PUT",
  );
  await button(page, "保存笔记").click();
  expect((await response).status()).toBe(409);
  await expect(page.getByRole("alert")).toContainText("未覆盖");
  await expect(editor).toHaveValue("本地未保存草稿");
  expect(await readFile(path, "utf8")).toBe("磁盘的新版本");
  await button(page, "查看磁盘版本").click();
  await expect(page.locator(".conflict pre")).toHaveText("磁盘的新版本");
  await fits(page);
});

test("原书插图、刷新恢复、首页无严重无障碍违规", async ({ page }) => {
  const audit = await new AxeBuilder({ page }).analyze();
  expect(
    audit.violations
      .filter((v) => ["serious", "critical"].includes(v.impact || ""))
      .map((v) => v.id),
  ).toEqual([]);
  await page.goto("/?file=source%2Fplot.md");
  const image = page.locator("article img").first();
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/reading") && r.request().method() === "PUT" &&
      r.request().postDataJSON().path === "source/plot.md" && r.request().postDataJSON().scroll === 240,
  );
  await page.locator("main").evaluate((el) => (el.scrollTop = 240));
  expect((await saved).ok()).toBeTruthy();
  await page.reload();
  await expect
    .poll(() => page.locator("main").evaluate((el) => el.scrollTop))
    .toBe(240);
  await fits(page);
});

test("批注原文移动后重新校准，丢失后明确提醒", async ({ page }, info) => {
  const file = join(root, "overview.md"),
    original = await readFile(file, "utf8");
  const label = "重定位" + info.project.name;
  const a = await annotate(page, "一名观测员", label);
  try {
    await writeFile(file, "\n\n" + original);
    await button(page, "刷新本地文件").click();
    await expect(page.locator("article h1")).toHaveAttribute("data-line", "3");
    await button(page, "批注").click();
    await page
      .locator(".annotation")
      .filter({ hasText: label })
      .getByRole("checkbox")
      .check();
    await button(page, "预览并复制 (1)").click();
    await expect(page.locator("#clip")).toHaveValue(/@overview.md:7:1-7:6/);
    await page.keyboard.press("Escape");
    await writeFile(file, original.replace("一名观测员", "两名记录员"));
    await button(page, "预览并复制 (1)").click();
    await expect(page.locator("#clip")).toHaveValue(/待核对位置/);
  } finally {
    await writeFile(file, original);
    await page.request.delete("/api/annotations/" + a.id, {
      headers: { "X-Deep-Read": "1", "Content-Type": "application/json" },
    });
  }
});

test("按章阅读、回查、讨论、整理和按需生成", async ({ page }, info) => {
  await page.route("**/api/book", async route => {
    const response = await route.fetch();
    const book = await response.json();
    book.map.chapters = ["01", "02", "03"];
    book.map.stations[1].hasNote = true;
    await route.fulfill({ response, json: book });
  });
  await page.goto("/");
  await expect(page.locator(".chapters li")).toHaveCount(3);
  await expect(button(page, "读前访谈")).not.toBeVisible();
  await fits(page);
  await page.screenshot({ path: info.outputPath("chapters.png") });
  await page.locator(".chapters li button").first().click();
  await page.locator("article a").first().click();
  await expect(page.locator('article h1[data-line="45"]')).toBeInViewport();
  await button(page, "返回本章精读").click();
  await button(page, "复制本章讨论请求").click();
  await expect(page.locator("#clip")).toHaveValue(/第 1 章.*[\s\S]*不生成笔记/);
  await page.keyboard.press("Escape");
  await button(page, "复制整理笔记请求").click();
  await expect(page.locator("#clip")).toHaveValue(/实际讨论为底稿.*按原书小节顺序/);
  await expect(page.locator("#clip")).toHaveValue(/关键推理、例子.*适用条件/);
  await expect(page.locator("#clip")).toHaveValue(/notes\/topics\/01.md/);
  await expect(page.locator("#clip")).toHaveValue(/discussions\/01.md.*notedUpdates/);
  await page.keyboard.press("Escape");
  await button(page, "下一章 · 记录时间").click();
  await button(page, "复制更新笔记请求").click();
  const update = page.locator("#clip");
  await expect(update).toHaveValue(/第 2 章[\s\S]*局部更新 notes\/topics\/02\.md/);
  await expect(update).toHaveValue(/保留我的手改.*即使没有新讨论/);
  await expect(update).toHaveValue(/逐轮回看.*每条批注.*没有批注的后续追问/);
  await expect(update).toHaveValue(/完整保留讨论中的实质细节.*中间计算.*反例/);
  await expect(update).toHaveValue(/guides\/02\.md[\s\S]*写完后再逐轮.*发现遗漏直接补齐/);
  await fits(page);
  await page.keyboard.press("Escape");
  await button(page, "下一章 · 测量水位").click();
  await fits(page);
  await button(page, "复制本章生成请求").click();
  await expect(page.locator("#clip")).toHaveValue(/第 3 章.*[\s\S]*guides\/03.md/);
  await page.keyboard.press("Escape");
  await button(page, "跳过讨论，直接整理本章").click();
  await expect(page.locator("#clip")).toHaveValue(/notes\/topics\/03.md.*无需先生成精读稿/);
});

test("未读完也能分卷、生成个人回顾并导出已有文件", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("requestfailed", r => errors.push(r.url()));
  const paths = ["notes/永久笔记/第一卷.md", "notes/阅读回顾.md"];
  let id = "";
  await page.route("**/api/book", async route => {
    const response = await route.fetch();
    const book = await response.json();
    id = book.bookId;
    book.map.chapters = ["01", "02", "03"];
    book.finished = [];
    book.files.push(...paths.map(path => ({ path, title: path.split("/").pop()! })));
    await route.fulfill({ response, json: book });
  });
  await page.route("**/api/file?*", async route => {
    const path = new URL(route.request().url()).searchParams.get("path")!;
    if (!paths.includes(path)) return route.continue();
    await route.fulfill({ json: { path, text: "# " + path + "\n", revision: "v1", anchors: {} } });
  });
  await page.goto("/");
  await button(page, "全书收尾").click();
  const preview = page.locator("#clip");
  const write = button(page, "复制永久笔记请求");
  await write.click();
  expect(await preview.inputValue()).toContain(id);
  await expect(preview).toHaveValue(/第1至3章 → notes\/永久笔记\/全书.md/);
  await page.keyboard.press("Escape");
  await page.getByLabel("自定义分卷").check();
  const ends = page.locator("#volume-ends");
  for (const v of ["", "1,1", "1.5", "0", "2,1", "3", "1,"]) {
    await ends.fill(v);
    await expect(write).toBeDisabled();
  }
  await ends.fill("1，2");
  await page.reload();
  await button(page, "全书收尾").click();
  await expect(ends).toHaveValue("1，2");
  await page.screenshot({ path: info.outputPath("finish.png") });
  await fits(page);
  await write.click();
  expect((await preview.inputValue()).match(/notes\/永久笔记\/[^\n]+/g)).toEqual(
    [1, 2, 3].map(i => `notes/永久笔记/第0${i}卷-第${i}章.md`));
  await page.keyboard.press("Escape");
  for (const opt of [false, true]) {
    if (opt) await page.getByLabel("补充今后会改变的判断或行动").check();
    await button(page, "复制阅读回顾请求").click();
    const prompt = await preview.inputValue();
    expect(prompt).toContain("notes/阅读回顾.md");
    expect(prompt.match(/^## /gm)).toHaveLength(opt ? 5 : 4);
    await page.keyboard.press("Escape");
  }
  const single = page.waitForEvent("download");
  await button(page, "导出 Markdown · 第一卷.md").click();
  const md = await single;
  expect(md.suggestedFilename()).toBe("第一卷.md");
  expect(await readFile(await md.path(), "utf8")).toBe("# " + paths[0] + "\n");
  const bundle = page.waitForEvent("download");
  await button(page, "打包导出全部 2 份（ZIP）").click();
  const entries = unzipSync(await readFile(await (await bundle).path()));
  expect(Object.keys(entries)).toEqual(paths.map(p => p.slice(6)));
  for (const path of paths) expect(strFromU8(entries[path.slice(6)])).toBe("# " + path + "\n");
  expect(errors).toEqual([]);
});
