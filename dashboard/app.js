// Token Launch Radar — the page. Everything it shows comes from data.js, written by the entry's
// program from the same sealed snapshot the board was scored from. No network, no fetch: open the
// file and it renders.
(function () {
  'use strict';
  var D = window.RADAR;
  var main = document.getElementById('board');
  if (!D || !main) return;

  var state = { q: '', cat: 'all', chain: 'all', watchOnly: false, sort: 'value', view: 'board', detail: null };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n == null) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function pct(n) {
    if (n == null) return '<span class="cat">n/a</span>';
    var cls = n > 0 ? 'up' : n < 0 ? 'down' : '';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function mult(x) { return 'x' + Number(x).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); }

  var catNames = {};
  D.rows.forEach(function (r) { if (r.category) catNames[r.category] = 1; });
  var chainNames = {};
  D.rows.forEach(function (r) { r.chains.forEach(function (c) { chainNames[c] = 1; }); });

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = D.rows.filter(function (r) {
      if (state.watchOnly && !r.watchlist) return false;
      if (state.cat !== 'all' && (r.category || 'Uncategorized') !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var by = {
      value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      momentum: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
      age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); }
    };
    return rows.sort(by[state.sort] || by.value);
  }

  function factorRow(label, value, widthPct, display) {
    return '<div class="frow"><span class="fk">' + esc(label) + '</span>' +
      '<span class="bar"><i style="width:' + Math.max(2, Math.min(100, widthPct)) + '%"></i></span>' +
      '<span class="fv">' + esc(display) + '</span></div>';
  }

  function detailHtml(r) {
    var m = r.model;
    var maxMult = 1.5;
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    return '<button class="closebtn" id="dclose">Close</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + (r.watchlist ? '<span class="badge">watchlist</span>' : '') + '</h2>' +
      '<div class="meta">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorized') + ' · ' +
      r.chains.map(esc).join(', ') + ' · tracked since ' + esc(r.listed_at || 'unknown') +
      (r.age_days != null ? ' (' + r.age_days + ' days)' : '') + '</div>' +
      '<div class="cols"><div class="factors">' +
      '<div class="implied">' + money(r.implied_value_usd) + ' <small style="font-size:12px;color:var(--muted)">implied launch value</small></div>' +
      factorRow('TVL base', r.tvl_usd, 100 * Math.log10(Math.max(10, r.tvl_usd)) / 11, money(r.tvl_usd)) +
      factorRow('Peer multiple', m.peer_multiple, 100 * m.peer_multiple / maxMult, mult(m.peer_multiple) + ' (' + m.peers + (m.peers === 1 ? ' peer' : ' peers') + ')') +
      factorRow('Launch prior', m.launch_prior, 100 * (m.launch_prior - 0.5) / 1.0, mult(m.launch_prior)) +
      factorRow('Momentum 7d', m.momentum, 100 * (m.momentum - 0.7) / 0.9, mult(m.momentum) + ' (' + (r.change_7d == null ? 'n/a' : r.change_7d.toFixed(1) + '%') + ')') +
      factorRow('Maturity', m.maturity, 100 * (m.maturity - 0.7) / 0.6, mult(m.maturity)) +
      factorRow('Chain breadth', m.breadth, 100 * (m.breadth - 1) / 0.16, mult(m.breadth) + ' (' + r.chains.length + ' chains)') +
      (r.derivative ? factorRow('Derivative factor', m.derivative, 5, mult(m.derivative) + ' (wraps a trading token)') : '') +
      '<p style="color:var(--muted);font-size:12.5px">Implied value = TVL x the category\'s peer multiple, adjusted by the model\'s factors. It is this model\'s claim about a launch priced like its category\'s trading peers — not a promise that a token launches.</p>' +
      '</div><div class="plan"><h3 style="margin:2px 0 4px;font-size:14.5px">How to farm it</h3><ol>' + steps + '</ol></div></div>';
  }

  function boardTable(rows) {
    var head = '<div class="boardwrap"><table><thead><tr>' +
      '<th class="num">#</th><th>Protocol</th><th>Category</th><th>Chains</th>' +
      '<th class="num">TVL</th><th class="num">7d</th><th class="num">Implied value</th><th class="num">Implied / TVL</th></tr></thead><tbody>';
    var body = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num rank">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="badge">watchlist</span>' : '') + (r.derivative ? '<span class="badge deriv">derivative</span>' : '') +
        '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + r.chains.slice(0, 3).map(esc).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + (r.implied_value_usd / r.tvl_usd).toFixed(2) + 'x</td></tr>';
    }).join('');
    return head + body + '</tbody></table></div>';
  }

  function liveTable() {
    var head = '<div class="boardwrap"><table><thead><tr><th>Protocol</th><th>Category</th><th>Chains</th>' +
      '<th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th><th class="num">7d</th></tr></thead><tbody>';
    var body = D.live.map(function (r) {
      return '<tr><td><span class="pname">' + esc(r.name) + '</span><span class="badge live">trading</span>' +
        '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + r.chains.slice(0, 3).map(esc).join(', ') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td><td class="num"><b>' + money(r.mcap_usd) + '</b></td>' +
        '<td class="num">' + (r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + 'x' : '—') + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td></tr>';
    }).join('');
    return head + body + '</tbody></table></div>' +
      '<p class="showing">These protocols already trade: the market cap shown is the market\'s own answer, and it is the evidence the radar\'s peer multiples are read from. They are never ranked on the board.</p>';
  }

  function catsTable() {
    var rows = D.categories.slice(0, 14).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + (c.peer_multiple == null ? 'global' : c.peer_multiple.toFixed(3) + 'x') +
        '</td><td class="num">' + c.peers + '</td><td class="num">' + c.launch_prior.toFixed(2) + 'x</td>' +
        '<td class="num">' + c.token_bearing + '</td><td class="num">' + c.pre_token + '</td></tr>';
    }).join('');
    return '<table class="cats"><thead><tr><th>Category</th><th class="num">Peer multiple</th><th class="num">Peers</th>' +
      '<th class="num">Launch prior</th><th class="num">Has token</th><th class="num">Pre-token</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function render() {
    var rows = state.view === 'board' ? filtered() : [];
    var detail = '';
    if (state.detail) {
      var found = null;
      D.rows.forEach(function (r) { if (r.slug === state.detail) found = r; });
      if (found) detail = '<div class="detail" id="detail">' + detailHtml(found) + '</div>';
    }
    var methodology =
      '<section class="panel"><h2>How the radar ranks</h2>' +
      '<div class="formula">implied value = TVL x peer multiple (median mcap/TVL of the category\'s trading protocols) x launch prior x momentum x maturity x chain breadth x derivative factor</div>' +
      '<p>The peer multiple is read off this snapshot, not assumed: for each category, the protocols that already trade state what a token on their TVL is worth, and the median of that ratio prices the ones that have not launched. The launch prior discounts categories whose protocols rarely issue a token of their own. Momentum, maturity and breadth adjust for the protocol in front of the model. Wrapped, staked and bridged products of a token that already trades (badged "derivative") stay on the board but carry a 0.01 factor: their TVL is already priced inside another token\'s market cap. Click any row to see its full working and its farm plan.</p>' +
      catsTable() + '</section>';
    main.innerHTML =
      '<header class="top"><div><h1>Token Launch <span class="radar">Radar</span></h1>' +
      '<div class="sub">Every protocol that records <b>no token yet</b>, ranked by what its launch would be worth if it priced like its category\'s trading peers — and what to do about each one before it launches.</div></div>' +
      '<div class="sub" style="margin-left:auto;text-align:right">Snapshot: <b>' + esc(D.as_of) + '</b><br>' + esc(D.source) + '</div></header>' +
      '<div class="stats">' +
      '<div class="stat"><div class="k">Protocols scanned</div><div class="v">' + D.protocols_size + '</div></div>' +
      '<div class="stat"><div class="k">Pre-token ranked</div><div class="v">' + D.board_size + '</div></div>' +
      '<div class="stat"><div class="k">Watchlist covered</div><div class="v">' + D.watchlist_size + ' <small>/ ' + D.watchlist_size + '</small></div></div>' +
      '<div class="stat"><div class="k">Total implied value</div><div class="v">' + money(D.total_implied_usd) + '</div></div>' +
      '<div class="stat"><div class="k">Model</div><div class="v" style="font-size:15px;padding-top:4px">' + esc(D.model_version) + '</div></div>' +
      '</div>' +
      '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name or slug" value="' + esc(state.q) + '">' +
      '<select id="cat"><option value="all">All categories</option>' +
      Object.keys(catNames).sort().map(function (c) { return '<option' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="chain"><option value="all">All chains</option>' +
      Object.keys(chainNames).sort().map(function (c) { return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<label class="check"><input type="checkbox" id="watch"' + (state.watchOnly ? ' checked' : '') + '> Watchlist only</label>' +
      '<select id="sort">' +
      [['value', 'Sort: implied value'], ['tvl', 'Sort: TVL'], ['momentum', 'Sort: 7d momentum'], ['age', 'Sort: age']].map(function (o) {
        return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>' +
      '<span class="tabs"><button id="tab-board" class="' + (state.view === 'board' ? 'on' : '') + '">Radar board</button>' +
      '<button id="tab-live" class="' + (state.view === 'live' ? 'on' : '') + '">Already trading</button></span></div>' +
      detail +
      (state.view === 'board'
        ? (rows.length ? boardTable(rows) + '<p class="showing">Showing ' + rows.length + ' of ' + D.board_size + ' ranked protocols. Ranks are the model\'s claim, re-sortable by the controls above.</p>' : '<div class="boardwrap"><div class="empty">No protocol matches this filter.</div></div>')
        : liveTable()) +
      methodology +
      '<footer>A protocol is ranked when its record in this snapshot shows no token: no market cap, no CoinGecko id, no symbol. A record can lag reality, so read it as "records no token", never as proof none exists. Implied values are this model\'s stated claim, not a prediction that any token will launch, and farm plans are checklists, not financial advice. Data: DefiLlama snapshot of ' + esc(D.as_of) + '.</footer>';
    main.setAttribute('aria-busy', 'false');
    wire();
  }

  function wire() {
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); });
    document.getElementById('cat').addEventListener('change', function (e) { state.cat = e.target.value; render(); });
    document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; render(); });
    document.getElementById('watch').addEventListener('change', function (e) { state.watchOnly = e.target.checked; render(); });
    document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; render(); });
    document.getElementById('tab-board').addEventListener('click', function () { state.view = 'board'; render(); });
    document.getElementById('tab-live').addEventListener('click', function () { state.view = 'live'; render(); });
    var close = document.getElementById('dclose');
    if (close) close.addEventListener('click', function () { state.detail = null; render(); });
    var trs = main.querySelectorAll('.boardwrap tbody tr[data-slug]');
    for (var i = 0; i < trs.length; i++) {
      trs[i].addEventListener('click', function () {
        state.detail = this.getAttribute('data-slug');
        render();
        var d = document.getElementById('detail');
        if (d) d.scrollIntoView({ block: 'start' });
      });
    }
  }

  // Deterministic hooks the screenshot step drives: open one protocol's detail, or set a filter.
  window.RADAR_UI = {
    openDetail: function (rank) {
      var found = null;
      D.rows.forEach(function (r) { if (r.rank === rank) found = r; });
      if (found) { state.detail = found.slug; state.view = 'board'; render(); }
    },
    applyFilter: function (f) {
      if (f.cat) state.cat = f.cat;
      if (f.chain) state.chain = f.chain;
      if (typeof f.watchOnly === 'boolean') state.watchOnly = f.watchOnly;
      if (f.q) state.q = f.q;
      state.view = 'board';
      render();
    }
  };

  render();
})();
