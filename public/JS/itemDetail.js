// itemDetail.js — hover / focus tooltips for the monthly bar charts on the
// item Details page.
(function () {
  'use strict';
  const tip = document.getElementById('chartTip');
  if (!tip) return;

  function show(col) {
    tip.textContent = col.getAttribute('data-tip');
    tip.hidden = false;
    const r = col.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8));
    tip.style.left = left + 'px';
    tip.style.top = Math.max(8, r.top - t.height - 8) + 'px';
    col.classList.add('active');
  }
  function hide(col) {
    tip.hidden = true;
    col.classList.remove('active');
  }

  document.querySelectorAll('.bar-col').forEach(function (col) {
    col.addEventListener('mouseenter', function () { show(col); });
    col.addEventListener('mouseleave', function () { hide(col); });
    col.addEventListener('focus', function () { show(col); });
    col.addEventListener('blur', function () { hide(col); });
  });
})();
