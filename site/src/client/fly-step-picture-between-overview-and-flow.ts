const FLYING_STEP_PICTURE_TRANSITION_NAME = "flying-step-picture";
const STEP_PICTURE_SELECTOR = "a.tree-picture";

function readFlowName(flowPath: string): string | undefined {
  return flowPath.split("/").findLast((part) => part !== "");
}

function findPictureThatOpensFlow(page: Document, flowPath: string): HTMLElement | undefined {
  const pictures = [...page.querySelectorAll<HTMLElement>(`${STEP_PICTURE_SELECTOR}[href]`)];
  return (
    pictures.find((picture) => picture.getAttribute("href") === flowPath) ??
    pictures.find(
      (picture) => readFlowName(picture.getAttribute("href") ?? "") === readFlowName(flowPath),
    )
  );
}

function findPictureOfStep(page: Document, stepKey: string | undefined): HTMLElement | undefined {
  if (!stepKey) return undefined;
  return [...page.querySelectorAll<HTMLElement>(STEP_PICTURE_SELECTOR)].find(
    (picture) => picture.dataset.stepKey === stepKey,
  );
}

function findSameStepPictureOnBothPages(
  leavingPage: Document,
  arrivingPage: Document,
  leavingPath: string,
  arrivingPath: string,
): { leaving: HTMLElement; arriving: HTMLElement } | undefined {
  const pictureThatOpensArrivingFlow = findPictureThatOpensFlow(leavingPage, arrivingPath);
  const pictureThatOpensLeavingFlow = findPictureThatOpensFlow(arrivingPage, leavingPath);
  const leaving =
    pictureThatOpensArrivingFlow ??
    findPictureOfStep(leavingPage, pictureThatOpensLeavingFlow?.dataset.stepKey);
  const arriving =
    pictureThatOpensLeavingFlow ??
    findPictureOfStep(arrivingPage, pictureThatOpensArrivingFlow?.dataset.stepKey);
  return leaving && arriving ? { leaving, arriving } : undefined;
}

function isFullyInsideWindow(picture: HTMLElement): boolean {
  const box = picture.getBoundingClientRect();
  const scrollFrames = [
    ...document.querySelectorAll<HTMLElement>("[data-page-scroll-area], [data-steps-viewport]"),
  ].filter((frame) => frame.contains(picture));
  return scrollFrames.every((frame) => {
    const frameBox = frame.getBoundingClientRect();
    return box.top >= frameBox.top && box.bottom <= frameBox.bottom;
  });
}

function stopFlyingStepPictures(): void {
  for (const picture of document.querySelectorAll<HTMLElement>(STEP_PICTURE_SELECTOR)) {
    picture.style.viewTransitionName = "";
    delete picture.dataset.flyingStepPictureArrivesHere;
  }
}

export function flyStepPictureBetweenOverviewAndFlow(): void {
  document.addEventListener("astro:before-preparation", (event) => {
    stopFlyingStepPictures();
    const loadArrivingPage = event.loader;
    event.loader = async () => {
      await loadArrivingPage();
      const sameStep = findSameStepPictureOnBothPages(
        document,
        event.newDocument,
        event.from.pathname,
        event.to.pathname,
      );
      if (!sameStep || !isFullyInsideWindow(sameStep.leaving)) return;
      sameStep.leaving.style.viewTransitionName = FLYING_STEP_PICTURE_TRANSITION_NAME;
      sameStep.arriving.dataset.flyingStepPictureArrivesHere = "";
    };
  });
  document.addEventListener("astro:before-swap", (event) => {
    void event.viewTransition.finished.finally(stopFlyingStepPictures);
  });
  document.addEventListener("astro:after-swap", () => {
    const arriving = document.querySelector<HTMLElement>("[data-flying-step-picture-arrives-here]");
    if (!arriving || !isFullyInsideWindow(arriving)) return;
    arriving.style.viewTransitionName = FLYING_STEP_PICTURE_TRANSITION_NAME;
  });
}
