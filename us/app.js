/* 全球主要指数：美/日/韩/中，平铺卡片
 * 刷新策略：只有任一市场处于开盘时段（交易中）才每 30 秒自动刷新；休市时不自动刷新，
 *           并预约到下一次开盘时刻自动唤醒刷新一次，再进入 30 秒轮询。
 * 数据来源：腾讯行情 qt.gtimg.cn（美股、港股、A股）+ 东方财富 push2（日经、韩国KOSPI，JSONP）
 */
(function () {
  'use strict';

  var APP_VERSION = 'v3';
  var APP_DATE = '2026-12-29';
  var REFRESH_MS = 30000;

  var TX_API = 'https://qt.gtimg.cn/q=usDJI,usIXIC,usINX,sh000001,sz399001,sz399006,sh000300,sh000688,hkHSI';
  var EM_API = 'https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=100.N225,100.KS11&fields=f2,f3,f4,f12,f13,f14,f15,f16,f18,f124';

  var SECTIONS = [
    {
      id: 'us', title: '美国', tz: 'America/New_York',
      intervals: [[570, 960]],                 // 9:30 - 16:00 美东
      items: [
        { key: 'usDJI', name: '道琼斯', code: 'DJI' },
        { key: 'usIXIC', name: '纳斯达克', code: 'IXIC' },
        { key: 'usINX', name: '标普500', code: 'SPX' }
      ]
    },
    {
      id: 'jpkr', title: '日本 · 韩国', tz: 'Asia/Tokyo',   // 东京、首尔同为 UTC+9
      intervals: [[540, 930]],                 // 9:00 - 15:30
      items: [
        { key: 'N225', name: '日经225', code: 'N225' },
        { key: 'KS11', name: '韩国KOSPI', code: 'KS11' }
      ]
    },
    {
      id: 'cn', title: '中国', tz: 'Asia/Shanghai',         // 上海、香港同为 UTC+8
      intervals: [[570, 690], [780, 960]],     // 9:30-11:30 / 13:00-16:00
      items: [
        { key: 'sh000001', name: '上证指数', code: '000001' },
        { key: 'sz399001', name: '深证成指', code: '399001' },
        { key: 'sz399006', name: '创业板指', code: '399006' },
        { key: 'sh000300', name: '沪深300', code: '000300' },
        { key: 'sh000688', name: '科创50', code: '000688' },
        { key: 'hkHSI', name: '恒生指数', code: 'HSI' }
      ]
    }
  ];

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    txQuotes: {},   // 腾讯行情
    emQuotes: {},   // 东方财富行情（日韩）
    loading: false,
    timer: null,
    lastOk: null,
    polling: false,     // 当前是否处于盘中轮询
    nextOpenMs: null    // 下一次开盘自动刷新的时间戳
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

  /* 指定时区的当前挂钟时间（不依赖手机时区） */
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
      return {
        wd: o.weekday,
        mins: h * 60 + mi,
        ms: Date.UTC(y, mo - 1, d, h, mi, s)
      };
    } catch (e) { return null; }
  }

  function tzForKey(key) {
    if (key.indexOf('us') === 0) return 'America/New_York';
    if (key === 'hkHSI') return 'Asia/Hong_Kong';
    if (key.indexOf('sh') === 0 || key.indexOf('sz') === 0) return 'Asia/Shanghai';
    return 'Asia/Tokyo';
  }

  /* 腾讯行情时间：A股 "20261228161427" / 港股 "2026/12/28 18:31:02" / 美股 "2026-12-28 16:36:55"（均为当地挂钟时间） */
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

  /* 按时钟判断某市场所处阶段：open / pre / after / closed */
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

  /* 该市场当前是否真的在交易（按时钟开盘 + 行情新鲜度，节假日行情不更新则视为休市） */
  function sectionActive(sec, quotes) {
    var t = tzNow(sec.tz);
    if (!t) return false;
    if (clockOf(sec, t) !== 'open') return false;
    var hasAny = false;
    var fresh = false;
    sec.items.forEach(function (it) {
      var q = quotes[it.key];
      if (!q) return;
      hasAny = true;
      if (q.ageMs != null && q.ageMs < 30 * 60000) fresh = true;
    });
    if (hasAny) return fresh;
    return true; // 还没有数据时先按时钟判断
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

  /* 某市场下一次开盘的挂钟时间（返回相对该市场当前挂钟的毫秒延迟） */
  function msToNextOpen(sec) {
    var t = tzNow(sec.tz);
    if (!t) return null;
    var wdIdx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(t.wd); // 0=周日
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

  /* JSONP：跨域拉取东方财富行情（script 标签不受 CORS 限制） */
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
      script.src = url + '&cb=' + cb;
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

  function tileHtml(sec, it, idx, quotes) {
    var cls = 'tile' + (sec.id === 'us' && idx === 2 ? ' wide' : '');
    var q = quotes[it.key];
    var head = '<div class="t-name"><span class="t-cn">' + it.name + '</span><span class="t-code">' + it.code + '</span></div>';
    if (!q) {
      return '<div class="' + cls + ' na">' + head
        + '<div class="t-price">--</div><div class="t-delta">暂无数据</div></div>';
    }
    var dir = q.change > 0 ? 'up' : (q.change < 0 ? 'down' : 'flat');
    var arrow = q.change > 0 ? '▲' : (q.change < 0 ? '▼' : '—');
    var sign = q.change > 0 ? '+' : '';
    var pct = isFinite(q.pct) ? q.pct.toFixed(2) : '0.00';
    return '<div class="' + cls + ' ' + dir + '">' + head
      + '<div class="t-price">' + fmt(q.price) + '</div>'
      + '<div class="t-delta"><span class="arrow">' + arrow + '</span>'
      + '<span>' + sign + fmt(q.change) + '</span>'
      + '<span class="pct">' + sign + pct + '%</span></div></div>';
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
      info += ' · 盘中每 30 秒自动刷新';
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
      var tiles = sec.items.map(function (it, i) { return tileHtml(sec, it, i, quotes); }).join('');
      return '<section class="sec">'
        + '<div class="sec-head"><span class="sec-title">' + sec.title + '</span>'
        + '<span class="sec-status ' + st.cls + '">' + st.text + '</span></div>'
        + '<div class="grid">' + tiles + '</div>'
        + '</section>';
    }).join('');
    $('sections').innerHTML = html;
    updateTimeText();
  }

  function showError(msg) {
    var bar = $('error-bar');
    if (!msg) { bar.classList.add('hidden'); return; }
    bar.textContent = msg;
    bar.classList.remove('hidden');
  }

  function stopTimer() {
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
  }

  /* 安排下一次自动刷新：盘中 30 秒后刷新；休市不刷新，预约到下次开盘 */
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
    stopTimer();

    var pTx = fetchTx().then(function (q) { return { ok: true, q: q }; }, function (e) { return { ok: false, err: e }; });
    var pEm = fetchEm().then(function (q) { return { ok: true, q: q }; }, function (e) { return { ok: false, err: e }; });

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
    }).then(function () {
      state.loading = false;
      $('btn-refresh').disabled = false;
      schedule();
    });
  }

  $('btn-refresh').addEventListener('click', function () {
    load();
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

  var v = $('app-version');
  if (v) v.textContent = '版本 ' + APP_VERSION + ' · 修改日期 ' + APP_DATE;

  load();
})();
