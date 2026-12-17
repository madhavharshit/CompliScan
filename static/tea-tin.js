// A small orthographic lathe renderer. The artwork wraps around the curved wall
// once. The lid, rolled edges and label use the same physical coordinate system.
const TeaTin = (() => {
  "use strict";
  const tau = Math.PI * 2;
  const ink = "#12354c";
  const foil = "#b68b46";
  const paper = "#f4eedc";
  const W = 3000, H = 1220;
  const radius = 144, half = 184;

  function artwork() {
    const source = document.createElement("canvas");
    source.width = W;
    source.height = H;
    const c = source.getContext("2d");
    let seed = 83;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const fill = (color, x, y, w, h) => {
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
    };
    function text(label, x, y, font, color = ink, align = "center") {
      c.font = font;
      c.fillStyle = color;
      c.textAlign = align;
      c.fillText(label, x, y);
    }
    const disc = (x, y, r, color) => {
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      c.fillStyle = color;
      c.fill();
    };
    function sprig(x, y, scale) {
      c.save();
      c.translate(x, y);
      c.scale(scale, scale);
      c.lineWidth = 3;
      for (const [angle, offset, length] of [[-1.05, -14, .83], [.97,-33,.77], [-.18,-42,.95]]) {
        c.save();
        c.translate(0, offset);
        c.rotate(angle);
        c.scale(length,length);
        c.beginPath();
        c.moveTo(0,0);
        c.bezierCurveTo(-26,-27,-14,-61,0,-78);
        c.bezierCurveTo(20,-46,19,-22,0,0);
        c.fillStyle = ink;
        c.fill();
        c.strokeStyle = paper;
        c.beginPath();
        c.moveTo(0,0);
        c.lineTo(0,-62);
        for (let j=10;j<=40;j+=9) {
          c.moveTo(-10,-j-10);
          c.lineTo(0,-j);
          c.lineTo(10,-j-10);
        }
        c.stroke();
        c.restore();
      }
      fill(ink,-2,-50,4,54);
      c.restore();
    }
    fill(paper,0,0,W,H);
    // Woodcut panorama, built once at print resolution.
    disc(629,602,96,"#d5a560");
    const hills = ["#b6c4be","#8ba8aa","#618895","#376479","#17475e","#10344c"];
    hills.forEach((color,i) => {
      const elevation = x => 605 + i*82 + Math.sin(x*.012+2*i)*40 + Math.cos(x*.006+i)*41 + Math.sin(x*.032+i)*13;
      c.beginPath();
      c.moveTo(0,H);
      for (let x=0;x<=W;x+=2) c.lineTo(x,elevation(x)-random()*(i+1)*3);
      c.lineTo(W,H);
      c.fillStyle = color;
      c.fill();
      for (let x=0;x<W;x+=5) {
        const y = elevation(x);
        fill("#f5efd51e",x,y+random()*28,1.8,40+random()*60);
        if (i>1 && random()<.15) {
          const height = 10+random()*32;
          for (let j=0;j<height;j+=2) {
            const w = j*(.1+random()*.19);
            fill(color,x-w,y-height+j,2*w,3);
          }
        }
      }
    });
    // Alternating contour rows and short cut marks for tea bushes.
    for (let row=0;row<18;row++) {
      for (let x=0;x<W;x+=3) {
        const y = 865 + row*18 + Math.sin(x*.009+row*.06)*47 - 25*Math.cos(x*.015);
        const h = (1+random()*6) * (row%3===0 ? 1.8 : .86);
        fill(row%3===0 ? "#b2c9beaa" : "#d3e0ca70",x,y-h+random()*6,2,h);
      }
    }
    function tree(x,y,size) {
      fill(ink,x-size/40,y-size,size/20,size);
      for (let j=0;j<220;j++) {
        const a = random()*tau, r = random()*.46*size;
        disc(x+Math.sin(a)*r,y-size+Math.cos(a)*r*.78,2+random()*size*.08,ink);
      }
    }
    tree(209,883,139);
    tree(268,901,96);
    tree(768,812,93);
    fill(paper,365,794,194,48);
    fill(ink,427,813,23,29);
    for(let n=0;n<5;n++) fill(ink,377+n*38,804,13,18);
    c.beginPath();
    c.moveTo(346,795); c.lineTo(392,750); c.lineTo(524,750); c.lineTo(580,795);
    c.fillStyle = ink; c.fill();
    fill(foil,355,792,215,4);
    for (let i=0;i<4;i++) {
      const x=262+i*39, y=539-Math.sin(i)*24;
      c.strokeStyle=ink; c.lineWidth=3; c.beginPath();
      c.moveTo(x-12,y-6); c.lineTo(x,y); c.lineTo(x+12,y-5); c.stroke();
    }
    fill(ink,0,1054,W,166);
    for (const y of [18,28,1054,1063,1194]) fill(foil,0,y,W,3);
    sprig(500,174,.88);
    text("H I L L   &   V A L E",500,225,"bold 33px Georgia");
    text("ASSAM",500,400,"184px Georgia");
    text("O R T H O D O X    B L A C K    T E A",500,467,"bold 25px Arial");
    text("NET WT.   250 g",500,1152,"bold 45px Arial",paper);
    for (let i=1;i<3;i++) {
      const x = i*1000+500;
      fill(paper,x-408,70,816,941);
      c.lineWidth = 4;
      c.strokeStyle = foil;
      c.strokeRect(x-400,78,800,925);
      c.strokeStyle = ink;
      c.lineWidth = 2;
      c.strokeRect(x-389,89,778,903);
      sprig(x,220,.78);
      text("H I L L    &    V A L E",x,278,"bold 35px Georgia");
      text("Assam black tea",x,341,"italic 45px Georgia");
      for(const y of [394,640]) fill(ink,x-324,y,648,3);
      text(i===1 ? "MAXIMUM RETAIL PRICE" : "PACKED ON",x,461,"bold 32px Arial");
      text(i===1 ? "₹320.00" : "08 / 2026",x,559,"bold 86px Arial");
      text(i===1 ? "Inclusive of all taxes" : "Batch   HV 0826",x,611,"30px Arial");
      if (i===1) {
        for(let j=0;j<112;j+=2) fill("#11202a",x-280+j*5,715,2+random()*6,153);
        text("8  901234   560007",x,930,"44px monospace");
      } else {
        text("Packed in Assam, India",x,738,"bold 43px Georgia");
        text("Keep sealed in a cool, dry place.",x,812,"34px Arial");
        text("Single origin   •   Whole leaf",x,912,"italic 40px Georgia");
      }
      text(i===1 ? "NET WT.   250 g" : "ASSAM   •   INDIA",x,1152,"bold 42px Arial",paper);
    }
    // Fine paper grain, fixed to the label as it turns.
    for (let i=0;i<125000;i++) fill(random()<.5 ? "#001a3020" : "#ffffff30", random()*W,random()*H,1.6,2);
    return source;
  }

  function create(canvas) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const label = artwork();
    const metal = [[0,"#152430"],[.02,"#49748a"],[.06,"#22475e"],[.23,"#41637a"],
      [.31,"#607e8c"],[.42,"#305368"],[.6,"#193c52"],[.84,"#0c2336"],[.94,"#294558"],[1,"#0c1d2f"]];
    const brass = [[0,"#725337"],[.06,"#dbb678"],[.18,"#a2763a"],[.28,"#fff2be"],
      [.45,"#dbb572"],[.68,"#a17747"],[.86,"#76512f"],[.96,"#ebc789"],[1,"#84643e"]];
    const shade = [[0,"#0c20286b"],[.06,"#00162e22"],[.27,"#ffffff2e"],[.42,"#ffffff05"],
      [.66,"#1f344e14"],[.84,"#1829354b"],[.96,"#14203160"],[1,"#ffeab524"]];
    function gradient(stops,r) {
      const g = ctx.createLinearGradient(-r,0,r,0);
      for (const [at,color] of stops) g.addColorStop(at,color);
      return g;
    }
    // Orthographic camera elevated above the can. Each strip has its own
    // surface normal, projected width and vertical offset.
    return function draw(yaw,pitch,roll) {
      const s = Math.sin(pitch), c = Math.cos(pitch);
      ctx.setTransform(canvas.width/480,0,0,canvas.height/560,canvas.width/2,canvas.height/2);
      ctx.clearRect(-240,-280,480,560);
      ctx.rotate(roll);
      ctx.translate(0,13);
      function ring(y,r,color) {
        ctx.beginPath();
        ctx.ellipse(0,y*c,r,r*s,0,0,tau);
        ctx.fillStyle = color;
        ctx.fill();
      }
      function wall(top,base,r,colors) {
        ctx.beginPath();
        ctx.ellipse(0,top*c,r,r*s,0,Math.PI,0,true);
        ctx.ellipse(0,base*c,r,r*s,0,0,Math.PI);
        ctx.closePath();
        ctx.fillStyle = gradient(colors,r);
        ctx.fill();
      }
      const steps = Math.min(720, Math.round(canvas.width*.61));
      const dx = 2*radius/steps;
      const centre = 500+yaw/tau*W;
      for(let i=0;i<steps;i++) {
        const x = i*dx-radius;
        const a = Math.asin(x/radius), b = Math.asin(Math.min(1,(x+dx)/radius));
        const u = ((centre+a*W/tau)%W+W)%W;
        const width = (b-a)*W/tau;
        const y = -half*c+radius*Math.cos((a+b)*.5)*s;
        ctx.drawImage(label,u,0,width,H,x,y,dx+.72,2*half*c+1);
        if(u+width>W) ctx.drawImage(label,0,0,width,H,x,y,dx+.72,2*half*c+1);
      }
      wall(-half,half,radius,shade);
      wall(half-2,half+7,145,metal);
      wall(half+4,half+7,145,brass);
      wall(-half-8,-half+3,145,metal);
      wall(-half-13,-half-5,146,brass);
      wall(-half-43,-half-12,147,metal);
      wall(-half-15,-half-12,147,brass);
      wall(-half-45,-half-42,147,brass);
      ring(-half-45,147,gradient(brass,147));
      ring(-half-45,145,gradient(metal,145));
      ring(-half-45,137,"#182f3d");
      ring(-half-45,134,"#76919e");
      ring(-half-45,131,"#25495f");
      ring(-half-45,102,"#bd9f6a");
      ring(-half-45,100,"#25495f");
      ctx.save();
      ctx.translate(0,-(half+45)*c);
      ctx.scale(1,s);
      ctx.rotate(-yaw);
      ctx.font = "46px Georgia";
      ctx.fillStyle="#e0c495";
      ctx.textAlign="center";
      ctx.fillText("H & V",0,15);
      ctx.restore();
    };
  }
  // Extend the illustration into the page margins. This layer is painted once.
  function landscape(canvas) {
    const c = canvas.getContext("2d");
    if (!c) return;
    const w = canvas.width, h = canvas.height;
    let seed = 97;
    const random = () => (seed = (seed*16807) % 2147483647)/2147483647;
    const ridges = ["#c4d5dc", "#aec6d2", "#90abba", "#7795a6", "#56788f"];
    ridges.forEach((tone,layer) => {
      const height = x => {
        const u = x/w;
        const rolling = .068*Math.cos(u*16+layer*4) + .04*Math.cos(u*38-layer*5) +
          .014*Math.cos(u*100+layer*2) + .005*Math.sin(u*265);
        return h*(.26 + layer*.158 + .27*Math.sin(u*Math.PI) - u*.14 + rolling);
      };
      const fog = c.createLinearGradient(0, height(w), 0, height(w)+h*.32);
      fog.addColorStop(0,tone);
      fog.addColorStop(1,"#edf3f5");
      c.fillStyle = fog;
      c.beginPath();
      c.moveTo(0,h);
      for (let x=0;x<=w;x++) c.lineTo(x,height(x)-random()*(layer+1)*1.4);
      c.lineTo(w,h);
      c.fill();
      if (layer < 2) return;
      // Clumps of distant trees.
      for(let x=0;x<w;x+=2) {
        const y=height(x);
        const size = random()*layer*layer*(1.4+Math.sin(x*.031));
        if (size<3) continue;
        c.beginPath();
        c.moveTo(x-size*.19,y+2);
        c.lineTo(x,y-size);
        c.lineTo(x+size*.23,y+2);
        c.fill();
      }
    });
  }
  return { create, landscape };
})();
