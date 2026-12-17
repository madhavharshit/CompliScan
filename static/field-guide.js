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
  let t;
  function showCase(key) {
    const sample=cases[key];
    const image=$("#case-image");
    image.src="/static/img/example-"+sample.image+".png";
    image.alt=sample.title;
    board.dataset.view=key;
    $(".evidence-status").textContent=t(...sample.result);
    all("[data-case]").forEach(button=>{
      const active=button.dataset.case===key;
      button.setAttribute("aria-expanded",String(active));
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
  all("[data-case]").forEach(button=>button.onclick=()=>{
    if (button.dataset.case===board.dataset.view) return;
    showCase(button.dataset.case);
    if (!reduced.matches && $(".label-face").animate) {
      $(".label-face").animate([
        { transform:"perspective(800px) rotateY(28deg) rotateZ(-5deg) translateY(6%)", opacity:.2 },
        { transform:"perspective(800px) rotateY(0deg) rotateZ(-3deg)", opacity:1 }
      ],{duration:420,easing:"cubic-bezier(.16,.7,.21,1)"});
    }
  });
  $("#enlarge").onclick=()=>{
    const image=$("#case-image");
    $("#label-title").textContent=image.alt;
    $("#enlarged img").src=image.src;
    $("#enlarged img").alt=image.alt;
    $("#enlarged").showModal();
    $("#enlarged").scrollTop=0;
  };
  const roles=all(".switch-role button");
  const instructions=all(".role-steps"), screens=all(".handset img");
  roles.forEach((button,i)=>button.onclick=()=>{
    screens[i].loading="eager";
    roles.forEach((item,j)=>{
      item.setAttribute("aria-pressed",String(i===j));
      instructions[j].hidden=screens[j].hidden=i!==j;
    });
    $(".devices").classList.toggle("supervisor",i===1);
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
  }
  return {translate,move};
})();
