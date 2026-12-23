/* Runs before first paint so the theme never flashes. Kept external so the CSP can forbid inline scripts.
   The keys and the resolution rules mirror src/lib/preferences.ts. */
(function () {
  var root = document.documentElement;
  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  var theme = read("blogforge.theme");
  var dark = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  var motion = read("blogforge.motion");
  var reduced = motion === "reduced" || (motion !== "full" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  root.dataset.motion = reduced ? "reduced" : "full";
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? "#101417" : "#E8EBED";
})();
