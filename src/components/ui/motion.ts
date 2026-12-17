// Keep the native modal and its focus trap until the exit finishes.
export async function leave(element: HTMLElement, finish: () => void) {
  if (element.hasAttribute("data-leaving")) return;
  element.dataset.leaving = "";
  element.inert = true;
  const transitions = document.body.hasAttribute("data-pointer") ? element.getAnimations() : [];
  if (transitions.length) {
    await Promise.allSettled(transitions.map((transition) => transition.finished));
  }
  if (element instanceof HTMLDialogElement) element.close();
  delete element.dataset.leaving;
  element.inert = false;
  finish();
}
