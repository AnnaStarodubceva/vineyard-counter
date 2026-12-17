const canvas = document.querySelector(".title-tendril");
const label = document.querySelector(".title-label");
const ctx = canvas.getContext("2d");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const curves = [
  [[1.01, .64], [1.15, .78], [1.11, 1.04], [.91, 1.10]],
  [[.91, 1.10], [.76, 1.20], [.55, 1.19], [.42, 1.04]],
  [[.42, 1.04], [.28, .89], [.32, .67], [.44, .55]],
  [[.44, .55], [.62, .33], [.66, .08], [.51, .03]],
  [[.51, .03], [.39, -.02], [.37, .16], [.46, .18]],
];
const leaves = [
  { at: .22, angle: .34, size: .18 },
  { at: .43, angle: 1.17, size: .17 },
  { at: .64, angle: -2.43, size: .16 },
  { at: .89, angle: -1.05, size: .17 },
];
const delay = 820;
const duration = 2020;
const ease = (amount) => amount ** 2 * (3 - 2 * amount);
let surface;
let progress = 0;
let animation;
let observer;
let started = false;

function resize() {
  const bounds = canvas.getBoundingClientRect();
  const text = label.firstChild;
  if (!bounds.width || !bounds.height || !(text instanceof Text)) return;
  const word = document.createRange();
  word.setStart(text, text.data.lastIndexOf(" ") + 1);
  word.setEnd(text, text.length);
  const tail = word.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(bounds.width * ratio);
  canvas.height = Math.round(bounds.height * ratio);

  // Measure the word so the curl follows its letters across font and viewport changes.
  const left = tail.left - bounds.left;
  const top = tail.top - bounds.top;
  const points = curves.flatMap((curve, index) => Array.from({ length: index === curves.length - 1 ? 21 : 20 }, (_, step) => {
    const t = step / 20;
    const u = 1 - t;
    const [x, y] = [0, 1].map((axis) => (
      u ** 3 * curve[0][axis] + 3 * u ** 2 * t * curve[1][axis] + 3 * u * t ** 2 * curve[2][axis] + t ** 3 * curve[3][axis]
    ));
    return [left + x * tail.width, top + y * tail.height];
  }));
  const distances = [0];
  for (let i = 1; i < points.length; i += 1) {
    distances.push(distances.at(-1) + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const gold = ctx.createLinearGradient(left, top + tail.height, left + tail.width, top);
  gold.addColorStop(0, "#a98250");
  gold.addColorStop(.55, "#d8b578");
  gold.addColorStop(1, "#eed39d");
  surface = { width: bounds.width, height: bounds.height, textHeight: tail.height, points, distances, gold };
  paint();
}

function pointAt(distance) {
  const { points, distances } = surface;
  const next = distances.findIndex((amount, index) => index > 0 && amount >= distance);
  const prev = next - 1;
  const fraction = (distance - distances[prev]) / (distances[next] - distances[prev]);
  return [
    points[prev][0] + (points[next][0] - points[prev][0]) * fraction,
    points[prev][1] + (points[next][1] - points[prev][1]) * fraction,
  ];
}

function drawLeaf([x, y], length, angle, opening) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle + (1 - opening) * .58);
  ctx.scale(length * (.6 + .4 * opening), length * opening);
  ctx.globalAlpha = .9 * opening;
  const fill = ctx.createLinearGradient(0, -.34, .84, .32);
  fill.addColorStop(0, "#f3d99f");
  fill.addColorStop(.55, "#c6a26e");
  fill.addColorStop(1, "#8f6b3e");
  ctx.fillStyle = fill;

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(.14, -.12, .19, -.29);
  ctx.quadraticCurveTo(.35, -.43, .53, -.26);
  ctx.quadraticCurveTo(.68, -.48, .82, -.24);
  ctx.quadraticCurveTo(.99, -.22, 1.08, -.03);
  ctx.quadraticCurveTo(.92, .04, .88, .19);
  ctx.quadraticCurveTo(.75, .35, .55, .23);
  ctx.quadraticCurveTo(.43, .38, .28, .25);
  ctx.quadraticCurveTo(.16, .12, 0, 0);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(.43, -.035, .93, -.045);
  ctx.moveTo(.48, -.024);
  ctx.lineTo(.62, -.19);
  ctx.moveTo(.43, -.02);
  ctx.lineTo(.5, .15);
  ctx.strokeStyle = "#785637";
  ctx.lineWidth = .049;
  ctx.stroke();
  ctx.restore();
}

function paint() {
  if (!surface) return;
  const { width, height, textHeight, points, distances, gold } = surface;
  ctx.clearRect(0, 0, width, height);
  if (!progress) return;
  const total = distances.at(-1);
  const end = progress * total;

  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (let index = 1; index < points.length && distances[index] < end; index += 1) {
    ctx.lineTo(...points[index]);
  }
  ctx.lineTo(...pointAt(end));
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(.9, Math.min(1.3, textHeight / 42));
  ctx.strokeStyle = gold;
  ctx.stroke();

  for (const { at, size, angle } of leaves) {
    const opening = ease(Math.min(1, Math.max(0, (progress - at) / .11)));
    if (opening > 0) drawLeaf(pointAt(at * total), textHeight * size, angle, opening);
  }
}

function finish() {
  cancelAnimationFrame(animation);
  observer?.disconnect();
  started = true;
  progress = 1;
  paint();
  canvas.dataset.growth = "complete";
}

function start() {
  if (started) return;
  if (reducedMotion.matches) {
    finish();
    return;
  }
  started = true;
  observer?.disconnect();
  canvas.dataset.growth = "drawing";
  let startTime;
  const tick = (time) => {
    startTime ??= time;
    const amount = Math.min(1, Math.max(0, (time - startTime - delay) / duration));
    progress = ease(amount);
    paint();
    if (amount === 1) canvas.dataset.growth = "complete";
    else animation = requestAnimationFrame(tick);
  };
  animation = requestAnimationFrame(tick);
}

if (ctx) {
  new ResizeObserver(resize).observe(canvas);
  document.fonts?.ready.then(resize);
  resize();
  if ("IntersectionObserver" in window && !reducedMotion.matches) {
    observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) start();
    }, { threshold: .35 });
    observer.observe(canvas);
  } else {
    start();
  }
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) finish();
  });
}
