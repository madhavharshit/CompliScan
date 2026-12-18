// Orthographic product viewer. Print textures are drawn once, then projected
// onto the carton faces and curved walls as the camera and objects move.
const PackageScene = (() => {
  "use strict";
  const tau = 2 * Math.PI, ink = "#123249", stock = "#faf7f0";
  const teal = "#145159", ochre = "#9d5029";
  const clamp = x => Math.min(1, Math.max(0, x));
  const smooth = x => clamp(x)**2 * (3-2*clamp(x));

  function print(kind) {
    const flat = kind < 2;
    const sheet = document.createElement("canvas");
    const w = sheet.width = flat ? (kind ? 440 : 720) : 2100;
    const h = sheet.height = 1080;
    const c = sheet.getContext("2d");
    const color = [ink, ink, teal, ochre][kind];
    const light = [stock, "#335977", "#f4f1e5", "#eebc90"][kind];
    const centre = w / 2;
    let seed = 347;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    function box(x,y,width,height,tone) {
      c.fillStyle = tone;
      c.fillRect(x,y,width,height);
    }
    function text(label,y,size,tone,weight = 600, x = centre) {
      c.font = weight + " " + size + "px Arial, sans-serif";
      c.textAlign = "center";
      c.fillStyle = tone;
      c.fillText(label,x,y);
    }
    function barcode(x,y,width,height) {
      box(x-width/2-15,y-16,width+30,height+61,"#fefefa");
      for (let i=0;i<95;i++) {
        const guard = i<3 || i>91 || Math.abs(i-47)<3;
        if (guard ? i%2===0 : random()>.49) {
          box(x-width/2+i*width/95,y,width/95+.3,height+(guard?14:0),"#101e29");
        }
      }
      text("8   901234   560007",y+height+34,25,ink,500,x);
    }
    function lines(x,y,width,rows,tone) {
      for(let i=0;i<rows;i++) {
        box(x,y+i*16,width*(i%5===4 ? .46 : .82+random()*.18),7,tone);
      }
    }
    box(0,0,w,h,light);
    if (kind===1) {
      box(0,0,w,h,ink);
      text("PRODUCT DETAILS",97,30,stock);
      for (let y=134;y<620;y+=158) {
        box(52,y,336,2,"#a2b6bc");
        lines(52,y+22,336,7,"#b8cdd6");
      }
      text("BATCH   0248",766,32,stock);
      barcode(centre,842,305,120);
    } else {
      // An engraved ribbon continues around the cylinders.
      box(0,0,w,h,kind===2 ? "#15545b" : kind===3 ? "#b16840" : stock);
      if (!flat) {
        box(centre-315,0,630,h,light);
        for (const x of [380,w-380]) {
          for(let y=138;y<770;y+=201) lines(x-211,y,422,9,"#ffffffa8");
          barcode(x,855,328,129);
        }
      }
      text(["ROLLED OATS","","FreshGlow","GROUND COFFEE"][kind],119,kind===2 ? 92 : 50,kind===2 ? teal : ink,700);
      text(["W H O L E   G R A I N","","S H A M P O O","M E D I U M   R O A S T"][kind],173,21,ink);
      c.save();
      c.beginPath(); c.rect(0,190,w,405); c.clip();
      for(let i=0;i<59;i++) {
        c.beginPath();
        const k=i/58;
        for(let x=0;x<=w;x+=4) {
          const d=(x-centre)*tau/(flat ? w : w/3);
          const y=310+215*k+93*Math.sin(d+3*k)+33*Math.cos(d*2-4*k);
          c.lineTo(x,y);
        }
        c.strokeStyle = flat && i>41 ? "#bc8046" : color;
        c.lineWidth = 1.7 + k*2;
        c.stroke();
      }
      c.restore();
      box(0,595,w,h-595,color);
      const x = centre - 263;
      box(x,646,526,374,stock);
      box(x+22,665,482,2,ink);
      text(["NET QUANTITY","","NET QUANTITY","PACKED ON"][kind],716,29,ink,700);
      text(["250 g","","200 ml","08 / 2026"][kind],812,82,ink,700);
      box(x+22,840,482,2,ink);
      barcode(centre,872,385,89);
    }
    for(let i=0;i<w*27;i++) {
      box(random()*w,random()*h,1.6,1.8,random()<.5 ? "#001a3018" : "#ffffff25");
    }
    return sheet;
  }

  function create(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const textures = [0,1,2,3].map(print);
    const source = document.querySelector(".photo img");
    function printBack() {
      const art = textures[2], context = art.getContext("2d");
      for (const x of [-340, art.width-340]) context.drawImage(source,x,88,680,907);
    }
    if (source.naturalWidth) printBack();
    else source.addEventListener("load",printBack,{once:true});
    const steel = ["#203243","#7b91a3","#3c536a","#21374c","#102234","#30435b","#162738"];
    const silver = ["#89979d","#fdfbf2","#a7b0b6","#dce4e7","#8595a2","#e5ebec","#677881"];
    const glaze = ["#152e425e","#172e4011","#ffffff35","#ffffff06","#142f3e18","#0b1f3246","#e2faff33"];
    function gradient(stops,r) {
      const g = ctx.createLinearGradient(-r,0,r,0);
      stops.forEach((color,i) => g.addColorStop(i/(stops.length-1),color));
      return g;
    }
    function carton(yaw,pitch) {
      const s=Math.sin(pitch), c=Math.cos(pitch);
      const a=116, b=72, h=169;
      const sn=Math.sin(yaw), cs=Math.cos(yaw);
      // Local corners, ordered around the box from the near left edge.
      const corners = [[-a,b],[a,b],[a,-b],[-a,-b]].map(([x,z])=>
        [x*cs-z*sn, (x*sn+z*cs)*s-h*c]);
      for (let i=0;i<4;i++) {
        const [x,y]=corners[i], [right,top]=corners[(i+1)%4];
        if (right<=x) continue;
        const art=textures[i%2];
        ctx.save();
        ctx.transform((right-x)/art.width,(top-y)/art.width,0,2*h*c/art.height,x,y);
        ctx.drawImage(art,0,0);
        const light=Math.cos(yaw-i*Math.PI/2-.45);
        ctx.fillStyle="rgba(15,34,54," + (.04+.21*(1-light)) + ")";
        ctx.fillRect(0,0,art.width,art.height);
        ctx.fillStyle="#f8f8ff6e";
        ctx.fillRect(0,0,4,art.height);
        ctx.restore();
      }
      ctx.beginPath();
      for (const [x,y] of corners) ctx.lineTo(x,y);
      ctx.closePath();
      ctx.fillStyle=stock; ctx.fill();
      ctx.lineWidth=.9; ctx.strokeStyle="#b7b5ad"; ctx.stroke();
      ctx.save();
      ctx.transform(cs,sn*s,-sn,cs*s,0,-h*c);
      ctx.fillStyle="#e0ded5"; ctx.fillRect(-a,-b,2*a,22);
      ctx.fillStyle="#8a908f"; ctx.fillRect(-a,-b+22,2*a,2);
      ctx.fillStyle=ink; ctx.font="bold 17px monospace"; ctx.textAlign="center";
      ctx.fillText("LOT   0248",0,21);
      ctx.restore();
    }
    function cylinder(yaw,pitch,bottle,moving) {
      const s=Math.sin(pitch), c=Math.cos(pitch);
      const r=bottle ? 99 : 136, top=bottle ? -110 : -150, base=bottle ? 195 : 150;
      function ring(y,radius,tone) {
        ctx.beginPath();
        ctx.ellipse(0,y*c,radius,radius*s,0,0,tau);
        ctx.fillStyle=tone;
        ctx.fill();
      }
      function wall(y1,y2,r1,r2,stops) {
        ctx.beginPath();
        ctx.ellipse(0,y1*c,r1,r1*s,0,Math.PI,0,true);
        ctx.ellipse(0,y2*c,r2,r2*s,0,0,Math.PI);
        ctx.closePath(); ctx.fillStyle=gradient(stops,Math.max(r1,r2)); ctx.fill();
      }
      if (bottle) {
        const glass=["#0a303a","#246467","#508987","#22656a","#0c454c","#0e353e","#448182"];
        wall(-167,base+13,r,r,glass);
        wall(base+12,base+21,r,r-7,glass);
        ring(-167,r,gradient(glass,r));
        for(let i=0;i<20;i++) {
          const shoulder = t => 45+54*Math.sin(t*Math.PI/2);
          wall(-202+i*1.8,-200+i*1.8,shoulder(i/20),shoulder((i+1)/20),glass);
        }
        wall(-250,-199,49,49,steel);
        for(let x=-47;x<=47;x+=3) {
          ctx.fillStyle="#16263799";
          ctx.fillRect(x,-247*c+Math.sqrt(49*49-x*x)*s,1.2,43*c);
        }
        wall(-206,-201,49,49,silver);
        ring(-250,49,"#5a7282");
        ring(-250,46,"#243c50");
      } else {
        wall(base-5,base+8,r,r,steel);
        wall(base+7,base+12,r,r-1,silver);
        wall(top-28,top,r+2,r+2,steel);
        wall(top-3,top+2,r+2,r+2,silver);
        ring(top-28,r+2,gradient(silver,r));
        ring(top-28,r-1,gradient(steel,r));
        ring(top-28,r-11,"#758893");
        ring(top-28,r-14,"#284258");
      }
      const label=textures[bottle?2:3];
      // Keep texture reads proportional to the displayed cylinder. The final
      // stationary frame restores fine print at the original resolution.
      const steps=moving ? Math.ceil(r*.56) : Math.min(300, Math.round(r*canvas.width/440));
      const dx=2*r/steps;
      const mid=label.width*(.5+yaw/tau);
      // Each vertical strip has its own arc length and depth.
      for(let i=0;i<steps;i++) {
        const x=i*dx-r, a=Math.asin(x/r), b=Math.asin(Math.min(1,(x+dx)/r));
        const u=((mid+a*label.width/tau)%label.width+label.width)%label.width;
        const width=(b-a)*label.width/tau, y=top*c+r*Math.cos((a+b)/2)*s;
        ctx.drawImage(label,u,0,width,label.height,x,y,dx+.68,(base-top)*c+1);
        if(u+width>label.width) ctx.drawImage(label,0,0,width,label.height,x,y,dx+.68,(base-top)*c+1);
      }
      wall(top,base,r,r,glaze);
    }

    function shadow(x,y,r,opacity) {
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(r, r*.16);
      const shade = ctx.createRadialGradient(0,0,0,0,0,1);
      shade.addColorStop(0,"rgba(8,34,47,.42)");
      shade.addColorStop(1,"transparent");
      ctx.globalAlpha=opacity;
      ctx.fillStyle=shade;
      ctx.fillRect(-1,-1,2,2);
      ctx.restore();
    }
    const stillWidth=canvas.width, stillHeight=canvas.height;
    return function draw(position,spin,hover,moving) {
      const width=moving ? 720 : stillWidth;
      if (canvas.width!==width) {
        canvas.width=width;
        canvas.height=width*stillHeight/stillWidth;
      }
      ctx.setTransform(canvas.width/640,0,0,canvas.height/560,canvas.width/2,canvas.height/2);
      ctx.clearRect(-320,-280,640,560);
      const focus=smooth(position), check=smooth(position-1), file=smooth(position-2);
      const spread=1-focus;
      const lift=Math.sin(Math.PI*focus);
      function place(x,y,scale,roll,opacity,paint) {
        if (opacity<.002) return;
        ctx.save();
        ctx.translate(x,y);
        ctx.scale(scale,scale);
        ctx.rotate(roll);
        ctx.globalAlpha=opacity;
        paint();
        ctx.restore();
      }
      const pitch=.155+hover;
      const left=-155-105*focus, right=165+96*focus;
      const centre=-152*focus-65*check;
      shadow(left,176,151,spread);
      shadow(right,189,135,spread);
      shadow(centre,216-18*focus,146,1-check);
      place(left,15-35*focus,.86-.18*focus,-.10-.14*focus,spread,
        () => carton(.42+spin*.6-focus,pitch));
      place(right,52+25*focus,.80-.16*focus,.12+.21*focus,spread,
        () => cylinder(-.23+spin*.8+focus,pitch,false,moving));
      place(centre,14-25*lift-12*check,.91-.10*focus-.17*check,
        -.04-.10*focus-.14*lift,(1-check)*(1-file),
        () => cylinder(spin+Math.PI*focus,pitch+lift*.13,true,moving));
    };
  }
  return { create };
})();
