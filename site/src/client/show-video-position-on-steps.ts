type Point = { x: number; y: number };

const SINGLE_COLUMN_LINE_LEFT = 24;
const SINGLE_COLUMN_LINE_INSET = 6;

function listPointsOfLineBetweenSteps(
  grid: HTMLElement,
  previous: HTMLElement,
  current: HTMLElement,
): Point[] {
  const pictureHeight = current.querySelector<HTMLElement>(".tree-picture")?.offsetHeight ?? 0;
  if (previous.offsetTop === current.offsetTop) {
    const y = current.offsetTop + pictureHeight / 2;
    return [
      { x: previous.offsetLeft + previous.offsetWidth, y },
      { x: current.offsetLeft, y },
    ];
  }
  if (previous.offsetLeft === current.offsetLeft) {
    const x = current.offsetLeft + SINGLE_COLUMN_LINE_LEFT;
    return [
      { x, y: previous.offsetTop + previous.offsetHeight + SINGLE_COLUMN_LINE_INSET },
      { x, y: current.offsetTop - SINGLE_COLUMN_LINE_INSET },
    ];
  }
  const rowGap = Number.parseFloat(getComputedStyle(grid).rowGap) || 0;
  const previousCenter = previous.offsetLeft + previous.offsetWidth / 2;
  const currentCenter = current.offsetLeft + current.offsetWidth / 2;
  return [
    { x: previousCenter, y: current.offsetTop - rowGap },
    { x: previousCenter, y: current.offsetTop - rowGap / 2 },
    { x: currentCenter, y: current.offsetTop - rowGap / 2 },
    { x: currentCenter, y: current.offsetTop },
  ];
}

function findPointAlongLine(points: Point[], shareOfLine: number): Point {
  const lengths = points.slice(1).map((point, index) => {
    const start = points[index] ?? point;
    return Math.hypot(point.x - start.x, point.y - start.y);
  });
  let lengthLeft = lengths.reduce((sum, length) => sum + length, 0) * shareOfLine;
  for (const [index, length] of lengths.entries()) {
    const start = points[index];
    const end = points[index + 1];
    if (!start || !end) break;
    if (lengthLeft <= length || index === lengths.length - 1) {
      const share = length === 0 ? 0 : Math.min(lengthLeft / length, 1);
      return { x: start.x + (end.x - start.x) * share, y: start.y + (end.y - start.y) * share };
    }
    lengthLeft -= length;
  }
  return points[0] ?? { x: 0, y: 0 };
}

function scrollStepsViewportToShowStep(
  grid: HTMLElement,
  firstLitStep: HTMLElement,
  lastLitStep: HTMLElement,
) {
  const viewport = grid.closest<HTMLElement>("[data-steps-viewport]");
  if (!viewport || viewport.scrollHeight <= viewport.clientHeight) return;
  const stepIsFullyShown =
    firstLitStep.offsetTop >= viewport.scrollTop &&
    lastLitStep.offsetTop + lastLitStep.offsetHeight <= viewport.scrollTop + viewport.clientHeight;
  if (!stepIsFullyShown)
    viewport.scrollTo({ top: Math.max(firstLitStep.offsetTop - 8, 0), behavior: "smooth" });
}

function startOfStep(step: HTMLElement | undefined): number {
  return Number(step?.dataset.stepStartsAtSecond);
}

function showVideoPositionOnSteps(video: HTMLVideoElement) {
  const grid = document.querySelector<HTMLElement>("[data-steps-that-follow-video]");
  const marker = grid?.querySelector<HTMLElement>("[data-video-position-marker]");
  if (!grid || !marker) return;
  const steps = [...grid.querySelectorAll<HTMLElement>("[data-step-starts-at-second]")];
  const signInPill = grid.querySelector<HTMLElement>("[data-sign-in-before-first-step]");
  const second = video.currentTime;

  const indexOfStepThatPlays = steps.findLastIndex((step) => startOfStep(step) <= second);
  const currentIndex = signInPill ? indexOfStepThatPlays : Math.max(indexOfStepThatPlays, 0);
  const videoHasStarted = second > 0 && steps.length > 0;
  const current = videoHasStarted ? steps[currentIndex] : undefined;
  const previous = videoHasStarted && currentIndex > 0 ? steps[currentIndex - 1] : undefined;

  for (const step of grid.querySelectorAll<HTMLElement>("[data-video-is-here]")) {
    if (step !== current && step !== previous) step.removeAttribute("data-video-is-here");
  }
  current?.setAttribute("data-video-is-here", "");
  previous?.setAttribute("data-video-is-here", "");
  signInPill?.toggleAttribute("data-video-is-here", videoHasStarted && currentIndex <= 0);

  const stepChanged = grid.dataset.stepThatPlays !== String(currentIndex);
  grid.dataset.stepThatPlays = String(currentIndex);
  if (stepChanged && current) scrollStepsViewportToShowStep(grid, previous ?? current, current);

  if (!current || !previous) {
    marker.hidden = true;
    return;
  }
  const endOfStep = steps[currentIndex + 1] ? startOfStep(steps[currentIndex + 1]) : video.duration;
  const lengthOfStep = endOfStep - startOfStep(current);
  const shareOfStepPlayed =
    lengthOfStep > 0 ? Math.min(Math.max((second - startOfStep(current)) / lengthOfStep, 0), 1) : 0;
  const point = findPointAlongLine(
    listPointsOfLineBetweenSteps(grid, previous, current),
    shareOfStepPlayed,
  );
  marker.style.transition = stepChanged || marker.hidden ? "none" : "";
  marker.style.transform = `translate(${point.x}px, ${point.y}px)`;
  marker.hidden = false;
}

const VIDEO_THAT_STEPS_FOLLOW = "[data-video-that-steps-follow]";

export function refreshVideoPositionOnSteps() {
  const video = document.querySelector<HTMLVideoElement>(VIDEO_THAT_STEPS_FOLLOW);
  if (video) showVideoPositionOnSteps(video);
}

export function followVideoPositionOnSteps() {
  for (const eventName of ["timeupdate", "seeked", "loadedmetadata"]) {
    document.addEventListener(
      eventName,
      (event) => {
        if (
          event.target instanceof HTMLVideoElement &&
          event.target.matches(VIDEO_THAT_STEPS_FOLLOW)
        ) {
          showVideoPositionOnSteps(event.target);
        }
      },
      true,
    );
  }
  window.addEventListener("resize", refreshVideoPositionOnSteps);
}
