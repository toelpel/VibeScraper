import { onMounted, onUnmounted, ref } from "vue";

/**
 * Reactive viewport detection. Mobile mode kicks in when the viewport is
 * narrower than `MOBILE_BREAKPOINT` *and* the device has a coarse pointer
 * (touch screen). The pointer test prevents narrow desktop windows from
 * accidentally switching to the touch-first chrome.
 *
 * Returns a single shared store so every consumer sees the same value
 * without each component setting up its own MediaQueryList.
 */
const MOBILE_BREAKPOINT = 900; // px — phones in landscape and tighter tablets

const isMobile = ref(false);
let listeners = 0;
let mqlWidth: MediaQueryList | null = null;
let mqlPointer: MediaQueryList | null = null;

function recompute() {
  if (typeof window === "undefined") return;
  const narrow = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`).matches;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  isMobile.value = narrow && coarse;
}

export function useViewport() {
  onMounted(() => {
    if (listeners === 0) {
      mqlWidth = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
      mqlPointer = window.matchMedia("(pointer: coarse)");
      mqlWidth.addEventListener("change", recompute);
      mqlPointer.addEventListener("change", recompute);
      recompute();
    }
    listeners++;
  });
  onUnmounted(() => {
    listeners = Math.max(0, listeners - 1);
    if (listeners === 0 && mqlWidth && mqlPointer) {
      mqlWidth.removeEventListener("change", recompute);
      mqlPointer.removeEventListener("change", recompute);
      mqlWidth = null;
      mqlPointer = null;
    }
  });
  return { isMobile };
}
