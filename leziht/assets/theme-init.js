/* 首帧绘制前确定主题，避免闪烁（FOUC） */
(function () {
  var KEY = "huatuo-theme-mode";
  var mode = "system";
  try {
    var saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark" || saved === "system") mode = saved;
  } catch (e) {}
  var dark = mode === "dark";
  if (mode === "system") {
    dark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  }
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
})();
