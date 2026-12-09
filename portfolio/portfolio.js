const stages = [
  ["Brief", "Hiring brief", "I work with hiring managers to define critical success factors, challenge the scope of the role and turn the brief into a skills matrix."],
  ["Source", "Candidate sourcing", "The Hub connects job-board distribution and the candidate database. Automated posting and tracker updates keep the search organised across teams."],
  ["Assess", "Human-led assessment", "AI-assisted scoring supports my manual assessment. Hiring managers and recruiters calibrate the shortlist together and retain sign-off on people decisions."],
  ["Audit", "Decision governance", "The governance layer logs decisions to an audit ledger. A 3D view lets the team monitor automations and trace how the platform works during training."]
];
const controls = document.querySelector(".switch");
const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
const examples = [
  ["Firmware engineer", "I’d ask the manager what the engineer needs to ship in the first 90 days. For a sensor prototype, I’d prioritise embedded C and hands-on debugging, with a particular chip family as a preference."],
  ["Find adjacent talent", "I’d search for firmware, embedded software and electronics engineers, then look for evidence of C programming and hardware debugging. A matching job title alone wouldn’t decide the shortlist."],
  ["Review the evidence", "I’d ask each candidate to walk through a fault they traced on a real board. The panel would compare how they isolated the fault and tested the fix against the original skills matrix."],
  ["Record the decision", "I’d record the panel’s evidence, the hiring manager’s decision and the agreed next step. The platform can then schedule the candidate update after human approval."]
];
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let selected = 0;
let example = false;
let yaw = -0.26;
let target = yaw;
let pitch = 0.61;
let zoom = 1;
let drag;
let hits = [];
let frame;
let visible = false;
const byId = id => document.getElementById(id);
const buttons = stages.map(([label], i) => {
  const button = document.createElement("button");
  button.textContent = label;
  button.onclick = () => select(i);
  controls.append(button);
  return button;
});
function select(index) {
  selected = (index + stages.length) % stages.length;
  buttons.forEach((button, i) => button.setAttribute("aria-pressed", i === selected));
  const [title, text] = example ? examples[selected] : stages[selected].slice(1);
  byId("phase").textContent = (example ? "Example · " : "") + "Stage 0" + (selected + 1) + " / 04";
  byId("subject").textContent = title;
  byId("detail").textContent = text;
  byId("next").textContent = selected === 3 ? "Start again ↻" : "Next stage →";
  const angle = -0.26 - selected * Math.PI / 2;
  target = angle + Math.round((yaw - angle) / (2 * Math.PI)) * 2 * Math.PI;
  refresh();
}
byId("example").onclick = () => {
  example = !example;
  byId("example").setAttribute("aria-pressed", example);
  byId("example").textContent = example ? "Show overview" : "Engineering example";
  select(selected);
};
byId("next").onclick = () => select(selected + 1);
function adjustZoom(delta) {
  zoom = Math.min(1.18, Math.max(0.75, zoom + delta));
  refresh();
}
byId("in").onclick = () => adjustZoom(0.1);
byId("out").onclick = () => adjustZoom(-0.1);
byId("reset").onclick = () => {
  pitch = 0.61;
  zoom = 1;
  select(selected);
};
canvas.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  target = yaw;
  drag = {id:event.pointerId, x:event.clientX, y:event.clientY, yaw, pitch};
};
canvas.onpointermove = event => {
  if (!drag || event.pointerId !== drag.id) return;
  yaw = target = drag.yaw + (event.clientX - drag.x) * 0.009;
  pitch = Math.max(0.42, Math.min(0.95, drag.pitch + (event.clientY - drag.y) * 0.005));
  refresh();
};
canvas.onpointerup = event => {
  if (!drag || event.pointerId !== drag.id) return;
  const distance = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
  drag = null;
  if (distance > 6) return;
  const hit = hits.find(({x,y,r}) => Math.hypot(event.offsetX-x, event.offsetY-y) < r);
  if (hit) select(hit.index);
};
canvas.onlostpointercapture = () => { drag = null; };
canvas.onkeydown = event => {
  const actions = {
    ArrowLeft: () => select(selected - 1), ArrowRight: () => select(selected + 1),
    "+": byId("in").onclick, "-": byId("out").onclick, Home: byId("reset").onclick
  };
  if (Object.hasOwn(actions, event.key)) {
    event.preventDefault();
    actions[event.key]();
  }
};

function draw(time) {
  if (!ctx) return;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width*ratio) || canvas.height !== Math.round(height*ratio)) {
    canvas.width = Math.round(width*ratio);
    canvas.height = Math.round(height*ratio);
  }
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,width,height);
  const scale = Math.min(width/6.6, (height-76)/(4.6+Math.max(0,pitch-0.61)*4)) * zoom;
  const sin = Math.sin(pitch), cos = Math.cos(pitch);
  // Camera-space depth controls perspective and the back-to-front drawing order.
  function project(x,z,h=0) {
    const depth = z*cos + h*sin;
    const size = scale * 11 / (11-depth);
    return {x:width/2+x*size, y:height*0.54+(z*sin-h*cos)*size, depth, size};
  }
  function path(points, stroke, fill, weight=1) {
    ctx.beginPath();
    points.forEach(({x,y}, i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.lineWidth = weight;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  function glow(point,radius,color) {
    const gradient = ctx.createRadialGradient(point.x,point.y,0,point.x,point.y,radius);
    gradient.addColorStop(0,color);
    gradient.addColorStop(1,"transparent");
    ctx.fillStyle = gradient;
    ctx.fillRect(point.x-radius,point.y-radius,radius*2,radius*2);
  }
  function ring(x,z,h,r,count=72) {
    return Array.from({length:count+1},(_,i) => {
      const a = i*2*Math.PI/count + yaw;
      return project(x+r*Math.sin(a),z+r*Math.cos(a),h);
    });
  }
  function prism(x,z,h,r,thickness,active) {
    const top = ring(x,z,h,r,6);
    const bottom = ring(x,z,h-thickness,r,6);
    for (let i=0;i<6;i++) {
      if (top[i].x > top[i+1].x) continue;
      const light = top[i].y < top[i+1].y;
      path([top[i],top[i+1],bottom[i+1],bottom[i]],"#397999",light ? "#194867" : "#0b2b49");
    }
    path(top,active ? "#a0fbff" : "#599bc1",active ? "#096881" : "#143b56",1.5);
  }
  for (let r=0.5;r<4.8;r+=0.36) path(ring(0,0,-0.22,r),"#488fbb28");
  for (let i=0;i<32;i++) {
    const a = yaw+i*Math.PI/16;
    path([project(0,0,-0.22),project(5*Math.sin(a),5*Math.cos(a),-0.22)],"#478eb821");
  }
  const nodes = stages.map(([label],i) => {
    const a = yaw+i*Math.PI/2;
    const x = Math.sin(a)*2.02, z = Math.cos(a)*2.02;
    return {x,z,i,label,depth:project(x,z).depth};
  });
  path(ring(0,0,0,2.02),"#5dbeda88",null,2);
  for (const {x,z,i} of nodes) {
    const active = i === selected;
    path([project(0,0),project(x,z)],active ? "#72f8ff" : "#4d97b2",null,active ? 2 : 1);
    const t = (time/2100+i/4)%1;
    glow(project(x*t,z*t,0.02),7,active ? "#cbffff" : "#7ae4ff");
  }
  hits = [];
  nodes.push({x:0,z:0,i:-1,depth:0});
  for (const {x,z,i,label} of nodes.sort((a,b) => a.depth-b.depth)) {
    const active = i === selected;
    if (i === -1) {
      prism(0,0,0.05,0.66,0.2,false);
      const centre = project(0,0,0.64);
      glow(centre,scale*0.87,"#1dd5ff91");
      for (let row=-5;row<=5;row++) {
        const lat = row*Math.PI/12;
        path(ring(0,0,0.64+0.45*Math.sin(lat),0.45*Math.cos(lat),36),"#74e8ff99");
      }
      for (let k=0;k<8;k++) {
        const a = k*Math.PI/8+yaw+time/5500;
        path(Array.from({length:37},(_,j) => {
          const t = j*Math.PI/18;
          return project(0.45*Math.cos(t)*Math.sin(a),0.45*Math.cos(t)*Math.cos(a),0.64+0.45*Math.sin(t));
        }),"#70dbff80");
      }
      continue;
    }
    const h = active ? 0.38 : 0.19;
    if (active) glow(project(x,z,h),scale*1.02,"#00e6ff8a");
    prism(x,z,0,0.65,0.19,false);
    prism(x,z,h,0.55,0.13,active);
    path(ring(x,z,h+0.025,0.39),active ? "#a7ffff" : "#5da7bd");
    const point = project(x,z,h+0.05);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#eefbff";
    ctx.font = "bold 13px monospace";
    ctx.fillText("0"+(i+1),point.x,point.y);
    const offset = z>0.5 ? 0.48*point.size+14 : -0.43*point.size-14;
    const labelY = Math.max(60,Math.min(height-48,point.y+offset));
    const labelX = Math.max(36,Math.min(width-36,point.x));
    ctx.font = "bold 13px Arial";
    ctx.fillStyle = active ? "#8cf6ff" : "#d8eafa";
    ctx.fillText(label,labelX,labelY);
    hits.unshift({x:point.x,y:point.y,r:Math.max(24,point.size*0.65),index:i},
                 {x:labelX,y:labelY,r:28,index:i});
  }
}
function tick(time) {
  if (Math.abs(target-yaw)<0.001 || motion.matches) yaw = target;
  else yaw += (target-yaw)*0.1;
  draw(motion.matches ? 0 : time);
  if (visible && !motion.matches && !document.hidden) frame = requestAnimationFrame(tick);
}
function refresh() {
  cancelAnimationFrame(frame);
  if (visible) tick(performance.now());
}
new IntersectionObserver(([entry]) => {visible = entry.isIntersecting; refresh();}).observe(canvas);
new ResizeObserver(refresh).observe(canvas);
motion.addEventListener("change", refresh);
document.addEventListener("visibilitychange", refresh);
select(0);
function showRole() {
  const role = document.getElementById(location.hash.slice(1));
  if (role instanceof HTMLDetailsElement) role.open = true;
}
window.addEventListener("hashchange", showRole);
document.querySelectorAll(".stats a").forEach(link => {
  link.addEventListener("click", () => {
    document.getElementById(link.hash.slice(1)).open = true;
  });
});
showRole();
