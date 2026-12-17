// Hide the console window that Windows would otherwise open next to the game.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// The whole game is the static web build in apps/web/dist; this shell only
// hosts it in a WebView2 window. Saves live in the WebView's IndexedDB under
// %LOCALAPPDATA%\io.github.toelpel.vibescraper.
fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running VibeScraper");
}
