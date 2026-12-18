// Replay a public OCR result. No camera, session or user evidence is accessed.
const labelExample = (() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const stage = $(".stage"), scene = $(".scene"), canvas = $(".product");
  const studio = $(".studio"), copy = $(".copy"), progress = $(".progress");
  const photo = $(".photo"), findings = $(".findings"), gaps = $(".gaps"), sheet = $(".sheet");
  const steps = all(".steps button"), last = steps.length-1;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const example = InspectionExample;
  const fields = Object.entries(example.checks);
  const missing = fields.filter(([,c]) => c.status==="NOT_ASSESSABLE");
  const passed = fields.filter(([,c]) => c.status==="PASS");
  const boxes = passed.filter(([,c]) => c.box);
  const headings = ["product_name","net_quantity","mrp","date"];
  const report = $("#report");
  let t, chapters, draw;
  let index=0, frame=0, lastTime=0, camera=0, velocity=0, goal=0;
  let position=0, start=0, length=0, playTimer, playing=false;
  let drag, spin=0, tilt=0, targetSpin=0, targetTilt=0;

  try { draw=PackageScene.create(canvas); } catch { /* The source and report remain usable. */ }
  if (!draw) scene.classList.add("flat");

  function node(tag, text) {
    const el=document.createElement(tag);
    el.textContent=text;
    return el;
  }
  const names = {
    product_name:["Product","उत्पाद"], net_quantity:["Net quantity","शुद्ध मात्रा"],
    mrp:["MRP","एमआरपी"], date:["Manufactured","निर्माण तिथि"],
    manufacturer:["Manufacturer","निर्माता"], address:["Address","पता"],
    consumer_care:["Consumer care","उपभोक्ता सेवा"], readability:["Photo quality","फ़ोटो की गुणवत्ता"]
  };
  const title = key => t(...names[key]);
  function value(key) {
    const check=example.checks[key];
    if (check.status==="NOT_ASSESSABLE") return t("Not detected","नहीं मिला");
    if (key==="readability") return check.value+"/100";
    return (key==="mrp" ? "₹" : "")+check.value;
  }

  // Project the actual OCR rectangles over the same source image at every width.
  function showEvidence(key) {
    all(".readings button").forEach(b => b.setAttribute("aria-pressed",String(b.dataset.field===key)));
    all(".highlights i").forEach(box => box.classList.toggle("selected",box.dataset.field===key));
  }
  function buildEvidence() {
    const [w,h]=example.size;
    $(".readings").replaceChildren();
    $(".highlights").replaceChildren();
    for (const [key,{box}] of boxes) {
      const [x,y,right,bottom]=box;
      const mark=document.createElement("i");
      mark.dataset.field=key;
      Object.assign(mark.style,{
        left:(x-8)/w*100+"%", top:(y-8)/h*100+"%",
        width:(right-x+16)/w*100+"%",height:(bottom-y+16)/h*100+"%"
      });
      $(".highlights").append(mark);
      const button=document.createElement("button");
      button.type="button";
      button.dataset.field=key;
      button.append(node("span",title(key)),node("strong",value(key)));
      button.onclick=() => { pause(); showEvidence(key); };
      $(".readings").append(button);
    }
    showEvidence("mrp");
    $(".finding-title").textContent=t("Label readings","लेबल के विवरण");
    $(".gaps .finding-title").textContent=t("Not detected","नहीं मिला");
    $(".gaps ul").replaceChildren(...missing.map(([key])=>node("li",title(key))));
    $(".gaps p").textContent=t("Next shot · Contact panel","अगली फ़ोटो · संपर्क विवरण");
  }
  function buildReport() {
    const summary=t(passed.length+" passed · "+missing.length+" need another photo",
      passed.length+" जाँच सफल · "+missing.length+" के लिए नई फ़ोटो चाहिए");
    $(".sheet h2").textContent=t("Inspection report","निरीक्षण रिपोर्ट");
    $("#report-title").textContent=t("Sample inspection report","नमूना निरीक्षण रिपोर्ट");
    all(".verdict").forEach(el=>el.textContent=t("Needs review","समीक्षा ज़रूरी"));
    $(".sheet-summary").textContent=$("#report .summary").textContent=summary;
    const list=$("#report dl");
    list.replaceChildren();
    $(".sheet-fields").replaceChildren();
    for (const [key,check] of [...passed,...missing]) {
      const reading=node("dd",value(key));
      if (check.status!=="PASS") reading.className="warning";
      list.append(node("dt",title(key)),reading);
      if (headings.includes(key)) {
        const row=document.createElement("div");
        row.append(node("span",title(key)),node("strong",value(key)));
        $(".sheet-fields").append(row);
      }
    }
    $("#report .recommend").textContent=t(
      "Photograph the manufacturer’s name, address and consumer-care details. An officer must check the evidence before making a decision.",
      "निर्माता का नाम, पता और उपभोक्ता सेवा विवरण फिर से फ़ोटो में लें। निर्णय से पहले अधिकारी साक्ष्य जाँचें।");
    $("#print").textContent=t("Print / Save PDF","प्रिंट / पीडीएफ़");
    $("#view-report").textContent=t("View all checks","सारी जाँच देखें");
    sourceVisible(false);
  }
  function sourceVisible(open) {
    $("#original").hidden=!open;
    $("#source").setAttribute("aria-expanded",String(open));
    $("#source").textContent=open ? t("Hide label","लेबल छिपाएँ") : t("Show label","लेबल देखें");
  }
  function openReport() {
    pause();
    sourceVisible(false);
    report.showModal();
    report.scrollTop=0;
  }
  $("#sample").onclick=$("#view-report").onclick=openReport;
  $("#source").onclick=()=>{
    sourceVisible($("#original").hidden);
    if (!$("#original").hidden) $("#original").scrollIntoView({block:"nearest"});
  };
  $("#print").onclick=()=>window.print();

  function describe() {
    const [caption,first,second,body,action,hint] = chapters[index];
    scene.dataset.row=index;
    $(".chapter span").textContent=caption;
    $("#headline span").textContent=first;
    $("#headline span + span").textContent=second;
    $(".description").textContent=body;
    $("#explore span").textContent=action;
    $(".hint span").textContent=index===0 ? t("Drag to rotate · Scroll to explore","घुमाएँ या नीचे स्क्रॉल करें") : hint;
    steps.forEach((button,i)=>button.setAttribute("aria-pressed",String(i===index)));
    for (const [i,layer] of [findings,gaps,sheet].entries()) {
      if (index!==i+1 && layer.contains(document.activeElement)) steps[index].focus({preventScroll:true});
      layer.inert=index!==i+1 || signingIn();
    }
    canvas.setAttribute("aria-label", index===0 ? t("A carton, a shampoo bottle and a coffee can","डिब्बा, शैम्पू और कॉफ़ी का कैन") : value("product_name"));
  }
  const signingIn = () => document.body.classList.contains("signing-in");
  const clamp = x => Math.max(0, Math.min(1,x));
  const ease = x => clamp(x)**2*(3-2*clamp(x));

  // Shared depth and rotation for the package, its label and the paper report.
  // No layout measurements in this loop. Stop drawing as soon as it settles.
  function present(at,moving) {
    const scan=ease(at), check=ease(at-1), file=ease(at-2);
    const shown=Math.round(at);
    if (shown!==index) { index=shown; describe(); }
    const between=Math.sin(at*Math.PI)**4;
    copy.style.opacity=1-.25*between;
    progress.style.transform="scaleX("+((1+at)/steps.length)+")";
    studio.style.setProperty("--focus",scan);
    studio.style.setProperty("--check",check);
    photo.style.opacity=ease((at-.28)*2.1)*(1-.42*file);
    photo.style.transform=`translate3d(${7-39*check+4*file}%,${2-4*scan}%,0) rotateY(${78*(1-scan)-15*check}deg) rotateZ(${-4-5*file}deg) scale(${.48+.52*scan-.12*file})`;
    findings.style.opacity=ease((at-.31)*4)*(1-ease((at-1.43)*4));
    findings.style.transform=`translate3d(${(1-scan)*75+check*20}%,0,0) rotateY(${(1-scan)*46}deg)`;
    gaps.style.opacity=ease((at-1.3)*4)*(1-ease((at-2.42)*4));
    gaps.style.transform=`translate3d(${(1-check)*55}%,${-file*18}%,0) rotateY(${-38*(1-check)}deg)`;
    sheet.style.opacity=ease((at-2.27)*3.8);
    sheet.style.transform=`translate3d(${(1-file)*38}%,${(1-file)*42}%,56px) rotateX(${54*(1-file)}deg) rotateY(${(1-file)*-35-7}deg) rotateZ(${(1-file)*15+3}deg)`;
    scene.classList.toggle("moving",moving);
    if (at<2 && draw) draw(at,spin,tilt,moving || Boolean(drag));
  }
  function animate(time) {
    frame=0;
    const dt=Math.min(.05,(time-(lastTime||time-16))/1000);
    lastTime=time;
    // Exact critically damped spring. A reversal keeps the current velocity.
    const omega=24, delta=camera-goal, change=velocity+omega*delta;
    const decay=Math.exp(-omega*dt);
    camera=goal+(delta+change*dt)*decay;
    velocity=(velocity-omega*change*dt)*decay;
    if (reduced.matches || Math.abs(camera-goal)+Math.abs(velocity)<.002) {
      camera=goal;
      velocity=0;
    }
    const follow=reduced.matches || drag ? 1 : 1-Math.exp(-dt*12);
    spin+=(targetSpin-spin)*follow;
    tilt+=(targetTilt-tilt)*follow;
    const moving=camera!==goal || Math.abs(spin-targetSpin)+Math.abs(tilt-targetTilt)>.001;
    present(camera,moving);
    if (moving) render();
    else lastTime=0;
  }
  function render() {
    if (!frame) frame=requestAnimationFrame(animate);
  }
  function syncScroll() {
    if (!chapters || !length || signingIn()) return;
    const at=clamp((scrollY-start)/length)*last;
    if (playing && scrollY>start+length+2) pause();
    if (position===at) return;
    position=at;
    if (!drag) targetSpin=targetTilt=0;
    // Small resting zones keep each step readable. The same scroll position
    // always maps to the same view, even after pausing or changing direction.
    const step=Math.floor(at);
    const next=reduced.matches ? Math.round(at) : step+ease((at-step-.12)/.76);
    if (next!==goal || spin!==targetSpin || tilt!==targetTilt) {
      goal=next;
      render();
    }
  }
  function measure() {
    start=Math.max(0,stage.offsetHeight-innerHeight);
    length=$("#distance").offsetHeight;
    stage.style.top=(-start)+"px";
    syncScroll();
  }
  function go(step) {
    if (signingIn()) return;
    const next=(step+steps.length)%steps.length;
    targetSpin=targetTilt=0;
    window.scrollTo({top:next ? start+length*next/last : 0,
      behavior:reduced.matches ? "instant" : "smooth"});
    render();
  }
  function playLabel() {
    $("#play").setAttribute("aria-pressed",String(playing));
    $("#play span").textContent=playing ? t("Pause","रोकें") : t("Play tour","टूर देखें");
  }
  function pause() {
    clearTimeout(playTimer);
    playing=false;
    if (t) playLabel();
  }
  function play() {
    playing=true;
    playLabel();
    let step=index===last ? 0 : index+1;
    const advance=()=>{
      go(step);
      if (step===last) return pause();
      const delay=step===0 ? 2200 : 4800;
      step++;
      playTimer=setTimeout(advance,delay);
    };
    advance();
  }
  function reset() {
    pause();
    index=position=goal=camera=velocity=spin=targetSpin=tilt=targetTilt=0;
    describe();
    measure();
    render();
  }
  $("#play").onclick=()=>playing ? pause() : play();
  $("#explore").onclick=()=>{ pause(); if (index===last) openReport(); else go(index+1); };
  steps.forEach((button,i)=>button.onclick=()=>{ pause(); go(i); });
  $("#previous").onclick=()=>{ pause(); go(index-1); };
  $("#next").onclick=()=>{ pause(); go(index+1); };
  $(".rail").onkeydown=event=>{
    if (!["ArrowLeft","ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    pause();
    const next=(index+(event.key==="ArrowLeft"?last:1))%steps.length;
    if (steps.includes(event.target)) steps[next].focus({preventScroll:true});
    go(next);
  };
  window.addEventListener("scroll",syncScroll,{passive:true});
  window.addEventListener("resize",measure);
  for (const event of ["wheel","touchstart"]) {
    window.addEventListener(event,e=>{ if (playing && !e.target.closest("#play")) pause(); },{passive:true});
  }
  document.addEventListener("keydown",e=>{
    if (["Home","End","ArrowUp","ArrowDown","PageUp","PageDown","Escape"].includes(e.key)) pause();
  });
  document.addEventListener("visibilitychange",()=>{ if (document.hidden) pause(); });
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(stage);
  reduced.addEventListener("change",()=>{ position=-1; syncScroll(); render(); });

  canvas.addEventListener("pointerdown",event=>{
    if (!event.isPrimary || event.button!==0 || drag || index!==0) return;
    pause();
    canvas.setPointerCapture(event.pointerId);
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,spin};
    scene.classList.add("dragging");
  });
  canvas.addEventListener("pointermove",event=>{
    if (index!==0) return;
    if (!drag && event.pointerType==="mouse" && !reduced.matches) {
      targetTilt=.09*(.5-event.offsetY/canvas.clientHeight);
      targetSpin=.28*(.5-event.offsetX/canvas.clientWidth);
      render();
    }
    if (event.pointerId!==drag?.id) return;
    targetSpin=drag.spin+(drag.x-event.clientX)/canvas.clientWidth*6;
    targetTilt=Math.max(-.09, Math.min(.23,(event.clientY-drag.y)/canvas.clientHeight));
    render();
  });
  canvas.addEventListener("pointerleave",()=>{ if (!drag) targetSpin=targetTilt=0; render(); });
  canvas.addEventListener("lostpointercapture",event=>{
    if (event.pointerId!==drag?.id) return;
    drag=null;
    scene.classList.remove("dragging");
    targetSpin=targetTilt=0;
    render();
  });

  function explain(button,texts) {
    pause();
    $("#info-title").textContent=button.textContent;
    $("#info ol").replaceChildren(...texts.map(text=>node("li",text)));
    $("#info").showModal();
  }
  $("#guide").onclick=()=>{ pause(); FieldGuide.move("examples"); };
  $("#team-link").onclick=()=>{ pause(); FieldGuide.move("teams"); };
  $(".scroll-link").onclick=()=>{ pause(); FieldGuide.move("examples"); };
  $("#help").onclick=()=>explain($("#help"),t([
    "This tour replays a sample scan. It uses no camera and saves nothing to your history.",
    "Sign in with your assigned ID. Ask your supervisor or administrator for access or a password reset."
  ],[
    "यह टूर एक नमूना स्कैन दिखाता है। यह कैमरे का उपयोग नहीं करता और इतिहास में कुछ नहीं जोड़ता।",
    "दी गई आईडी से साइन इन करें। खाते या नए पासवर्ड के लिए पर्यवेक्षक या व्यवस्थापक से संपर्क करें।"
  ]));
  function translate(translateText) {
    t=translateText;
    FieldGuide.translate(t);
    $("nav").setAttribute("aria-label",t("Main","मुख्य"));
    $("#guide").textContent=t("How it works","प्रक्रिया");
    $("#sample").textContent=t("Sample report","नमूना रिपोर्ट");
    $("#help").textContent=t("Help","मदद");
    all(".close").forEach(el=>el.setAttribute("aria-label",t("Close","बंद करें")));
    scene.setAttribute("aria-label",t("Sample inspection","नमूना निरीक्षण"));
    $("#previous").setAttribute("aria-label",t("Previous step","पिछला चरण"));
    $("#next").setAttribute("aria-label",t("Next step","अगला चरण"));
    $(".steps").setAttribute("aria-label",t("Walkthrough","निरीक्षण के चरण"));
    chapters=t([
      ["Package inspection","Read the label.","Keep the proof.","Check the price, quantity and dates on a pack. Keep the original photo with every finding in your inspection report.","Start sample scan","Drag to rotate"],
      ["Text recognition","Check each","reading.","CompliScan reads the photo and links each value to the printed text. Select a reading to see its source.","Check declarations","Select a reading"],
      ["Declaration checks","Find what’s","missing.","The scan couldn’t confirm the manufacturer, address or consumer contact. Add a photo of the contact panel.","Generate report","Review needed"],
      ["Inspection report","Share the","findings.","The report keeps the readings, the original photo and the open questions together for your supervisor.","Open report","Sample report"]
    ],[
      ["पैकेज निरीक्षण","लेबल पढ़ें।","सबूत रखें।","पैकेट पर कीमत, मात्रा और तारीख जाँचें। रिपोर्ट में हर जानकारी के साथ मूल फ़ोटो रखें।","नमूना स्कैन करें","खींचकर घुमाएँ"],
      ["टेक्स्ट पहचान","लेबल","पढ़ें।","CompliScan फ़ोटो पढ़कर हर विवरण को छपे टेक्स्ट से जोड़ता है। जगह देखने के लिए रीडिंग चुनें।","विवरण जाँचें","रीडिंग चुनें"],
      ["विवरण की जाँच","क्या छूट","गया?","फ़ोटो में तीन विवरण नहीं मिले। निर्णय से पहले अधिकारी पास से नई फ़ोटो ले सकते हैं।","रिपोर्ट बनाएँ","समीक्षा ज़रूरी"],
      ["निरीक्षण रिपोर्ट","निष्कर्ष","साझा करें।","रिपोर्ट में रीडिंग, मूल फ़ोटो और बाकी सवाल एक साथ होते हैं ताकि पर्यवेक्षक जाँच सकें।","रिपोर्ट खोलें","नमूना रिपोर्ट"]
    ]);
    const labels=t(["Overview","Scan label","Check details","Report"],["परिचय","स्कैन","जाँच","रिपोर्ट"]);
    steps.forEach((button,i)=>button.querySelector("span").textContent=labels[i]);
    buildEvidence();
    buildReport();
    playLabel();
    describe();
  }
  translate.reset=reset;
  return translate;
})();
