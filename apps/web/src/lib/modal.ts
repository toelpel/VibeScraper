/**
 * "Is a modal overlay in front of the game?" — shared by every global
 * keydown handler (GameScreen, BuildMenu, the Pixi scene). GameScreen owns
 * the truth and mirrors it onto `<body class="modal-open">`, so the Pixi
 * scene — which has no access to the Pinia stores — can ask too.
 *
 * While a modal is open the game keys (Space, 1/2/3, B, M, WASD, 0 …) are
 * inert: typing behind the tech tree used to pause the sim, toggle the
 * heatmap and pan the camera underneath it.
 */
const CLASS = "modal-open";

export function setModalOpen(open: boolean): void {
  document.body.classList.toggle(CLASS, open);
}

export function isModalOpen(): boolean {
  return document.body.classList.contains(CLASS);
}

/** True when the key event should not reach game shortcuts at all. */
export function isTypingTarget(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}
