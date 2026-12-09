const stages = [
  ["Brief", "Hiring brief", "I work with hiring managers to define critical success factors, challenge the scope of the role and turn the brief into a skills matrix."],
  ["Source", "Candidate sourcing", "The Hub connects job-board distribution and the candidate database. Automated posting and tracker updates keep the search organised across teams."],
  ["Assess", "Human-led assessment", "AI-assisted scoring supports my manual assessment. Hiring managers and recruiters calibrate the shortlist together and retain sign-off on people decisions."],
  ["Audit", "Decision governance", "The governance layer logs decisions to an audit ledger. A 3D view lets the team monitor automations and trace how the platform works during training."]
];
const controls = document.querySelector(".switch");
const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
let selected = 0;
const buttons = stages.map(([label], index) => {
  const button = document.createElement("button");
  button.textContent = label;
  button.addEventListener("click", () => select(index));
  controls.append(button);
  return button;
});
function select(index) {
  selected = index;
  buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  const [, title, description] = stages[index];
  document.querySelector("#phase").textContent = "Stage 0" + (index + 1) + " / 04";
  document.querySelector("#subject").textContent = title;
  document.querySelector("#detail").textContent = description;
  draw(0);
}
function draw(time) {
  if (!ctx) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const position = (x, y, z) => [w * .5 + (x - y) * w * .09, h * .53 + (x + y) * h * .068 - z * h * .11];
  const line = (points, color) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
  };
  for (let i = -3; i <= 3; i++) {
    line([position(i, -3, 0), position(i, 3, 0)], "#235573");
    line([position(-3, i, 0), position(3, i, 0)], "#235573");
  }
  const sites = [[-2, 1], [-1, -2], [2, -1], [1, 2]];
  const hubs = sites.map(([x, y]) => position(x, y, 1));
  line([...hubs, hubs[0]], "#4996b6");
  hubs.forEach(([x, y], i) => {
    const active = selected === i;
    const floor = position(...sites[i], 0);
    line([floor, [x, y]], "#82c7ed");
    ctx.beginPath(); ctx.arc(x, y, active ? 9 : 5, 0, Math.PI * 2);
    ctx.fillStyle = active ? "#70e2f5" : "#8db9cb"; ctx.fill();
    if (active) {
      ctx.beginPath(); ctx.arc(x, y, 14 + Math.sin(time / 650) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = "#72d8fa"; ctx.stroke();
    }
    ctx.font = "11px monospace"; ctx.textAlign = "center"; ctx.fillStyle = "#d6f4ff";
    ctx.fillText(stages[i][0].toUpperCase(), x, y - 22);
  });
}
select(0);
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let visible = false, frame;
function animate(t) {
  draw(t);
  frame = requestAnimationFrame(animate);
}
function updateMotion() {
  cancelAnimationFrame(frame);
  if (visible && !motion.matches) frame = requestAnimationFrame(animate);
  else draw(0);
}
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; updateMotion(); }).observe(canvas);
new ResizeObserver(() => draw(0)).observe(canvas);
motion.addEventListener("change", updateMotion);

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
