/**
 * namePicker.js — the "Who is this?" name dropdown used on the Consume page
 * and the order submit screens. Names come from Settings → User Management.
 *
 * Markup: <select data-name-picker> … </select>
 * The last name picked on this device is remembered and pre-selected.
 *
 * NamePicker.value(select) returns the chosen name; when names exist but none
 * is picked it flags the dropdown, alerts, and returns null so the caller can
 * stop. When no names are set up it returns '' (the server then records the
 * signed-in account).
 */
(function () {
  'use strict';
  const KEY = 'vfp_personName';

  function remembered() {
    try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; }
  }
  function remember(name) {
    try { if (name) localStorage.setItem(KEY, name); } catch (e) { /* storage off */ }
  }

  function init(select) {
    const last = remembered();
    if (last && Array.from(select.options).some(o => o.value === last)) select.value = last;
    select.addEventListener('change', function () {
      select.classList.remove('name-picker-missing');
      remember(select.value);
    });
  }

  function value(select) {
    if (!select) return '';
    const hasNames = Array.from(select.options).some(o => o.value);
    if (!hasNames) return '';
    if (!select.value) {
      select.classList.add('name-picker-missing');
      select.focus();
      alert('Please choose your name first.');
      return null;
    }
    remember(select.value);
    return select.value;
  }

  document.querySelectorAll('select[data-name-picker]').forEach(init);
  window.NamePicker = { value: value };
})();
