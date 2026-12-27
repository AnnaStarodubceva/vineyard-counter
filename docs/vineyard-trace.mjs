const figure = document.querySelector(".hero-visual");
figure.innerHTML = `
          <figure class="hero-slide" aria-hidden="false">
            <div class="flyover">
              <picture>
                <source media="(max-width: 45rem)" srcset="vinea-parcels-mobile.webp">
                <img class="trace-photo" src="vinea-parcels.webp" width="1360" height="1020" fetchpriority="high" decoding="async" alt="">
              </picture>
              <canvas class="trace-ink" aria-hidden="true"></canvas>
            </div>
            <figcaption>Два ряда за один проезд</figcaption>
          </figure>
          <figure class="hero-slide" aria-hidden="true">
            <div class="flyover trunks-frame">
              <img class="scene-photo trunks-photo" src="vinea-trunks.webp" width="1360" height="907" fetchpriority="low" decoding="async" loading="lazy" alt="">
              <canvas class="trace-ink" aria-hidden="true"></canvas>
            </div>
            <figcaption>Распознавание штамбов камерой</figcaption>
          </figure>
          <figure class="hero-slide" aria-hidden="true">
            <div class="flyover lane-frame">
              <img class="scene-photo lane-photo" src="vinea-lane.webp" width="1360" height="907" fetchpriority="low" decoding="async" loading="lazy" alt="">
              <canvas class="trace-ink" aria-hidden="true"></canvas>
            </div>
            <figcaption>Подсчёт кустов по ходу движения</figcaption>
          </figure>
          <div class="slideshow-controls" aria-label="Управление слайд-шоу" role="group" hidden>
            <button type="button" class="scene-select" aria-label="Вид сверху" aria-pressed="true"></button>
            <button type="button" class="scene-select" aria-label="Крупный план лозы" aria-pressed="false"></button>
            <button type="button" class="scene-select" aria-label="Вид вдоль рядов" aria-pressed="false"></button>
            <button type="button" class="scene-toggle" aria-label="Приостановить слайд-шоу"><span aria-hidden="true"></span></button>
          </div>`;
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
  const playing = !paused && !reducedMotion.matches && inView && !document.hidden && !cameraButton?.disabled;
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
if (cameraButton) new MutationObserver(scheduleSlide).observe(cameraButton, { attributes: true, attributeFilter: ["disabled"] });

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
