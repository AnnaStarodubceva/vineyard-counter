const figure = document.querySelector(".hero-visual");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const slides = [...figure.querySelectorAll(".hero-slide")];
const ease = (fraction) => fraction * fraction * (3 - 2 * fraction);
const scenes = [
  {
    photoSize: [1360, 1020], objectX: .5, drift: [.16, -.0928], zoom: [1.16, .10],
    glideTime: 11400, repeatAt: 13200, dissolveTime: 1700, traceDuration: 8800, stagger: 270,
    markers: [.09, .22, .35, .48, .61, .74, .87, .98],
    paths: [
      [[190, 725], [340, 649], [500, 560], [670, 459], [840, 357], [1010, 242], [1180, 151], [1280, 107]],
      [[340, 909], [500, 823], [670, 710], [840, 605], [1010, 491], [1180, 390], [1280, 335]],
    ],
  },
  {
    photoSize: [1360, 907], objectX: .69, drift: [.15, .023], zoom: [1.16, .1],
    glideTime: 9000, repeatAt: 10800, dissolveTime: 1500, traceDuration: 5800, stagger: 410,
    markers: [.12, .34, .62, .88],
    paths: [
      [[936, 822], [946, 757], [970, 678], [990, 604], [988, 543], [953, 478], [930, 424], [935, 366], [977, 318], [1012, 271]],
      [[522, 607], [538, 562], [556, 513], [574, 463], [570, 415], [552, 377], [567, 344], [604, 306]],
    ],
  },
  {
    photoSize: [1360, 907], objectX: .8, drift: [-.055, .079], zoom: [1.12, .15],
    glideTime: 9000, repeatAt: 10800, dissolveTime: 1500, traceDuration: 6800, stagger: 240,
    markers: [.10, .24, .39, .53, .67, .80, .91],
    paths: [
      [[607, 734], [711, 657], [822, 572], [928, 477], [1004, 395], [1061, 333], [1100, 287], [1137, 251]],
      [[1352, 581], [1316, 511], [1277, 439], [1238, 372], [1209, 323], [1187, 283], [1168, 249]],
    ],
  },
];

function measurePath(points) {
  const distances = [0];
  for (let i = 1; i < points.length; i += 1) {
    distances.push(distances.at(-1) + Math.hypot(
      points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1],
    ));
  }
  return { points, distances, length: distances.at(-1) };
}

function pointOnPath(path, fraction) {
  const distance = path.length * fraction;
  let next = 1;
  while (next < path.points.length - 1 && path.distances[next] < distance) next += 1;
  const previous = next - 1;
  const t = (distance - path.distances[previous]) / (path.distances[next] - path.distances[previous]);
  return [
    path.points[previous][0] + (path.points[next][0] - path.points[previous][0]) * t,
    path.points[previous][1] + (path.points[next][1] - path.points[previous][1]) * t,
  ];
}

function strokePath(ctx, path, progress, project) {
  const length = progress * path.length;
  ctx.beginPath();
  ctx.moveTo(...project(path.points[0]));
  for (let i = 1; i < path.points.length && path.distances[i] < length; i += 1) {
    ctx.lineTo(...project(path.points[i]));
  }
  const tip = project(pointOnPath(path, progress));
  ctx.lineTo(...tip);
  return tip;
}

const flyovers = slides.map((slide, index) => createFlyover(slide, scenes[index], index === 0 ? figure : slide));

function createFlyover(slide, scene, traceState) {
  const layer = slide.querySelector(".flyover");
  const photo = layer.querySelector("img");
  const primary = makeFrame(layer);
  if (!primary.ctx) return null;

  // Both frames use the same photo. The second sits above the first only during a dissolve.
  const copy = layer.cloneNode(true);
  copy.querySelector("img").fetchPriority = "low";
  const secondary = makeFrame(copy);
  if (!secondary.ctx) return null;
  layer.after(copy);
  let outgoing = primary;
  let incoming = secondary;
  arrangeFrames();
  const { photoSize, objectX, drift, zoom, markers, glideTime, repeatAt, dissolveTime, stagger, traceDuration } = scene;
  const paths = scene.paths.map(measurePath);
  const traceEnd = traceDuration + stagger * (paths.length - 1);
  let elapsed = 0;
  let raf = 0;
  let previousTime;
  let surface;

  function makeFrame(element) {
    const canvas = element.querySelector(".trace-ink");
    return { element, canvas, ctx: canvas.getContext("2d"), drawnAt: undefined };
  }

  function arrangeFrames() {
    outgoing.element.style.zIndex = "0";
    outgoing.element.style.opacity = "1";
    incoming.element.style.zIndex = "1";
    incoming.element.style.opacity = "0";
  }

  function resize() {
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    if (!width || !height) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, traceState === figure ? 2 : 1.5);
    for (const frame of [primary, secondary]) frame.drawnAt = undefined;
    const scale = Math.max(width / photoSize[0], height / photoSize[1]);
    const x0 = (width - photoSize[0] * scale) * objectX;
    const y0 = (height - photoSize[1] * scale) / 2;
    const project = ([x, y]) => [x0 + x * scale, y0 + y * scale];
    surface = { width, height, pixelRatio, project, dot: width < 400 ? 2.75 : 3.2 };
    paint();
  }

  function paintFrame(frame, time) {
    if (!surface) return;
    const { width, height, pixelRatio, project, dot } = surface;
    if (reducedMotion.matches) {
      frame.element.style.removeProperty("transform");
    } else {
      const progress = ease(Math.min(1, time / glideTime));
      const distance = (.46 - progress) * Math.min(width, height);
      frame.element.style.transform = `translate3d(${distance * drift[0]}px, ${distance * drift[1]}px, 0) scale(${zoom[0] + progress * zoom[1]})`;
    }
    const traceTime = Math.min(time, traceEnd);
    if (traceTime === frame.drawnAt) return;
    frame.drawnAt = traceTime;
    const { ctx, canvas } = frame;
    if (traceTime === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const pixelsWide = Math.round(width * pixelRatio);
    const pixelsHigh = Math.round(height * pixelRatio);
    if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
    if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    paths.forEach((path, index) => {
      const progress = ease(Math.max(0, Math.min(1, (traceTime - index * stagger) / traceDuration)));
      if (!progress) return;
      const tip = strokePath(ctx, path, progress, project);
      ctx.strokeStyle = "#281326db";
      ctx.lineWidth = 3.1;
      ctx.stroke();
      ctx.strokeStyle = "#f6d39a";
      ctx.lineWidth = 1.55;
      ctx.stroke();

      for (const marker of markers) {
        const age = (progress - marker) * traceDuration;
        if (age < 0) break;
        const [x, y] = project(pointOnPath(path, marker));
        ctx.globalAlpha = Math.min(1, age / 110);
        ctx.beginPath();
        ctx.arc(x, y, dot + 1, 0, Math.PI * 2);
        ctx.fillStyle = "#2d1628";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, dot, 0, Math.PI * 2);
        ctx.fillStyle = "#f9daa0";
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (progress < 1) {
        ctx.beginPath();
        ctx.arc(...tip, dot + 1, 0, Math.PI * 2);
        ctx.fillStyle = "#fff2c4";
        ctx.shadowColor = "#f8ca72";
        ctx.shadowBlur = 11;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    });
  }

  function paint() {
    if (reducedMotion.matches) {
      paintFrame(outgoing, traceEnd);
      return;
    }
    paintFrame(outgoing, elapsed);
    if (elapsed >= repeatAt) {
      const overlap = elapsed - repeatAt;
      paintFrame(incoming, overlap);
      incoming.element.style.opacity = ease(overlap / dissolveTime);
    }
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    previousTime = undefined;
  }

  function reset() {
    stop();
    elapsed = 0;
    outgoing = primary;
    incoming = secondary;
    arrangeFrames();
    traceState.dataset.trace = reducedMotion.matches ? "reduced" : "ready";
    paint();
  }

  function draw(time) {
    elapsed += Math.min(80, time - (previousTime ?? time));
    previousTime = time;
    if (elapsed >= repeatAt + dissolveTime) {
      elapsed -= repeatAt;
      [outgoing, incoming] = [incoming, outgoing];
      arrangeFrames();
    }
    paint();
    const phase = elapsed >= traceEnd ? "complete" : "running";
    if (traceState.dataset.trace !== phase) traceState.dataset.trace = phase;
    raf = requestAnimationFrame(draw);
  }

  function sync(active) {
    if (reducedMotion.matches) {
      if (traceState.dataset.trace !== "reduced") reset();
      return;
    }
    if (traceState.dataset.trace === "reduced") reset();
    if (!active || !photo.naturalWidth) {
      stop();
      if (traceState.dataset.trace === "running") traceState.dataset.trace = "paused";
    } else if (!raf) {
      raf = requestAnimationFrame(draw);
    }
  }

  new ResizeObserver(resize).observe(figure);
  photo.addEventListener("load", scheduleSlide);
  resize();
  return { reset, sync };
}


const controls = figure.querySelector(".slideshow-controls");
const selectors = [...controls.querySelectorAll(".scene-select")];
const toggle = controls.querySelector(".scene-toggle");
const cameraButton = document.getElementById("camera");
const observesVisibility = "IntersectionObserver" in window;
let currentSlide = 0;
let paused = false;
let inView = !observesVisibility;
let timeout;

function showSlide(index) {
  currentSlide = index;
  slides.forEach((slide, order) => {
    slide.setAttribute("aria-hidden", String(index !== order));
    selectors[order].setAttribute("aria-pressed", String(index === order));
  });
}

function scheduleSlide() {
  clearTimeout(timeout);
  const browsingSlides = selectors.includes(document.activeElement);
  const playing = !paused && !reducedMotion.matches && inView && !document.hidden && !cameraButton.disabled;
  figure.toggleAttribute("data-paused", !playing);
  flyovers.forEach((flyover, index) => flyover?.sync(playing && currentSlide === index));
  if (!playing || browsingSlides) return;
  timeout = setTimeout(() => {
    showSlide((currentSlide + 1) % slides.length);
    scheduleSlide();
  }, currentSlide === 0 ? 18000 : 9200);
}

slides.forEach((slide, index) => {
  slide.addEventListener("transitionend", (event) => {
    if (event.target === slide && event.propertyName === "opacity" && currentSlide !== index) {
      flyovers[index]?.reset();
    }
  });
});

selectors.forEach((button, index) => {
  button.addEventListener("click", () => {
    showSlide(index);
    scheduleSlide();
  });
});
toggle.addEventListener("click", () => {
  paused = !paused;
  toggle.toggleAttribute("data-paused", paused);
  toggle.setAttribute("aria-label", paused ? "Возобновить слайд-шоу" : "Приостановить слайд-шоу");
  scheduleSlide();
});
figure.addEventListener("focusin", scheduleSlide);
figure.addEventListener("focusout", () => queueMicrotask(scheduleSlide));
document.addEventListener("visibilitychange", scheduleSlide);
reducedMotion.addEventListener("change", updateMotionControls);
new MutationObserver(scheduleSlide).observe(cameraButton, { attributes: true, attributeFilter: ["disabled"] });

function updateMotionControls() {
  toggle.hidden = reducedMotion.matches;
  scheduleSlide();
}

if (observesVisibility) {
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.2;
    scheduleSlide();
  }, { threshold: 0.2 });
  visibility.observe(figure);
}
controls.hidden = false;
updateMotionControls();

function animateHeadlineVine() {
  const canvas = document.querySelector(".headline-vine");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const title = document.querySelector("#setup-title");
  const first = title.querySelector(".title-main");
  const second = title.querySelector(".title-line");
  const leafPositions = [
    { at: .035, angle: -1.02, size: .45 },
    { at: .135, angle: -1.66, size: .37 },
    { at: .29, angle: -1.0, size: .26 },
    { at: .43, angle: -.52, size: .29 },
    { at: .64, angle: .18, size: .36 },
    { at: .85, angle: -.52, size: .26 },
    { at: .95, angle: -1.62, size: .24 },
  ];
  let art;
  let progress = 0;
  let raf;
  let observer;
  let started = false;

  function textBox(element) {
    const range = document.createRange();
    range.selectNodeContents(element);
    const bounds = range.getBoundingClientRect();
    const transform = getComputedStyle(element).transform;
    const offset = transform === "none" ? 0 : new DOMMatrixReadOnly(transform).m42;
    return { left: bounds.left, right: bounds.right, top: bounds.top - offset, bottom: bounds.bottom - offset, height: bounds.height };
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const a = textBox(first);
    const b = textBox(second);
    const u = b.height;
    if (!u) return;
    const left = Math.max(4, Math.min(a.left, b.left) - bounds.left - .13 * u);
    const right = Math.min(bounds.width - 4, b.right - bounds.left + .23 * u);
    const top = Math.max(.22 * u, a.top - bounds.top + .16 * u);
    const bottom = Math.min(bounds.height - .18 * u, b.bottom - bounds.top + .12 * u);
    const lastLineTop = b.top - bounds.top;
    const firstRight = a.right - bounds.left;
    const startX = Math.min(right - .28 * u, firstRight + .82 * u);
    const canopy = [startX, top + .5 * u];
    const crest = [left + (firstRight - left) * .28, top + .10 * u];
    const lowerLeft = [left + .27 * u, bottom - .25 * u];
    const tail = [right - .64 * u, bottom + .01 * u];
    const hook = [right - .06 * u, lastLineTop + .28 * u];
    const curves = [
      [canopy, [startX + .27 * u, top - .03 * u], [left + (firstRight - left) * .62, top - .18 * u], crest],
      [crest, [left - .12 * u, top + .33 * u], [left - .06 * u, bottom - .46 * u], lowerLeft],
      [lowerLeft, [left + (right - left) * .31, bottom + .58 * u], [right - 1.95 * u, bottom - .36 * u], tail],
      [tail, [right + .10 * u, bottom + .17 * u], [right + .11 * u, lastLineTop + .47 * u], hook],
      [hook, [right - .25 * u, lastLineTop + .08 * u], [right - .55 * u, lastLineTop + .30 * u], [right - .27 * u, lastLineTop + .48 * u]],
    ];
    const points = curves.flatMap((curve, segment) => Array.from({ length: segment === curves.length - 1 ? 25 : 24 }, (_, index) => {
      const t = index / 24;
      const s = 1 - t;
      return [0, 1].map((axis) => (
        s ** 3 * curve[0][axis] + 3 * s ** 2 * t * curve[1][axis]
        + 3 * s * t ** 2 * curve[2][axis] + t ** 3 * curve[3][axis]
      ));
    }));
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(bounds.width * ratio);
    canvas.height = Math.round(bounds.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const gold = ctx.createLinearGradient(left, bottom, right, top);
    gold.addColorStop(0, "#a47b40");
    gold.addColorStop(.38, "#e3bd79");
    gold.addColorStop(.71, "#c29558");
    gold.addColorStop(1, "#f1d49b");
    art = { width: bounds.width, height: bounds.height, path: measurePath(points), unit: u, gold };
    paint();
  }

  function leaf([x, y], length, angle, opening) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + .44 * (1 - opening));
    ctx.scale(length * (.55 + .45 * opening), length * opening);
    ctx.globalAlpha = .87 * opening;
    const fill = ctx.createLinearGradient(0, -.52, .68, .42);
    fill.addColorStop(0, "#f0d39a");
    fill.addColorStop(.48, "#d2a967");
    fill.addColorStop(1, "#8c6637");
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(.13, -.15, .17, -.32);
    ctx.lineTo(.33, -.29);
    ctx.lineTo(.31, -.52);
    ctx.quadraticCurveTo(.52, -.55, .59, -.34);
    ctx.lineTo(.76, -.45);
    ctx.lineTo(.78, -.28);
    ctx.quadraticCurveTo(1.0, -.28, 1.09, -.02);
    ctx.quadraticCurveTo(.92, .07, .85, .25);
    ctx.lineTo(.73, .20);
    ctx.lineTo(.70, .36);
    ctx.lineTo(.53, .29);
    ctx.quadraticCurveTo(.38, .5, .24, .34);
    ctx.quadraticCurveTo(.16, .15, 0, 0);
    ctx.fill();
    ctx.strokeStyle = "#76542d";
    ctx.lineWidth = .035;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(.45, -.045, .98, -.03);
    ctx.moveTo(.37, -.025);
    ctx.lineTo(.44, -.34);
    ctx.moveTo(.61, -.03);
    ctx.lineTo(.72, -.28);
    ctx.moveTo(.36, -.02);
    ctx.lineTo(.45, .24);
    ctx.moveTo(.60, -.025);
    ctx.lineTo(.70, .17);
    ctx.stroke();
    ctx.restore();
  }

  function grapes([x, y], unit, opening) {
    ctx.save();
    ctx.translate(x, y);
    const size = unit * .27;
    ctx.scale(size, size);
    ctx.globalAlpha = .84 * opening;
    ctx.lineWidth = .08;
    ctx.strokeStyle = "#d9b376";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(.22, .25, .04, .69);
    ctx.stroke();
    const berries = [[-.31, .68], [.27, .64], [-.50, 1.12], [0, 1.08], [.49, 1.08], [-.22, 1.51], [.24, 1.49], [.03, 1.90]];
    berries.forEach(([cx, cy], index) => {
      const amount = ease(Math.max(0, Math.min(1, opening * 1.58 - index * .075)));
      if (!amount) return;
      const radius = .32 * amount;
      const gloss = ctx.createRadialGradient(cx - .095, cy - .12, .02, cx, cy, radius + .03);
      gloss.addColorStop(0, "#f7dfa9");
      gloss.addColorStop(.56, "#c39b59");
      gloss.addColorStop(1, "#826137");
      ctx.fillStyle = gloss;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
      ctx.fill();
    });
    ctx.restore();
  }

  function paint() {
    if (!art) return;
    const { width, height, path, unit, gold } = art;
    ctx.clearRect(0, 0, width, height);
    if (!progress) return;
    const tip = strokePath(ctx, path, progress, (point) => point);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.75, unit * .046);
    ctx.strokeStyle = "#381d23a8";
    ctx.stroke();
    ctx.lineWidth = Math.max(1.1, unit * .027);
    ctx.strokeStyle = gold;
    ctx.stroke();

    const opening = ease(Math.max(0, Math.min(1, (progress - .09) / .22)));
    if (opening) grapes(pointOnPath(path, .057), unit, opening);
    for (const { at, angle, size } of leafPositions) {
      const amount = ease(Math.max(0, Math.min(1, (progress - at) / .078)));
      if (amount) leaf(pointOnPath(path, at), unit * size, angle, amount);
    }
    if (progress < 1) {
      ctx.fillStyle = "#f6dba1";
      ctx.beginPath();
      ctx.arc(...tip, Math.max(1.4, unit * .031), 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  function finish() {
    cancelAnimationFrame(raf);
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
      const amount = Math.max(0, Math.min(1, (time - startTime - 380) / 3160));
      progress = ease(amount);
      paint();
      if (amount < 1) raf = requestAnimationFrame(tick);
      else canvas.dataset.growth = "complete";
    };
    raf = requestAnimationFrame(tick);
  }

  new ResizeObserver(resize).observe(canvas);
  document.fonts?.ready.then(resize);
  resize();
  if (observesVisibility && !reducedMotion.matches) {
    observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) start();
    }, { threshold: .35 });
    observer.observe(title);
  } else {
    start();
  }
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) finish();
  });
}

animateHeadlineVine();
