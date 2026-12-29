/* 全球股指：美/日/韩/中，平铺卡片 + 点击查看分时图 / K线图
 * 刷新策略：只有任一市场处于开盘时段（交易中）才每 30 秒自动刷新；休市时不自动刷新，
 *           并预约到下一次开盘时刻自动唤醒刷新一次，再进入 30 秒轮询。手动刷新始终可用。
 * 行情：腾讯 qt.gtimg.cn（概览：美股/港股/A股）、东方财富 push2（概览：日经/KOSPI）
 * 图表：腾讯 minute/query + fqkline（A股/港股分时与K线、美股K线）、东方财富 trends2（美股/日韩分时）、
 *       东方财富 push2his kline（日韩K线）
 */
(function () {
  'use strict';

  var APP_VERSION = 'v3';
  var APP_DATE = '2026-12-29';
  var REFRESH_MS = 30000;
  var MODE_KEY = 'gi_mode';

  var TX_API = 'https://qt.gtimg.cn/q=usDJI,usIXIC,usINX,sh000001,sz399001,sz399006,sh000300,sh000688,hkHSI';
  var EM_API = 'https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=100.N225,100.KS11&fields=f2,f3,f4,f12,f13,f14,f15,f16,f18,f124';

  var INDEX_MAP = {
    usDJI:    { key: 'usDJI',    name: '道琼斯',    code: 'DJI',    tz: 'America/New_York', tx: 'usDJI',    txK: 'us.DJI',  em: '100.DJIA', minSrc: 'em', klineSrc: 'tx' },
    usIXIC:   { key: 'usIXIC',   name: '纳斯达克',  code: 'IXIC',   tz: 'America/New_York', tx: 'usIXIC',   txK: 'us.IXIC', em: '100.NDX',  minSrc: 'em', klineSrc: 'tx' },
    usINX:    { key: 'usINX',    name: '标普500',   code: 'SPX',    tz: 'America/New_York', tx: 'usINX',    txK: 'us.INX',  em: '100.SPX',  minSrc: 'em', klineSrc: 'tx' },
    N225:     { key: 'N225',     name: '日经225',   code: 'N225',   tz: 'Asia/Tokyo',       em: '100.N225', minSrc: 'em', klineSrc: 'em' },
    KS11:     { key: 'KS11',     name: '韩国KOSPI', code: 'KS11',   tz: 'Asia/Seoul',       em: '100.KS11', minSrc: 'em', klineSrc: 'em' },
    sh000001: { key: 'sh000001', name: '上证指数',  code: '000001', tz: 'Asia/Shanghai',    tx: 'sh000001', txK: 'sh000001', minSrc: 'tx', klineSrc: 'tx' },
    sz399001: { key: 'sz399001', name: '深证成指',  code: '399001', tz: 'Asia/Shanghai',    tx: 'sz399001', txK: 'sz399001', minSrc: 'tx', klineSrc: 'tx' },
    sz399006: { key: 'sz399006', name: '创业板指',  code: '399006', tz: 'Asia/Shanghai',    tx: 'sz399006', txK: 'sz399006', minSrc: 'tx', klineSrc: 'tx' },
    sh000300: { key: 'sh000300', name: '沪深300',   code: '000300', tz: 'Asia/Shanghai',    tx: 'sh000300', txK: 'sh000300', minSrc: 'tx', klineSrc: 'tx' },
    sh000688: { key: 'sh000688', name: '科创50',    code: '000688', tz: 'Asia/Shanghai',    tx: 'sh000688', txK: 'sh000688', minSrc: 'tx', klineSrc: 'tx' },
    hkHSI:    { key: 'hkHSI',    name: '恒生指数',  code: 'HSI',    tz: 'Asia/Hong_Kong',   tx: 'hkHSI',    txK: 'hkHSI',   minSrc: 'tx', klineSrc: 'tx' }
  };

  var SECTIONS = [
    {
      id: 'us', title: '美国', tz: 'America/New_York',
      intervals: [[570, 960]],                 // 9:30 - 16:00 美东
      items: ['usDJI', 'usIXIC', 'usINX']
    },
    {
      id: 'jpkr', title: '日本 · 韩国', tz: 'Asia/Tokyo',   // 东京、首尔同为 UTC+9
      intervals: [[540, 930]],                 // 9:00 - 15:30
      items: ['N225', 'KS11']
    },
    {
      id: 'cn', title: '中国', tz: 'Asia/Shanghai',         // 上海、香港同为 UTC+8
      intervals: [[570, 690], [780, 960]],     // 9:30-11:30 / 13:00-16:00
      items: ['sh000001', 'sz399001', 'sz399006', 'sh000300', 'sh000688', 'hkHSI']
    }
  ];

  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var state = {
    txQuotes: {},
    emQuotes: {},
    minuteMap: {},     // 首页分时图模式用：各指数当日分时
    mode: 'num',       // num=数字  chart=分时图（一键切换）
    loading: false,
    timer: null,
    lastOk: null,
    polling: false,
    nextOpenMs: null
  };

  function loadMode() {
    try {
      var m = localStorage.getItem(MODE_KEY);
      return m === 'chart' ? 'chart' : 'num';
    } catch (e) { return 'num'; }
  }
  function saveMode(m) {
    try { localStorage.setItem(MODE_KEY, m); } catch (e) {}
  }
  state.mode = loadMode();

  var detail = {
    key: null,
    tab: 'minute',
    minute: null,
    minuteErr: false,
    kline: {},
    klineErr: {},
    reqId: 0
  };

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hhmmss(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }

  function fmt(v) {
    var n = Number(v);
    if (!isFinite(n)) return '--';
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function mergedQuotes() {
    var out = {};
    var k;
    for (k in state.txQuotes) if (Object.prototype.hasOwnProperty.call(state.txQuotes, k)) out[k] = state.txQuotes[k];
    for (k in state.emQuotes) if (Object.prototype.hasOwnProperty.call(state.emQuotes, k)) out[k] = state.emQuotes[k];
    return out;
  }

  /* ---------- 时区与市场状态 ---------- */
  function tzNow(tz) {
    try {
      var fmtParts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      });
      var o = {};
      fmtParts.formatToParts(new Date()).forEach(function (p) { o[p.type] = p.value; });
      var h = parseInt(o.hour, 10);
      if (h === 24) h = 0;
      var y = parseInt(o.year, 10), mo = parseInt(o.month, 10), d = parseInt(o.day, 10);
      var mi = parseInt(o.minute, 10), s = parseInt(o.second, 10);
      return { wd: o.weekday, mins: h * 60 + mi, ms: Date.UTC(y, mo - 1, d, h, mi, s) };
    } catch (e) { return null; }
  }

  function tzForKey(key) {
    if (key.indexOf('us') === 0) return 'America/New_York';
    if (key === 'hkHSI') return 'Asia/Hong_Kong';
    if (key.indexOf('sh') === 0 || key.indexOf('sz') === 0) return 'Asia/Shanghai';
    return 'Asia/Tokyo';
  }

  function parseTxTime(s) {
    var m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(s || '');
    if (m) return [m[1], m[2], m[3], m[4], m[5], m[6]];
    m = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s || '');
    if (m) return [m[1], m[2], m[3], m[4], m[5], m[6] || '0'];
    return null;
  }

  function txAgeMs(key, timeStr) {
    var p = parseTxTime(timeStr);
    if (!p) return null;
    var quoteMs = Date.UTC(+p[0], +p[1] - 1, +p[2], +p[3], +p[4], +p[5]);
    var now = tzNow(tzForKey(key));
    if (!now) return null;
    return now.ms - quoteMs;
  }

  function isWeekend(wd) { return wd === 'Sat' || wd === 'Sun'; }

  function clockOf(sec, t) {
    if (!t || isWeekend(t.wd)) return 'closed';
    if (sec.id === 'us') {
      if (t.mins >= 570 && t.mins < 960) return 'open';
      if (t.mins >= 240 && t.mins < 570) return 'pre';
      if (t.mins >= 960 && t.mins < 1200) return 'after';
      return 'closed';
    }
    for (var i = 0; i < sec.intervals.length; i++) {
      if (t.mins >= sec.intervals[i][0] && t.mins < sec.intervals[i][1]) return 'open';
    }
    return 'closed';
  }

  function sectionActive(sec, quotes) {
    var t = tzNow(sec.tz);
    if (!t) return false;
    if (clockOf(sec, t) !== 'open') return false;
    var hasAny = false, fresh = false;
    sec.items.forEach(function (key) {
      var q = quotes[key];
      if (!q) return;
      hasAny = true;
      if (q.ageMs != null && q.ageMs < 30 * 60000) fresh = true;
    });
    if (hasAny) return fresh;
    return true;
  }

  function marketStatus(sec, quotes) {
    var t = tzNow(sec.tz);
    if (!t) return { text: '', cls: '' };
    if (isWeekend(t.wd)) return { text: '周末休市', cls: 'closed' };
    var clock = clockOf(sec, t);
    if (clock === 'closed') return { text: '已收盘', cls: 'closed' };
    if (clock === 'pre') return { text: '盘前', cls: 'pre' };
    if (clock === 'after') return { text: '盘后', cls: 'after' };
    if (!sectionActive(sec, quotes)) return { text: '休市', cls: 'closed' };
    return { text: '交易中', cls: 'open' };
  }

  function msToNextOpen(sec) {
    var t = tzNow(sec.tz);
    if (!t) return null;
    var wdIdx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(t.wd);
    var midnight = t.ms - t.mins * 60000;
    for (var d = 0; d <= 8; d++) {
      var wd = (wdIdx + d) % 7;
      if (wd === 0 || wd === 6) continue;
      var dayStart = midnight + d * 86400000;
      for (var i = 0; i < sec.intervals.length; i++) {
        var cand = dayStart + sec.intervals[i][0] * 60000;
        if (cand > t.ms + 1000) return cand - t.ms;
      }
    }
    return null;
  }

  function msToAnyOpen() {
    var best = null;
    SECTIONS.forEach(function (sec) {
      var d = msToNextOpen(sec);
      if (d != null && (best == null || d < best)) best = d;
    });
    return best;
  }

  /* ---------- 概览行情解析 ---------- */
  function decodeGBK(buf) {
    try { return new TextDecoder('gbk').decode(buf); }
    catch (e) { return new TextDecoder('utf-8').decode(buf); }
  }

  function parseTx(text) {
    var out = {};
    var re = /v_([A-Za-z0-9_]+)="([^"]*)"/g;
    var m;
    while ((m = re.exec(text))) {
      var key = m[1];
      var f = m[2].split('~');
      if (f.length < 35) continue;
      var price = parseFloat(f[3]);
      if (!isFinite(price) || price <= 0) continue;
      var prevClose = parseFloat(f[4]);
      var change = parseFloat(f[31]);
      var pct = parseFloat(f[32]);
      if (!isFinite(change)) change = price - prevClose;
      if (!isFinite(pct)) pct = prevClose ? (price - prevClose) / prevClose * 100 : 0;
      out[key] = {
        price: price,
        prevClose: prevClose,
        change: change,
        pct: pct,
        high: parseFloat(f[33]),
        low: parseFloat(f[34]),
        ageMs: txAgeMs(key, f[30])
      };
    }
    return out;
  }

  function parseEm(data) {
    var out = {};
    var diff = data && data.data && data.data.diff;
    if (!diff) return out;
    for (var i = 0; i < diff.length; i++) {
      var row = diff[i];
      var price = parseFloat(row.f2);
      if (!isFinite(price) || price <= 0) continue;
      var prevClose = parseFloat(row.f18);
      var change = parseFloat(row.f4);
      var pct = parseFloat(row.f3);
      if (!isFinite(change)) change = price - prevClose;
      if (!isFinite(pct)) pct = prevClose ? (price - prevClose) / prevClose * 100 : 0;
      var ts = parseInt(row.f124, 10);
      out[row.f12] = {
        price: price,
        prevClose: prevClose,
        change: change,
        pct: pct,
        high: parseFloat(row.f15),
        low: parseFloat(row.f16),
        ageMs: ts ? (Date.now() - ts * 1000) : null
      };
    }
    return out;
  }

  /* ---------- 网络 ---------- */
  function fetchJson(url, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 9000);
    return fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  var jsonpSeq = 0;
  function jsonp(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var cb = '__em_cb_' + (++jsonpSeq) + '_' + Date.now();
      var script = document.createElement('script');
      var done = false;
      var timer = null;
      function cleanup() {
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        if (timer) clearTimeout(timer);
      }
      window[cb] = function (data) {
        if (done) return;
        done = true;
        cleanup();
        resolve(data);
      };
      timer = setTimeout(function () {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('timeout'));
      }, timeoutMs || 9000);
      script.onerror = function () {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('script error'));
      };
      script.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + cb;
      document.head.appendChild(script);
    });
  }

  function fetchTx() {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 9000);
    return fetch(TX_API + '&_=' + Date.now(), {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function (buf) {
      clearTimeout(timer);
      var q = parseTx(decodeGBK(buf));
      if (!Object.keys(q).length) throw new Error('empty');
      return q;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function fetchEm() {
    return jsonp(EM_API, 9000).then(function (data) {
      var q = parseEm(data);
      if (!Object.keys(q).length) throw new Error('empty');
      return q;
    });
  }

  /* ---------- CNBC 备用数据源（东方财富在部分网络下不可用时接管：日韩报价/分时/K线、美股分时） ---------- */
  var CNBC_SYMBOL = {
    usDJI: '.DJI', usIXIC: '.IXIC', usINX: '.SPX',
    N225: '.N225', KS11: '.KS11'
  };

  function num(v) {
    var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '').replace(/%/g, ''));
    return isFinite(n) ? n : NaN;
  }

  function firstOk(p1, p2) {
    return new Promise(function (resolve, reject) {
      var failed = 0;
      function fail() {
        failed++;
        if (failed >= 2) reject(new Error('all failed'));
      }
      p1.then(resolve, fail);
      p2.then(resolve, fail);
    });
  }

  function cnbcLocal(ms, offsetHours) {
    return new Date(ms + (offsetHours || 0) * 3600000);
  }
  function dateStr(ld) {
    return ld.getUTCFullYear() + '-' + pad(ld.getUTCMonth() + 1) + '-' + pad(ld.getUTCDate());
  }

  function fetchCnbcQuotes() {
    var url = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols='
      + encodeURIComponent('.N225|.KS11')
      + '&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json';
    return fetchJson(url, 9000).then(function (d) {
      var arr = d && d.FormattedQuoteResult && d.FormattedQuoteResult.FormattedQuote;
      if (!arr || !arr.length) throw new Error('empty');
      var out = {};
      arr.forEach(function (row) {
        var sym = String(row.symbol || '').toUpperCase();
        var key = sym === '.N225' ? 'N225' : (sym === '.KS11' ? 'KS11' : null);
        if (!key) return;
        var price = num(row.last);
        if (!isFinite(price) || price <= 0) return;
        var prev = num(row.previous_day_closing);
        var change = num(row.change);
        var pct = num(row.change_pct);
        if (!isFinite(change)) change = price - prev;
        if (!isFinite(pct)) pct = prev ? (price - prev) / prev * 100 : 0;
        var lt = String(row.last_time || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
        var ts = Date.parse(lt);
        out[key] = {
          price: price,
          prevClose: prev,
          change: change,
          pct: pct,
          high: num(row.high),
          low: num(row.low),
          ageMs: isFinite(ts) ? (Date.now() - ts) : null
        };
      });
      if (!Object.keys(out).length) throw new Error('empty');
      return out;
    });
  }

  function fetchCnbcMinute(idx) {
    var sym = CNBC_SYMBOL[idx.key];
    if (!sym) return Promise.reject(new Error('no symbol'));
    var url = 'https://ts-api.cnbc.com/harmony/app/charts/1D.json?symbol=' + encodeURIComponent(sym);
    return fetchJson(url, 9000).then(function (d) {
      var bd = d && d.barData;
      var bars = bd && bd.priceBars;
      if (!bars || !bars.length) throw new Error('empty');
      var offset = (bd.exchange && typeof bd.exchange.offset === 'number') ? bd.exchange.offset : 0;
      var points = [];
      bars.forEach(function (b) {
        var price = num(b.close);
        var ms = b.tradeTimeinMills;
        if (!isFinite(price) || price <= 0 || !ms) return;
        var ld = cnbcLocal(ms, offset);
        points.push({
          t: pad(ld.getUTCHours()) + ':' + pad(ld.getUTCMinutes()),
          price: price,
          avg: null,
          vol: num(b.volume) || 0,
          day: dateStr(ld)
        });
      });
      if (!points.length) throw new Error('empty');
      // CNBC 1D 会带上上一交易日的尾段，只保留最后一个交易日，分时图才是当天
      var lastDay = points[points.length - 1].day;
      points = points.filter(function (p) { return p.day === lastDay; });
      return { points: points, prevClose: NaN, date: lastDay, src: 'cnbc' };
    });
  }

  function toMonthly(rows) {
    var out = [];
    var cur = null;
    rows.forEach(function (r) {
      var m = r.d.slice(0, 7);
      if (!cur || cur.m !== m) {
        cur = { m: m, d: r.d, o: r.o, c: r.c, h: r.h, l: r.l, v: r.v };
        out.push(cur);
      } else {
        cur.c = r.c;
        if (r.h > cur.h) cur.h = r.h;
        if (r.l < cur.l) cur.l = r.l;
        cur.v += r.v;
        cur.d = r.d;
      }
    });
    return out.map(function (x) { return { d: x.d, o: x.o, c: x.c, h: x.h, l: x.l, v: x.v }; });
  }

  function fetchCnbcKline(idx, period) {
    var sym = CNBC_SYMBOL[idx.key];
    if (!sym) return Promise.reject(new Error('no symbol'));
    var range = period === 'day' ? '1Y' : '5Y';   // 1Y=日线，5Y=周线（月线由周线合并）
    var url = 'https://ts-api.cnbc.com/harmony/app/charts/' + range + '.json?symbol=' + encodeURIComponent(sym);
    return fetchJson(url, 9000).then(function (d) {
      var bd = d && d.barData;
      var bars = bd && bd.priceBars;
      if (!bars || !bars.length) throw new Error('empty');
      var offset = (bd.exchange && typeof bd.exchange.offset === 'number') ? bd.exchange.offset : 0;
      var rows = [];
      bars.forEach(function (b) {
        var o = num(b.open), c = num(b.close), h = num(b.high), l = num(b.low);
        var ms = b.tradeTimeinMills;
        if (!isFinite(o) || !isFinite(c) || !isFinite(h) || !isFinite(l) || !ms) return;
        rows.push({ d: dateStr(cnbcLocal(ms, offset)), o: o, c: c, h: h, l: l, v: num(b.volume) || 0 });
      });
      if (!rows.length) throw new Error('empty');
      if (period === 'month') rows = toMonthly(rows);
      return rows;
    });
  }

  function fetchMinuteAny(idx) {
    if (idx.minSrc === 'em') return firstOk(fetchEmMinute(idx), fetchCnbcMinute(idx));
    return fetchTxMinute(idx);
  }

  function fetchKlineAny(idx, period) {
    if (idx.klineSrc === 'em') return firstOk(fetchEmKline(idx, period), fetchCnbcKline(idx, period));
    return fetchTxKline(idx, period);
  }

  /* ---------- 详情数据 ---------- */
  function fetchTxMinute(idx) {
    var url = 'https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=' + idx.tx + '&_=' + Date.now();
    return fetchJson(url, 9000).then(function (d) {
      var node = d && d.data && d.data[idx.tx];
      var lines = node && node.data && node.data.data;
      if (!lines || !lines.length) throw new Error('empty');
      var qt = node.qt && node.qt[idx.tx];
      var prevClose = qt ? parseFloat(qt[4]) : NaN;
      var prevCum = 0;
      var points = [];
      lines.forEach(function (line) {
        var p = line.split(' ');
        var hhmm = p[0] || '';
        var price = parseFloat(p[1]);
        var cum = parseFloat(p[2]);
        if (!isFinite(price) || price <= 0) return;
        var vol = isFinite(cum) ? Math.max(0, cum - prevCum) : 0;
        if (isFinite(cum)) prevCum = cum;
        points.push({ t: hhmm.slice(0, 2) + ':' + hhmm.slice(2, 4), price: price, avg: null, vol: vol });
      });
      if (!points.length) throw new Error('empty');
      var dt = (node.data && node.data.date) || '';
      if (/^\d{8}$/.test(dt)) dt = dt.slice(0, 4) + '-' + dt.slice(4, 6) + '-' + dt.slice(6, 8);
      return {
        points: points,
        prevClose: isFinite(prevClose) && prevClose > 0 ? prevClose : points[0].price,
        date: dt
      };
    });
  }

  function fetchEmMinute(idx) {
    var url = 'https://push2.eastmoney.com/api/qt/stock/trends2/get?secid=' + idx.em +
      '&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f52,f53,f54,f55,f56,f57,f58&iscr=0&ndays=1';
    return jsonp(url, 9000).then(function (d) {
      var data = d && d.data;
      var trends = data && data.trends;
      if (!trends || !trends.length) throw new Error('empty');
      var prevClose = parseFloat(data.preClose);
      var points = [];
      trends.forEach(function (s) {
        var p = s.split(',');
        var price = parseFloat(p[2]);
        if (!isFinite(price) || price <= 0) return;
        points.push({
          t: (p[0] || '').slice(11, 16),
          price: price,
          avg: parseFloat(p[7]),
          vol: parseFloat(p[5]) || 0
        });
      });
      if (!points.length) throw new Error('empty');
      return {
        points: points,
        prevClose: isFinite(prevClose) && prevClose > 0 ? prevClose : points[0].price,
        date: (trends[0] || '').slice(0, 10)
      };
    });
  }

  function fetchTxKline(idx, period) {
    var code = idx.txK || idx.tx;
    var url = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=' + code + ',' + period + ',,,320,qfq';
    return fetchJson(url, 9000).then(function (d) {
      var data = d && d.data;
      var arr = null;
      if (data) {
        for (var k in data) {
          if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
          var node = data[k];
          if (node && (node[period] || node['qfq' + period])) {
            arr = node[period] || node['qfq' + period];
            break;
          }
        }
      }
      if (!arr || !arr.length) throw new Error('empty');
      var rows = [];
      arr.forEach(function (r) {
        var o = parseFloat(r[1]), c = parseFloat(r[2]), h = parseFloat(r[3]), l = parseFloat(r[4]);
        if (!isFinite(o) || !isFinite(c) || !isFinite(h) || !isFinite(l)) return;
        rows.push({ d: String(r[0] || ''), o: o, c: c, h: h, l: l, v: parseFloat(r[5]) || 0 });
      });
      if (!rows.length) throw new Error('empty');
      return rows;
    });
  }

  function fetchEmKline(idx, period) {
    var klt = period === 'day' ? 101 : (period === 'week' ? 102 : 103);
    var url = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=' + idx.em +
      '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=' + klt +
      '&fqt=1&beg=0&end=20500101&lmt=320';
    return jsonp(url, 9000).then(function (d) {
      var data = d && d.data;
      var lines = data && data.klines;
      if (!lines || !lines.length) throw new Error('empty');
      var rows = [];
      lines.forEach(function (s) {
        var p = s.split(',');
        var o = parseFloat(p[1]), c = parseFloat(p[2]), h = parseFloat(p[3]), l = parseFloat(p[4]);
        if (!isFinite(o) || !isFinite(c) || !isFinite(h) || !isFinite(l)) return;
        rows.push({ d: String(p[0] || ''), o: o, c: c, h: h, l: l, v: parseFloat(p[5]) || 0 });
      });
      if (!rows.length) throw new Error('empty');
      return rows;
    });
  }

  /* ---------- 首页渲染 ---------- */
  function deltaHtml(change, pct, small) {
    var arrow = change > 0 ? '▲' : (change < 0 ? '▼' : '—');
    var sign = change > 0 ? '+' : '';
    return '<span class="arrow">' + arrow + '</span>'
      + '<span>' + sign + fmt(change) + '</span>'
      + '<span class="pct">' + sign + (isFinite(pct) ? pct.toFixed(2) : '0.00') + '%</span>';
  }

  function sparkTileHtml(sec, key, idx, quotes) {
    var it = INDEX_MAP[key];
    var cls = 'tile spark' + (sec.id === 'us' && idx === 2 ? ' wide' : '');
    var m = state.minuteMap[key];
    var q = quotes[key];
    var price = null, prev = null, change = 0, pct = 0;
    if (q) {
      price = q.price; prev = q.prevClose; change = q.change; pct = q.pct;
    } else if (m && m.points && m.points.length) {
      var pts = m.points;
      price = pts[pts.length - 1].price;
      prev = (isFinite(m.prevClose) && m.prevClose > 0) ? m.prevClose : pts[0].price;
      change = price - prev;
      pct = prev ? change / prev * 100 : 0;
    }
    var head = '<div class="t-name"><span class="t-cn">' + it.name + '</span><span class="t-code">' + it.code + '</span></div>';
    var chart = '<div class="t-spark-wrap"><canvas class="t-spark" data-key="' + key + '"></canvas></div>';
    if (price == null) {
      return '<div class="' + cls + ' na" data-key="' + key + '">' + head + chart
        + '<div class="t-delta">暂无数据</div></div>';
    }
    var dir = change > 0 ? 'up' : (change < 0 ? 'down' : 'flat');
    return '<div class="' + cls + ' ' + dir + '" data-key="' + key + '">' + head + chart
      + '<div class="t-delta">' + deltaHtml(change, pct) + '</div></div>';
  }

  function tileHtml(sec, key, idx, quotes) {
    if (state.mode === 'chart') return sparkTileHtml(sec, key, idx, quotes);
    var it = INDEX_MAP[key];
    var cls = 'tile' + (sec.id === 'us' && idx === 2 ? ' wide' : '');
    var q = quotes[key];
    var head = '<div class="t-name"><span class="t-cn">' + it.name + '</span><span class="t-code">' + it.code + '</span></div>';
    if (!q) {
      return '<div class="' + cls + ' na" data-key="' + key + '">' + head
        + '<div class="t-price">--</div><div class="t-delta">暂无数据</div></div>';
    }
    var dir = q.change > 0 ? 'up' : (q.change < 0 ? 'down' : 'flat');
    return '<div class="' + cls + ' ' + dir + '" data-key="' + key + '">' + head
      + '<div class="t-price">' + fmt(q.price) + '</div>'
      + '<div class="t-delta">' + deltaHtml(q.change, q.pct) + '</div></div>';
  }

  /* 首页小分时图 */
  function drawSpark(canvas, d) {
    var wrap = canvas.parentNode;
    var w = Math.max(40, wrap.clientWidth);
    var h = Math.max(24, wrap.clientHeight);
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!d || !d.points || !d.points.length) {
      ctx.strokeStyle = '#e4e4e8';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(2, h / 2);
      ctx.lineTo(w - 2, h / 2);
      ctx.stroke();
      return;
    }
    var pts = d.points, n = pts.length;
    var prev = (isFinite(d.prevClose) && d.prevClose > 0) ? d.prevClose : pts[0].price;
    var min = prev, max = prev, i;
    for (i = 0; i < n; i++) {
      if (pts[i].price < min) min = pts[i].price;
      if (pts[i].price > max) max = pts[i].price;
    }
    var span = max - min;
    if (span <= 0) span = Math.abs(max) * 0.01 || 1;
    min -= span * 0.08;
    max += span * 0.08;
    var padX = 2, padY = 4;
    var pw = w - padX * 2, ph = h - padY * 2;
    function X(k) { return padX + (n <= 1 ? pw / 2 : pw * k / (n - 1)); }
    function Y(v) { return padY + (max - v) / (max - min) * ph; }

    // 昨收基准线
    var py = Math.round(Y(prev)) + 0.5;
    ctx.strokeStyle = 'rgba(0,0,0,.10)';
    ctx.setLineDash([2, 2]);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padX, py); ctx.lineTo(w - padX, py); ctx.stroke();
    ctx.setLineDash([]);

    var up = pts[n - 1].price >= prev;
    var col = up ? '#d32f2f' : '#1b8a3a';

    // 面积
    ctx.beginPath();
    ctx.moveTo(X(0), Y(pts[0].price));
    for (i = 1; i < n; i++) ctx.lineTo(X(i), Y(pts[i].price));
    ctx.lineTo(X(n - 1), padY + ph);
    ctx.lineTo(X(0), padY + ph);
    ctx.closePath();
    var g = ctx.createLinearGradient(0, padY, 0, padY + ph);
    g.addColorStop(0, up ? 'rgba(211,47,47,.22)' : 'rgba(27,138,58,.22)');
    g.addColorStop(1, up ? 'rgba(211,47,47,.02)' : 'rgba(27,138,58,.02)');
    ctx.fillStyle = g;
    ctx.fill();

    // 价格线
    ctx.beginPath();
    ctx.moveTo(X(0), Y(pts[0].price));
    for (i = 1; i < n; i++) ctx.lineTo(X(i), Y(pts[i].price));
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.3;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 最新点
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(X(n - 1), Y(pts[n - 1].price), 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSparks() {
    if (state.mode !== 'chart') return;
    var list = document.querySelectorAll('#sections canvas.t-spark');
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      drawSpark(c, state.minuteMap[c.dataset.key]);
    }
  }

  function fetchAllMinutes() {
    var keys = Object.keys(INDEX_MAP);
    return Promise.all(keys.map(function (key) {
      var idx = INDEX_MAP[key];
      var p = fetchMinuteAny(idx);
      return p.then(function (d) { state.minuteMap[key] = d; }, function () { /* 保留旧数据 */ });
    })).then(function () { drawSparks(); });
  }

  function setMode(mode) {
    mode = mode === 'chart' ? 'chart' : 'num';
    if (state.mode === mode) return;
    state.mode = mode;
    saveMode(mode);
    syncModeButtons();
    render();
    if (mode === 'chart') fetchAllMinutes();
  }

  function syncModeButtons() {
    document.querySelectorAll('#mode-switch button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });
  }

  function fmtWake(ms) {
    var d = new Date(ms);
    var now = new Date();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return hm;
    var tmr = new Date(now.getTime() + 86400000);
    if (d.getFullYear() === tmr.getFullYear() && d.getMonth() === tmr.getMonth() && d.getDate() === tmr.getDate()) return '明天 ' + hm;
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + hm;
  }

  function updateTimeText() {
    var el = $('update-time');
    if (!el) return;
    var info = state.lastOk ? '更新于 ' + hhmmss(state.lastOk) : '加载中…';
    if (state.polling) {
      info += ' · 盘中每 30 秒刷新';
    } else if (state.nextOpenMs) {
      info += ' · 休市不刷新，下次开盘 ' + fmtWake(state.nextOpenMs) + ' 自动更新';
    } else if (state.lastOk) {
      info += ' · 休市不自动刷新';
    }
    el.textContent = info;
  }

  function render() {
    var quotes = mergedQuotes();
    var html = SECTIONS.map(function (sec) {
      var st = marketStatus(sec, quotes);
      var tiles = sec.items.map(function (key, i) { return tileHtml(sec, key, i, quotes); }).join('');
      return '<section class="sec">'
        + '<div class="sec-head"><span class="sec-title">' + sec.title + '</span>'
        + '<span class="sec-status ' + st.cls + '">' + st.text + '</span></div>'
        + '<div class="grid">' + tiles + '</div>'
        + '</section>';
    }).join('');
    $('sections').innerHTML = html;
    if (state.mode === 'chart') drawSparks();
    updateTimeText();
  }

  function showError(msg) {
    var bar = $('error-bar');
    if (!msg) { bar.classList.add('hidden'); return; }
    bar.textContent = msg;
    bar.classList.remove('hidden');
  }

  /* ---------- 刷新调度 ---------- */
  function stopTimer() {
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
  }

  function schedule() {
    stopTimer();
    if (document.hidden) return;
    var quotes = mergedQuotes();
    var active = SECTIONS.some(function (sec) { return sectionActive(sec, quotes); });
    state.polling = active;
    if (active) {
      state.nextOpenMs = null;
      state.timer = setTimeout(load, REFRESH_MS);
    } else {
      var delay = msToAnyOpen();
      if (delay != null) {
        delay = Math.max(1000, delay);
        state.nextOpenMs = Date.now() + delay;
        state.timer = setTimeout(load, delay);
      } else {
        state.nextOpenMs = null;
      }
    }
    updateTimeText();
  }

  function load() {
    if (state.loading) return;
    state.loading = true;
    $('btn-refresh').disabled = true;
    $('btn-detail-refresh').disabled = true;
    stopTimer();

    var pTx = fetchTx().then(function (q) { return { ok: true, q: q }; }, function (e) { return { ok: false, err: e }; });
    var pEm = firstOk(fetchEm(), fetchCnbcQuotes()).then(function (q) { return { ok: true, q: q }; }, function (e) { return { ok: false, err: e }; });

    Promise.all([pTx, pEm]).then(function (res) {
      var tx = res[0], em = res[1];
      if (tx.ok) state.txQuotes = tx.q;
      if (em.ok) state.emQuotes = em.q;
      if (tx.ok || em.ok) state.lastOk = new Date();

      var failed = [];
      if (!tx.ok) failed.push('美股/中国');
      if (!em.ok) failed.push('日本·韩国');
      if (failed.length) {
        var msg = failed.join('、') + ' 行情更新失败，请检查网络后点右上角「刷新」重试';
        if (state.lastOk) msg += '（当前显示的是 ' + hhmmss(state.lastOk) + ' 的数据）';
        showError(msg);
      } else {
        showError('');
      }
      render();
      if (detail.key) {
        updateDetailQuote();
        loadDetail();
      }
      if (state.mode === 'chart') return fetchAllMinutes();
    }).then(function () {
      state.loading = false;
      $('btn-refresh').disabled = false;
      $('btn-detail-refresh').disabled = false;
      schedule();
    });
  }

  /* ---------- 详情页 ---------- */
  function setTabActive(tab) {
    document.querySelectorAll('#chart-tabs button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
  }

  function setLoading(on) {
    $('chart-loading').classList.toggle('hidden', !on);
  }

  function showMsg(msg) {
    var el = $('chart-msg');
    if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function renderLegend(html) {
    $('chart-legend').innerHTML = html || '';
  }

  function updateDetailQuote() {
    if (!detail.key) return;
    var idx = INDEX_MAP[detail.key];
    var q = mergedQuotes()[detail.key];
    var price, change, pct, high, low, prev;
    if (q) {
      price = q.price; change = q.change; pct = q.pct; high = q.high; low = q.low; prev = q.prevClose;
    } else if (detail.minute && detail.minute.points.length) {
      var pts = detail.minute.points;
      price = pts[pts.length - 1].price;
      prev = (isFinite(detail.minute.prevClose) && detail.minute.prevClose > 0) ? detail.minute.prevClose : pts[0].price;
      change = price - prev;
      pct = prev ? change / prev * 100 : 0;
      high = low = price;
      pts.forEach(function (p) {
        if (p.price > high) high = p.price;
        if (p.price < low) low = p.price;
      });
    } else {
      return;
    }
    var box = document.querySelector('.detail-quote');
    var dir = change > 0 ? 'up' : (change < 0 ? 'down' : 'flat');
    box.className = 'detail-quote ' + dir;
    var sign = change > 0 ? '+' : '';
    var arrow = change > 0 ? '▲' : (change < 0 ? '▼' : '—');
    $('dq-price').textContent = fmt(price);
    $('dq-delta').innerHTML = '<span>' + arrow + '</span><span>' + sign + fmt(change) + '</span>'
      + '<span class="pct">' + sign + (isFinite(pct) ? pct.toFixed(2) : '0.00') + '%</span>';
    var meta = '';
    if (isFinite(high)) meta += '<span>最高 <b>' + fmt(high) + '</b></span>';
    if (isFinite(low)) meta += '<span>最低 <b>' + fmt(low) + '</b></span>';
    if (isFinite(prev)) meta += '<span>昨收 <b>' + fmt(prev) + '</b></span>';
    $('dq-meta').innerHTML = meta;
    $('detail-name').textContent = idx.name;
    $('detail-code').textContent = idx.code;
  }

  function openDetail(key) {
    if (!INDEX_MAP[key]) return;
    detail.key = key;
    detail.tab = 'minute';
    detail.minute = null;
    detail.minuteErr = false;
    detail.kline = {};
    detail.klineErr = {};
    detail.reqId++;
    setTabActive('minute');
    renderLegend('');
    showMsg('');
    setLoading(true);
    $('detail-name').textContent = INDEX_MAP[key].name;
    $('detail-code').textContent = INDEX_MAP[key].code;
    var qbox = document.querySelector('.detail-quote');
    if (qbox) qbox.className = 'detail-quote';
    clearCanvas();
    $('view-detail').classList.add('active');
    $('view-detail').setAttribute('aria-hidden', 'false');
    updateDetailQuote();
    loadDetail();
    try { history.pushState({ giDetail: key }, ''); } catch (e) {}
  }

  function closeDetailView() {
    detail.key = null;
    detail.reqId++;
    $('view-detail').classList.remove('active');
    $('view-detail').setAttribute('aria-hidden', 'true');
  }

  function backFromDetail() {
    if (!detail.key) return;
    try { history.back(); } catch (e) { closeDetailView(); }
  }

  window.addEventListener('popstate', function () {
    if (detail.key) closeDetailView();
  });

  function loadDetail() {
    if (!detail.key) return;
    var key = detail.key;
    var idx = INDEX_MAP[key];
    var reqId = ++detail.reqId;
    var tab = detail.tab;
    showMsg('');
    setLoading(true);

    if (tab === 'minute') {
      var p = fetchMinuteAny(idx);
      p.then(function (data) {
        if (reqId !== detail.reqId || detail.tab !== 'minute') return;
        if (!isFinite(data.prevClose) || data.prevClose <= 0) {
          var q = mergedQuotes()[key];
          data.prevClose = (q && q.prevClose > 0) ? q.prevClose : data.points[0].price;
        }
        detail.minute = data;
        detail.minuteErr = false;
        setLoading(false);
        updateDetailQuote();
        drawChart();
      }, function () {
        if (reqId !== detail.reqId || detail.tab !== 'minute') return;
        detail.minuteErr = true;
        setLoading(false);
        drawChart();
      });
    } else {
      var period = tab;
      var p2 = fetchKlineAny(idx, period);
      p2.then(function (rows) {
        if (reqId !== detail.reqId || detail.tab !== period) return;
        detail.kline[period] = rows;
        detail.klineErr[period] = false;
        setLoading(false);
        drawChart();
      }, function () {
        if (reqId !== detail.reqId || detail.tab !== period) return;
        detail.klineErr[period] = true;
        setLoading(false);
        drawChart();
      });
    }
  }

  function drawChart() {
    if (!detail.key) return;
    var tab = detail.tab;
    if (tab === 'minute') {
      if (detail.minute && detail.minute.points.length) {
        showMsg('');
        drawMinute();
      } else if (detail.minuteErr) {
        clearCanvas();
        renderLegend('');
        showMsg('分时数据加载失败，请点右上角「刷新」重试');
      }
    } else {
      var rows = detail.kline[tab];
      if (rows && rows.length) {
        showMsg('');
        drawKline(tab, rows);
      } else if (detail.klineErr[tab]) {
        clearCanvas();
        renderLegend('');
        showMsg((tab === 'day' ? '日K' : (tab === 'week' ? '周K' : '月K')) + ' 数据加载失败，请点右上角「刷新」重试');
      }
    }
  }

  /* ---------- Canvas 绘制 ---------- */
  function prepCanvas() {
    var canvas = $('chart-canvas');
    var box = canvas.parentNode;
    var w = Math.max(220, box.clientWidth - 8);
    var h = Math.max(180, box.clientHeight - 10);
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }

  function clearCanvas() {
    try { prepCanvas(); } catch (e) {}
  }

  function drawMinute() {
    var d = detail.minute;
    var pts = d.points;
    var n = pts.length;
    var p = prepCanvas();
    var ctx = p.ctx, w = p.w, h = p.h;
    var padL = 4, padR = 48, padT = 8, padB = 18;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var priceH = Math.floor(plotH * 0.74);
    var gap = 8;
    var volTop = padT + priceH + gap;
    var volH = plotH - priceH - gap;

    var prev = (isFinite(d.prevClose) && d.prevClose > 0) ? d.prevClose : pts[0].price;
    var min = prev, max = prev;
    var i;
    for (i = 0; i < n; i++) {
      var v = pts[i].price;
      if (v < min) min = v;
      if (v > max) max = v;
      if (isFinite(pts[i].avg) && pts[i].avg > 0) {
        if (pts[i].avg < min) min = pts[i].avg;
        if (pts[i].avg > max) max = pts[i].avg;
      }
    }
    var span = max - min;
    if (span <= 0) span = Math.abs(max) * 0.01 || 1;
    min -= span * 0.08;
    max += span * 0.08;

    function xOf(i2) { return padL + (n <= 1 ? plotW / 2 : plotW * i2 / (n - 1)); }
    function yOf(v2) { return padT + (max - v2) / (max - min) * priceH; }

    ctx.font = '10px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (i = 0; i <= 4; i++) {
      var gv = max - (max - min) * i / 4;
      var gy = Math.round(yOf(gv)) + 0.5;
      ctx.strokeStyle = '#f0f0f2';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + plotW, gy); ctx.stroke();
      ctx.fillStyle = '#9a9a9e';
      ctx.fillText(gv.toFixed(2), padL + plotW + 5, gy);
    }

    // 昨收基线
    var py = Math.round(yOf(prev)) + 0.5;
    ctx.strokeStyle = '#c8c8cc';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + plotW, py); ctx.stroke();
    ctx.setLineDash([]);

    var last = pts[n - 1].price;
    var up = last >= prev;
    var col = up ? '#d32f2f' : '#1b8a3a';

    // 成交量
    var maxVol = 0;
    for (i = 0; i < n; i++) if (pts[i].vol > maxVol) maxVol = pts[i].vol;
    if (maxVol > 0 && volH > 4) {
      var bw = Math.max(1, plotW / n * 0.68);
      for (i = 0; i < n; i++) {
        var vh = pts[i].vol / maxVol * volH;
        if (vh < 0.5) continue;
        var prevP = i > 0 ? pts[i - 1].price : prev;
        ctx.fillStyle = pts[i].price >= prevP ? 'rgba(211,47,47,.55)' : 'rgba(27,138,58,.55)';
        ctx.fillRect(xOf(i) - bw / 2, volTop + volH - vh, bw, vh);
      }
    }

    // 价格面积
    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(pts[0].price));
    for (i = 1; i < n; i++) ctx.lineTo(xOf(i), yOf(pts[i].price));
    ctx.lineTo(xOf(n - 1), padT + priceH);
    ctx.lineTo(xOf(0), padT + priceH);
    ctx.closePath();
    var grad = ctx.createLinearGradient(0, padT, 0, padT + priceH);
    grad.addColorStop(0, up ? 'rgba(211,47,47,.20)' : 'rgba(27,138,58,.20)');
    grad.addColorStop(1, up ? 'rgba(211,47,47,.02)' : 'rgba(27,138,58,.02)');
    ctx.fillStyle = grad;
    ctx.fill();

    // 价格线
    ctx.beginPath();
    ctx.moveTo(xOf(0), yOf(pts[0].price));
    for (i = 1; i < n; i++) ctx.lineTo(xOf(i), yOf(pts[i].price));
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 均价线（东方财富数据才有）
    var avgLast = 0;
    var started = false;
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      var a = pts[i].avg;
      if (!isFinite(a) || a <= 0) continue;
      avgLast = a;
      if (!started) { ctx.moveTo(xOf(i), yOf(a)); started = true; } else ctx.lineTo(xOf(i), yOf(a));
    }
    if (started) {
      ctx.strokeStyle = '#f5a623';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    // 最新价圆点
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(xOf(n - 1), yOf(last), 2.6, 0, Math.PI * 2);
    ctx.fill();

    // 时间刻度
    ctx.fillStyle = '#a0a0a4';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(pts[0].t, padL, h - 4);
    ctx.textAlign = 'center';
    ctx.fillText(pts[Math.floor((n - 1) / 2)].t, padL + plotW / 2, h - 4);
    ctx.textAlign = 'right';
    ctx.fillText(pts[n - 1].t, padL + plotW, h - 4);
    ctx.textAlign = 'left';

    var lg = '<span>最新 <b style="color:' + col + '">' + fmt(last) + '</b></span>'
      + (avgLast ? '<span><i style="background:#f5a623"></i>均价 <b>' + fmt(avgLast) + '</b></span>' : '')
      + '<span>昨收 <b>' + fmt(prev) + '</b></span>'
      + '<span>' + esc(d.date) + ' ' + esc(pts[n - 1].t) + '</span>';
    renderLegend(lg);
  }

  function drawKline(period, rows) {
    var p = prepCanvas();
    var ctx = p.ctx, w = p.w, h = p.h;
    var padL = 4, padR = 50, padT = 8, padB = 18;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var priceH = Math.floor(plotH * 0.74);
    var gap = 8;
    var volTop = padT + priceH + gap;
    var volH = plotH - priceH - gap;

    function ma(periodN) {
      var out = new Array(rows.length);
      var sum = 0;
      for (var i = 0; i < rows.length; i++) {
        sum += rows[i].c;
        if (i >= periodN) sum -= rows[i - periodN].c;
        out[i] = i >= periodN - 1 ? sum / periodN : null;
      }
      return out;
    }
    var ma5 = ma(5), ma10 = ma(10), ma20 = ma(20);
    var n = Math.min(rows.length, 70);
    var start = rows.length - n;

    var min = Infinity, max = -Infinity, i;
    for (i = start; i < rows.length; i++) {
      if (rows[i].l < min) min = rows[i].l;
      if (rows[i].h > max) max = rows[i].h;
      if (ma5[i] != null) { if (ma5[i] < min) min = ma5[i]; if (ma5[i] > max) max = ma5[i]; }
      if (ma10[i] != null) { if (ma10[i] < min) min = ma10[i]; if (ma10[i] > max) max = ma10[i]; }
      if (ma20[i] != null) { if (ma20[i] < min) min = ma20[i]; if (ma20[i] > max) max = ma20[i]; }
    }
    var span = max - min;
    if (span <= 0) span = Math.abs(max) * 0.01 || 1;
    min -= span * 0.06;
    max += span * 0.06;

    var cw = plotW / n;
    function xCenter(k) { return padL + (k + 0.5) * cw; }
    function yOf(v) { return padT + (max - v) / (max - min) * priceH; }

    ctx.font = '10px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (i = 0; i <= 4; i++) {
      var gv = max - (max - min) * i / 4;
      var gy = Math.round(yOf(gv)) + 0.5;
      ctx.strokeStyle = '#f0f0f2';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + plotW, gy); ctx.stroke();
      ctx.fillStyle = '#9a9a9e';
      ctx.fillText(gv.toFixed(2), padL + plotW + 5, gy);
    }

    // 成交量
    var maxVol = 0;
    for (i = start; i < rows.length; i++) if (rows[i].v > maxVol) maxVol = rows[i].v;
    if (maxVol > 0 && volH > 4) {
      var bw = Math.max(1, cw * 0.62);
      for (i = start; i < rows.length; i++) {
        var r0 = rows[i];
        var vh = r0.v / maxVol * volH;
        if (vh < 0.5) continue;
        ctx.fillStyle = r0.c >= r0.o ? 'rgba(211,47,47,.5)' : 'rgba(27,138,58,.5)';
        ctx.fillRect(xCenter(i - start) - bw / 2, volTop + volH - vh, bw, vh);
      }
    }

    // K 线蜡烛
    var bodyW = Math.max(2, cw * 0.62);
    for (i = start; i < rows.length; i++) {
      var r = rows[i];
      var xi = xCenter(i - start);
      var color = r.c >= r.o ? '#d32f2f' : '#1b8a3a';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(xi) + 0.5, yOf(r.h));
      ctx.lineTo(Math.round(xi) + 0.5, yOf(r.l));
      ctx.stroke();
      var yO = yOf(r.o), yC = yOf(r.c);
      var top = Math.min(yO, yC);
      var bh = Math.max(1, Math.abs(yC - yO));
      ctx.fillStyle = color;
      ctx.fillRect(xi - bodyW / 2, top, bodyW, bh);
    }

    // 均线
    function drawLine(arr, color) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      var st = false;
      for (var k = start; k < rows.length; k++) {
        var v = arr[k];
        if (v == null) continue;
        var xx = xCenter(k - start), yy = yOf(v);
        if (!st) { ctx.moveTo(xx, yy); st = true; } else ctx.lineTo(xx, yy);
      }
      ctx.stroke();
    }
    drawLine(ma5, '#f5a623');
    drawLine(ma10, '#2f6fed');
    drawLine(ma20, '#9b51e0');

    // 日期刻度
    ctx.fillStyle = '#a0a0a4';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(rows[start].d.slice(5), padL, h - 4);
    ctx.textAlign = 'center';
    ctx.fillText(rows[start + Math.floor((n - 1) / 2)].d.slice(5), padL + plotW / 2, h - 4);
    ctx.textAlign = 'right';
    ctx.fillText(rows[rows.length - 1].d.slice(5), padL + plotW, h - 4);
    ctx.textAlign = 'left';

    var li = rows.length - 1;
    var lastRow = rows[li];
    var lg = '<span>开 <b>' + fmt(lastRow.o) + '</b></span>'
      + '<span>高 <b>' + fmt(lastRow.h) + '</b></span>'
      + '<span>低 <b>' + fmt(lastRow.l) + '</b></span>'
      + '<span>收 <b>' + fmt(lastRow.c) + '</b></span>'
      + (ma5[li] != null ? '<span><i style="background:#f5a623"></i>MA5 <b>' + fmt(ma5[li]) + '</b></span>' : '')
      + (ma10[li] != null ? '<span><i style="background:#2f6fed"></i>MA10 <b>' + fmt(ma10[li]) + '</b></span>' : '')
      + (ma20[li] != null ? '<span><i style="background:#9b51e0"></i>MA20 <b>' + fmt(ma20[li]) + '</b></span>' : '')
      + '<span>' + esc(lastRow.d) + '</span>';
    renderLegend(lg);
  }

  /* ---------- 事件绑定 ---------- */
  $('sections').addEventListener('click', function (e) {
    var tile = e.target.closest ? e.target.closest('.tile[data-key]') : null;
    if (tile) openDetail(tile.dataset.key);
  });

  $('btn-detail-back').addEventListener('click', backFromDetail);

  $('chart-tabs').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-tab]') : null;
    if (!btn || !detail.key) return;
    var tab = btn.dataset.tab;
    if (detail.tab === tab) return;
    detail.tab = tab;
    setTabActive(tab);
    renderLegend('');
    showMsg('');
    clearCanvas();
    loadDetail();
  });

  $('btn-refresh').addEventListener('click', function () { load(); });
  $('btn-detail-refresh').addEventListener('click', function () {
    if (state.loading) { loadDetail(); return; }
    load();
  });

  $('mode-switch').addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('button[data-mode]') : null;
    if (btn) setMode(btn.dataset.mode);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopTimer();
    } else {
      load();
    }
  });
  window.addEventListener('online', function () {
    if (!document.hidden) load();
  });

  window.addEventListener('resize', function () {
    if (state.mode === 'chart') drawSparks();
    if (!detail.key) return;
    if (detail.tab === 'minute') { if (detail.minute) drawMinute(); }
    else if (detail.kline[detail.tab]) drawKline(detail.tab, detail.kline[detail.tab]);
  });

  var v = $('app-version');
  if (v) v.textContent = '版本 ' + APP_VERSION + ' · 修改日期 ' + APP_DATE;

  try { history.replaceState({ giHome: true }, ''); } catch (e) {}

  syncModeButtons();
  load();
})();
