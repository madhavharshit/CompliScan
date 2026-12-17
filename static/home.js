// The illustration has no access to camera, accounts or stored evidence.
const labelExample = (() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const scene = $(".scene");
  const canvas = $(".product");
  const fields = [...document.querySelectorAll(".readings button")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const values = ["250 g", "₹320", "08 / 2026"];
  const turn = Math.PI * 2 / fields.length;
  let draw;
  try { draw = TeaTin.create(canvas); } catch { /* Keep sign-in available without Canvas. */ }
  if (!draw) scene.classList.add("flat");
  let t, timer, frame, drag, lastTime, scanning = false;
  let angle = reduced.matches ? 0 : -.6, target = 0;
  let pitch = .24, tilt = reduced.matches ? .09 : .22, hover = 0;
  let side = 0;
  const wrap = index => (index % fields.length + fields.length) % fields.length;

  function animate(time) {
    frame = null;
    const dt = Math.min(50, time - (lastTime || time - 16));
    lastTime = time;
    const ease = reduced.matches || drag ? 1 : 1 - Math.exp(-dt/119);
    angle += (target - angle)*ease;
    const nextPitch = drag ? drag.pitch : .205 + hover;
    const nextTilt = drag ? drag.tilt : side === 0 ? .09 : -.035;
    pitch += (nextPitch - pitch)*ease;
    tilt += (nextTilt - tilt)*ease;
    const moving = Math.abs(target-angle) + Math.abs(nextTilt-tilt) + Math.abs(nextPitch-pitch) > .001;
    draw?.(angle,pitch,tilt);
    if (moving) frame = requestAnimationFrame(animate);
    else lastTime = null;
  }
  function render() {
    if (!frame) frame = requestAnimationFrame(animate);
  }
  function describe() {
    fields.forEach((button, i) => button.setAttribute("aria-pressed", String(i === side)));
    const label = fields[side].textContent;
    $(".callout span").textContent = label;
    $(".callout strong").textContent = values[side];
    canvas.setAttribute("aria-label", t("Assam tea tin", "असम चाय का डिब्बा") + " · " + label + " " + values[side]);
    $(".scan-status").textContent = scanning ? t("Reading label…", "लेबल पढ़ रहे हैं…")
      : t("Drag to rotate", "खींचकर घुमाएँ");
    $("#replay span").textContent = scanning ? t("Stop scan", "स्कैन रोकें") : t("Scan this tin", "डिब्बा स्कैन करें");
    $(".callout").getAnimations?.().forEach(animation => animation.cancel());
    if (!reduced.matches && $(".callout").animate) $(".callout").animate([
      { opacity: 0, transform: "translateX(-9px)" }, { opacity: 1, transform: "none" }
    ], { duration: 300, delay: 260, fill: "backwards" });
  }
  function select(index) {
    side = wrap(index);
    scene.dataset.row = side;
    target = (side + fields.length * Math.round((angle / turn - side) / fields.length)) * turn;
    render();
    describe();
  }
  function stop() {
    clearTimeout(timer);
    if (!scanning) return;
    scanning = false;
    scene.classList.remove("scanning");
    describe();
  }
  function start() {
    if (scanning) return stop();
    scanning = true;
    scene.classList.add("scanning");
    const initial = side;
    let step = 0;
    const advance = () => {
      if (step === fields.length) return stop();
      select(initial + step++);
      timer = setTimeout(advance, 1750);
    };
    advance();
  }
  $("#replay").addEventListener("click", start);
  fields.forEach((button,i) => button.addEventListener("click", () => { stop(); select(i); }));
  $("#previous").onclick = () => { stop(); select(side-1); };
  $("#next").onclick = () => { stop(); select(side+1); };
  scene.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    stop();
    select(side + (event.key === "ArrowLeft" ? -1 : 1));
    if (fields.includes(event.target)) fields[side].focus();
  });
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    stop();
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x:event.clientX, y:event.clientY, angle, pitch, tilt };
    scene.classList.add("dragging");
  });
  canvas.addEventListener("pointerleave", () => { hover = 0; render(); });
  canvas.addEventListener("pointermove", event => {
    if (!drag && event.pointerType === "mouse" && !reduced.matches) {
      hover = .085*(.5-event.offsetY/canvas.clientHeight);
      render();
    }
    if (event.pointerId !== drag?.id) return;
    const delta = (drag.x-event.clientX) / canvas.clientWidth;
    target = drag.angle + delta*5.4;
    drag.pitch = Math.max(.07, Math.min(.43, .205+(event.clientY-drag.y)/canvas.clientHeight));
    drag.tilt = Math.max(-.14, Math.min(.14, .05-delta*.16));
    render();
  });
  canvas.addEventListener("lostpointercapture", event => {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    scene.classList.remove("dragging");
    select(Math.round(target/turn));
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  reduced.addEventListener("change", () => { stop(); render(); });

  function explain(trigger, items) {
    const dialog = $("#info");
    $("#info-title").textContent = trigger.textContent;
    $("#info ol").replaceChildren(...items.map(text => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
    dialog.showModal();
  }
  $("#guide").addEventListener("click", event => explain(event.currentTarget, [
    t("Photograph one product at a time. Include the label and a close-up of the price and date stamp.",
      "एक बार में एक ही उत्पाद की फ़ोटो लें। लेबल, कीमत और तारीख की साफ़ फ़ोटो शामिल करें।"),
    t("Compare each reading with its photo. Retake unclear details without losing the original evidence.",
      "हर विवरण को फ़ोटो से मिलाएँ। मूल फ़ोटो रखकर अस्पष्ट हिस्से की नई फ़ोटो लें।"),
    t("Submit the inspection. A supervisor can review the evidence and track any follow-up.",
      "निरीक्षण जमा करें। पर्यवेक्षक साक्ष्य की समीक्षा और आगे की कार्रवाई देख सकते हैं।"),
  ]));
  $("#help").addEventListener("click", event => explain(event.currentTarget, [
    t("Drag the tin or choose a declaration to inspect its printed value. This example uses no camera.",
      "डिब्बा घुमाएँ या कोई विवरण चुनें। इस उदाहरण में कैमरे का उपयोग नहीं होता।"),
    t("Sign in with your assigned role and ID. Ask your supervisor or administrator for access or a password reset.",
      "अपनी भूमिका और आईडी से साइन इन करें। खाते या नए पासवर्ड के लिए पर्यवेक्षक या व्यवस्थापक से संपर्क करें।"),
  ]));

  function translate(translateText) {
    t = translateText;
    $("nav").setAttribute("aria-label", t("Main", "मुख्य"));
    $("#guide").textContent = t("How it works", "कैसे काम करता है");
    $("#help").textContent = t("Help", "मदद");
    $("#info button").setAttribute("aria-label", t("Close", "बंद करें"));
    scene.setAttribute("aria-label", t("Interactive label example", "लेबल स्कैन का उदाहरण"));
    $("#previous").setAttribute("aria-label",t("Previous side","पिछला भाग"));
    $("#next").setAttribute("aria-label",t("Next side","अगला भाग"));
    $(".readings").setAttribute("aria-label", t("Inspect a declaration", "लेबल पर विवरण चुनें"));
    const names = t(["Net quantity","MRP","Packed on"], ["मात्रा","एमआरपी","पैकिंग"]);
    fields.forEach((button, i) => {
      button.querySelector("span").textContent = names[i];
      button.setAttribute("aria-label", names[i] + " · " + values[i]);
    });
    select(side);
  }
  if (draw) requestAnimationFrame(() => TeaTin.landscape($("#estate")));
  translate.stop = stop;
  return translate;
})();
