// These examples are entirely local. No camera or account is needed.
const labelExample = (() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const scene = $(".scene");
  const canvas = $(".product");
  const stage = $(".stage");
  const distance = $("#distance");
  const fields = [...document.querySelectorAll(".readings button")];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const values = ["", "250 g", "₹180", "08 / 2026"];
  const last = fields.length-1;
  const clamp = x => Math.max(0, Math.min(last,x));
  let draw;
  try { draw = PackageScene.create(canvas); } catch { /* Text and login still work. */ }
  if (!draw) scene.classList.add("flat");

  // The page scrolls normally. Only the portion after the entire stage has
  // entered the viewport drives the camera, including on short screens.
  let t, chapters, drag, frame, lastTime;
  let start = 0, length = 0, index = 0, position = 0;
  let camera = 0, goal = 0, settle;
  let spin = 0, pitch = 0, targetPitch = 0, spinTarget = 0;
  function animate(now) {
    frame = null;
    const dt = Math.min(60, now-(lastTime || now-16));
    lastTime = now;
    const ease = reduced.matches || drag ? 1 : 1-Math.exp(-dt/120);
    pitch += (targetPitch-pitch)*ease;
    spin += (spinTarget-spin)*ease;
    camera = reduced.matches ? index : camera+(goal-camera)*(1-Math.exp(-dt/76));
    if (Math.abs(goal-camera)<.001) camera=goal;
    const delta=camera-index;
    scene.classList.toggle("moving", !reduced.matches && Math.abs(delta)>.12);
    scene.style.setProperty("--sweep", (50+Math.max(-.47,Math.min(.47,delta))*80)+"%");
    draw?.(camera,spin,pitch);
    if (Math.abs(spin-spinTarget)+Math.abs(pitch-targetPitch)>.001 || camera!==goal) render();
    else lastTime = null;
  }
  function render() {
    if (!frame) frame = requestAnimationFrame(animate);
  }
  function describe() {
    const [label,first,second,body,next,product] = chapters[index];
    scene.dataset.row = index;
    $(".chapter").hidden = !index;
    $(".chapter").textContent = "0"+index+"   /   0"+last+"     "+label;
    $("#headline span").textContent = first;
    $("#headline span + span").textContent = second;
    $(".description").textContent = body;
    $("#explore span").textContent = next;
    $("#explore").classList.toggle("return",index===last);
    $(".callout").hidden = !index;
    $(".callout span").textContent = label;
    $(".callout strong").textContent = values[index];
    fields.forEach((button,i) => button.setAttribute("aria-pressed", String(i===index)));
    canvas.setAttribute("aria-label", product + (index ? " · "+label+" "+values[index] : ""));
  }
  function syncScroll() {
    if (!chapters || !length || document.body.classList.contains("signing-in")) return;
    const at = clamp((scrollY-start)/length*last);
    if (at===position) return;
    position=at;
    if (!drag) {
      spinTarget=0;
      targetPitch=0;
    }
    const step=Math.round(position);
    if (step!==index) {
      index=step;
      describe();
      if (!reduced.matches && $(".copy").animate) {
        $(".copy").animate([{opacity:.28,transform:"translateY(10px)"},{opacity:1,transform:"none"}],
          {duration:330,easing:"ease-out"});
      }
    }
    $(".progress").style.transform="scaleX(" + position/last + ")";
    // Settle the objects when the wheel or finger stops between two steps.
    // Never snap the document or capture the user's vertical scroll.
    clearTimeout(settle);
    goal=reduced.matches ? index : position;
    settle=setTimeout(() => { goal=index; render(); }, 125);
    render();
  }
  function measure() {
    start=Math.max(0,stage.offsetHeight-innerHeight);
    length=distance.offsetHeight;
    stage.style.top=(-start)+"px";
    syncScroll();
  }
  function go(step) {
    if (document.body.classList.contains("signing-in")) return;
    const next = (step+fields.length)%fields.length;
    spinTarget=targetPitch=0;
    render();
    window.scrollTo({top:next ? start+length*next/last : 0,
      behavior:reduced.matches ? "instant" : "smooth"});
  }
  function reset() {
    clearTimeout(settle);
    index=position=goal=camera=spin=spinTarget=pitch=targetPitch=0;
    $(".progress").style.transform="scaleX(0)";
    scene.classList.remove("moving");
    describe();
    measure();
    render();
  }
  $("#explore").onclick = () => go(index+1);
  fields.forEach((button,i) => button.onclick = () => go(i));
  $("#previous").onclick = () => go(index-1);
  $("#next").onclick = () => go(index+1);
  scene.addEventListener("keydown", event => {
    if (!["ArrowLeft","ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const next=(index+(event.key==="ArrowLeft"?last:1))%fields.length;
    go(next);
    if (fields.includes(event.target)) fields[next].focus({preventScroll:true});
  });
  window.addEventListener("scroll",syncScroll,{passive:true});
  window.addEventListener("resize",measure);
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(stage);
  reduced.addEventListener("change",() => { goal=index; render(); });

  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button!==0 || drag) return;
    canvas.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,spin};
    scene.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", event => {
    if (!drag && event.pointerType==="mouse" && !reduced.matches) {
      targetPitch=.09*(.5-event.offsetY/canvas.clientHeight);
      render();
    }
    if (event.pointerId!==drag?.id) return;
    spinTarget=drag.spin+(drag.x-event.clientX)/canvas.clientWidth*6;
    targetPitch=Math.max(-.09, Math.min(.23,(event.clientY-drag.y)/canvas.clientHeight));
    render();
  });
  canvas.addEventListener("pointerleave", () => { targetPitch=0; render(); });
  canvas.addEventListener("lostpointercapture", event => {
    if (event.pointerId!==drag?.id) return;
    drag=null;
    scene.classList.remove("dragging");
    spinTarget=targetPitch=0;
    render();
  });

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
    t("Scroll or choose a step to see a label example. Drag a package to turn it. The examples use no camera.",
      "स्क्रॉल करें या कोई चरण चुनें। पैकेट घुमाने के लिए खींचें। उदाहरणों में कैमरे का उपयोग नहीं होता।"),
    t("Sign in with your assigned role and ID. Ask your supervisor or administrator for access or a password reset.",
      "अपनी भूमिका और आईडी से साइन इन करें। खाते या नए पासवर्ड के लिए पर्यवेक्षक या व्यवस्थापक से संपर्क करें।"),
  ]));

  function translate(translateText) {
    t=translateText;
    $("nav").setAttribute("aria-label",t("Main","मुख्य"));
    $("#guide").textContent=t("How it works","कैसे काम करता है");
    $("#help").textContent=t("Help","मदद");
    $("#info button").setAttribute("aria-label",t("Close","बंद करें"));
    scene.setAttribute("aria-label",t("Interactive label examples","लेबल के उदाहरण"));
    $("#previous").setAttribute("aria-label",t("Previous step","पिछला चरण"));
    $("#next").setAttribute("aria-label",t("Next step","अगला चरण"));
    $(".readings").setAttribute("aria-label",t("Inspection steps","निरीक्षण के चरण"));
    $(".scan-status").textContent=t("Drag to rotate","खींचकर घुमाएँ");
    chapters=t([
      ["Overview","Every label","in focus.","Photograph a package, check the printed details and send the evidence for review with CompliScan.","Scroll to explore","A carton, a bottle and a can"],
      ["Net quantity","Capture","the label.","Photograph one product at a time. Keep the quantity and its unit in the frame.","Check the price","Oat carton"],
      ["MRP","Check","the price.","Match the reading to the price on the bottle. Add a close-up if a digit is hard to read.","Review the date","Body wash bottle"],
      ["Packed on","Review","the date.","Check the packing date against the photo. Send both to your supervisor for review.","Back to top","Coffee can"]
    ],[
      ["परिचय","हर लेबल","साफ़ पढ़ें।","CompliScan से पैकेट की फ़ोटो लें, छपे विवरण जाँचें और साक्ष्य समीक्षा के लिए भेजें।","नीचे स्क्रॉल करें","डिब्बा, बोतल और कैन"],
      ["शुद्ध मात्रा","लेबल की","फ़ोटो लें।","एक बार में एक ही पैकेट लें। पूरा लेबल फ़्रेम में रखें ताकि वज़न और इकाई साफ़ दिखें।","कीमत जाँचें","ओट्स का डिब्बा"],
      ["एमआरपी","कीमत","जाँचें।","CompliScan की रीडिंग का बोतल पर छपी कीमत से मिलान करें। अंक धुँधले हों तो पास से फ़ोटो लें।","तारीख देखें","बॉडी वॉश की बोतल"],
      ["पैकिंग","तारीख","देखें।","जमा करने से पहले पैकिंग की तारीख फ़ोटो से मिलाएँ। पर्यवेक्षक दोनों को साथ देख सकते हैं।","ऊपर जाएँ","कॉफ़ी का कैन"]
    ]);
    fields.forEach((button,i) => {
      const name=chapters[i][0];
      button.querySelector("span").textContent=name;
      button.setAttribute("aria-label",name+(i?" · "+values[i]:""));
    });
    describe();
  }
  translate.reset=reset;
  return translate;
})();
