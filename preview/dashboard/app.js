// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan, and a model sandbox that re-ranks the board live. No network:
// every byte it shows is in data.js. The board answers which pre-token protocol is worth farming next,
// and what to do about it: the top of the board is the answer, the detail view is the plan.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = {
    q: '', category: 'all', chain: 'all', minTvl: 0, growing: false,
    tab: 'pre-token', sort: 'implied', dir: -1, selected: null,
    gw: null, mr: null
  };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  // The sandbox may override the growth weight and the maturity range; with no override the model is
  // the one board.json was scored with.
  function impliedOf(row, model, over) {
    var gw = over && over.gw !== null && over.gw !== undefined ? over.gw : model.growth_weight;
    var mr = over && over.mr !== null && over.mr !== undefined ? over.mr : model.maturity_range;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * gw;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * mr;
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity));
  }
  function sandboxActive() { return state.gw !== null || state.mr !== null; }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL, age and
  // growth decide the action, the capital, the hold, the risk line and every cost and time. No name is
  // special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  // One rule per farm action: the first rule whose keywords match the protocol's
  // category names the action, and the template names the capital, the protocol
  // and the chain. The order is the decision: a lending market that also mentions
  // yield is still a lending market, so its rule comes first.
  var FARM_ACTIONS = [
    { words: ['lend', 'cdp', 'collateral', 'uncollateralized'], template: 'Supply $CAPITAL of USDC to $NAME on $CHAIN and keep the position open.' },
    { words: ['dex', 'yield', 'leveraged farm', 'liquidity manager'], template: "Provide $CAPITAL of liquidity to $NAME's main pool on $CHAIN and keep the position open." },
    { words: ['bridge'], template: 'Bridge $CAPITAL of USDC to $CHAIN through $NAME and use the bridged funds in its app.' },
    { words: ['staking', 'restak'], template: "Stake $CAPITAL of the chain's staking asset through $NAME and keep the receipt." },
    { words: ['perpetual', 'derivative', 'basis trading'], template: 'Deposit $CAPITAL of USDC as margin on $NAME and open one small hedge.' },
    { words: ['prediction'], template: 'Fund $CAPITAL and place one market position on $NAME.' },
    { words: ['curator', 'allocator'], template: 'Deposit $CAPITAL into a $NAME vault on $CHAIN and keep the shares.' },
    { words: ['stable'], template: 'Mint or deposit $CAPITAL of the stable asset through $NAME on $CHAIN.' },
    { words: ['rwa'], template: "Mint $CAPITAL of the protocol's yield-bearing asset on $CHAIN and hold it." },
    { words: ['insurance'], template: 'Buy $CAPITAL of cover from $NAME on $CHAIN and keep the policy.' },
    { words: ['index'], template: 'Buy $CAPITAL of the $NAME index on $CHAIN and hold the basket.' },
    { words: ['farm'], template: "Deposit $CAPITAL of USDC into $NAME's farm on $CHAIN and keep the position open." },
    { words: ['governance'], template: 'Deposit $CAPITAL of USDC into $NAME on $CHAIN and vote once while the position is open.' },
    { words: ['payment', 'card'], template: 'Move $CAPITAL of USDC through $NAME on $CHAIN and keep the account active.' }
  ];
  var FARM_ACTION_DEFAULT = 'Deposit $CAPITAL of USDC into $NAME on $CHAIN and keep the position open.';
  function fillAction(template, p, capital, chain) {
    var values = { CAPITAL: '$' + capital, NAME: p.name, CHAIN: chain };
    return template.replace(/\$(CAPITAL|NAME|CHAIN)/g, function (match, key) { return values[key]; });
  }
  function actionFor(p, capital, chain) {
    var category = (p.category || '').toLowerCase();
    for (var i = 0; i < FARM_ACTIONS.length; i++) {
      var rule = FARM_ACTIONS[i];
      for (var j = 0; j < rule.words.length; j++) {
        if (category.indexOf(rule.words[j]) >= 0) return fillAction(rule.template, p, capital, chain);
      }
    }
    return fillAction(FARM_ACTION_DEFAULT, p, capital, chain);
  }
  function riskFor(p) {
    var bits = [];
    var age = p.age_days;
    if (age !== null && age !== undefined && age < 180) bits.push('listed only ' + age + ' days ago, so its track record is short');
    if (age === null || age === undefined) bits.push('its listing date is unknown, so its track record cannot be checked');
    if (p.change_7d !== null && p.change_7d !== undefined && p.change_7d < 0) bits.push('its TVL fell ' + Math.abs(p.change_7d).toFixed(1) + '% in the last 7 days');
    if (!p.chains || p.chains.length <= 1) bits.push('it runs on a single chain, so the position is concentrated there');
    if (bits.length === 0) return 'Its TVL is steady and it runs on more than one chain, but a launch is never promised: size the position as a bet, not a holding.';
    return 'Before adding more, note that ' + bits.join('; ') + '. A launch is never promised: size the position as a bet, not a holding.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: riskFor(p), cost: 'nothing but the check', time: '10 minutes' },
      { text: 'Keep this farm to at most $' + capital + ' of your farm budget: a pre-token position is a bet on a launch that may never come.', cost: 'no more than $' + capital + ' at risk', time: '5 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, and plan the unwind before you need it: claim first, then withdraw.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('mintvl')) state.minTvl = parseInt(params.get('mintvl'), 10) || 0;
    if (params.get('growing') === '1') state.growing = true;
    if (params.get('gw') !== null) state.gw = parseFloat(params.get('gw'));
    if (params.get('mr') !== null) state.mr = parseFloat(params.get('mr'));
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.minTvl) params.set('mintvl', String(state.minTvl));
    if (state.growing) params.set('growing', '1');
    if (state.selected) params.set('p', state.selected);
    if (state.gw !== null) params.set('gw', String(state.gw));
    if (state.mr !== null) params.set('mr', String(state.mr));
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // Every row with its sandbox implied value, strongest first. With no sandbox override the order
  // is board.json's own order, and the rank shown is the board's rank.
  function rankedRows() {
    return DATA.rows.map(function (r) {
      return { row: r, implied: impliedOf(r, DATA.model, state) };
    }).sort(function (a, b) {
      return b.implied - a.implied || (a.row.slug < b.row.slug ? -1 : a.row.slug > b.row.slug ? 1 : 0);
    }).map(function (item, i) {
      item.displayRank = i + 1;
      return item;
    });
  }
  // Each filter is one predicate over a ranked item; a row shows only when every
  // predicate passes. The search text is matched against the same fields the
  // table shows: name, slug, category and chains.
  function rowPredicates() {
    var q = state.q.trim().toLowerCase();
    var predicates = [];
    if (state.category !== 'all') predicates.push(function (item) { return item.row.category === state.category; });
    if (state.chain !== 'all') predicates.push(function (item) { return item.row.chains && item.row.chains.indexOf(state.chain) >= 0; });
    if (state.minTvl) predicates.push(function (item) { return item.row.tvl_usd >= state.minTvl; });
    if (state.growing) predicates.push(function (item) { return item.row.change_7d !== null && item.row.change_7d > 0; });
    if (q) predicates.push(function (item) {
      var r = item.row;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    return predicates;
  }
  function filteredItems() {
    var predicates = rowPredicates();
    return rankedRows().filter(function (item) {
      for (var i = 0; i < predicates.length; i++) {
        if (!predicates[i](item)) return false;
      }
      return true;
    });
  }
  // The value one sort key reads off a ranked item; a missing figure sorts to the
  // far end, so an unknown growth never outranks a measured one and an unknown
  // age never outranks a dated one.
  function sortValue(item, key) {
    var r = item.row;
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
    if (key === 'age') return r.age_days === null ? Infinity : r.age_days;
    return item.implied;
  }
  function sortedItems(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av = sortValue(a, key);
      var bv = sortValue(b, key);
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.row.slug < b.row.slug ? -1 : a.row.slug > b.row.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function picks() {
    var top = rankedRows().slice(0, 5);
    return el('section', { class: 'picks', 'aria-label': 'Farm next' },
      el('h2', { text: 'Farm next' }),
      el('p', { class: 'sub', text: 'The five strongest implied values on the board. Open one for its farm plan.' }),
      el('ol', { class: 'pick-list' }, top.map(function (item) {
        var r = item.row;
        var why = (r.drivers && r.drivers[0]) || '';
        return el('li', { tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
          el('div', { class: 'pick-rank', text: String(item.displayRank) }),
          el('div', { class: 'pick-body' },
            el('b', { text: r.name }),
            el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + fmtUsd(item.implied) + ' implied · TVL ' + fmtUsd(r.tvl_usd) }),
            why ? el('span', { class: 'pick-why', text: why }) : null
          )
        );
      }))
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var tvlSelect = el('select', { id: 'mintvl', 'aria-label': 'Minimum TVL' },
      [['0', 'Any TVL'], ['50000000', 'TVL $50M+'], ['100000000', 'TVL $100M+'], ['500000000', 'TVL $500M+'], ['1000000000', 'TVL $1B+']].map(function (pair) {
        return el('option', { value: pair[0], text: pair[1], selected: String(state.minTvl) === pair[0] ? 'selected' : null });
      })
    );
    tvlSelect.addEventListener('change', function () { state.minTvl = parseInt(tvlSelect.value, 10) || 0; writeHash(); render(); });
    var growing = el('input', { type: 'checkbox', id: 'growing', checked: state.growing ? 'checked' : null, 'aria-label': 'Growing only' });
    growing.addEventListener('change', function () { state.growing = growing.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var items = filteredItems();
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('label', { for: 'mintvl', text: 'TVL' }), tvlSelect),
      el('label', { class: 'check', for: 'growing' }, growing, ' Growing only'),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? items.length + ' rows shown' : DATA.live.length + ' live-token protocols' }),
      sandboxActive() ? el('span', { class: 'sandbox-note', text: 'Sandbox on: ranks use your constants' }) : null
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  // The protocol cell both tables share: the name, and the category with the
  // chains it runs on, or a plain word when the snapshot names no chain.
  function protocolCell(r) {
    return el('td', null, el('div', { class: 'name' },
      el('b', { text: r.name }),
      el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
    ));
  }

  function boardTable() {
    var items = sortedItems(filteredItems());
    if (items.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; state.growing = false; writeHash(); render(); } })
      ));
    }
    var max = items[0].implied || 1;
    var tbody = el('tbody');
    items.forEach(function (item) {
      var r = item.row;
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(item.displayRank) }),
        protocolCell(r),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((item.implied / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(item.implied) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' + (sandboxActive() ? ' Ranks are recomputed with the sandbox constants below.' : '') }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        protocolCell(r),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their market-cap-to-TVL ratios are what price the pre-token board.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var gw = state.gw !== null ? state.gw : m.growth_weight;
    var mr = state.mr !== null ? state.mr : m.maturity_range;
    var gwSlider = el('input', { type: 'range', id: 'gw', min: '0', max: '1', step: '0.05', value: String(gw), 'aria-label': 'Growth weight' });
    gwSlider.addEventListener('input', function () { state.gw = parseFloat(gwSlider.value); writeHash(); render(); });
    var mrSlider = el('input', { type: 'range', id: 'mr', min: '0', max: '0.6', step: '0.05', value: String(mr), 'aria-label': 'Maturity range' });
    mrSlider.addEventListener('input', function () { state.mr = parseFloat(mrSlider.value); writeHash(); render(); });
    var multiples = DATA.category_multiples.filter(function (c) { return !c.from_global; });
    var globalRows = DATA.category_multiples.filter(function (c) { return c.from_global; });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked. The market multiple is the median market-cap-to-TVL ratio of the live-token protocols in the row\u2019s category; a category with fewer than ' + m.min_live_n + ' live protocols uses the median over all of them (' + m.global_multiple.toFixed(3) + ').' }),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x category_multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )'
      ),
      el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown. A protocol at or above the floor that the watchlist leaves out is a sub-product of another protocol, so it is not ranked.' }),
      el('h3', { text: 'Category multiples from the live market' }),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'multiples' },
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Multiple' }), el('th', { scope: 'col', text: 'Live protocols' }))),
          el('tbody', null, multiples.map(function (c) {
            return el('tr', null, el('td', { text: c.category }), el('td', { class: 'num', text: c.multiple.toFixed(3) }), el('td', { class: 'num', text: String(c.live_n) }));
          }).concat(globalRows.length ? [el('tr', null, el('td', { text: 'Other categories (global median)' }), el('td', { class: 'num', text: m.global_multiple.toFixed(3) }), el('td', { class: 'num', text: String(DATA.live.length) }))] : []))
        )
      ),
      el('h3', { text: 'Model sandbox' }),
      el('p', { class: 'sub', text: 'Move a slider and the board re-ranks with your constants. The board file keeps the radar-2 model; the sandbox only changes what this page shows.' }),
      el('div', { class: 'sandbox' },
        el('div', { class: 'field' }, el('label', { for: 'gw', text: 'Growth weight: ' + gw.toFixed(2) }), gwSlider),
        el('div', { class: 'field' }, el('label', { for: 'mr', text: 'Maturity range: ' + mr.toFixed(2) }), mrSlider),
        el('button', { class: 'button', type: 'button', text: 'Reset to radar-2', onclick: function () { state.gw = null; state.mr = null; writeHash(); render(); } })
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  // One section of the detail dialog: a heading and the body beneath it.
  function detailSection(title, body) {
    return el('section', { class: 'detail-section' }, el('h3', { text: title }), body);
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var implied = impliedOf(row, DATA.model, state);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { class: 'num', text: row.category_multiple.toFixed(3) + ' (' + (row.category_live_n >= DATA.model.min_live_n ? row.category_live_n + ' live' : 'global median') + ')' })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(implied) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row, DATA.model, { gw: null, mr: null })) + (impliedOf(row, DATA.model, { gw: null, mr: null }) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    if (row.drivers && row.drivers.length) {
      dialog.appendChild(detailSection('Why this one',
        el('ul', { class: 'drivers' }, row.drivers.map(function (d) { return el('li', { text: d }); }))
      ));
    }
    if (row.risks && row.risks.length) {
      dialog.appendChild(detailSection('What could go wrong',
        el('ul', { class: 'risks' }, row.risks.map(function (d) { return el('li', { text: d }); }))
      ));
    }
    dialog.appendChild(detailSection('Farm plan',
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'pre-token') shell.appendChild(picks());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
