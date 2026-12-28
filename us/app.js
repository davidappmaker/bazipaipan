/* 美股三大指数：每 30 秒自动刷新（数据来源：腾讯行情） */
(function () {
  'use strict';

  var APP_VERSION = 'v1';
  var APP_DATE = '2026-12-29';
  var REFRESH_MS = 30000;

  var INDICES = [
    { key: 'usDJI', name: '道琼斯', en: 'Dow Jones', code: 'DJI' },
    { key: 'usIXIC', name: '纳斯达克', en: 'Nasdaq', code: 'IXIC' },
    { key: 'usINX', name: '标普500', en: 'S&P 500', code: 'SPX' }
  ];
  var API = 'https://qt.gtimg.cn/q=usDJI,usIXIC,usINX';

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    quotes: {},
    quoteTime: '',
    loading: false,
    timer: null,
    lastOk: null
  };

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmmss(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }

  function fmt(v) {
    var n = Number(v);
    if (!isFinite(n)) return '--';
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* 美东当前时间（不依赖手机时区） */
  function etNow() {
    try {
      var fmtParts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      });
      var o = {};
      fmtParts.formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; });
      var h = parseInt(o.hour, 10);
      if (h === 24) h = 0;
      var y = parseInt(o.year, 10), mo = parseInt(o.month, 10), d = parseInt(o.day, 10);
      var mi = parseInt(o.minute, 10), s = parseInt(o.second, 10);
      return {
        wd: o.weekday,
        mins: h * 60 + mi,
        ms: Date.UTC(y, mo - 1, d, h, mi, s)
      };
    } catch (e) { return null; }
  }

  /* 行情时间形如 "2026-12-28 16:36:55"（美东时间） */
  function parseQuoteTime(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s || ''));
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  }

  function marketStatus() {
    var t = etNow();
    if (!t) return { text: '状态未知', cls: '' };
    if (t.wd === 'Sat' || t.wd === 'Sun') return { text: '周末休市', cls: 'closed' };
    if (t.mins >= 570 && t.mins < 960) {          // 9:30 - 16:00 ET
      var qt = parseQuoteTime(state.quoteTime);
      // 交易时段内行情时间超过 20 分钟没更新，多半是美股节假日
      if (qt && (t.ms - qt) > 20 * 60000) return { text: '休市', cls: 'closed' };
      return { text: '交易中', cls: 'open' };
    }
    if (t.mins >= 240 && t.mins < 570) return { text: '盘前', cls: 'pre' };     // 4:00 - 9:30
    if (t.mins >= 960 && t.mins < 1200) return { text: '盘后', cls: 'after' };  // 16:00 - 20:00
    return { text: '已收盘', cls: 'closed' };
  }

  function decodeGBK(buf) {
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch (e) {
      return new TextDecoder('utf-8').decode(buf);
    }
  }

  function parseQuotes(text) {
    var out = {};
    var re = /v_([A-Za-z0-9_]+)="([^"]*)"/g;
    var m;
    while ((m = re.exec(text))) {
      var f = m[2].split('~');
      if (f.length < 35) continue;
      var price = parseFloat(f[3]);
      if (!isFinite(price) || price <= 0) continue;
      out[m[1]] = {
        price: price,
        prevClose: parseFloat(f[4]),
        open: parseFloat(f[5]),
        time: f[30] || '',
        change: parseFloat(f[31]),
        pct: parseFloat(f[32]),
        high: parseFloat(f[33]),
        low: parseFloat(f[34])
      };
    }
    return out;
  }

  function render() {
    var html = INDICES.map(function (it) {
      var q = state.quotes[it.key];
      if (!q) return '';
      var cls = q.change > 0 ? 'up' : (q.change < 0 ? 'down' : 'flat');
      var arrow = q.change > 0 ? '▲' : (q.change < 0 ? '▼' : '—');
      var sign = q.change > 0 ? '+' : '';
      return '<div class="card ' + cls + '">'
        + '<div class="card-head">'
        + '<div class="card-name"><b>' + it.name + '</b><span>' + it.en + '</span></div>'
        + '<span class="card-flag">' + it.code + '</span>'
        + '</div>'
        + '<div class="card-price">' + fmt(q.price) + '</div>'
        + '<div class="card-delta"><span class="arrow">' + arrow + '</span>'
        + '<span>' + sign + fmt(q.change) + '</span>'
        + '<span class="pct">' + sign + (isFinite(q.pct) ? q.pct.toFixed(2) : '0.00') + '%</span></div>'
        + '<div class="card-range">'
        + '<span>最高 <b>' + fmt(q.high) + '</b></span>'
        + '<span>最低 <b>' + fmt(q.low) + '</b></span>'
        + '<span>昨收 <b>' + fmt(q.prevClose) + '</b></span>'
        + '</div></div>';
    }).join('');
    if (html) $('cards').innerHTML = html;

    var st = marketStatus();
    var pill = $('market-status');
    pill.textContent = st.text;
    pill.className = 'pill ' + st.cls;

    var info = '';
    if (state.lastOk) info = '刷新 ' + hhmmss(state.lastOk);
    if (state.quoteTime) info += (info ? ' · ' : '') + '美东 ' + state.quoteTime.slice(5, 16);
    $('update-time').textContent = info;
  }

  function showError(msg) {
    var bar = $('error-bar');
    if (!msg) { bar.classList.add('hidden'); return; }
    bar.textContent = msg;
    bar.classList.remove('hidden');
  }

  function load() {
    if (state.loading) return;
    state.loading = true;
    $('btn-refresh').disabled = true;
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 9000);
    fetch(API + '&_=' + Date.now(), {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function (buf) {
      var quotes = parseQuotes(decodeGBK(buf));
      if (!Object.keys(quotes).length) throw new Error('empty');
      state.quotes = quotes;
      state.lastOk = new Date();
      for (var i = 0; i < INDICES.length; i++) {
        var q = quotes[INDICES[i].key];
        if (q && q.time) { state.quoteTime = q.time; break; }
      }
      showError('');
      render();
    }).catch(function (err) {
      var msg = '行情更新失败，请检查网络后点右上角「刷新」重试';
      if (state.lastOk) msg += '（当前显示的是 ' + hhmmss(state.lastOk) + ' 的数据）';
      showError(msg);
      render();
      if (!state.lastOk) {
        $('market-status').textContent = '连接失败';
        $('market-status').className = 'pill';
      }
    }).then(function () {
      clearTimeout(timer);
      state.loading = false;
      $('btn-refresh').disabled = false;
    });
  }

  function startTimer() {
    stopTimer();
    state.timer = setInterval(load, REFRESH_MS);
  }
  function stopTimer() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
  }

  $('btn-refresh').addEventListener('click', function () {
    load();
    if (!document.hidden) startTimer();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopTimer();
    } else {
      load();
      startTimer();
    }
  });
  window.addEventListener('online', load);

  var v = $('app-version');
  if (v) v.textContent = '版本 ' + APP_VERSION + ' · 修改日期 ' + APP_DATE;

  load();
  startTimer();
})();
