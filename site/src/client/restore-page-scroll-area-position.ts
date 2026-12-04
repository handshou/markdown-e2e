const PAGE_SCROLL_AREA_SELECTOR = "[data-page-scroll-area]";
const SAVED_POSITION_KEY_PREFIX = "page-scroll-area-position:";

let pageIsOpenedFromHistory = false;

function savedPositionKeyOfCurrentHistoryEntry(): string {
  const historyEntryIndex: unknown = history.state?.index;
  return `${SAVED_POSITION_KEY_PREFIX}${String(historyEntryIndex)}`;
}

function readSavedPosition(): number | undefined {
  try {
    const saved = sessionStorage.getItem(savedPositionKeyOfCurrentHistoryEntry());
    return saved === null ? undefined : Number(saved);
  } catch {
    return undefined;
  }
}

function savePosition(position: number): void {
  try {
    sessionStorage.setItem(savedPositionKeyOfCurrentHistoryEntry(), String(position));
  } catch {
    return;
  }
}

function letKeyboardScrollPageScrollArea(): void {
  if (document.activeElement !== document.body) return;
  document.querySelector<HTMLElement>(PAGE_SCROLL_AREA_SELECTOR)?.focus({ preventScroll: true });
}

export function restorePageScrollAreaPosition(): void {
  document.addEventListener("astro:page-load", letKeyboardScrollPageScrollArea);
  document.addEventListener(
    "scroll",
    (event) => {
      if (event.target instanceof HTMLElement && event.target.matches(PAGE_SCROLL_AREA_SELECTOR)) {
        savePosition(event.target.scrollTop);
      }
    },
    { capture: true, passive: true },
  );
  document.addEventListener("astro:before-preparation", (event) => {
    pageIsOpenedFromHistory = event.navigationType === "traverse";
  });
  document.addEventListener("astro:after-swap", () => {
    const pageScrollArea = document.querySelector<HTMLElement>(PAGE_SCROLL_AREA_SELECTOR);
    if (!pageScrollArea) return;
    const savedPosition = pageIsOpenedFromHistory ? readSavedPosition() : undefined;
    pageScrollArea.scrollTop = savedPosition ?? 0;
    if (!pageIsOpenedFromHistory) savePosition(0);
  });
}
