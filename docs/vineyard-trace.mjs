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
    traceDuration: 4600, stagger: 270,
    markers: [.09, .22, .35, .48, .61, .74, .87, .98],
    paths: [
      [[190, 725], [340, 649], [500, 560], [670, 459], [840, 357], [1010, 242], [1180, 151], [1280, 107]],
      [[340, 909], [500, 823], [670, 710], [840, 605], [1010, 491], [1180, 390], [1280, 335]],
    ],
  },
  {
    photoSize: [1360, 907], objectX: .69, drift: [.15, .023], zoom: [1.16, .1],
    traceDuration: 4600, stagger: 410,
    markers: [.12, .34, .62, .88],
    paths: [
      [[936, 822], [946, 757], [970, 678], [990, 604], [988, 543], [953, 478], [930, 424], [935, 366], [977, 318], [1012, 271]],
      [[522, 607], [538, 562], [556, 513], [574, 463], [570, 415], [552, 377], [567, 344], [604, 306]],
    ],
  },
  {
    photoSize: [1360, 907], objectX: .8, drift: [-.055, .079], zoom: [1.12, .15],
    traceDuration: 4600, stagger: 240,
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

const slideDuration = 6000;
const flyovers = slides.map((slide, index) => createFlyover(slide, scenes[index], index === 0 ? figure : slide));

function createFlyover(slide, scene, traceState) {
  const layer = slide.querySelector(".flyover");
  const canvas = layer.querySelector(".trace-ink");
  const ctx = canvas.getContext("2d");
  const { photoSize, objectX, drift, zoom, markers, stagger, traceDuration } = scene;
  const paths = scene.paths.map(measurePath);
  const traceEnd = traceDuration + stagger * (paths.length - 1);
  let surface;
  let drawnAt;
  let lastTime = 0;

  function resize() {
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    if (!width || !height) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, traceState === figure ? 2 : 1.5);
    drawnAt = undefined;
    const scale = Math.max(width / photoSize[0], height / photoSize[1]);
    const x0 = (width - photoSize[0] * scale) * objectX;
    const y0 = (height - photoSize[1] * scale) / 2;
    const project = ([x, y]) => [x0 + x * scale, y0 + y * scale];
    surface = { width, height, pixelRatio, project, dot: width < 400 ? 2.75 : 3.2 };
    paint(lastTime);
  }

  function paint(time) {
    lastTime = time;
    if (!surface) return;
    const { width, height, pixelRatio, project, dot } = surface;
    if (reducedMotion.matches) {
      layer.style.removeProperty("transform");
    } else {
      const progress = ease(Math.min(1, time / slideDuration));
      const distance = (.46 - progress) * Math.min(width, height);
      layer.style.transform = `translate3d(${distance * drift[0]}px, ${distance * drift[1]}px, 0) scale(${zoom[0] + progress * zoom[1]})`;
    }
    const traceTime = reducedMotion.matches ? traceEnd : Math.min(time, traceEnd);
    if (traceTime === drawnAt) return;
    drawnAt = traceTime;
    if (!ctx) return;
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

  new ResizeObserver(resize).observe(figure);
  resize();
  return paint;
}

const controls = figure.querySelector(".slideshow-controls");
const selectors = [...controls.querySelectorAll(".scene-select")];
const toggle = controls.querySelector(".scene-toggle");
const cameraButton = document.getElementById("camera");
const photos = slides.map(slide => slide.querySelector("img"));
let currentSlide = 0;
let paused = false;
let inView = !("IntersectionObserver" in window);
let elapsed = 0;
let previousTime;
let raf = 0;

function paintCurrent() {
  flyovers[currentSlide](elapsed);
  selectors[currentSlide].style.setProperty("--progress", reducedMotion.matches ? 1 : elapsed / slideDuration);
}

function showSlide(index) {
  currentSlide = index;
  elapsed = 0;
  slides.forEach((slide, order) => {
    slide.setAttribute("aria-hidden", String(index !== order));
    selectors[order].setAttribute("aria-pressed", String(index === order));
  });
  paintCurrent();
}

// Keep the photo movement, line and progress indicator on one clock.
function tick(time) {
  elapsed = Math.min(slideDuration, elapsed + time - (previousTime ?? time));
  previousTime = time;
  if (elapsed === slideDuration) {
    for (let offset = 1; offset < slides.length; offset++) {
      const next = (currentSlide + offset) % slides.length;
      if (photos[next].naturalWidth) {
        showSlide(next);
        break;
      }
    }
  }
  paintCurrent();
  raf = requestAnimationFrame(tick);
}

function syncPlayback() {
  const playing = !paused && !reducedMotion.matches && inView && !document.hidden && !cameraButton?.disabled;
  figure.toggleAttribute("data-paused", !playing);
  if (playing && !raf) {
    raf = requestAnimationFrame(tick);
  } else if (!playing) {
    cancelAnimationFrame(raf);
    raf = 0;
    previousTime = undefined;
  }
  paintCurrent();
}

selectors.forEach((button, index) => {
  button.addEventListener("click", () => {
    showSlide(index);
    syncPlayback();
  });
});
toggle.addEventListener("click", () => {
  paused = !paused;
  toggle.toggleAttribute("data-paused", paused);
  toggle.setAttribute("aria-label", paused ? "Возобновить слайд-шоу" : "Приостановить слайд-шоу");
  syncPlayback();
});
document.addEventListener("visibilitychange", syncPlayback);
if (cameraButton) new MutationObserver(syncPlayback).observe(cameraButton, { attributes: true, attributeFilter: ["disabled"] });
if ("IntersectionObserver" in window) {
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= .2;
    syncPlayback();
  }, { threshold: .2 }).observe(figure);
}
function updateMotionControls() {
  toggle.hidden = reducedMotion.matches;
  syncPlayback();
}
reducedMotion.addEventListener("change", updateMotionControls);
controls.hidden = false;
updateMotionControls();
