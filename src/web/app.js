(function () {
  'use strict';
  var token = new URLSearchParams(window.location.search).get('t') || '';
  var cardsEl = document.getElementById('cards');
  var emptyEl = document.getElementById('empty-state');

  var state = { cards: [], events: [], resolveNames: false };

  function esc(text) {
    var div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  function timeOf(ms) {
    var d = new Date(ms);
    function pad(n) { return String(n).padStart(2, '0'); }
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function shortenHome(path) {
    return path;
  }

  function plural(n, word) {
    return n === 1 ? n + ' ' + word : n + ' ' + word + 's';
  }

  function cardHeadline(card) {
    if (card.exited) {
      return 'finished';
    }
    var paths = {};
    (card.openFiles || []).forEach(function (f) { paths[f.path] = true; });
    var fileCount = Object.keys(paths).length;
    var hostCount = (card.connections || []).filter(function (c) { return c.open; }).length;
    var parts = [];
    if (fileCount > 0) {
      parts.push('reading ' + plural(fileCount, 'file'));
    }
    if (hostCount > 0) {
      parts.push('talking to ' + plural(hostCount, 'host'));
    }
    return parts.length === 0 ? 'idle, nothing sensitive open' : parts.join(' and ');
  }

  function canAlsoLine(hostName, services) {
    var phrases = [];
    function has(needle) {
      return (services || []).some(function (s) { return s.toLowerCase().indexOf(needle) >= 0; });
    }
    if (has('screen')) { phrases.push('see your screen'); }
    if (has('listen') || has('microphone')) { phrases.push('hear your microphone'); }
    if (has('camera')) { phrases.push('use your camera'); }
    if (has('accessibility') || has('input') || has('postevent')) { phrases.push('control your keyboard and mouse'); }
    if (has('full disk') || has('systempolicyallfiles') || has('allfiles')) { phrases.push('read every file you own'); }
    if (phrases.length === 0) { return null; }
    var joined = phrases.length === 1 ? phrases[0] : phrases.slice(0, -1).join(', ') + ' and ' + phrases[phrases.length - 1];
    return 'Can also ' + joined + ', through ' + hostName + "'s permissions.";
  }

  function render() {
    var cards = state.cards || [];
    if (cards.length === 0) {
      emptyEl.style.display = '';
      cardsEl.innerHTML = '';
      return;
    }
    emptyEl.style.display = 'none';
    var html = cards.map(function (card) {
      var out = [];
      out.push('<div class="card' + (card.exited ? ' finished' : '') + '">');
      out.push('<h2>' + esc(card.name) + ' - ' + esc(cardHeadline(card)) + '</h2>');
      var project = card.projectRoot || 'unknown folder';
      out.push('<p class="where">' + esc(project) + ', running in ' + esc(card.host.name) + '</p>');
      var canAlso = canAlsoLine(card.host.name, card.host.services);
      if (canAlso) {
        out.push('<p class="can-also">' + esc(canAlso) + '</p>');
      }
      if (!card.verified) {
        out.push('<p class="unverified">detection rule for ' + esc(card.name) + ' is unverified</p>');
      }
      var events = (state.events || []).filter(function (e) {
        return e.agentKey === card.key && e.kind !== 'lifecycle';
      }).slice(-8);
      if (events.length > 0) {
        out.push('<ul class="events">');
        events.forEach(function (e) {
          out.push('<li class="ev-' + esc(e.severity) + '"><span class="ev-time">' +
            esc(timeOf(e.time)) + '</span> ' + esc(e.text) + '</li>');
        });
        out.push('</ul>');
      }
      if (card.exited && card.receipt) {
        out.push('<p class="receipt">' + esc(card.receipt) + '</p>');
      }
      out.push('</div>');
      return out.join('');
    }).join('');
    cardsEl.innerHTML = html;
  }

  function connect() {
    var source = new EventSource('/events?t=' + encodeURIComponent(token));
    source.onmessage = function (msg) {
      try {
        var data = JSON.parse(msg.data);
        if (data.type === 'snapshot') {
          state.cards = data.cards;
          state.events = data.events;
          if (data.resolveNames === false) {
            document.getElementById('no-resolve-note').hidden = false;
          }
          render();
        } else if (data.type === 'event') {
          state.events.push(data.event);
          if (state.events.length > 2000) {
            state.events = state.events.slice(-2000);
          }
        }
      } catch (err) {
        // a malformed message must never break the stream
      }
    };
    source.onerror = function () {
      // EventSource retries automatically
    };
  }

  connect();
})();
