import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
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
