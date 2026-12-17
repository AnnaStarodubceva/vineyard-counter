const figure = document.querySelector(".hero-visual");
const photo = figure.querySelector(".trace-photo");
const canvas = figure.querySelector(".trace-ink");
const ctx = canvas.getContext("2d");

if (ctx) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const photoSize = [1360, 1020];
  // These two centerlines follow the rows on either side of the photographed lane.
  const rows = [
    [[190, 725], [340, 649], [500, 560], [670, 459], [840, 357], [1010, 242], [1180, 151], [1280, 107]],
    [[340, 909], [500, 823], [670, 710], [840, 605], [1010, 491], [1180, 390], [1280, 335]],
  ].map((points) => {
    const distance = [0];
    for (let i = 1; i < points.length; i += 1) {
      distance.push(distance[i - 1] + Math.hypot(
        points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1],
      ));
    }
    return { points, distance, length: distance.at(-1) };
  });
  const markers = [0.09, 0.22, 0.35, 0.48, 0.61, 0.74, 0.87, 0.98];
  const duration = 1850;
  const stagger = 185;
  const endAt = duration + stagger + 120;
  let elapsed = 0;
  let raf = 0;
  let observer;
  let started = false;
  let surface;

  function position(row, fraction) {
    const amount = row.length * fraction;
    let next = 1;
    while (next < row.points.length - 1 && row.distance[next] < amount) next += 1;
    const previous = next - 1;
    const t = (amount - row.distance[previous]) / (row.distance[next] - row.distance[previous]);
    return [
      row.points[previous][0] + (row.points[next][0] - row.points[previous][0]) * t,
      row.points[previous][1] + (row.points[next][1] - row.points[previous][1]) * t,
    ];
  }

  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const scale = Math.max(width / photoSize[0], height / photoSize[1]);
    const x0 = (width - photoSize[0] * scale) / 2;
    const y0 = (height - photoSize[1] * scale) / 2;
    const project = ([x, y]) => [x0 + x * scale, y0 + y * scale];
    surface = { width, height, pixelRatio, project, dot: width < 400 ? 2.75 : 3.2 };
    paint();
  }

  function paint() {
    if (!surface) return;
    const { width, height, pixelRatio, project, dot } = surface;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    rows.forEach((row, index) => {
      const progress = Math.max(0, Math.min(1, (elapsed - index * stagger) / duration));
      if (!progress) return;
      const length = progress * row.length;
      ctx.beginPath();
      ctx.moveTo(...project(row.points[0]));
      for (let i = 1; i < row.points.length && row.distance[i] < length; i += 1) {
        ctx.lineTo(...project(row.points[i]));
      }
      ctx.lineTo(...project(position(row, progress)));
      ctx.strokeStyle = "#281326db";
      ctx.lineWidth = 3.1;
      ctx.stroke();
      ctx.strokeStyle = "#f6d39a";
      ctx.lineWidth = 1.35;
      ctx.stroke();

      for (const marker of markers) {
        const age = elapsed - index * stagger - marker * duration;
        if (age < 0) break;
        const [x, y] = project(position(row, marker));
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
    });
  }

  function finish(status) {
    observer?.disconnect();
    cancelAnimationFrame(raf);
    started = true;
    elapsed = endAt;
    paint();
    figure.dataset.trace = status;
  }

  function start() {
    if (started) return;
    if (motion.matches) {
      finish("reduced");
      return;
    }
    started = true;
    figure.dataset.trace = "running";
    let startTime;
    const draw = (time) => {
      startTime ??= time;
      elapsed = Math.min(time - startTime, endAt);
      paint();
      if (elapsed < endAt) raf = requestAnimationFrame(draw);
      else figure.dataset.trace = "complete";
    };
    raf = requestAnimationFrame(draw);
  }

  function loaded() {
    if (started || !photo.naturalWidth) return;
    if (motion.matches || !("IntersectionObserver" in window)) {
      start();
      return;
    }
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        start();
      }
    }, { threshold: 0.2 });
    observer.observe(figure);
  }

  new ResizeObserver(resize).observe(figure);
  resize();
  motion.addEventListener("change", () => {
    if (motion.matches && photo.naturalWidth) finish("reduced");
  });
  if (photo.complete) loaded();
  else photo.addEventListener("load", loaded, { once: true });
}


const controls = figure.querySelector(".slideshow-controls");
const slides = [...figure.querySelectorAll(".hero-slide")];
const selectors = [...controls.querySelectorAll(".scene-select")];
const toggle = controls.querySelector(".scene-toggle");
const cameraButton = document.getElementById("camera");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let currentSlide = 0;
let paused = false;
let inView = false;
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
  if (paused || reducedMotion.matches || !inView || document.hidden || browsingSlides || cameraButton.disabled) return;
  timeout = setTimeout(() => {
    showSlide((currentSlide + 1) % slides.length);
    scheduleSlide();
  }, 6500);
}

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
  toggle.hidden = reducedMotion.matches || !("IntersectionObserver" in window);
  scheduleSlide();
}

if ("IntersectionObserver" in window) {
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.2;
    scheduleSlide();
  }, { threshold: 0.2 });
  visibility.observe(figure);
}
controls.hidden = false;
updateMotionControls();
