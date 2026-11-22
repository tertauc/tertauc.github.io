/* =========================================================
   入场警示弹窗
   ========================================================= */
(function () {
  "use strict";

  var overlay = document.getElementById("gateOverlay");
  var card = document.getElementById("gateCard");
  var agreeBtn = document.getElementById("gateAgree");
  var denyBtn = document.getElementById("gateDeny");
  if (!overlay || !card || !agreeBtn || !denyBtn) return;

  function unlockPage() {
    document.body.classList.remove("gate-open");
  }

  agreeBtn.addEventListener("click", function () {
    overlay.classList.add("is-closed");
    unlockPage();
    window.setTimeout(function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 320);
  });

  denyBtn.addEventListener("click", function () {
    card.innerHTML =
      '<p class="gate-denied">你选择了「华佗无疑是一个老好人」，' +
      "因此无法查看这个页面。</p>";
  });

  window.setTimeout(function () {
    denyBtn.focus();
  }, 60);
})();
