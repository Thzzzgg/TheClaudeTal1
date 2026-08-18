/**
 * Two-skin switcher: the Daylight-inspired redesign (default) and the original
 * dark operations console, kept side by side so the two can be compared.
 *
 * Each skin is a complete, standalone stylesheet -- swapping the <link> is the
 * whole mechanism. This file runs synchronously in <head>, before the body is
 * parsed, so the correct sheet is in place for the first paint.
 */
(function () {
  var STORAGE_KEY = 'jp-power-ui';
  var SHEETS = { daylight: 'styles-daylight.css', classic: 'styles.css' };
  var DEFAULT = 'daylight';

  function stored() {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      return null; // private mode / disabled storage: fall back to the default
    }
  }

  var theme = SHEETS[stored()] ? stored() : DEFAULT;

  document.documentElement.dataset.theme = theme;
  var link = document.getElementById('theme-css');
  if (link && link.getAttribute('href') !== SHEETS[theme]) link.setAttribute('href', SHEETS[theme]);

  // The band colours the map, chart and cards paint with are read from CSS
  // custom properties, so a live swap would leave stale inline colours behind.
  // Reloading is both simpler and honest about what changed.
  function choose(next) {
    if (next === theme) return;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch (err) {
      /* nothing we can do; the reload below just returns the default */
    }
    location.reload();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var buttons = document.querySelectorAll('[data-theme-choice]');
    for (var i = 0; i < buttons.length; i++) {
      (function (button) {
        var value = button.getAttribute('data-theme-choice');
        button.setAttribute('aria-pressed', String(value === theme));
        button.addEventListener('click', function () {
          choose(value);
        });
      })(buttons[i]);
    }
  });
})();
