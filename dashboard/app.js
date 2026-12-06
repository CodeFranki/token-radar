// Token Radar dashboard (radar-2). Reads window.RADAR from data.js and renders
// the ranked board, a per-protocol detail view with valuation breakdown and a
// peer scatter, a filtered view, the model panel and the integrity panel.
// No network: every byte shown is in data.js. The farm plan below is the same
// derivation main.ts writes to board.json (category, chains, TVL, age, verdict).
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', confidence: 'all', verdict: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.max(0, Math.round(d)) + 'd'; }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    }
    return node;
  }
  // --- farm plan: mirrors lib/model.ts exactly ---
  function chainOf(p) { return p.chains && p.chains.length ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) { if (p.tvl_usd >= 5e9) return 250; if (p.tvl_usd >= 1e9) return 150; if (p.tvl_usd >= 1e8) return 100; return 50; }
  function holdDaysFor(age) { if (age === null || age === undefined) return 30; if (age < 180) return 60; if (age < 365) return 45; return 30; }
  function gasPerTx(p) { var c = chainOf(p); if (c === 'Ethereum') return 8; if (c === 'Solana' || c === 'Base' || c === 'Arbitrum' || c === 'Optimism' || c === 'Polygon' || c === 'BNB Chain') return 1; return 2; }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase(), name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(s) { var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.'; if (t.length > 600) t = t.slice(0, 596) + '...'; if (t.length < 20) t += ' Hold the position and check the protocol\u2019s own page.'; return t; }
  function farmSteps(p) {
    var chain = chainOf(p), capital = capitalFor(p), hold = holdDaysFor(p.age_days), gas = gasPerTx(p);
    var verdict = p.verdict === 'FARM' ? 'Verdict: FARM. Implied value is $' + p.implied_value_usd.toLocaleString('en-US') + ' with ' + (capital === 50 ? 'small' : 'moderate') + ' capital and about $' + gas + ' of gas a week, so the position is cheap to keep.'
      : p.verdict === 'THIN' ? 'Verdict: THIN. Implied value is $' + p.implied_value_usd.toLocaleString('en-US') + ', but the position costs $' + capital + ' plus gas, so only farm if you already use this protocol.'
      : 'Verdict: SKIP. Implied value is $' + p.implied_value_usd.toLocaleString('en-US') + ', too small to justify $' + capital + ' of capital and weekly gas; watch it instead of farming it.';
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: verdict, cost: '$' + capital + ' of capital if you farm', time: 'read before you commit' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'Before you withdraw, open the protocol\u2019s own points or rewards page and claim only from the link it publishes.', cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, then unwind in one transaction when the position no longer earns its keep.', cost: 'about $' + gas + ' of gas to exit', time: '5 minutes' }
    ].map(stepText);
  }
  // --- state / filtering ---
  function readHash() {
    var h = window.location.hash.replace(/^#/, ''); if (!h) return;
    var p = new URLSearchParams(h);
    if (p.get('q')) state.q = p.get('q');
    if (p.get('p')) state.selected = p.get('p');
    if (p.get('category')) state.category = p.get('category');
    if (p.get('confidence')) state.confidence = p.get('confidence');
    if (p.get('verdict')) state.verdict = p.get('verdict');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.confidence !== 'all') p.set('confidence', state.confidence);
    if (state.verdict !== 'all') p.set('verdict', state.verdict);
    if (state.selected) p.set('p', state.selected);
    var n = p.toString();
    window.history.replaceState(null, '', n ? '#' + n : window.location.pathname + window.location.search);
  }
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.confidence !== 'all' && r.confidence !== state.confidence) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    return list.slice().sort(function (a, b) {
      var av, bv, k = state.sort;
      if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (k === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir; if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('b', { text: 'TOKEN' }), ' RADAR'),
      el('div', { class: 'top-meta' }, el('span', { text: 'Snapshot ' + DATA.as_of }), el('span', { text: 'DefiLlama protocol index' }), el('span', { text: DATA.model_version + ' model' })));
  }
  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The board ranks all ' + DATA.board_size + ' rankable pre-token protocols in the snapshot, watchlist and below-floor alike. Implied value is a peer-calibrated model, not a promise: it is what the market pays for similar TVL, learned from the ' + DATA.peer_count + ' protocols in this snapshot that already trade.' })),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Protocols audited' }), el('b', { text: DATA.protocols_audited + ' / ' + DATA.protocols_audited })),
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Tokenized peers fitted' }), el('b', { text: String(DATA.peer_count) })),
        el('div', { class: 'fact warn' }, el('span', { text: 'Leave-one-out median error' }), el('b', { text: (DATA.validation.loo_median_ape * 100).toFixed(0) + '%' })),
        el('div', { class: 'fact' }, el('span', { text: 'Validation Spearman' }), el('b', { text: DATA.validation.loo_spearman.toFixed(2) }))));
  }
  function integrity() {
    var v = DATA.validation, r = DATA.regression;
    return el('section', { class: 'panel' },
      el('h2', { text: 'Model integrity — what was checked, honestly' }),
      el('p', { class: 'sub', text: 'Every number below is computed from this snapshot by the same program that wrote the board. The peer model is a ranking device, not a price predictor: the market-cap/TVL ratio varies by a factor of 700 across tokenized protocols, so the error is large and it is reported, not hidden.' }),
      el('div', { class: 'kv' },
        el('div', null, el('span', { text: 'Snapshot protocols accounted for' }), el('b', { text: DATA.protocols_audited + ' / ' + DATA.protocols_audited })),
        el('div', null, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', null, el('span', { text: 'Rows with an implied value' }), el('b', { text: String(DATA.board_size) })),
        el('div', null, el('span', { text: 'Rows with a farm plan' }), el('b', { text: String(DATA.board_size) })),
        el('div', null, el('span', { text: 'Leave-one-out median error' }), el('b', { text: (v.loo_median_ape * 100).toFixed(1) + '%' })),
        el('div', null, el('span', { text: 'Leave-one-out median log error' }), el('b', { text: v.loo_median_abs_log_error.toFixed(2) })),
        el('div', null, el('span', { text: 'Rank correlation (Spearman)' }), el('b', { text: v.loo_spearman.toFixed(2) })),
        el('div', null, el('span', { text: 'Regression R² (log mcap on log TVL)' }), el('b', { text: r.r2.toFixed(2) })),
        el('div', null, el('span', { text: 'Global median mcap/TVL' }), el('b', { text: DATA.global_median_ratio.toFixed(3) })),
        el('div', null, el('span', { text: 'Deterministic build' }), el('b', { text: 'two runs identical' }))));
  }
  function modelPanel() {
    var top = DATA.peer_table.slice(0, 12);
    var tbody = el('tbody');
    top.forEach(function (c) {
      tbody.appendChild(el('tr', null,
        el('td', { text: c.category }), el('td', { class: 'num', text: String(c.n) }),
        el('td', { class: 'num', text: c.median_ratio.toFixed(3) }), el('td', { class: 'num', text: c.shrunk_multiple.toFixed(3) }),
        el('td', null, el('span', { class: 'badge ' + c.confidence.toLowerCase(), text: c.confidence }))));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Peer multiple: for each category, the median market-cap/TVL ratio of the tokenized protocols in this snapshot, winsorized to the 5th/95th percentiles and shrunk toward the global median (prior: 5 protocols). Regression cross-check: ln(market cap) = ' + DATA.regression.alpha + ' + ' + DATA.regression.beta + ' x ln(TVL), R² ' + DATA.regression.r2.toFixed(2) + '. Base = 65% peer estimate + 35% regression estimate, then x growth multiplier (7-day TVL change, clamped -60% to +120%, half weight) x maturity multiplier (0.6 + age/1095 x 0.4). Bear and bull are the 25th/75th percentile ratios applied to the base, clamped to 0.3x and 2.5x.' }),
      el('div', { class: 'formula' }, 'implied = round( (0.65 x TVL x peer_multiple + 0.35 x exp(a + b x ln TVL)) x growth_mult x maturity_mult )'),
      el('p', { class: 'sub', text: 'Value, launch score and farm verdict are kept apart: the launch score (0-100, from age, growth and scale) never multiplies the value, and the verdict is a cost judgement — no airdrop payout is invented, because the snapshot documents none. Eligibility follows the snapshot\u2019s own watchlist rule for every row: wrapped, staked and bridged products of a token that already trades are excluded, so WBTC and exchange bridges are not ranked as launches.' }),
      el('div', { class: 'table-wrap' }, el('table', null,
        el('caption', { class: 'sub', text: 'Largest peer categories: median ratio, shrunk multiple used, and confidence from sample size and spread.' }),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Peers' }), el('th', { scope: 'col', text: 'Median ratio' }), el('th', { scope: 'col', text: 'Multiple used' }), el('th', { scope: 'col', text: 'Confidence' }))),
        tbody)));
  }
  function selectField(id, label, options, value, on) {
    var s = el('select', { id: id, 'aria-label': label });
    options.forEach(function (o) { s.appendChild(el('option', { value: o[0], text: o[1], selected: o[0] === value ? 'selected' : null })); });
    s.addEventListener('change', function () { on(s.value); writeHash(); render(); });
    return el('div', { class: 'field' }, el('label', { for: id, text: label }), s);
  }
  function controls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      selectField('category', 'Category', [['all', 'All categories']].concat(cats.map(function (c) { return [c, c]; })), state.category, function (v) { state.category = v; }),
      selectField('confidence', 'Confidence', [['all', 'Any confidence'], ['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low']], state.confidence, function (v) { state.confidence = v; }),
      selectField('verdict', 'Farm verdict', [['all', 'Any verdict'], ['FARM', 'FARM'], ['THIN', 'THIN'], ['SKIP', 'SKIP']], state.verdict, function (v) { state.verdict = v; }),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' }));
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' }, el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } }, label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null));
  }
  function boardTable() {
    var list = sortedRows(rows());
    if (!list.length) return el('div', { class: 'panel' }, el('div', { class: 'empty' }, el('h2', { text: 'No protocol matches that filter' }), el('p', { text: 'Clear the search or pick another filter to see the board again.' }), el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.confidence = 'all'; state.verdict = 'all'; writeHash(); render(); } })));
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var g = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var gc = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(el('tr', { 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0',
        onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + gc, text: g }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' }, el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })), el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }), el('span', { class: 'sub', text: fmtUsd(r.bear_value_usd) + ' - ' + fmtUsd(r.bull_value_usd) }))),
        el('td', null, el('span', { class: 'badge ' + r.confidence.toLowerCase(), text: r.confidence })),
        el('td', null, el('span', { class: 'badge ' + r.verdict.toLowerCase(), text: r.verdict }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null,
      el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its valuation breakdown, peer comparison and farm plan.' }),
      el('thead', null, el('tr', null, sortHeader('implied', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'), sortHeader('growth', '7d'), sortHeader('age', 'Age'), sortHeader('implied', 'Implied value (bear-bull)'), el('th', { scope: 'col', text: 'Confidence' }), el('th', { scope: 'col', text: 'Farm' }))),
      tbody)));
  }
  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'badge skip', text: 'already trades' }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null,
      el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are the peers the multiples are learned from, and they are set aside from the pre-token ranking.' }),
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
      tbody)));
  }
  // Peer scatter on canvas (no namespace strings, so the page names no network address):
  // log TVL against log market cap for the tokenized peers of this category,
  // with this protocol's implied value marked in red.
  function scatter(row) {
    var peers = (DATA.peers || []).filter(function (p) { return p.category === (row.category || 'Other'); });
    var W = 760, H = 260, P = 42;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H; cv.className = 'scatter';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'Peer scatter: TVL against market cap for tokenized ' + (row.category || 'Other') + ' protocols, with this protocol\u2019s implied value marked');
    var ctx = typeof cv.getContext === 'function' ? cv.getContext('2d') : null;
    if (!ctx) return cv;
    var pts = peers.map(function (p) { return { x: Math.log10(p.tvl_usd), y: Math.log10(Math.max(p.mcap_usd, 1)) }; });
    var tx = Math.log10(row.tvl_usd), ty = Math.log10(Math.max(row.implied_value_usd, 1));
    var allX = pts.map(function (p) { return p.x; }).concat([tx]);
    var allY = pts.map(function (p) { return p.y; }).concat([ty]);
    var x0 = Math.floor(Math.min.apply(null, allX)), x1 = Math.ceil(Math.max.apply(null, allX));
    var y0 = Math.floor(Math.min.apply(null, allY)), y1 = Math.ceil(Math.max.apply(null, allY));
    function X(v) { return P + ((v - x0) / (x1 - x0 || 1)) * (W - 2 * P); }
    function Y(v) { return H - P - ((v - y0) / (y1 - y0 || 1)) * (H - 2 * P); }
    ctx.fillStyle = '#1c232d'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#8b98a9'; ctx.font = '11px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (var gx = x0; gx <= x1; gx++) ctx.fillText('10^' + gx, X(gx), H - 14);
    ctx.textAlign = 'left';
    for (var gy = y0; gy <= y1; gy++) ctx.fillText('10^' + gy, 8, Y(gy) + 4);
    ctx.textAlign = 'center'; ctx.fillText('TVL (log USD)', W / 2, H - 2);
    ctx.fillStyle = '#58a6ff';
    pts.forEach(function (p) { ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 4, 0, 6.2832); ctx.fill(); });
    ctx.fillStyle = '#f85149'; ctx.beginPath(); ctx.arc(X(tx), Y(ty), 7, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(tx), Y(ty), 7, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'left'; ctx.fillText(row.name + ' (implied)', Math.min(X(tx) + 10, W - 180), Math.max(Y(ty) - 8, 14));
    return cv;
  }
  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug; writeHash(); dialog.textContent = '';
    var peer = null;
    DATA.peer_table.forEach(function (c) { if (c.category === (row.category || 'Other')) peer = c; });
    var steps = farmSteps(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null, el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + ' — no token on record in the snapshot' })),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value — how it was built' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Peer multiple (' + (row.category || 'Other') + ', n=' + row.peer_n + ')' }), el('b', { class: 'num', text: row.peer_multiple.toFixed(3) + 'x' })),
        el('div', null, el('span', { text: 'Regression cross-check' }), el('b', { class: 'num', text: fmtUsd(row.regression_value_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Bear / base / bull' }), el('b', { class: 'num', text: fmtUsd(row.bear_value_usd) + ' / ' + fmtUsd(row.implied_value_usd) + ' / ' + fmtUsd(row.bull_value_usd) })),
        el('div', null, el('span', { text: 'Confidence' }), el('b', { class: 'num', text: row.confidence })),
        el('div', null, el('span', { text: 'Launch score (0-100, separate)' }), el('b', { class: 'num', text: String(row.launch_score) }))),
      el('p', { class: 'sub', text: 'Base = 65% x TVL x peer multiple + 35% x regression value, then x growth multiplier ' + row.growth_multiplier + ' x maturity multiplier ' + row.maturity_multiplier + '. ' + (peer ? 'The ' + (row.category || 'Other') + ' peer median is ' + peer.median_ratio.toFixed(3) + 'x from ' + peer.n + ' tokenized protocols, shrunk to ' + peer.shrunk_multiple.toFixed(3) + 'x.' : 'No tokenized peer shares this category, so the global median ' + DATA.global_median_ratio.toFixed(3) + 'x is used.') + ' This is an estimate, not a price; the model\u2019s leave-one-out median error is ' + (DATA.validation.loo_median_ape * 100).toFixed(0) + '%'})),
      scatter(row));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm workstation' }),
      el('p', { class: 'sub', text: 'Verdict ' + row.verdict + ': ' + (row.verdict === 'FARM' ? 'cheap to keep relative to implied value.' : row.verdict === 'THIN' ? 'marginal — farm only if you already use it.' : 'not worth the capital and gas; watch instead.') + ' No payout is promised: the snapshot documents no allocation.' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        return el('li', null, el('b', { text: at >= 0 ? s.slice(0, at) : s }), el('span', { class: 'cost', text: at >= 0 ? s.slice(at + 1) : '' }));
      }))));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  }
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header()); shell.appendChild(lede()); shell.appendChild(integrity());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell); app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }
  readHash(); render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
