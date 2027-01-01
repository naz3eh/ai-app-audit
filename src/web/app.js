(function () {
  'use strict';
  var token = new URLSearchParams(window.location.search).get('t') || '';
  var cardsEl = document.getElementById('cards');
  var emptyEl = document.getElementById('empty-state');
  var statusEl = document.getElementById('status-bar');
  var panelEl = document.getElementById('side-panel');

  var state = { cards: [], events: [], resolveNames: true };
  var openPanelKey = null;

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

  function plural(n, word) {
    return n === 1 ? n + ' ' + word : n + ' ' + word + 's';
  }

  function shortenHome(path) {
    var home = state.home;
    if (!home || !path) {
      return path;
    }
    if (path === home) {
      return '~';
    }
    if (path.indexOf(home + '/') === 0) {
      return '~/' + path.slice(home.length + 1);
    }
    return path;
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

  function eventsFor(card) {
    return (state.events || []).filter(function (e) {
      return e.agentKey === card.key && e.kind !== 'lifecycle';
    });
  }

  function isRedFlashing(card) {
    if (!card.lastRedAt) {
      return false;
    }
    return Date.now() - card.lastRedAt < 5000;
  }

  function copyReceipt(card, button) {
    var text = card.name + ' - ' + cardHeadline(card) + '\n' + (card.receipt || 'still running, no receipt yet');
    function done() {
      button.textContent = 'copied';
      setTimeout(function () { button.textContent = 'copy receipt'; }, 1500);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        fallbackCopy(text, done);
      });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
    } catch (err) {
      // clipboard access is best effort
    }
    area.remove();
    done();
  }

  function renderPanel(card) {
    if (!card) {
      panelEl.innerHTML = '';
      panelEl.hidden = true;
      return;
    }
    panelEl.hidden = false;
    var out = [];
    out.push('<div class="panel-head"><h3>' + esc(card.name) + '</h3>' +
      '<button class="close" id="panel-close">close</button></div>');
    out.push('<p class="dim">' + esc(shortenHome(card.projectRoot || 'unknown folder')) + ', pid ' + esc(card.rootPid) + '</p>');

    out.push('<h4>processes</h4><ul class="plain">');
    var byPid = {};
    (card.processes || []).forEach(function (p) { byPid[p.pid] = p; });
    function renderProc(pid, depth) {
      var proc = byPid[pid];
      if (!proc) {
        return;
      }
      var fileCount = (card.openFiles || []).filter(function (f) { return f.pid === pid; }).length;
      var connCount = (card.connections || []).filter(function (c) { return c.open && (c.pids || []).indexOf(pid) >= 0; }).length;
      var bits = [];
      if (fileCount > 0) {
        bits.push(fileCount + ' file' + (fileCount === 1 ? '' : 's'));
      }
      if (connCount > 0) {
        bits.push(connCount + ' connection' + (connCount === 1 ? '' : 's'));
      }
      var suffix = bits.length > 0 ? ' <span class="dim">- ' + bits.join(', ') + '</span>' : '';
      out.push('<li style="padding-left:' + depth * 14 + 'px">' + esc(proc.basename) +
        ' <span class="dim">(' + proc.pid + ')</span>' + suffix + '</li>');
      (card.processes || []).filter(function (x) { return x.ppid === pid; }).forEach(function (child) {
        renderProc(child.pid, depth + 1);
      });
    }
    renderProc(card.rootPid, 0);
    out.push('</ul>');

    out.push('<h4>open files</h4><ul class="plain">');
    var seenPaths = {};
    (card.openFiles || []).forEach(function (f) {
      if (!seenPaths[f.path]) {
        seenPaths[f.path] = f.pathClass;
      }
    });
    var paths = Object.keys(seenPaths);
    if (paths.length === 0) {
      out.push('<li class="dim">none right now</li>');
    }
    paths.slice(0, 12).forEach(function (path) {
      out.push('<li class="ev-' + esc(seenPaths[path] === 'secret' ? 'red' : seenPaths[path] === 'personal' ? 'yellow' : 'green') + '">' + esc(shortenHome(path)) + '</li>');
    });
    out.push('</ul>');

    out.push('<h4>connections</h4><ul class="plain">');
    var conns = card.connections || [];
    if (conns.length === 0) {
      out.push('<li class="dim">none yet</li>');
    }
    conns.slice(0, 12).forEach(function (conn) {
      var name = conn.resolved ? conn.resolved + ' (' + conn.host + ')' : conn.host;
      out.push('<li>' + esc(name + ':' + conn.port) +
        ' <span class="dim">' + (conn.open ? 'open' : 'closed') + ', first seen ' + esc(timeOf(conn.firstSeen)) + '</span></li>');
    });
    out.push('</ul>');

    out.push('<h4>activity</h4><ul class="plain">');
    eventsFor(card).slice(-10).forEach(function (e) {
      out.push('<li class="ev-' + esc(e.severity) + '"><span class="ev-time">' +
        esc(timeOf(e.time)) + '</span> ' + esc(e.text) + '</li>');
    });
    out.push('</ul>');

    if (card.receipt) {
      out.push('<h4>receipt</h4><p class="receipt">' + esc(card.receipt) + '</p>');
    }
    panelEl.innerHTML = out.join('');
    var closeBtn = document.getElementById('panel-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        openPanelKey = null;
        renderPanel(null);
      });
    }
  }

  function renderStatus() {
    var cards = state.cards || [];
    var active = cards.filter(function (c) { return !c.exited; });
    var outside = active.filter(function (c) {
      return (c.openFiles || []).some(function (f) { return f.pathClass === 'personal' || f.pathClass === 'secret'; });
    });
    var parts = [];
    parts.push(active.length === 0 ? 'no agents running' : plural(active.length, 'agent') + ' running');
    if (outside.length > 0) {
      parts.push(outside.length + ' outside its project');
    }
    parts.push(state.resolveNames === false ? 'hostnames: off (offline)' : 'hostnames: on');
    if (state.fdaStatus) {
      parts.push(state.fdaStatus);
    }
    statusEl.textContent = parts.join(' · ');
  }

  var lastRenderKey = '';
  var flashActive = false;

  function renderKey() {
    var redWindow = (state.cards || []).some(function (c) {
      return c.lastRedAt && Date.now() - c.lastRedAt < 5000;
    });
    return JSON.stringify(state.cards) + '|' + (state.events || []).length + '|' + redWindow;
  }

  function render() {
    var key = renderKey();
    if (key === lastRenderKey) {
      return;
    }
    lastRenderKey = key;
    renderStatus();
    var cards = state.cards || [];
    if (cards.length === 0) {
      emptyEl.style.display = '';
      cardsEl.innerHTML = '';
      return;
    }
    emptyEl.style.display = 'none';
    var html = cards.map(function (card) {
      var out = [];
      var cls = 'card' + (card.exited ? ' finished' : '') + (isRedFlashing(card) ? ' red-flash' : '');
      out.push('<div class="' + cls + '" data-key="' + esc(card.key) + '">');
      out.push('<h2>' + esc(card.name) + ' - ' + esc(cardHeadline(card)) + '</h2>');
      var project = shortenHome(card.projectRoot || 'unknown folder');
      out.push('<p class="where">' + esc(project) + ', running in ' + esc(card.host.name) + '</p>');
      var canAlso = canAlsoLine(card.host.name, card.host.services);
      if (canAlso) {
        out.push('<p class="can-also dim">' + esc(canAlso) + '</p>');
      } else if (card.host.permissionsUnknown) {
        out.push('<p class="can-also dim">Permissions unknown (grant Full Disk Access to see them)</p>');
      }
      if (!card.verified) {
        out.push('<p class="unverified">detection rule for ' + esc(card.name) + ' is unverified</p>');
      }
      var events = eventsFor(card).slice(-5);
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
      out.push('<button class="copy-btn" data-key="' + esc(card.key) + '">copy receipt</button>');
      out.push('</div>');
      return out.join('');
    }).join('');
    cardsEl.innerHTML = html;

    Array.prototype.forEach.call(cardsEl.querySelectorAll('.card'), function (el) {
      el.addEventListener('click', function (ev) {
        if (ev.target.classList.contains('copy-btn')) {
          return;
        }
        var key = el.getAttribute('data-key');
        openPanelKey = openPanelKey === key ? null : key;
        var card = (state.cards || []).find(function (c) { return c.key === openPanelKey; });
        renderPanel(card || null);
      });
    });
    Array.prototype.forEach.call(cardsEl.querySelectorAll('.copy-btn'), function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var key = btn.getAttribute('data-key');
        var card = (state.cards || []).find(function (c) { return c.key === key; });
        if (card) {
          copyReceipt(card, btn);
        }
      });
    });
  }

  function connect() {
    var source = new EventSource('/events?t=' + encodeURIComponent(token));
    source.onmessage = function (msg) {
      try {
        var data = JSON.parse(msg.data);
        if (data.type === 'snapshot') {
          state.cards = data.cards;
          state.events = data.events;
          state.home = data.home;
          state.fdaStatus = data.fdaStatus;
          if (data.resolveNames === false) {
            document.getElementById('no-resolve-note').hidden = false;
          }
          render();
          if (openPanelKey) {
            var card = (state.cards || []).find(function (c) { return c.key === openPanelKey; });
            renderPanel(card || null);
          }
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

  setInterval(function () {
    render();
  }, 1000);

  connect();
})();
