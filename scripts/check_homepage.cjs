// Default to local fixtures. --vercel and --render only read the public site.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const engine = process.argv.includes("--webkit") ? webkit : chromium;

const root = path.resolve(__dirname, "..", "static");
const live = process.argv.includes("--render") || process.argv.includes("--vercel");
const origin = !live ? "https://homepage.test"
  : process.argv.includes("--render") ? "https://compliscan-api.onrender.com" : "https://compliscan-app.vercel.app";
const html = fs.readFileSync(path.join(root, "landing.html"), "utf8");

async function check(browser, width) {
  const cloud = live || width !== 1024;
  const motion = [390, 680, 1280].includes(width);
  const page = await browser.newPage({
    viewport: { width, height: width===320 ? 568 : width===680 ? 390 : width < 700 ? 844 : 920 },
    hasTouch: width < 700,
    isMobile: engine === webkit && width < 700,
    reducedMotion: motion ? "no-preference" : "reduce",
  });
  page.setDefaultTimeout(live ? 20000 : 4500);
  if (live) page.setDefaultNavigationTimeout(95000);
  const ready = async () => {
    if (cloud) await page.locator('#connection[data-state="ready"]').waitFor({ timeout: live ? 90000 : 4500 });
  };
  const errors = [];
  const find = selector => page.locator(selector);
  let probes = 0;
  let documents = 0;
  page.on("pageerror", error => errors.push(error.message));
  // Log only paths and statuses. No headers, query strings or form data.
  if (live) {
    page.on("response", response => {
      if (response.status() >= 400) console.warn(width, new URL(response.url()).pathname, response.status());
    });
    page.on("requestfailed", request => console.warn(width, new URL(request.url()).pathname, "request failed"));
  }
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (live) {
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push("Unexpected live request " + url.pathname);
        return route.abort();
      }
      if (request.resourceType() === "document") documents++;
      if (url.pathname === "/ready") probes++;
      return route.continue();
    }
    if (url.origin === origin) {
      if (["/", "/login"].includes(url.pathname)) {
        documents++;
        return route.fulfill({
          contentType: "text/html",
          body: cloud ? html.replace("<body>", "<body data-cloud>") : html,
        });
      }
      if (url.pathname === "/ready") {
        probes++;
        return route.fulfill({ json: { ready: true } });
      }
      if (url.pathname.startsWith("/static/")) {
        return route.fulfill({ path: path.join(root, url.pathname.slice(8)) });
      }
    }
    errors.push("Unexpected request " + url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  await page.evaluate(() => document.fonts.ready);
  const layout = async () => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.equal(await find("h1:visible").count(), 1);
  };
  await layout();
  assert.equal(await find('[href="/login"]:visible').count(), 1);
  assert.equal(await find(".login-card").isHidden(), true);
  const canvas = find("canvas.product");
  const sample = () => canvas.evaluate(el => {
    const ctx = el.getContext("2d");
    const x = el.width / 2, y = el.height / 2;
    return [...ctx.getImageData(x, y, 8, 8).data];
  });
  await page.waitForFunction(() => {
    const el = document.querySelector("canvas.product");
    return el.getContext("2d").getImageData(el.width / 2, el.height / 2, 1, 1).data[3] > 0;
  });
  const front = await sample();
  if (!motion) assert.equal(await find(".intro").evaluate(el => getComputedStyle(el).animationName), "none");
  const stepBarHeight = await find(".steps").evaluate(el => el.offsetHeight);
  const step = async index => {
    await page.waitForFunction(i => {
      const scene = document.querySelector(".scene");
      const distance = document.querySelector("#distance").offsetHeight;
      return scene.dataset.row === String(i) && !scene.classList.contains("moving") &&
        Math.abs(scrollY - (i ? Math.max(0,document.querySelector(".stage").offsetHeight-innerHeight) + distance*i/3 : 0)) < 3;
    }, index);
    if (await find("html").getAttribute("lang") === "en") {
      assert.equal(await find(".steps").evaluate(el => el.offsetHeight), stepBarHeight);
    }
    assert.equal(await find(".steps [aria-pressed=true]").count(), 1);
    assert.equal(await find(".steps button").nth(index).getAttribute("aria-pressed"),"true");
    assert.ok(await find(".primary").evaluate(el => el.getBoundingClientRect().bottom >= 38));
    await layout();
  };
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight*2));
  if (motion && width !== 680) {
    // Pausing between chapters must not make the package snap back to its start.
    await page.evaluate(() => scrollTo(0, document.querySelector("#distance").offsetHeight * .11));
    await page.waitForFunction(() => {
      const canvas = document.querySelector("canvas.product");
      const progress = new DOMMatrix(getComputedStyle(document.querySelector(".progress")).transform).a;
      return canvas.width === 1280 && progress > .27 && progress < .36;
    });
    const paused = await find(".progress").evaluate(el => el.style.transform);
    await page.waitForTimeout(250);
    assert.equal(await find(".progress").evaluate(el => el.style.transform), paused);
    await page.evaluate(() => scrollBy(0, -3));
    await page.waitForFunction(old => document.querySelector(".progress").style.transform !== old, paused);
    // Stop on both sides of a transition. A half-scrolled frame must
    // neither hide the active panel nor superimpose two sets of readings.
    for (const at of [1.45, 1.55, 2.55, 2.45]) {
      await page.evaluate(at => scrollTo(0, document.querySelector("#distance").offsetHeight * at / 3), at);
      await page.waitForFunction(at => {
        const progress = new DOMMatrix(getComputedStyle(document.querySelector(".progress")).transform).a;
        return !document.querySelector(".scene.moving") && Math.abs(progress * 4 - 1 - at) < .04;
      }, at);
      const expectedPanel = ["findings", "gaps", "sheet"][Math.round(at) - 1];
      assert.deepEqual(await find(".findings, .gaps, .sheet").evaluateAll(panels =>
        panels.filter(p => getComputedStyle(p).visibility === "visible").map(p => p.className)
      ), [expectedPanel]);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await step(0);
  }
  await find("#explore").press("Enter");
  await step(1);
  assert.notDeepEqual(await sample(), front);
  if (!motion) assert.equal(await find(".scan-beam").evaluate(el=>getComputedStyle(el).animationName),"none");
  assert.equal(await find(".readings button").count(),4);
  assert.equal(await find(".readings button[data-field=mrp] strong").textContent(),"₹249");
  await find(".readings button[data-field=date]").click();
  assert.equal(await find(".highlights i.selected").getAttribute("data-field"),"date");
  await find(".steps button").nth(1).press("ArrowRight");
  await step(2);
  assert.equal(await page.evaluate(() => document.activeElement.matches(".steps [aria-pressed=true]")),true);
  assert.deepEqual(await find(".gaps li").allTextContents(),["Manufacturer","Address","Consumer care"]);
  await find("#explore").click();
  await step(3);
  await find("#explore").click();
  await find("#report[open]").waitFor();
  assert.equal(await find("#report dd").count(),8);
  assert.equal(await find("#report dd.warning").count(),3);
  assert.equal(await find("#report .verdict").textContent(),"Needs review");
  await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await find("#print").click();
  assert.ok(await page.evaluate(() => window.printRequested));
  await find("#source").click();
  assert.ok(await find("#original").isVisible());
  await page.keyboard.press("Escape");
  await find("#explore:focus").waitFor();
  await find(".steps button").first().click();
  await step(0);
  if (width === 390 || width === 1440) {
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x+box.width*.72,box.y+box.height*.5);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.28,box.y+box.height*.5,{steps:8});
    await page.waitForSelector(".scene.dragging");
    // A pointer event can arrive before WebKit paints the next canvas frame.
    await page.waitForFunction(front => {
      const canvas = document.querySelector("canvas.product");
      const pixels = canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 8, 8).data;
      return pixels.some((channel, i) => channel !== front[i]);
    }, front);
    await page.mouse.up();
    await page.waitForSelector(".scene:not(.dragging)");
    // Mobile WebKit has no wheel input. Exercise the step control by touch.
    if (engine === webkit && width === 390) await find(".steps button").nth(1).tap();
    else await page.mouse.wheel(0,Math.round(await find("#distance").evaluate(el => el.offsetHeight/3)));
    await step(1);
    await find(".steps button").first().click();
    await step(0);
  }
  await find("#help").press("Enter");
  await find("#info[open]").waitFor();
  await page.keyboard.press("Escape");
  await find("#help:focus").waitFor();
  await find("#play").click();
  await step(1);
  await find("#play").click();
  assert.equal(await find("#play").getAttribute("aria-pressed"),"false");
  await find("#guide").click();
  await page.waitForFunction(()=>Math.abs(document.querySelector("#examples").getBoundingClientRect().top)<3);
  assert.equal(await find(".marks i").count(),2);
  const guided = motion && width !== 680;
  assert.equal(await find(".sequence.pinned").count(), guided ? 2 : 0);
  const scrollChapter = async (selector, fraction, expected) => {
    await find(selector).evaluate((section, fraction) => {
      const wrap = section.firstElementChild;
      const distance = section.offsetHeight - wrap.offsetHeight;
      const start = section.getBoundingClientRect().top + scrollY - parseFloat(getComputedStyle(wrap).top);
      window.scrollTo(0, start + fraction * distance);
    }, fraction);
    await page.waitForSelector(expected);
    await layout();
  };
  if (guided) {
    await scrollChapter("#examples", .5, '[data-view="incomplete"]');
    await scrollChapter("#examples", .95, '[data-view="clear"]');
    await scrollChapter("#examples", .15, '[data-view="conflict"]');
  }
  const readings = { conflict: ["₹99","₹109"], incomplete: ["₹249","07/2026"], clear: ["150 ml","₹299"] };
  for (const key of ["clear","incomplete","conflict"]) {
    await find("[data-case="+key+"]").click();
    assert.ok(await find("#case-"+key).isVisible());
    const visible = find('.study[aria-hidden="false"]');
    assert.equal(await visible.getAttribute("data-sample"), key);
    assert.equal(await find(".study dl:visible").count(), 1);
    assert.deepEqual(await visible.locator("dd").allTextContents(), readings[key]);
    await visible.locator("img").evaluate(el => el.decode());
    await find("#enlarge").click();
    await find("#enlarged[open]").waitFor();
    await find("#case-image").evaluate(el=>el.decode());
    assert.equal(await find("#label-title").textContent(), await find("#case-name").textContent());
    assert.equal(await find(".marks i").count(), key === "clear" ? 3 : 2);
    assert.ok(await find("#case-image").evaluate(image => {
      const box = image.getBoundingClientRect();
      return [...document.querySelectorAll(".marks i")].every(mark => {
        const reading = mark.getBoundingClientRect();
        return reading.width > 0 && reading.left >= box.left && reading.right <= box.right &&
          reading.top >= box.top && reading.bottom <= box.bottom;
      });
    }));
    await page.keyboard.press("Escape");
    await layout();
  }
  await find("[data-case=conflict]").press("ArrowLeft");
  assert.equal(await find("[data-case=clear]:focus[aria-pressed=true]").count(), 1);
  if (guided) {
    await scrollChapter("#examples", .5, '[data-view="clear"]');
    await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector(".case-progress")).transform).a > .48);
    assert.equal(await find(".evidence-board").getAttribute("data-view"), "clear");
  }
  await find("#enlarge").click();
  await find("#enlarged[open]").waitFor();
  await page.keyboard.press("Escape");
  await find("#enlarge:focus").waitFor();
  if (guided) {
    await scrollChapter("#teams", .82, ".switch-role.review");
    await scrollChapter("#teams", .1, ".switch-role:not(.review)");
    const toggle = await find(".switch-role").boundingBox();
    const steps = await find(".instructions").boundingBox();
    assert.ok(toggle.y >= 0 && steps.y + steps.height <= page.viewportSize().height);
    if (width === 390 && engine === webkit) {
      await find(".switch-role button").last().tap();
      await find(".switch-role.review").waitFor();
      await scrollChapter("#examples", .05, '[data-view="conflict"]');
      await find("[data-case=incomplete]").tap();
      await find('[data-view="incomplete"]').waitFor();
    } else if (width === 390) {
      const session = await page.context().newCDPSession(page);
      const swipe = async selector => {
        const area = await find(selector).boundingBox();
        const point = d => [{ x: Math.round(area.x + area.width * d), y: Math.round(area.y + area.height * .5) }];
        for (const [type,touchPoints] of [["touchStart",point(.72)],["touchMove",point(.32)],["touchEnd",[]]]) {
          await session.send("Input.dispatchTouchEvent", { type, touchPoints });
        }
      };
      await swipe(".phone");
      await find(".switch-role.review").waitFor();
      await scrollChapter("#examples", .05, '[data-view="conflict"]');
      await swipe(".lightbox");
      await find('[data-view="incomplete"]').waitFor();
      await session.detach();
    }
  }
  await find(".switch-role button").last().click();
  assert.ok(await find(".handset img").last().isVisible());
  await find(".handset img").last().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector(".handset img:last-child").naturalWidth===390);
  assert.ok(await find(".role-steps").last().isVisible());
  await find(".switch-role button").last().press("ArrowLeft");
  assert.equal(await find(".handset img").first().getAttribute("aria-hidden"), "false");
  await find("#questions summary").nth(1).press("Enter");
  assert.ok(await find("#questions details").nth(1).locator("p").isVisible());
  await find("#questions summary").nth(1).press("Space");
  await find("#questions details").nth(1).locator("p").waitFor({ state: "hidden" });
  await find("#begin").scrollIntoViewIfNeeded();
  await find(".closing img").evaluate(img => img.decode());
  if (guided) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => !document.querySelector(".pinned"));
    assert.ok(await find(".study, .pack-art").evaluateAll(els => els.every(el => getComputedStyle(el).transitionDuration === "0s")));
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await find("#teams.pinned").waitFor();
  }
  if (width === 390 || width === 1280) {
    // Fragment navigation must not reset the walkthrough or focus Sign in.
    for (const id of ["examples", "teams", "questions"]) {
      await page.goto(origin + "/#" + id);
      await page.waitForFunction(id => {
        const top = document.getElementById(id).getBoundingClientRect().top;
        return top >= -1 && top < innerHeight / 2;
      }, id);
      assert.equal(await find(".primary:focus").count(), 0);
    }
    await page.goBack();
    await page.waitForFunction(() => Math.abs(document.querySelector("#teams").getBoundingClientRect().top) < 2);
    await page.evaluate(() => history.replaceState(null, "", "/"));
  }
  await find("#top").click();
  await step(0);
  await find("#language").click();
  assert.equal(await find("html").getAttribute("lang"), "hi");
  assert.equal(await find("#questions-title").textContent(),"निरीक्षण से पहले");
  await layout();
  await find(".steps button").last().click();
  await step(3);
  assert.equal(probes, 0);
  await find(".primary").press("Enter");
  await find(".login-card").waitFor();
  await layout();
  assert.equal(await page.evaluate(() => document.querySelector("#distance").offsetHeight),0);
  assert.ok(await find("#details").isHidden());
  assert.equal(page.url(), origin + "/login");
  assert.equal(documents, 1);
  assert.ok(await find(".role-btn.active").evaluate(b => b === document.activeElement));
  assert.equal(await find("#li-secret").getAttribute("type"), cloud ? "password" : "text");
  await ready();
  const initialProbes = probes;
  await find("#li-secret").fill(require("node:crypto").randomUUID());
  await page.keyboard.press("Escape");
  await find(".primary").waitFor();
  assert.equal(await find("#li-secret").inputValue(), "");
  assert.ok(await find(".primary").evaluate(a => a === document.activeElement));
  await page.goForward();
  await find(".login-card").waitFor();
  await find(".back").click();
  await find(".primary").waitFor();
  if (live) assert.ok(initialProbes > 0);
  else assert.equal(initialProbes, cloud ? 1 : 0);
  assert.equal(probes, initialProbes);
  assert.equal(documents, 1);
  await page.goto(origin + "/login?role=supervisor");
  await find(".login-card").waitFor();
  await ready();
  assert.equal(await find(".role-btn.active").getAttribute("data-role"), "supervisor");
  assert.equal(await find("#li-secret").getAttribute("type"), "password");
  await find(".back").click();
  await find(".intro").waitFor();
  assert.equal(page.url(), origin + "/");
  if (width === 1024) {
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await page.goto(origin);
    await find(".scene.flat .photo").waitFor();
    await find("#explore").click();
    await find(".scene[data-row='1']").waitFor();
    assert.ok(await find(".readings button").first().isEnabled());
  }
  await find("#begin").click();
  await find(".login-card").waitFor();
  assert.equal(page.url(), origin + "/login");
  await ready();
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Passed", width);
}

async function main() {
  const browser = await engine.launch();
  try {
    for (const width of [320, 360, 390, 680, 768, 1024, 1280, 1440]) await check(browser, width);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
