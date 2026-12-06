const STEP_PICTURE_THAT_OPENS_PREVIEW = "[data-steps-that-follow-video] .tree-picture img";

function openStepPicturePreview(picture: HTMLImageElement) {
  const preview = document.querySelector<HTMLDialogElement>("[data-step-picture-preview]");
  const previewPicture = preview?.querySelector("img");
  const previewStepNumber = preview?.querySelector("[data-preview-step-number]");
  const previewStepText = preview?.querySelector("[data-preview-step-text]");
  if (!preview || !previewPicture || !previewStepNumber || !previewStepText) return;
  previewPicture.src = picture.dataset.largePicturePath ?? (picture.currentSrc || picture.src);
  previewPicture.width = picture.naturalWidth;
  previewPicture.height = picture.naturalHeight;
  previewPicture.alt = picture.alt;
  const stepText = picture.closest(".tree-card")?.querySelector(".step-text");
  const stepNumber = stepText?.querySelector(".step-number")?.textContent?.trim() ?? "";
  previewStepNumber.textContent = stepNumber === "" ? "" : `Step ${stepNumber}`;
  previewStepText.textContent = (stepText?.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(stepNumber.length)
    .trim();
  preview.showModal();
}

export function openStepPicturePreviewOnClick() {
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const openPreview = event.target.closest<HTMLDialogElement>(
      "dialog[data-step-picture-preview]",
    );
    if (openPreview) {
      openPreview.close();
      return;
    }
    const picture = event.target.closest<HTMLImageElement>(STEP_PICTURE_THAT_OPENS_PREVIEW);
    if (picture) openStepPicturePreview(picture);
  });
  document.addEventListener(
    "keydown",
    (event) => {
      const previewIsOpen =
        document.querySelector("dialog[data-step-picture-preview][open]") !== null;
      if (previewIsOpen && (event.key === "ArrowLeft" || event.key === "ArrowRight"))
        event.stopPropagation();
    },
    true,
  );
}
