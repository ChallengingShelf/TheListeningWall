/* =====================================================================
   THE LISTENING WALL — theme.js
   Runs first, in <head>, so a visitor who picked daylight never sees a
   flash of the night room. The day / night button (app.js) saves the
   choice; nothing else is stored.
   ===================================================================== */

(function ApplySavedTheme() {
    "use strict";

    const THEME_STORAGE_KEY = "ListeningWallTheme";
    const ALLOWED_THEMES = ["Night", "Day"];

    let SavedTheme = "";
    try {
        SavedTheme = window.localStorage.getItem(THEME_STORAGE_KEY) || "";
    } catch (StorageError) {
        SavedTheme = ""; // storage blocked (private mode, strict settings): use the site default
    }
    if (ALLOWED_THEMES.includes(SavedTheme)) document.documentElement.dataset.theme = SavedTheme;
})();
