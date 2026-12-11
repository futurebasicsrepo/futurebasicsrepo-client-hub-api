/* ==========================================================================
   search-suggest.js — type-ahead for every form[data-search].
   Uses Shopify's predictive search (/search/suggest.json): products matched on
   title, type, vendor, tags, variant titles and description, sold-out items last.
   ========================================================================== */
(function () {
  'use strict';
  var theme = window.theme || {};
  var strings = theme.strings || {};
  var endpoint = ((theme.routes && theme.routes.predictiveSearch) || '/search/suggest') + '.json';
  var searchUrl = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root || '/') + 'search';
  var cache = {};

  function money(amount) {
    var fmt = theme.moneyFormat || '${{amount}}';
    var cents = Math.round(parseFloat(amount) * 100);
    if (!isFinite(cents)) return '';
    var fixed = (cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return fmt.replace(/\{\{\s*amount\s*\}\}/, fixed).replace(/\{\{\s*amount_no_decimals\s*\}\}/, Math.round(cents / 100)).replace(/<[^>]+>/g, '');
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function resultsUrl(q) {
    return searchUrl + '?q=' + encodeURIComponent(q) + '&options%5Bprefix%5D=last&options%5Bunavailable_products%5D=last';
  }

  function setup(form, n) {
    var input = form.querySelector('input[name="q"]');
    if (!input || form.hasAttribute('data-suggest-ready')) return;
    form.setAttribute('data-suggest-ready', '');
    var id = (input.id || 'Search') + '-suggest';
    var panel = el('div', 'suggest');
    panel.id = id;
    panel.hidden = true;
    var list = el('ul', 'suggest__list');
    list.id = id + '-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', strings.suggestLabel || 'Search suggestions');
    var status = el('p', 'visually-hidden');
    status.setAttribute('role', 'status');
    panel.appendChild(list);
    form.appendChild(panel);
    form.appendChild(status);
    form.classList.add('has-suggest');

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-expanded', 'false');

    var active = -1, timer = null, controller = null, lastQuery = '';

    function options() { return Array.prototype.slice.call(list.querySelectorAll('[role="option"]')); }
    function setActive(i) {
      var opts = options();
      opts.forEach(function (o, k) { o.classList.toggle('is-active', k === i); o.setAttribute('aria-selected', k === i ? 'true' : 'false'); });
      active = i;
      if (i >= 0 && opts[i]) { input.setAttribute('aria-activedescendant', opts[i].id); opts[i].scrollIntoView({ block: 'nearest' }); }
      else input.removeAttribute('aria-activedescendant');
    }
    function open() { panel.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function close() { panel.hidden = true; input.setAttribute('aria-expanded', 'false'); setActive(-1); }

    function option(href, cls, k) {
      var li = el('li', 'suggest__opt ' + (cls || ''));
      li.id = id + '-opt-' + k;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      var a = el('a', 'suggest__link');
      a.href = href;
      a.tabIndex = -1;
      li.appendChild(a);
      return { li: li, a: a };
    }

    function render(q, data) {
      list.textContent = '';
      var products = (data && data.resources && data.resources.results && data.resources.results.products) || [];
      var queries = (data && data.resources && data.resources.results && data.resources.results.queries) || [];
      var k = 0;
      if (products.length) {
        var head = el('li', 'suggest__head', strings.suggestProducts || 'Products');
        head.setAttribute('role', 'presentation');
        list.appendChild(head);
        products.forEach(function (p) {
          var o = option(p.url, p.available ? '' : 'is-soldout', k++);
          var media = el('span', 'suggest__media');
          if (p.image) {
            var img = el('img');
            img.src = p.image + (p.image.indexOf('?') > -1 ? '&' : '?') + 'width=120';
            img.alt = '';
            img.width = 48; img.height = 48;
            img.loading = 'lazy';
            media.appendChild(img);
          }
          var text = el('span', 'suggest__text');
          text.appendChild(el('span', 'suggest__title', p.title));
          var meta = el('span', 'suggest__meta');
          var price = money(p.price);
          if (price) meta.appendChild(el('span', 'suggest__price', price));
          if (!p.available) meta.appendChild(el('span', 'suggest__sold', strings.soldOut || 'Sold out'));
          text.appendChild(meta);
          o.a.appendChild(media);
          o.a.appendChild(text);
          list.appendChild(o.li);
        });
      }
      var extra = queries.filter(function (s) { return s.text && s.text.toLowerCase() !== q.toLowerCase(); }).slice(0, 4);
      if (extra.length) {
        var qh = el('li', 'suggest__head', strings.suggestTry || 'Try');
        qh.setAttribute('role', 'presentation');
        list.appendChild(qh);
        extra.forEach(function (s) {
          var o = option(resultsUrl(s.text), 'suggest__opt--query', k++);
          o.a.textContent = s.text;
          list.appendChild(o.li);
        });
      }
      if (!products.length && !extra.length) {
        var none = el('li', 'suggest__empty', strings.suggestEmpty || 'No matches yet. Try a brand, a size or a colorway.');
        none.setAttribute('role', 'presentation');
        list.appendChild(none);
      }
      var all = option(resultsUrl(q), 'suggest__opt--all', k++);
      all.a.textContent = (strings.suggestAll || 'See all results for “{q}”').replace('{q}', q);
      list.appendChild(all.li);
      status.textContent = products.length
        ? (strings.suggestCount || '{n} products found').replace('{n}', products.length)
        : (strings.suggestEmpty || 'No matches yet.');
      setActive(-1);
      open();
    }

    function fetchSuggestions(q) {
      if (cache[q]) { render(q, cache[q]); return; }
      if (controller) controller.abort();
      controller = window.AbortController ? new AbortController() : null;
      form.classList.add('is-searching');
      var url = endpoint + '?q=' + encodeURIComponent(q) +
        '&resources%5Btype%5D=product,query&resources%5Blimit%5D=6&resources%5Blimit_scope%5D=each' +
        '&resources%5Boptions%5D%5Bunavailable_products%5D=last' +
        '&resources%5Boptions%5D%5Bfields%5D=title,product_type,variants.title,vendor,tag,body';
      fetch(url, controller ? { signal: controller.signal } : {})
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          form.classList.remove('is-searching');
          if (!data || input.value.trim() !== q) return;
          cache[q] = data;
          render(q, data);
        })
        .catch(function () { form.classList.remove('is-searching'); });
    }

    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(timer);
      if (q.length < 2) { lastQuery = ''; close(); return; }
      if (q === lastQuery) return;
      lastQuery = q;
      timer = setTimeout(function () { fetchSuggestions(q); }, 180);
    });
    input.addEventListener('focus', function () { if (input.value.trim().length >= 2 && list.children.length) open(); });
    input.addEventListener('keydown', function (e) {
      var opts = options();
      if (e.key === 'ArrowDown' && opts.length) { e.preventDefault(); if (panel.hidden) open(); setActive(active + 1 >= opts.length ? 0 : active + 1); }
      else if (e.key === 'ArrowUp' && opts.length) { e.preventDefault(); setActive(active - 1 < 0 ? opts.length - 1 : active - 1); }
      else if (e.key === 'Enter' && active >= 0 && !panel.hidden) { e.preventDefault(); var a = opts[active].querySelector('a'); if (a) window.location.href = a.href; }
      else if (e.key === 'Escape') { if (!panel.hidden) { e.preventDefault(); close(); } }
    });
    list.addEventListener('mousemove', function (e) {
      var o = e.target.closest('[role="option"]');
      if (o) { var i = options().indexOf(o); if (i !== active) setActive(i); }
    });
    document.addEventListener('click', function (e) { if (!form.contains(e.target)) close(); });
    form.addEventListener('focusout', function (e) { if (!form.contains(e.relatedTarget)) setTimeout(close, 120); });
  }

  Array.prototype.forEach.call(document.querySelectorAll('form[data-search]'), setup);
})();
