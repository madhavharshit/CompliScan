// The label viewer uses synthetic fixtures only. Coordinates are native image pixels.
const FieldGuide = (() => {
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
      result:["Two MRP readings · ₹99 and ₹109","दो कीमतें · ₹99 और ₹109"]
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
  const roles=all(".switch-role button");
  const instructions=all(".role-steps"), screens=all(".handset img");
  let t;
  function showCase(key) {
    const sample=cases[key];
    const image=$("#case-image");
    image.src="/static/img/example-"+sample.image+".png";
    image.alt=sample.title;
    board.dataset.view=key;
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
  $("#enlarge").onclick=()=>{
    const image=$("#case-image");
    $("#label-title").textContent=image.alt;
    $("#enlarged img").src=image.src;
    $("#enlarged img").alt=image.alt;
    $("#enlarged").showModal();
    $("#enlarged").scrollTop=0;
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
      if (manual) { scene.manual=true; schedule(); }
      if (scene.index===index) return;
      const direction=Math.sign(index-scene.index);
      if (controls===buttons) $(".evidence-status").setAttribute("aria-live",manual ? "polite" : "off");
      scene.index=index;
      select(index);
      if (controls!==buttons) return;
      const image=$(".label-face");
      if (reduced.matches || !image.animate) return;
      image.animate([
        {offset:0,transform:`perspective(850px) translateX(${direction*8}%) rotateY(${direction*16}deg)`,opacity:.44},
      ],{duration:430,easing:"cubic-bezier(.22,.75,.25,1)"});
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
  const faq=$("#questions"),closing=$(".closing");
  const clamp=n=>Math.min(1,Math.max(0,n));
  function ease(n) {
    const x=clamp(n);
    return x*x*(3-2*x);
  }

  // Anchor the controls and their reading together. Never hold a tall preview
  // in place when it would hide the instructions or the selected result.
  function measure() {
    for (const scene of chapters) {
      const {section,wrap}=scene;
      const height=wrap.offsetHeight;
      const viewport=parseFloat(getComputedStyle(wrap).minHeight);
      const selector=scene.controls[0].parentElement;
      const limit=selector.parentElement.offsetTop+selector.offsetTop-18;
      const excess=Math.max(0,height-viewport);
      const padding=parseFloat(getComputedStyle(wrap).paddingBottom);
      const pinned=viewport>0 && height>0 && excess<=limit+padding-12 && !reduced.matches;
      scene.offset=pinned && excess>padding-12 ? Math.max(0,limit) : 0;
      section.style.setProperty("--pin-top",-scene.offset+"px");
      section.classList.toggle("pinned",pinned);
      scene.distance=pinned ? section.offsetHeight-height : 0;
    }
    schedule();
  }

  function enter(section,amount) {
    section.style.setProperty("--entry",amount);
    section.style.setProperty("--corner",amount*Math.min(innerWidth*.055,44)+"px");
  }
  function paint(scene,top) {
    const {section,offset,distance,controls}=scene;
    const entry=ease(top/innerHeight);
    const progress=distance ? clamp((-top-offset)/distance) : 0;
    const leave=ease((-top-offset-distance)/innerHeight);
    enter(section,entry);
    const travel=scene===team ? .68 : .28;
    section.style.setProperty("--drift",entry-leave+(distance ? travel*(1-progress*2) : 0));
    if (distance && !scene.manual && !$("#enlarged").open) {
      scene.choose(Math.round(progress*(controls.length-1)));
    }
    if (scene===labels) {
      section.style.setProperty("--progress",progress);
      const scan=distance ? progress*2 : 1-entry;
      const sweep=distance ? Math.abs(scan-Math.round(scan))*2 : scan;
      section.style.setProperty("--sweep",sweep-.5);
      section.style.setProperty("--beam",scene.manual ? 0 : ease(Math.min(sweep,1-sweep)*5));
    }
  }

  // Native scroll provides the positions. Use a short time-based follow for fast
  // touch flicks and stop requesting frames as soon as the scene is stationary.
  let frame=0,previous=0;
  function schedule() {
    if (!frame && !reduced.matches && !document.body.classList.contains("signing-in")) {
      frame=requestAnimationFrame(update);
    }
  }
  function update(now) {
    frame=0;
    if (reduced.matches || document.body.classList.contains("signing-in")) return;
    const follow=1-Math.exp(-Math.min(50,now-previous)*24/1000);
    previous=now;
    const rects=chapters.map(scene=>scene.section.getBoundingClientRect());
    const faqTop=faq.getBoundingClientRect().top;
    const closingTop=closing.getBoundingClientRect().top;
    chapters.forEach((scene,i)=>{
      const {top,bottom}=rects[i];
      if (top>=innerHeight || bottom<=0) {
        scene.manual=false;
        scene.top=null;
        return;
      }
      if (scene.top==null || Math.abs(scene.top-top)<.4) scene.top=top;
      else {
        scene.top+=(top-scene.top)*follow;
        schedule();
      }
      paint(scene,scene.top);
    });
    if (faqTop<innerHeight) enter(faq,ease((faqTop/innerHeight-.35)/.65));
    if (closingTop<innerHeight) enter(closing,ease((closingTop/innerHeight-.45)/.55));
  }
  window.addEventListener("scroll",schedule,{passive:true});
  window.addEventListener("resize",measure);
  reduced.addEventListener("change",measure);
  if ("ResizeObserver" in window) {
    const observer=new ResizeObserver(measure);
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
