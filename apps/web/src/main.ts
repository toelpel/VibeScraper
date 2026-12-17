import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
// Fonts are bundled, not fetched from Google: the game must run offline
// (desktop build) and should not call out to third parties.
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/limelight/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./styles/main.css";

const pinia = createPinia();
createApp(App).use(pinia).mount("#app");

// Dev-only hook so screenshot scripts (and the browser console) can pin the
// game state to a specific shape without clicking through the build menu.
// Stripped from production via Vite's `import.meta.env.DEV` constant.
if (import.meta.env.DEV) {
  void (async () => {
    const [
      { useGameStore },
      { useUiStore },
      { useSessionStore },
      { useToastStore },
      { useEffectsStore },
    ] = await Promise.all([
      import("./stores/game.js"),
      import("./stores/ui.js"),
      import("./stores/session.js"),
      import("./stores/toasts.js"),
      import("./stores/effects.js"),
    ]);
    (window as unknown as { __vs: unknown }).__vs = {
      pinia,
      game: useGameStore(),
      ui: useUiStore(),
      session: useSessionStore(),
      toasts: useToastStore(),
      effects: useEffectsStore(),
    };
  })();
}
