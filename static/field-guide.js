// The label viewer uses synthetic fixtures only. Coordinates are native image pixels.
const FieldGuide = typeof InspectionExample !== "undefined" && (() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const strings = all("[data-hi]").map(el => [el,el.textContent]);
  const descriptions = all("[data-hi-alt]").map(el => [el,el.alt]);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const cases = {
    conflict:{
      image:"conflict", title:"Heritage Milk",
      boxes:[[138,420,282,450],[513,421,649,445]],
      result:["Price conflict · verify the pack","अलग-अलग कीमतें · पैकेट की जाँच करें"]
    },
    incomplete:{
      image:"label", title:"FreshGlow Shampoo",
      boxes:[InspectionExample.checks.mrp.box,InspectionExample.checks.date.box],
      result:["3 details need another photo","3 विवरणों के लिए नई फ़ोटो चाहिए"]
    },
    clear:{
      image:"clear", title:"PureSip Face Wash",
      boxes:[[139,301,420,328],[139,412,297,438],[141,631,538,659]],
      result:["8 of 8 checks passed","8 में से 8 जाँच सफल"]
    }
  };
  const board=$(".evidence-board");
  const buttons=all("[data-case]");
  const studies=all("[data-sample]");
  const roles=all(".switch-role button");
  const instructions=all(".role-steps"), screens=all(".handset img");
  let t;
  function showCase(key) {
    const sample=cases[key];
    board.dataset.view=key;
    $("#enlarged").dataset.source=key;
    studies.forEach(study=>study.setAttribute("aria-hidden",String(study.dataset.sample!==key)));
    $("#case-name").textContent=sample.title;
    const number=buttons.findIndex(button=>button.dataset.case===key)+1;
    $(".folio").textContent=[number,buttons.length].map(n=>String(n).padStart(2,"0")).join(" / ");
    $(".evidence-status").textContent=t(...sample.result);
    buttons.forEach(button=>{
      const active=button.dataset.case===key;
      button.setAttribute("aria-pressed",String(active));
      $("#case-"+button.dataset.case).hidden=!active;
    });
    $(".marks").replaceChildren(...sample.boxes.map(([x,y,right,bottom])=>{
      const mark=document.createElement("i");
      Object.assign(mark.style,{
        left:(x-11)/9+"%",top:(y-10)/12+"%",
        width:(right-x+22)/9+"%",height:(bottom-y+20)/12+"%"
      });
      return mark;
    }));
  }
  // Scrolling changes only the illustration. Fetch each original on demand
  // and attach it with its marks only after it has decoded successfully.
  const viewer=$("#enlarged"), status=$("#label-status"), retry=$("#label-retry");
  let requestId=0;
  async function loadLabel() {
    const id=++requestId;
    const sample=cases[board.dataset.view];
    const current=()=>id===requestId && viewer.open;
    $("#case-image")?.remove();
    $(".marks").hidden=true;
    retry.hidden=true;
    status.textContent=t("Loading label…","लेबल लोड हो रहा है…");
    for (let attempt=0; attempt<2 && !sample.photo; attempt++) {
      const photo=new Image(900,1200);
      photo.alt=sample.title;
      photo.src="/static/img/example-"+sample.image+".png";
      let timer;
      try {
        await Promise.race([
          photo.decode(),
          new Promise((_,reject)=>{ timer=setTimeout(reject,10000); })
        ]);
        if (!current()) return;
        sample.photo=photo;
      } catch {
        if (!current()) return;
      } finally {
        clearTimeout(timer);
      }
    }
    if (!sample.photo) {
      status.textContent=t("Couldn’t load the label.","लेबल लोड नहीं हुआ।");
      retry.textContent=t("Try again","फिर कोशिश करें");
      retry.hidden=false;
      return;
    }
    status.textContent="";
    sample.photo.id="case-image";
    $(".label-face").prepend(sample.photo);
    $(".marks").hidden=false;
  }
  retry.onclick=loadLabel;
  $("#enlarge").onclick=()=>{
    $("#label-title").textContent=cases[board.dataset.view].title;
    $("#enlarge").focus({preventScroll:true});
    viewer.showModal();
    viewer.scrollTop=0;
    loadLabel();
  };
  function showRole(i) {
    screens[i].loading="eager";
    roles.forEach((item,j)=>{
      item.setAttribute("aria-pressed",String(i===j));
      instructions[j].hidden=i!==j;
      screens[j].setAttribute("aria-hidden",String(i!==j));
    });
    $(".switch-role").classList.toggle("review",i===1);
  }

  // A selection made by hand takes precedence until that chapter leaves the viewport.
  function chapter(id,controls,surface,select) {
    const section=$("#"+id);
    const wrap=section.querySelector(".section-wrap");
    const scene={section,wrap,manual:false,index:0,controls,choose};
    let pointer;
    function choose(index,manual=false) {
      if (manual) scene.manual=true;
      if (scene.index===index) return;
      if (controls===buttons) $(".evidence-status").setAttribute("aria-live",manual ? "polite" : "off");
      scene.index=index;
      select(index);
    }
    controls.forEach((button,i)=>{
      button.onclick=()=>choose(i,true);
      button.onkeydown=event=>{
        if (!["ArrowLeft","ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const next=(i+(event.key==="ArrowLeft"?-1:1)+controls.length)%controls.length;
        choose(next,true);
        controls[next].focus({preventScroll:true});
      };
    });
    surface.onpointerdown=event=>{
      if (!event.isPrimary || event.button!==0) return;
      pointer={id:event.pointerId,x:event.clientX,y:event.clientY,screen:screens.indexOf(event.target)};
      surface.setPointerCapture(pointer.id);
    };
    surface.onlostpointercapture=()=>{ pointer=null; };
    surface.onpointerup=event=>{
      if (pointer?.id!==event.pointerId) return;
      const dx=event.clientX-pointer.x,dy=event.clientY-pointer.y;
      const {screen}=pointer;
      pointer=null;
      if (screen>=0 && Math.hypot(dx,dy)<8) choose(screen,true);
      if (Math.abs(dx)<32 || Math.abs(dx)<Math.abs(dy)*1.4) return;
      choose((scene.index-Math.sign(dx)+controls.length)%controls.length,true);
    };
    return scene;
  }

  const labels=chapter("examples",buttons,$(".lightbox"),i=>showCase(buttons[i].dataset.case));
  const team=chapter("teams",roles,$(".phone"),showRole);
  const chapters=[labels,team];
  const walkthrough=$(".walkthrough");
  const meter=$(".case-progress");

  // Measure only when content or viewport geometry changes. Read all sizes
  // before changing sticky styles, then cache the resulting document positions.
  function measure() {
    if (document.body.classList.contains("signing-in")) return;
    for (const scene of chapters) {
      const {wrap}=scene;
      const style=getComputedStyle(wrap);
      const height=wrap.offsetHeight;
      const viewport=parseFloat(style.minHeight);
      const selector=scene.controls[0].parentElement;
      const limit=selector.parentElement.offsetTop+selector.offsetTop-18;
      const excess=Math.max(0,height-viewport);
      const padding=parseFloat(style.paddingBottom);
      // Never pin a preview that would hide the controls or the instructions.
      scene.pinned=viewport>0 && height>0 && excess<=limit+padding-12 && !reduced.matches;
      scene.offset=scene.pinned && excess>padding-12 ? Math.max(0,limit) : 0;
      scene.height=height;
    }
    for (const scene of chapters) {
      scene.section.style.setProperty("--pin-top",-scene.offset+"px");
      scene.section.classList.toggle("pinned",scene.pinned);
    }
    const y=scrollY;
    for (const scene of chapters) {
      const rect=scene.section.getBoundingClientRect();
      scene.top=rect.top+y;
      scene.bottom=rect.bottom+y;
      scene.distance=scene.pinned ? Math.max(0,rect.height-scene.height) : 0;
    }
    schedule();
  }

  // Let native scrolling move the sections. No second easing loop or
  // per-frame layout queries while the page is coasting.
  let frame=0;
  function schedule() {
    if (!frame && !reduced.matches && !document.body.classList.contains("signing-in")) {
      frame=requestAnimationFrame(update);
    }
  }
  function update() {
    frame=0;
    if (reduced.matches || document.body.classList.contains("signing-in")) return;
    const y=scrollY, bottom=y+innerHeight;
    for (const scene of chapters) {
      if (scene.top>=bottom || scene.bottom<=y) {
        scene.manual=false;
        continue;
      }
      if (!scene.distance) continue;
      const progress=Math.min(1,Math.max(0,(y-scene.top-scene.offset)/scene.distance));
      if (scene===labels) meter.style.transform="scaleX("+progress+")";
      if (scene.manual || viewer.open) continue;
      // A small dead band prevents a trackpad reversal from toggling a reading twice.
      const nearest=progress*(scene.controls.length-1);
      if (Math.abs(nearest-scene.index)>.55) scene.choose(Math.round(nearest));
    }
  }
  window.addEventListener("scroll",schedule,{passive:true});
  window.addEventListener("resize",measure);
  reduced.addEventListener("change",measure);
  if ("ResizeObserver" in window) {
    const observer=new ResizeObserver(measure);
    observer.observe(walkthrough);
    chapters.forEach(scene=>observer.observe(scene.wrap));
  }

  // Keep native details and keyboard activation, including instant toggles when
  // motion is reduced. Reversing mid-animation starts at the current height.
  all(".questions summary").forEach(summary=>{
    const detail=summary.parentElement;
    let transition,opening;
    reduced.addEventListener("change",()=>transition?.finish());
    summary.addEventListener("click",event=>{
      if (reduced.matches || !detail.animate) return;
      event.preventDefault();
      const start=detail.offsetHeight;
      opening=transition ? !opening : !detail.open;
      transition?.cancel();
      detail.open=true;
      const end=opening ? detail.offsetHeight : summary.offsetHeight;
      transition=detail.animate([{height:start+"px"},{height:end+"px"}],
        {duration:300,easing:"cubic-bezier(.22,.75,.25,1)"});
      transition.onfinish=()=>{
        detail.open=opening;
        transition=null;
      };
    });
  });
  function move(id) {
    const target=$("#"+id);
    target.focus({preventScroll:true});
    target.scrollIntoView({behavior:reduced.matches ? "instant" : "smooth",block:"start"});
  }
  $("#top").onclick=()=>{
    $(".wordmark").focus({preventScroll:true});
    window.scrollTo({top:0,behavior:reduced.matches ? "instant" : "smooth"});
  };
  $("#begin").onclick=()=>$(".primary").click();
  function translate(language) {
    t=language;
    for (const [el,en] of strings) el.textContent=t(en,el.dataset.hi);
    for (const [el,en] of descriptions) el.alt=t(en,el.dataset.hiAlt);
    showCase(board.dataset.view);
    measure();
  }
  return {translate,move};
})();
