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
  const samplesPerCurve = 24;
  const leafPositions = [
    { curve: 0, along: .76, angle: .49, size: .22 },
    { curve: 1, along: .34, angle: .61, size: .23 },
    { curve: 2, along: .52, angle: -.18, size: .25 },
    { curve: 3, along: .60, angle: -1.05, size: .24 },
    { curve: 8, along: .36, angle: -1.21, size: .43 },
    { curve: 8, along: .76, angle: -.88, size: .32 },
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
    return {
      left: bounds.left, right: bounds.right, top: bounds.top - offset,
      bottom: bounds.bottom - offset, height: bounds.height,
    };
  }

  function sampleCurves(start, curves) {
    const points = [start];
    for (const [firstControl, secondControl, end] of curves) {
      const segmentStart = points.at(-1);
      for (let i = 1; i <= samplesPerCurve; i += 1) {
        const t = i / samplesPerCurve;
        const s = 1 - t;
        points.push(segmentStart.map((value, axis) => (
          s ** 3 * value + 3 * s ** 2 * t * firstControl[axis]
          + 3 * s * t ** 2 * secondControl[axis] + t ** 3 * end[axis]
        )));
      }
    }
    return measurePath(points);
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const a = textBox(first);
    const b = textBox(second);
    const u = b.height;
    if (!u) return;
    const left = b.left - bounds.left + .10 * u;
    const right = Math.min(bounds.width - .40 * u, b.right - bounds.left + .46 * u);
    const bottom = Math.min(bounds.height - .28 * u, b.bottom - bounds.top + .17 * u);
    const width = right - left;
    const gap = b.top - bounds.top - .06 * u;
    const edge = a.right - bounds.left + .10 * u;
    const foot = a.bottom - bounds.top - .26 * u;
    const cap = foot - .97 * u;
    const grapeStem = [edge + 1.53 * u, cap - .28 * u];

    // The same path rises outside the second line and crosses the gap before turning around the т.
    const vine = sampleCurves([left, bottom - .01 * u], [
      [[left + .19 * width, bottom + .11 * u], [left + .37 * width, bottom - .13 * u], [left + .56 * width, bottom - .045 * u]],
      [[left + .73 * width, bottom + .055 * u], [right - .59 * u, bottom + .12 * u], [right - .20 * u, bottom - .28 * u]],
      [[right + .07 * u, bottom - .56 * u], [right + .11 * u, gap + .24 * u], [right - .16 * u, gap + .07 * u]],
      [[right - .53 * u, gap - .16 * u], [edge + 1.06 * u, gap - .17 * u], [edge + .58 * u, gap - .11 * u]],
      [[edge + .26 * u, gap - .05 * u], [edge - .16 * u, foot + .09 * u], [edge - .16 * u, foot - .10 * u]],
      [[edge - .16 * u, foot - .29 * u], [edge + .37 * u, foot - .29 * u], [edge + .33 * u, cap + .30 * u]],
      [[edge + .30 * u, cap + .04 * u], [edge + .21 * u, cap - .035 * u], [edge + .03 * u, cap - .11 * u]],
      [[edge - .15 * u, cap - .185 * u], [edge - .24 * u, cap - .33 * u], [edge - .02 * u, cap - .39 * u]],
      [[edge + .40 * u, cap - .50 * u], [edge + 1.07 * u, cap - .50 * u], grapeStem],
    ]);
    const leaves = leafPositions.map(({ curve, along, angle, size }) => {
      const sample = curve * samplesPerCurve + Math.round(along * samplesPerCurve);
      return { at: vine.distances[sample] / vine.length, angle, size };
    });
    const grapeUnit = Math.max(0, Math.min(u, (b.top - bounds.top - grapeStem[1] - .06 * u) / .81));

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(bounds.width * ratio);
    canvas.height = Math.round(bounds.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const gold = ctx.createLinearGradient(left, bottom, right, cap - .35 * u);
    gold.addColorStop(0, "#ac814b");
    gold.addColorStop(.38, "#dcb778");
    gold.addColorStop(.71, "#c5975a");
    gold.addColorStop(1, "#f0d29a");
    art = { width: bounds.width, height: bounds.height, vine, leaves, grapeStem, grapeUnit, unit: u, gold };
    paint();
  }

  function leaf([x, y], length, angle, opening) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + .44 * (1 - opening));
    ctx.scale(length * (.55 + .45 * opening), length * opening);
    ctx.globalAlpha = .87 * opening;
    ctx.strokeStyle = "#d1a96c";
    ctx.lineWidth = .048;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(.14, .045, .24, 0);
    ctx.stroke();
    ctx.translate(.20, 0);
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
    const size = unit * .28;
    ctx.scale(size, size);
    ctx.globalAlpha = .84 * opening;
    ctx.lineWidth = .08;
    ctx.strokeStyle = "#d9b376";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(.29, .24, .14, .68);
    ctx.stroke();
    const berries = [
      [-.26, .65, .32], [.36, .66, .33], [-.55, 1.07, .33], [.01, 1.05, .36], [.59, 1.14, .31],
      [-.40, 1.56, .31], [.19, 1.54, .36], [.61, 1.63, .26],
      [-.15, 1.99, .32], [.35, 2.00, .31], [.13, 2.43, .27],
    ];
    berries.forEach(([cx, cy, size], index) => {
      const amount = ease(Math.max(0, Math.min(1, opening * 1.66 - index * .065)));
      if (!amount) return;
      const radius = size * amount;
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

  function paintVine(growth) {
    if (!growth) return;
    const { vine, leaves, unit, gold } = art;
    const tip = strokePath(ctx, vine, growth, (point) => point);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.45, unit * .039);
    ctx.strokeStyle = "#381d23a8";
    ctx.stroke();
    ctx.lineWidth = Math.max(.9, unit * .023);
    ctx.strokeStyle = gold;
    ctx.stroke();
    for (const { at, angle, size } of leaves) {
      const amount = ease(Math.max(0, Math.min(1, (growth - at) / Math.min(.105, 1 - at))));
      if (amount) leaf(pointOnPath(vine, at), unit * size, angle, amount);
    }
    if (growth < 1) {
      ctx.fillStyle = "#f6dba1";
      ctx.beginPath();
      ctx.arc(...tip, Math.max(1.2, unit * .025), 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  function paint() {
    if (!art) return;
    const { width, height, grapeStem, grapeUnit } = art;
    ctx.clearRect(0, 0, width, height);
    const fruitStarts = .84;
    paintVine(ease(Math.min(1, progress / fruitStarts)));
    const fruit = ease(Math.max(0, (progress - fruitStarts) / (1 - fruitStarts)));
    if (fruit && grapeUnit) grapes(grapeStem, grapeUnit, fruit);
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
      const amount = Math.max(0, Math.min(1, (time - startTime - 380) / 4020));
      progress = amount;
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
