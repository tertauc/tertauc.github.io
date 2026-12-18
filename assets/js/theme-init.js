/* 首帧绘制前确定主题，避免深浅色切换时闪烁（FOUC） */
(function () {
  var KEY = "theme-preference";
  var mode = "auto";
  try {
    var saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark" || saved === "auto") mode = saved;
  } catch (e) {}
  var prefersDark =
    window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  var dark = mode === "dark" || (mode === "auto" && prefersDark);
  var root = document.documentElement;
  root.setAttribute("data-theme", dark ? "dark" : "light");
  root.setAttribute("data-theme-mode", mode);
  root.classList.add("js");
})();

/* 彩蛋：12 月自动把网站图标换成戴圣诞帽的版本 */
(function () {
  if (new Date().getMonth() !== 11) return;

  function toSanta(src) {
    return src ? src.replace("tertauc.png", "tertauc-with-santa-hat.png") : src;
  }

  var icon = document.querySelector('link[rel~="icon"]');
  if (icon) icon.setAttribute("href", toSanta(icon.getAttribute("href")));

  function swapImages() {
    Array.prototype.forEach.call(
      document.querySelectorAll('img[src*="tertauc.png"]'),
      function (img) {
        img.setAttribute("src", toSanta(img.getAttribute("src")));
      }
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", swapImages);
  } else {
    swapImages();
  }
})();
