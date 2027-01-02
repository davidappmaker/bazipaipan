/* 应用主逻辑 */
(function () {
  'use strict';

  // 版本号 + 修改日期：每次更新都要改这两处；sw.js 的 CACHE_NAME 版本号需与 APP_VERSION 一致
  var APP_VERSION = 'v64';
  var APP_DATE = '2027-01-02';
  var APP_SHARE_URL = 'https://davidappmaker.github.io/bazipaipan/';
  var APP_GITHUB_URL = 'https://github.com/davidappmaker/bazipaipan';

  var $ = function (id) { return document.getElementById(id); };

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  var CN_MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  // 农历中文日名，与 lunar-javascript 的 getDayInChinese() 保持一致
  var CN_LUNAR_DAYS = [
    '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
  ];
  function lunarDayLabel(day) { return CN_LUNAR_DAYS[day] || (day + '日'); }

  function lunarMonthsOf(year) {
    return LunarYear.fromYear(year).getMonths().filter(function (m) { return m.getYear() === year; })
      .map(function (m) {
        var v = m.getMonth();
        return { value: v, label: (v < 0 ? '闰' : '') + CN_MONTHS[Math.abs(v) - 1], days: m.getDayCount() };
      });
  }

  function monthDays(cal, year, month) {
    if (cal === 'solar') return new Date(year, month, 0).getDate();
    var months = lunarMonthsOf(year);
    for (var i = 0; i < months.length; i++) {
      if (months[i].value === month) return months[i].days;
    }
    return 30;
  }

  function formatDisplayDate(cal, d) {
    if (cal === 'lunar') {
      var months = lunarMonthsOf(d.year);
      var found = null;
      for (var i = 0; i < months.length; i++) if (months[i].value === d.month) found = months[i];
      return '农历：' + d.year + '年' + (found ? found.label : d.month + '月') + lunarDayLabel(d.day) + '日 ' + pad(d.hour) + ':' + pad(d.minute);
    }
    return '公历：' + d.year + '年' + d.month + '月' + d.day + '日 ' + pad(d.hour) + ':' + pad(d.minute);
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function timeStr() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  // 命例生成（保存）时间：本地时区显示，兼容老数据
  function formatCreatedAt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function nowParts() {
    var d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
  }

  // 默认显示日期：农历模式下把今天的公历换算成农历
  function defaultDisplayDate(cal) {
    var n = nowParts();
    if (cal === 'lunar') {
      var lunar = Solar.fromYmd(n.year, n.month, n.day).getLunar();
      return {
        year: lunar.getYear(), month: lunar.getMonth(), day: lunar.getDay(),
        hour: n.hour, minute: n.minute
      };
    }
    return n;
  }

  var DISPLAY_KEY = 'bazi_pwa_display_v1';
  var DISPLAY_DEFAULT = { hide: true, hideShen: true, ganShen: true, dishi: true, nayin: true, liunian: true };
  function loadDisplay() {
    var out = {};
    for (var k in DISPLAY_DEFAULT) out[k] = DISPLAY_DEFAULT[k];
    try {
      var raw = JSON.parse(localStorage.getItem(DISPLAY_KEY) || '{}');
      for (var k2 in DISPLAY_DEFAULT) if (typeof raw[k2] === 'boolean') out[k2] = raw[k2];
    } catch (e) {}
    return out;
  }
  function saveDisplay(o) {
    try { localStorage.setItem(DISPLAY_KEY, JSON.stringify(o)); } catch (e) {}
  }

  // 滚轮声音/震动开关（持久保存，避免每次进入都要重新设置）
  var FEEDBACK_KEY = 'bazi_pwa_feedback_v1';
  var FEEDBACK_DEFAULT = { sound: true, vibrate: true };
  function loadFeedback() {
    var out = {};
    for (var k in FEEDBACK_DEFAULT) out[k] = FEEDBACK_DEFAULT[k];
    try {
      var raw = JSON.parse(localStorage.getItem(FEEDBACK_KEY) || '{}');
      for (var k2 in FEEDBACK_DEFAULT) if (typeof raw[k2] === 'boolean') out[k2] = raw[k2];
    } catch (e) {}
    return out;
  }
  function saveFeedback() {
    try {
      localStorage.setItem(FEEDBACK_KEY, JSON.stringify({ sound: picker.sound, vibrate: picker.vibrate }));
    } catch (e) {}
  }
  function syncFeedbackUI() {
    var s = $('dt-sound-toggle');
    var v = $('dt-vibrate-toggle');
    if (s) {
      s.textContent = '声音：' + (picker.sound ? '开' : '关');
      s.classList.toggle('off', !picker.sound);
    }
    if (v) {
      v.textContent = '震动：' + (picker.vibrate ? '开' : '关');
      v.classList.toggle('off', !picker.vibrate);
    }
  }

  var state = {
    display: loadDisplay(),
    name: '',
    gender: 1,
    remark: '',
    category: '',
    categoryFilter: null,
    sortAsc: false,
    date: todayStr(),
    time: timeStr(),
    calendar: 'lunar',
    displayDate: defaultDisplayDate('lunar'),
    region: { name: '未知地-即北京时间', longitude: null },
    save: true,
    currentResult: null,
    currentCaseId: null,
    resultOrigin: 'input',
    taisuiYear: null,
    guanshaAge: null,
    manageMode: false,
    selected: {},
    exportSelected: {},
    searchQuery: '',
    searchOpen: false,
    confirmAction: null,
    pendingRegionIndex: 0
  };

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
  }

  /* ---------- 软件分享（系统分享 / 微信 / 一键复制地址） ---------- */
  var SHARE_TITLE = '八字排盘';
  var SHARE_TEXT = '推荐一款手机八字排盘工具：可排四柱、保存命例、导出 Word，添加到桌面离线使用。';
  function copyToClipboard(text, okMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      toast(ok ? okMsg : '复制失败，请长按地址手动复制');
    }
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, fallback);
    } else fallback();
  }
  function openShareModal() {
    var appUrl = $('share-app-url');
    var ghUrl = $('share-github-url');
    var st = $('share-status');
    if (appUrl) appUrl.value = APP_SHARE_URL;
    if (ghUrl) ghUrl.value = APP_GITHUB_URL;
    if (st) st.textContent = '';
    $('share-modal').classList.remove('hidden');
  }
  function shareToSystem() {
    var st = $('share-status');
    var data = { title: SHARE_TITLE, text: SHARE_TEXT, url: APP_SHARE_URL };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      navigator.share(data).then(function () {
        if (st) st.textContent = '已调起系统分享，可选择微信或好友发送。';
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return;
        if (st) st.textContent = '当前环境无法直接分享，请复制下方地址发送给好友。';
      });
    } else {
      if (st) st.textContent = '当前浏览器不支持直接分享，请复制下方地址，在微信中粘贴发送给好友。';
    }
  }

  /* ---------- 滚轮日期选择器 ---------- */
  var feedbackPrefs = loadFeedback();
  var picker = {
    cal: 'solar', year: 2026, month: 1, day: 1, hour: 0, minute: 0,
    sound: feedbackPrefs.sound, vibrate: feedbackPrefs.vibrate,
    timers: {}, verifyTimers: {}, touching: {}, pendingRefresh: {}
  };
  var audioCtx = null;
  var tickOsc = null;
  var tickGain = null;
  var lastTickAt = 0;
  var audioUnlocked = false;

  // 复用同一个振荡器，避免快速滑动时反复创建节点造成卡顿
  function ensureTickAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      audioCtx = new AC();
      tickOsc = audioCtx.createOscillator();
      tickGain = audioCtx.createGain();
      tickOsc.type = 'triangle';
      tickOsc.frequency.value = 1050;
      tickGain.gain.value = 0.0001;
      tickOsc.connect(tickGain);
      tickGain.connect(audioCtx.destination);
      tickOsc.start();
    }
    return true;
  }

  // 必须在用户手势里解锁音频，否则移动端首次滑动常常没声音
  function unlockAudio() {
    if (!ensureTickAudio()) return;
    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (!audioUnlocked) {
        var buf = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
        var src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(audioCtx.destination);
        src.start(0);
        src.onended = function () { try { src.disconnect(); } catch (e) {} };
        audioUnlocked = true;
      }
    } catch (e) {}
  }

  function tickSound() {
    if (!picker.sound) return;
    // 快速连续滑动时只节流声音，震动仍逐格触发
    var now = Date.now();
    if (now - lastTickAt < 45) return;
    lastTickAt = now;
    try {
      if (!ensureTickAudio()) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var t = audioCtx.currentTime;
      tickGain.gain.cancelScheduledValues(t);
      tickGain.gain.setValueAtTime(0.0001, t);
      tickGain.gain.linearRampToValueAtTime(0.14, t + 0.008);
      tickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    } catch (e) {}
  }

  function tickVibration() {
    if (!picker.vibrate) return;
    // 12ms 太轻，改为 30ms 单脉冲，手感明显但仍是一格一下
    try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) {}
  }

  function pickerToSolar(p) {
    if (p.cal === 'solar') {
      return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute };
    }
    var solar = Lunar.fromYmd(p.year, p.month, p.day).getSolar();
    return { year: solar.getYear(), month: solar.getMonth(), day: solar.getDay(), hour: p.hour, minute: p.minute };
  }

  function solarToPicker(s, cal) {
    if (cal === 'solar') {
      return { year: s.year, month: s.month, day: s.day, hour: s.hour, minute: s.minute };
    }
    var lunar = Solar.fromYmd(s.year, s.month, s.day).getLunar();
    return { year: lunar.getYear(), month: lunar.getMonth(), day: lunar.getDay(), hour: s.hour, minute: s.minute };
  }

  function clampPicker() {
    if (picker.cal === 'lunar') {
      var months = lunarMonthsOf(picker.year);
      var found = false;
      for (var i = 0; i < months.length; i++) if (months[i].value === picker.month) found = true;
      if (!found && months.length) picker.month = months[0].value;
    }
    var max = monthDays(picker.cal, picker.year, picker.month);
    if (picker.day > max) picker.day = max;
    if (picker.day < 1) picker.day = 1;
  }

  function wheelItems(key) {
    var items = [];
    var i;
    if (key === 'year') {
      for (i = 1900; i <= 2100; i++) items.push({ value: i, label: String(i) });
    } else if (key === 'month') {
      if (picker.cal === 'solar') {
        for (i = 1; i <= 12; i++) items.push({ value: i, label: i + '月' });
      } else {
        items = lunarMonthsOf(picker.year).map(function (m) { return { value: m.value, label: m.label }; });
      }
    } else if (key === 'day') {
      var max = monthDays(picker.cal, picker.year, picker.month);
      for (i = 1; i <= max; i++) items.push({ value: i, label: picker.cal === 'lunar' ? lunarDayLabel(i) : i + '日' });
    } else if (key === 'hour') {
      for (i = 0; i < 24; i++) items.push({ value: i, label: i + '时' });
    } else if (key === 'minute') {
      for (i = 0; i < 60; i++) items.push({ value: i, label: i + '分' });
    }
    return items;
  }

  // 只更新选中项附近几格的颜色/缩放，做出圆弧立体感，避免整列重绘
  function updateWheelDepth(col, idx, reset) {
    var list = col.firstElementChild;
    if (!list || !list.children.length) return;
    var max = list.children.length - 1;
    var oldFrom = reset ? 0 : (col._depthFrom || 0);
    var oldTo = reset ? max : (col._depthTo == null ? 0 : col._depthTo);
    for (var j = Math.max(0, oldFrom); j <= Math.min(max, oldTo); j++) {
      list.children[j].className = 'wheel-item';
    }
    var from = Math.max(0, idx - 3);
    var to = Math.min(max, idx + 3);
    for (var i = from; i <= to; i++) {
      list.children[i].className = 'wheel-item w' + Math.abs(i - idx);
    }
    col._depthFrom = from;
    col._depthTo = to;
  }

  function renderWheelCol(key, force) {
    var col = document.querySelector('.wheel-col[data-key="' + key + '"]');
    if (!col) return;
    var items = wheelItems(key);
    var selected = 0;
    for (var i = 0; i < items.length; i++) if (items[i].value === picker[key]) selected = i;
    // 月份停下时若日期列表与选中项都没变，不重建 DOM，避免闪动；force 用于文本识别填入时强制归位
    var sig = items.length + ':' + items.map(function (it) { return it.value + '_' + it.label; }).join(',') + '@' + selected;
    if (!force && col._sig === sig && col.firstElementChild) return;
    // 年份停下导致月份列表重建时，若选中项还是同一格，保留当前滚动位置，不跳一下
    var oldItems = col._items || [];
    var oldIdx = wheelIndex(col);
    var oldValue = oldItems[oldIdx] ? oldItems[oldIdx].value : null;
    var keepScroll = oldValue !== null && oldValue === items[selected].value && oldIdx === selected;
    col._sig = sig;
    col._items = items;
    var list = col.firstElementChild;
    if (list && list.classList && list.classList.contains('wheel-list')) {
      // 复用已有节点，月份天数变化也只是增删末尾几项，不会整列闪一下
      while (list.children.length > items.length) list.removeChild(list.lastChild);
      while (list.children.length < items.length) {
        var node = document.createElement('div');
        node.className = 'wheel-item';
        list.appendChild(node);
      }
      for (var j = 0; j < items.length; j++) {
        if (list.children[j].textContent !== items[j].label) list.children[j].textContent = items[j].label;
      }
    } else {
      col.innerHTML = '<div class="wheel-list">' + items.map(function (it) {
        return '<div class="wheel-item">' + esc(it.label) + '</div>';
      }).join('') + '</div>';
      list = col.firstElementChild;
    }
    if (!keepScroll || force) col.scrollTop = selected * 40;
    updateWheelDepth(col, selected, true);
  }

  function renderAllWheels(force) {
    ['year', 'month', 'day', 'hour', 'minute'].forEach(function (key) { renderWheelCol(key, force); });
  }

  function updatePickerPreview() {
    var el = $('dt-solar-preview');
    var s = pickerToSolar(picker);
    if (picker.cal === 'solar') {
      // 选公历时显示对应的农历
      var lunar = Solar.fromYmd(s.year, s.month, s.day).getLunar();
      el.textContent = '对应农历：' + lunar.getYear() + '年' + lunar.getMonthInChinese() + '月' + lunar.getDayInChinese() + '日';
    } else {
      // 选农历时显示对应的公历
      el.textContent = '对应公历：' + s.year + '-' + pad(s.month) + '-' + pad(s.day) + ' ' + pad(s.hour) + ':' + pad(s.minute);
    }
  }

  var ITEM_H = 40;

  function wheelIndex(col) {
    var items = col._items || [];
    if (!items.length) return 0;
    return Math.max(0, Math.min(items.length - 1, Math.round(col.scrollTop / ITEM_H)));
  }

  // 平滑吸附后强制校正一次，防止快速滑动/动画被打断时停在半格，露出空行
  function snapWheel(col, key) {
    var items = col._items || [];
    if (!items.length) return;
    var idx = wheelIndex(col);
    var target = idx * ITEM_H;
    // 以最终对齐的格子为准同步值，避免显示与选中值不一致
    if (items[idx] && picker[key] !== items[idx].value) picker[key] = items[idx].value;
    updateWheelDepth(col, idx);
    if (Math.abs(col.scrollTop - target) < 1) return;
    clearTimeout(picker.verifyTimers[key]);
    if (col.scrollTo) {
      try {
        col.scrollTo({ top: target, behavior: 'smooth' });
        picker.verifyTimers[key] = setTimeout(function () {
          if (Math.abs(col.scrollTop - target) >= 1) col.scrollTop = target;
        }, 360);
        return;
      } catch (e) {}
    }
    col.scrollTop = target;
  }

  // 依赖列正在被手指滑动时先不重绘，避免重置它的滚动位置
  function refreshColumn(key) {
    if (picker.touching[key]) { picker.pendingRefresh[key] = true; return; }
    renderWheelCol(key);
  }

  function finishWheel(col, key) {
    if (!col.isConnected) return;
    clampPicker();
    if (key === 'year') {
      refreshColumn('month');
      refreshColumn('day');
    } else if (key === 'month') {
      refreshColumn('day');
    }
    updatePickerPreview();
    snapWheel(col, key);
    // 手指滑动期间被年份联动推迟的刷新，等本列吸附完再做，避免惯性中重置滚动位置
    if (picker.pendingRefresh[key]) {
      delete picker.pendingRefresh[key];
      renderWheelCol(key);
    }
  }

  function scheduleSnap(col, key, delay) {
    clearTimeout(picker.timers[key]);
    picker.timers[key] = setTimeout(function () {
      if (picker.touching[key]) return;   // 手指还没离开，交给 touchend 再排
      finishWheel(col, key);
    }, delay == null ? 140 : delay);
  }

  function resetWheelTimers() {
    for (var k in picker.timers) clearTimeout(picker.timers[k]);
    for (var k2 in picker.verifyTimers) clearTimeout(picker.verifyTimers[k2]);
    picker.timers = {};
    picker.verifyTimers = {};
    picker.touching = {};
    picker.pendingRefresh = {};
  }

  function onWheelScroll(e) {
    if (picker.applying) return;   // 语音/文字填入时程序化滚动，不触发声音与吸附
    var col = e.currentTarget;
    var key = col.dataset.key;
    var items = col._items;
    if (!items || !items.length) return;
    // 浏览器回弹时 idx 可能越界，夹到首/末项，避免漏掉最后一格
    var idx = Math.max(0, Math.min(items.length - 1, Math.round(col.scrollTop / ITEM_H)));
    var value = items[idx].value;
    if (picker[key] !== value) {
      picker[key] = value;
      updateWheelDepth(col, idx);
      tickSound();
      tickVibration();
    }
    scheduleSnap(col, key);
  }

  function openPicker() {
    resetWheelTimers();
    var d = state.date.split('-');
    var t = state.time.split(':');
    var solar = {
      year: parseInt(d[0], 10), month: parseInt(d[1], 10), day: parseInt(d[2], 10),
      hour: parseInt(t[0], 10), minute: parseInt(t[1], 10)
    };
    picker.cal = state.calendar;
    var parts = solarToPicker(solar, picker.cal);
    picker.year = parts.year;
    picker.month = parts.month;
    picker.day = parts.day;
    picker.hour = parts.hour;
    picker.minute = parts.minute;
    clampPicker();
    document.querySelectorAll('.cal-tab').forEach(function (b) {
      b.classList.toggle('selected', b.dataset.cal === picker.cal);
    });
    $('datetime-modal').classList.remove('hidden');
    renderAllWheels();
    updatePickerPreview();
  }

  function switchCalendar(cal) {
    if (cal === picker.cal) return;
    var solar = pickerToSolar(picker);
    picker.cal = cal;
    var parts = solarToPicker(solar, cal);
    picker.year = parts.year;
    picker.month = parts.month;
    picker.day = parts.day;
    clampPicker();
    document.querySelectorAll('.cal-tab').forEach(function (b) {
      b.classList.toggle('selected', b.dataset.cal === cal);
    });
    renderAllWheels();
    updatePickerPreview();
  }

  // “当前时间”按钮：把五列滚轮直接设为当前时刻（保持当前公历/农历模式）
  function setPickerNow() {
    var parts = solarToPicker(nowParts(), picker.cal);
    picker.year = parts.year;
    picker.month = parts.month;
    picker.day = parts.day;
    picker.hour = parts.hour;
    picker.minute = parts.minute;
    clampPicker();
    resetWheelTimers();
    renderAllWheels();
    updatePickerPreview();
    tickSound();
    tickVibration();
  }

  /* ---------- 智能输入页：文本识别、对应历法对照与排盘 ---------- */
  var SMART_HINT = '未写历法默认农历；支持新历/农历、两位年份（88年/01年）、早上/下午/凌晨、申时/子时等时辰。';

  function setSmartStatus(msg, cls) {
    var el = $('smart-status');
    if (!el) return;
    el.textContent = msg;
    el.className = 'smart-status' + (cls ? ' ' + cls : '');
  }

  function lunarMonthLabel(year, month) {
    var months = lunarMonthsOf(year);
    for (var i = 0; i < months.length; i++) if (months[i].value === month) return months[i].label;
    return (month < 0 ? '闰' : '') + Math.abs(month) + '月';
  }

  function resolveSmartText(text) {
    var p = VoiceDate.parse(text, 'lunar');
    if (!p) return { error: '没识别出日期或时间，请参照下方示例重新输入' };
    var d = state.date.split('-');
    var t = state.time.split(':');
    var solarNow = {
      year: parseInt(d[0], 10), month: parseInt(d[1], 10), day: parseInt(d[2], 10),
      hour: parseInt(t[0], 10), minute: parseInt(t[1], 10)
    };
    var base = solarToPicker(solarNow, p.cal);
    var y = p.year != null ? p.year : base.year;
    var mo = p.month != null ? p.month : base.month;
    var day = p.day != null ? p.day : base.day;
    var hour = p.hour != null ? p.hour : base.hour;
    var minute = p.minute != null ? p.minute : base.minute;

    var solar;
    if (p.cal === 'lunar') {
      var months = lunarMonthsOf(y);
      var found = false;
      for (var i = 0; i < months.length; i++) if (months[i].value === mo) found = true;
      if (!found) return { error: y + '年没有' + (mo < 0 ? '闰' : '') + Math.abs(mo) + '月，请换个年份或月份' };
      if (day < 1 || day > monthDays('lunar', y, mo)) return { error: '农历日期不存在，请检查年月日' };
      var ls = Lunar.fromYmd(y, mo, day).getSolar();
      solar = { year: ls.getYear(), month: ls.getMonth(), day: ls.getDay() };
    } else {
      solar = { year: y, month: mo, day: day };
      var chk = new Date(solar.year, solar.month - 1, solar.day);
      if (chk.getFullYear() !== solar.year || chk.getMonth() !== solar.month - 1 || chk.getDate() !== solar.day) {
        return { error: '公历日期不存在，请检查年月日' };
      }
    }
    var lunar = Solar.fromYmd(solar.year, solar.month, solar.day).getLunar();
    return {
      cal: p.cal, y: y, mo: mo, day: day, hour: hour, minute: minute,
      solar: solar, lunar: lunar, shichen: p.shichen
    };
  }

  function previewSmartConvert(text) {
    var el = $('smart-convert');
    if (!el) return;
    var info = resolveSmartText(text);
    if (info.error) { el.classList.add('hidden'); return; }
    var time = pad(info.hour) + ':' + pad(info.minute);
    var suffix = info.shichen ? '（' + info.shichen + '时）' : '';
    // 农历行紧凑不空开，新历行数字右对齐；两行共用网格列，使「年/月/日/时间」逐字垂直对齐
    function lunarMonthPrefix(year, month) {
      return lunarMonthLabel(year, month).replace(/月$/, '');
    }
    var lunarRow = [
      '农历', info.lunar.getYear(), lunarMonthPrefix(info.lunar.getYear(), info.lunar.getMonth()),
      lunarDayLabel(info.lunar.getDay()), time, info.shichen ? suffix : ''
    ];
    var solarRow = [
      '新历', info.solar.year, info.solar.month, info.solar.day, time, info.shichen ? suffix : ''
    ];
    // 时辰后缀只放在对照的第二行（与旧版一致）
    if (info.cal === 'lunar') { lunarRow[5] = ''; solarRow[5] = suffix; }
    else { solarRow[5] = ''; lunarRow[5] = suffix; }
    var rows = info.cal === 'lunar' ? [lunarRow, solarRow] : [solarRow, lunarRow];
    el.innerHTML = rows.map(function (r) {
      return '<span class="cv-tag">' + esc(r[0]) + '</span>'
        + '<span class="cv-num">' + esc(r[1]) + '</span><span class="cv-unit">年</span>'
        + '<span class="cv-num">' + esc(r[2]) + '</span><span class="cv-unit">月</span>'
        + '<span class="cv-num">' + esc(r[3]) + '</span><span class="cv-unit">日</span>'
        + '<span class="cv-time">' + esc(r[4]) + (r[5] ? '<span class="cv-suffix">' + esc(r[5]) + '</span>' : '') + '</span>';
    }).join('');
    el.classList.remove('hidden');
  }

  function applySmartText(text) {
    var info = resolveSmartText(text);
    if (info.error) {
      setSmartStatus(info.error, 'err');
      return false;
    }
    state.calendar = info.cal;
    state.displayDate = {
      year: info.cal === 'lunar' ? info.y : info.solar.year,
      month: info.cal === 'lunar' ? info.mo : info.solar.month,
      day: info.cal === 'lunar' ? info.day : info.solar.day,
      hour: info.hour, minute: info.minute
    };
    state.date = info.solar.year + '-' + pad(info.solar.month) + '-' + pad(info.solar.day);
    state.time = pad(info.hour) + ':' + pad(info.minute);
    syncInputUI();
    previewSmartConvert(text);
    return true;
  }

  // 视图切换只改 DOM，不碰浏览器历史
  function setView(name) {
    ['input', 'smart', 'result', 'cases'].forEach(function (v) {
      $('view-' + v).classList.toggle('active', v === name);
    });
    if (name === 'cases') renderCases();
    var pages = document.querySelectorAll('.view.active .page');
    if (pages.length) pages[0].scrollTop = 0;
  }

  function activeViewName() {
    var a = document.querySelector('.view.active');
    return a ? a.id.replace('view-', '') : 'input';
  }

  // 视图栈：与浏览器历史一一对应，安卓系统返回手势/返回键会触发 popstate 在应用内后退，而不是直接退出
  var navStack = ['input'];

  // 前进式切换视图：入栈并压入一条浏览器历史
  function showView(name) {
    setView(name);
    if (navStack[navStack.length - 1] !== name) {
      navStack.push(name);
      try {
        history.pushState({ baziIdx: navStack.length - 1, baziView: name }, '');
      } catch (e) {}
    }
  }

  // 后退到某个视图时恢复页面状态
  function applyBackEffects(from, to) {
    if (to === 'result') {
      // 例如从结果页点“排盘界面”后再返回：结果已清空时按当前输入重算一份（不自动保存）
      if (!state.currentResult) {
        try {
          state.currentResult = Bazi.compute(currentInput());
          state.resultOrigin = 'input';
          renderResult(state.currentResult);
        } catch (e) {}
      }
    } else if (to === 'input') {
      if (from === 'smart') {
        syncInputUI();
      } else if (from === 'cases') {
        // 从命例页回到主界面：清空上一次的姓名与备注，时间恢复默认农历
        resetForNewCase();
      } else if (from === 'result') {
        // 从结果页返回输入页：保留刚输入的日期时间，但清掉关联 ID，避免下次排盘覆盖刚保存的命例
        state.currentCaseId = null;
        state.currentResult = null;
        syncInputUI();
      }
    }
  }

  // 浏览器返回（含安卓左边缘右滑 / 返回键）
  function navState(idx, view) {
    var st = { baziIdx: idx, baziView: view };
    // 根视图（输入页）所在的当前记录打上 guard 标记，作为“不直接退出”的兜底
    if (idx === 0 && view === 'input') st.guard = true;
    return st;
  }

  window.addEventListener('popstate', function (e) {
    // 弹层打开时：系统返回只关闭弹层，不离开当前页面
    var openModal = document.querySelector('.modal:not(.hidden)');
    if (openModal) {
      openModal.classList.add('hidden');
      var curIdx = navStack.length - 1;
      try { history.pushState(navState(curIdx, navStack[curIdx]), ''); } catch (err) {}
      return;
    }
    var st = e.state || {};
    var idx = typeof st.baziIdx === 'number' ? st.baziIdx : -1;
    var from = activeViewName();
    if (idx < 0) {
      // 没有标记的记录：保持当前页，补回状态，避免直接退出
      var keepIdx = navStack.length - 1;
      try { history.pushState(navState(keepIdx, navStack[keepIdx]), ''); } catch (err) {}
      return;
    }
    var to = st.baziView || navStack[idx] || 'input';
    // 已停在根页面（输入页）且历史已到最底：系统返回不退出，按“返回按钮”的规则进入命例页
    if (idx === 0 && navStack.length === 1 && !st.guard && from === 'input' && to === 'input') {
      showView('cases');
      return;
    }
    if (idx >= navStack.length) {
      navStack.push(to);
    } else {
      navStack.length = idx + 1;
      navStack[idx] = to;
    }
    if (to === from) return;
    applyBackEffects(from, to);
    setView(to);
    // 回到最底层的根记录后补回 guard 哨兵，保证下一次返回仍由应用接管
    if (idx === 0 && !st.guard && navStack.length === 1) {
      try { history.pushState(navState(0, 'input'), ''); } catch (err) {}
    }
  });

  // 返回上一页：按当前视图决定去向，供返回按钮、边缘右滑手势与系统返回共用
  function goBack() {
    if (navStack.length > 1) {
      history.back(); // 由 popstate 统一处理，确保视图栈与浏览器历史同步
      return true;
    }
    var active = document.querySelector('.view.active');
    if (active && active.id === 'view-input') {
      // 已在根页面时，输入页的返回按钮进入命例页
      showView('cases');
      return true;
    }
    return false;
  }

  /* ---------- 输入页 ---------- */
  function syncInputUI() {
    $('input-name').value = state.name;
    $('input-remark').value = state.remark;
    $('input-category').value = state.category || '';
    $('datetime-text').textContent = formatDisplayDate(state.calendar, state.displayDate);
    $('region-text').textContent = '地区：' + state.region.name;
    document.querySelectorAll('.gender-option').forEach(function (b) {
      b.classList.toggle('selected', Number(b.dataset.gender) === state.gender);
    });
    ['switch-save', 'smart-switch-save'].forEach(function (id) {
      var sw = $(id);
      if (!sw) return;
      sw.classList.toggle('on', state.save);
      sw.setAttribute('aria-checked', state.save ? 'true' : 'false');
    });
  }

  function currentInput() {
    return {
      name: state.name,
      gender: state.gender,
      remark: state.remark,
      category: state.category,
      date: state.date,
      time: state.time,
      calendar: state.calendar,
      displayDate: state.displayDate,
      region: state.region
    };
  }

  // 回到主界面准备新建命例：清空上一次的姓名与备注，时间恢复默认农历
  function resetForNewCase() {
    state.name = '';
    state.remark = '';
    state.category = '';
    state.date = todayStr();
    state.time = timeStr();
    state.calendar = 'lunar';
    state.displayDate = defaultDisplayDate('lunar');
    state.currentCaseId = null;
    state.currentResult = null;
    syncInputUI();
  }

  // 写入后回读确认，避免“提示已保存但实际没写进去”
  function persistCase(input, existingId) {
    if (existingId) {
      var ok = CaseStore.update(existingId, input);
      if (ok && CaseStore.get(existingId)) return existingId;
    }
    var id = CaseStore.add(input);
    if (id && CaseStore.get(id)) return id;
    return null;
  }

  function calculate(saveOverride) {
    var input = currentInput();
    if (!input.date || !input.time) { toast('请先选择公历时间'); return; }
    try {
      var result = Bazi.compute(input);
      state.currentResult = result;
      state.resultOrigin = 'input';
      state.taisuiYear = null;
      state.guanshaAge = null;
      var hadId = !!state.currentCaseId;
      var shouldSave = typeof saveOverride === 'boolean' ? saveOverride : state.save;
      if (shouldSave) {
        var savedId = persistCase(input, state.currentCaseId);
        if (savedId) {
          state.currentCaseId = savedId;
        } else {
          state.currentCaseId = null;
          toast('保存失败，本地存储空间可能已满');
        }
      } else {
        // 关闭保存时不再沿用旧命例 ID，避免结果页误显示“已保存”
        state.currentCaseId = null;
      }
      renderResult(result);
      showView('result');
      if (shouldSave && state.currentCaseId) toast(hadId ? '命例已更新' : '命例已保存');
    } catch (e) {
      toast('排盘失败：' + (e && e.message ? e.message : String(e)));
    }
  }

  /* ---------- 结果页 ---------- */
  function renderResult(r) {
    var info = ''
      + '<p>' + (r.input.name || '某人') + '：' + (r.input.gender === 0 ? '女士' : '男士') + '</p>'
      + '<p>出生地区：' + esc(r.input.region.name || '未知') + '</p>'
      + '<p>北京时间：' + esc(r.beijingText) + '</p>';
    if (r.correctionText) info += '<p>' + esc(r.correctionText) + '</p>';
    info += '<p>虚岁：' + esc(r.xuAge) + '岁 · 年龄：' + esc(r.ageText) + '</p>'
      + '<p>农历：' + esc(r.lunarText) + '</p>';
    var savedCase = state.currentCaseId ? CaseStore.get(state.currentCaseId) : null;
    if (savedCase) {
      info += '<p class="created-time">生成时间：' + esc(formatCreatedAt(savedCase.createdAt)) + '</p>';
    }
    info += '<p class="save-status ' + (state.currentCaseId ? 'saved' : 'unsaved') + '">'
      + (state.currentCaseId ? '✓ 已保存到命例' : '未保存到命例') + '</p>';

    var d = state.display;
    var pillars = r.pillars.map(function (p) {
      return '<div class="pillar">'
        + (d.ganShen ? '<div class="p-gan-shen">' + esc(p.ganShen) + '</div>' : '')
        + '<div class="p-gan">' + esc(p.gan) + '</div>'
        + '<div class="p-zhi">' + esc(p.zhi) + '</div>'
        + (d.hide ? '<div class="p-hide">' + esc(p.hide) + '</div>' : '')
        + (d.hideShen ? '<div class="p-hide-shen">' + esc(p.hideShen) + '</div>' : '')
        + (d.dishi ? '<div class="p-dishi">' + esc(p.dishi) + '</div>' : '')
        + (d.nayin ? '<div class="p-nayin">' + esc(p.nayin) + '</div>' : '')
        + '</div>';
    }).join('');

    var yunList = (r.yun && r.yun.list) || [];
    var firstYun = yunList[0];
    var yunIntroHtml = '<div class="yun-intro"><p>' + esc(r.yun.startText) + '</p><p>' + esc(r.yun.jiaoText) + '</p></div>';
    var yunHtml = '';

    if (d.liunian) {
      var yunCaption = firstYun
        ? '<div class="yun-caption">大运 ' + esc(firstYun.gan + firstYun.zhi) + '起 · 虚岁 ' + esc(firstYun.age) + '</div>'
        : '';

      var flowRows = [];
      function addFlowRow(label, values, cls) {
        var cells = values.map(function (v) {
          return '<td class="' + cls + '">' + esc(v == null ? '' : v) + '</td>';
        }).join('');
        flowRows.push('<tr><td class="flow-label">' + esc(label) + '</td>' + cells + '</tr>');
      }

      if (d.ganShen) addFlowRow('十神', yunList.map(function (x) { return x.shen; }), 'flow-shen');
      addFlowRow('大运', yunList.map(function (x) { return x.gan + x.zhi; }), 'flow-gan');
      if (d.dishi) addFlowRow('地势', yunList.map(function (x) { return x.dishiFull || x.dishi; }), 'flow-dishi');
      addFlowRow('虚岁', yunList.map(function (x) { return String(x.age); }), 'flow-num');
      addFlowRow('始于', yunList.map(function (x) { return String(x.year); }), 'flow-year');

      var maxLiunian = 0;
      yunList.forEach(function (x) {
        maxLiunian = Math.max(maxLiunian, (x.liunian || []).length);
      });
      for (var li = 0; li < maxLiunian; li++) {
        (function (idx) {
          addFlowRow('流年' + (idx + 1), yunList.map(function (x) {
            var ln = (x.liunian || [])[idx];
            return ln ? ln.ganzhi : '';
          }), 'flow-liunian');
        })(li);
      }

      addFlowRow('止于', yunList.map(function (x) {
        return String(x.endYear != null ? x.endYear : x.year + 9);
      }), 'flow-year');

      yunHtml = yunCaption + yunIntroHtml
        + (yunList.length
          ? '<div class="yun-scroll"><table class="yun-table yun-table-flow"><tbody>' + flowRows.join('') + '</tbody></table></div>'
          : '');
    } else {
      function classicRows(cls, key) {
        return '<tr>' + yunList.map(function (x) {
          return '<td class="' + cls + '">' + esc(x[key] == null ? '' : x[key]) + '</td>';
        }).join('') + '</tr>';
      }
      yunHtml = yunIntroHtml
        + (yunList.length
          ? '<div class="yun-scroll"><table class="yun-table"><tbody>'
            + (d.ganShen ? classicRows('yun-shen', 'shen') : '')
            + classicRows('yun-gan', 'gan')
            + classicRows('yun-zhi', 'zhi')
            + '<tr>' + yunList.map(function (x) { return '<td class="yun-num">' + pad(x.age) + '</td>'; }).join('') + '</tr>'
            + '<tr>' + yunList.map(function (x) { return '<td class="yun-num">' + String(x.year).slice(-2) + '</td>'; }).join('') + '</tr>'
            + (d.dishi ? classicRows('yun-dishi', 'dishi') : '')
            + '</tbody></table></div>'
          : '');
    }

    // 命宫始终显示；胎元仍只在开启流年时显示
    var palaceItems = [];
    if (d.liunian && r.taiyuan && r.taiyuan.ganzhi) {
      var tai = r.taiyuan;
      palaceItems.push('<div><span>胎元</span><b>' + esc(tai.ganzhi) + '</b>'
        + (tai.nayin ? '<em>（' + esc(tai.nayin) + '）</em>' : '') + '</div>');
    }
    if (r.minggong && r.minggong.ganzhi) {
      var ming = r.minggong;
      palaceItems.push('<div><span>命宫</span><b>' + esc(ming.ganzhi) + '</b>'
        + (ming.nayin ? '<em>（' + esc(ming.nayin) + '）</em>' : '') + '</div>');
    }
    var palaceHtml = palaceItems.length
      ? '<div class="palace-row' + (palaceItems.length === 1 ? ' single' : '') + '">' + palaceItems.join('') + '</div>'
      : '';

    var wuxingHtml = renderWuxing(r.wuxing);

    var taisuiHtml = renderTaisui(r);

    $('result-content').innerHTML = ''
      + '<div class="result-info">' + info + '</div>'
      + '<div class="pillars">' + pillars + '</div>'
      + yunHtml
      + palaceHtml
      + taisuiHtml
      + wuxingHtml
      + '<div class="result-remark" data-edit-remark="result">'
      + '<div class="result-remark-head"><span>备注</span><span class="result-remark-edit">点击修改</span></div>'
      + '<div class="result-remark-text' + (r.input.remark ? '' : ' empty') + '">'
      + (r.input.remark ? esc(r.input.remark) : '暂无备注，点击添加')
      + '</div></div>'
      + '<div class="result-tail">八字排盘 ' + APP_VERSION + ' · 修改日期 ' + APP_DATE + ' · 结果仅供传统文化研究参考</div>';
  }

  /* ---------- 五行数量（天干 + 地支藏干） ---------- */
  function cnNumber(n) {
    var digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
    if (n < 10) return digits[n];
    if (n === 10) return '十';
    if (n < 20) return '十' + digits[n - 10];
    var tens = Math.floor(n / 10);
    var ones = n % 10;
    return digits[tens] + '十' + (ones ? digits[ones] : '');
  }

  function renderWuxing(list) {
    if (!list || !list.length) return '';
    var clsMap = { '金': 'wx-jin', '木': 'wx-mu', '水': 'wx-shui', '火': 'wx-huo', '土': 'wx-tu' };
    return '<div class="wuxing-row">'
      + '<span class="wuxing-label">五行</span>'
      + '<span class="wuxing-items">'
      + list.map(function (w) {
        var missing = !w.count;
        return '<span class="wuxing-item ' + (clsMap[w.name] || '') + (missing ? ' wx-none' : '') + '">'
          + esc(w.name) + '<b>' + (missing ? '缺' : cnNumber(w.count)) + '</b></span>';
      }).join('')
      + '</span></div>';
  }

  /* ---------- 太岁 / 小儿关煞（同一行：虚1–12显示关煞，虚13起显示太岁） ---------- */
  function taisuiYearRange(r) {
    var cur = new Date().getFullYear();
    return { start: cur - 1, end: cur + 1, cur: cur };
  }

  function taisuiYearOf(r) {
    var range = taisuiYearRange(r);
    var y = state.taisuiYear;
    if (!y || y < range.start || y > range.end) y = range.cur;
    return y;
  }

  function guanshaRowHtml(r, age) {
    var cur = Bazi.childGuanSha(r.minggong.ganzhi, r.pillars[0].zhi, r.input.gender, age);
    if (!cur) return '';
    var items = [];
    for (var a = 1; a <= 12; a++) {
      var o = Bazi.childGuanSha(r.minggong.ganzhi, r.pillars[0].zhi, r.input.gender, a);
      items.push('<div class="gs-item' + (a === age ? ' selected' : '') + '" data-age="' + a + '" role="option" aria-selected="' + (a === age ? 'true' : 'false') + '">'
        + '<span class="gs-prefix">虚' + a + '岁 · ' + esc(o ? o.gong : '') + ' · </span>'
        + '<b class="gs-hot">' + esc(o ? o.name : '') + '</b>'
        + '</div>');
    }
    return '<div class="taisui-row">'
      + '<span class="taisui-label">关煞</span>'
      + '<span class="taisui-paren">（<span class="gs-dropdown" id="guansha-age">'
      + '<button type="button" class="gs-trigger" id="guansha-trigger" aria-haspopup="listbox" aria-expanded="false">'
      + '<span class="gs-prefix">虚' + age + '岁 · ' + esc(cur.gong) + ' · </span><b class="gs-hot">' + esc(cur.name) + '</b>'
      + '<span class="gs-arrow">▾</span>'
      + '</button>'
      + '<div class="gs-menu hidden" id="guansha-menu" role="listbox" aria-label="选择虚岁年龄">'
      + items.join('')
      + '</div>'
      + '</span>）</span>'
      + '</div>';
  }

  // 出生农历年（用于按流年推算虚岁）
  function lunarBirthYearOf(r) {
    try {
      var parts = String((r.input && r.input.date) || '').split('-');
      if (parts.length !== 3) return null;
      var s = Solar.fromYmd(parseInt(parts[0], 10), parseInt(parts[1], 10), parseInt(parts[2], 10));
      return s.getLunar().getYear();
    } catch (e) { return null; }
  }

  // 太岁自定义下拉：与关煞一致，显示虚岁 + 流年 + 太岁名（结果加粗标红）
  function taisuiRowHtml(r, year) {
    if (!r || !r.minggong || !r.minggong.ganzhi) return '';
    var range = taisuiYearRange(r);
    if (!year || year < range.start || year > range.end) year = range.cur;
    var info = Bazi.taiSuiForYear(r.minggong.ganzhi, year);
    if (!info) return '';
    var birthLunarYear = lunarBirthYearOf(r);
    function xuOf(y) { return birthLunarYear ? (y - birthLunarYear + 1) : null; }
    var curXu = xuOf(year);
    var curLabel = (curXu != null ? '虚' + curXu + '岁 · ' : '') + year + ' ' + Bazi.ganzhiOfYear(year) + '年';
    var items = [];
    for (var y = range.start; y <= range.end; y++) {
      var o = Bazi.taiSuiForYear(r.minggong.ganzhi, y);
      if (!o) continue;
      var x = xuOf(y);
      items.push('<div class="gs-item ts-item' + (y === year ? ' selected' : '') + '" data-year="' + y + '" role="option" aria-selected="' + (y === year ? 'true' : 'false') + '">'
        + '<span class="gs-prefix">' + (x != null ? '虚' + x + '岁 · ' : '') + y + ' ' + esc(Bazi.ganzhiOfYear(y)) + '年 · </span>'
        + '<b class="gs-hot">' + esc(o.name) + '</b>'
        + '</div>');
    }
    return '<div class="taisui-row">'
      + '<span class="taisui-label">太岁</span>'
      + '<span class="taisui-paren">（<span class="gs-dropdown" id="taisui-year">'
      + '<button type="button" class="gs-trigger" id="taisui-trigger" aria-haspopup="listbox" aria-expanded="false">'
      + '<span class="gs-prefix">' + esc(curLabel) + ' · </span><b class="gs-hot">' + esc(info.name) + '</b>'
      + '<span class="gs-arrow">▾</span>'
      + '</button>'
      + '<div class="gs-menu hidden" id="taisui-menu" role="listbox" aria-label="选择流年年份">'
      + items.join('')
      + '</div>'
      + '</span>）</span>'
      + '</div>';
  }

  function renderTaisui(r) {
    if (!r || !r.minggong || !r.minggong.ganzhi) return '';
    var xu = r.xuAge;
    if (xu >= 1 && xu <= 12 && r.pillars && r.pillars[0]) {
      var age = state.guanshaAge;
      if (!age || age < 1 || age > 12) age = xu;
      var html = guanshaRowHtml(r, age);
      if (html) return html;
    }
    return taisuiRowHtml(r, taisuiYearOf(r));
  }

  /* ---------- 命例页 ---------- */
  function refreshCategoryOptions() {
    var dl = $('category-options');
    if (!dl) return;
    dl.innerHTML = CaseStore.categories().map(function (c) {
      return '<option value="' + esc(c) + '"></option>';
    }).join('');
  }

  function renderCategoryBar() {
    var bar = $('category-bar');
    var all = CaseStore.list();
    bar.classList.toggle('hidden', all.length === 0);
    if (!all.length) { bar.innerHTML = ''; return; }
    var chips = [{ label: '全部', value: null }];
    CaseStore.categories().forEach(function (c) { chips.push({ label: c, value: c }); });
    var hasUncategorized = all.some(function (c) { return !c.category; });
    if (hasUncategorized) chips.push({ label: '未分类', value: '' });
    // 当前筛选已不存在时回到全部
    if (state.categoryFilter !== null && !chips.some(function (x) { return x.value === state.categoryFilter; })) {
      state.categoryFilter = null;
    }
    bar.innerHTML = chips.map(function (x) {
      var on = state.categoryFilter === x.value;
      return '<button type="button" class="category-chip' + (on ? ' selected' : '') + '" data-cat="'
        + esc(x.value === null ? '__all__' : x.value) + '">' + esc(x.label) + '</button>';
    }).join('');
  }

  function visibleCases() {
    var all = CaseStore.list();
    if (state.sortAsc) all = all.slice().reverse();
    if (state.categoryFilter !== null) {
      all = all.filter(function (c) { return (c.category || '') === state.categoryFilter; });
    }
    var q = String(state.searchQuery || '').trim().toLowerCase();
    if (!q) return all;
    return all.filter(function (c) {
      var lunar = (c.calendar === 'lunar' && c.displayDate && c.displayDate.year)
        ? formatDisplayDate('lunar', c.displayDate) : '';
      var fields = [c.name, c.remark, c.category, c.date, c.time, (c.region && c.region.name), lunar];
      for (var i = 0; i < fields.length; i++) {
        if (String(fields[i] || '').toLowerCase().indexOf(q) !== -1) return true;
      }
      return false;
    });
  }

  function renderCases() {
    var cases = visibleCases();
    var listEl = $('cases-list');
    renderCategoryBar();
    refreshCategoryOptions();
    $('cases-empty').classList.toggle('hidden', cases.length > 0);
    var searching = !!String(state.searchQuery || '').trim();
    var filtering = state.categoryFilter !== null;
    $('cases-empty-title').textContent = searching || filtering ? '没有找到匹配的命例' : '还没有保存任何命例';
    $('cases-empty-sub').textContent = searching ? '试试其他姓名、备注或日期关键词'
      : (filtering ? '当前分类下没有命例，试试“全部”' : '在排盘界面打开“保存此八字”后排盘即可保存');
    $('btn-empty-to-input').classList.toggle('hidden', searching || filtering);
    listEl.classList.toggle('manage-mode', state.manageMode);
    $('btn-manage-cases').textContent = state.manageMode ? '完成' : '管理';
    $('btn-sort-cases').textContent = state.sortAsc ? '排序↑' : '排序↓';
    $('btn-sort-cases').title = state.sortAsc ? '当前：最早在前，点击改为最新在前' : '当前：最新在前，点击改为最早在前';
    $('case-toolbar').classList.toggle('hidden', !state.manageMode);
    $('cases-footer').classList.toggle('hidden', state.manageMode);
    // 在具体分类下，删除只移出分类，命例仍保留在“全部”中
    var inNamedCategory = state.categoryFilter !== null && state.categoryFilter !== '';
    $('btn-delete-selected').textContent = inNamedCategory ? '批量移出' : '批量删除';
    $('btn-delete-selected').classList.toggle('danger', !inNamedCategory);

    listEl.innerHTML = cases.map(function (c, index) {
      var selected = !!state.selected[c.id];
      var meta = (c.calendar === 'lunar' && c.displayDate && c.displayDate.year)
        ? formatDisplayDate('lunar', c.displayDate)
        : '公历：' + c.date + ' ' + c.time;
      var cat = String(c.category || '').trim();
      return '<div class="case-item' + (selected ? ' selected' : '') + '" data-id="' + esc(c.id) + '">'
        + '<input type="checkbox" class="case-check" ' + (selected ? 'checked' : '') + ' data-id="' + esc(c.id) + '" aria-label="选择命例">'
        + '<div class="case-main" data-open="' + esc(c.id) + '">'
        + '<div class="case-meta">'
        + '<span class="case-index">' + (Number(c.seq) > 0 ? Number(c.seq) : index + 1) + '</span>'
        + '<span class="case-name">' + esc(c.name || '未命名') + '</span>'
        + (cat ? '<span class="case-cat" title="' + esc(cat) + '">' + esc(cat) + '</span>' : '')
        + '<span class="case-gender">' + (c.gender === 0 ? '女' : '男') + '</span>'
        + '<span class="case-time">' + esc(meta) + '</span>'
        + '</div>'
        + '<div class="case-remark' + (c.remark ? '' : ' empty') + '" data-edit-remark="' + esc(c.id) + '">'
        + (c.remark ? '<span class="remark-tag">备注</span>' + esc(c.remark) : '点击添加备注')
        + '</div>'
        + (c.createdAt ? '<div class="case-created">生成时间：' + esc(formatCreatedAt(c.createdAt)) + '</div>' : '')
        + '</div>'
        + '<button type="button" class="case-edit" data-edit-case="' + esc(c.id) + '">修改</button>'
        + (inNamedCategory
          ? '<button type="button" class="case-edit" data-unassign="' + esc(c.id) + '">移出</button>'
          : '<button type="button" class="case-del" data-del="' + esc(c.id) + '">删除</button>')
        + '</div>';
    }).join('');
  }

  function openCase(id) {
    var c = CaseStore.get(id);
    if (!c) { toast('命例不存在'); return; }
    state.name = c.name || '';
    state.gender = c.gender;
    state.remark = c.remark || '';
    state.category = c.category || '';
    state.date = c.date;
    state.time = c.time;
    state.calendar = c.calendar === 'lunar' ? 'lunar' : 'solar';
    if (c.displayDate && c.displayDate.year) {
      state.displayDate = c.displayDate;
    } else {
      var dd = c.date.split('-');
      var tt = c.time.split(':');
      state.displayDate = {
        year: parseInt(dd[0], 10), month: parseInt(dd[1], 10), day: parseInt(dd[2], 10),
        hour: parseInt(tt[0], 10), minute: parseInt(tt[1], 10)
      };
    }
    state.region = c.region || { name: '未知地-即北京时间', longitude: null };
    state.currentCaseId = id;
    state.resultOrigin = 'cases';
    state.taisuiYear = null;
    syncInputUI();
    try {
      var r = Bazi.compute(currentInput());
      state.currentResult = r;
      renderResult(r);
      showView('result');
    } catch (e) { toast('排盘失败：' + e.message); }
  }

  var remarkTarget = null;

  function openRemarkEditor(target) {
    remarkTarget = target;
    var current = '';
    if (target === 'result') {
      current = state.remark || '';
      $('remark-dialog-title').textContent = '修改备注';
    } else {
      var c = CaseStore.get(target);
      current = c ? (c.remark || '') : '';
      $('remark-dialog-title').textContent = '修改命例备注';
    }
    $('remark-input').value = current;
    $('remark-modal').classList.remove('hidden');
    setTimeout(function () { $('remark-input').focus(); }, 50);
  }

  function saveRemark() {
    var value = $('remark-input').value.trim();
    if (remarkTarget === 'result') {
      state.remark = value;
      if (state.currentCaseId) CaseStore.update(state.currentCaseId, { remark: value });
      if (state.currentResult) {
        state.currentResult.input.remark = value;
        renderResult(state.currentResult);
      }
      toast('备注已更新');
    } else if (remarkTarget) {
      var ok = CaseStore.update(remarkTarget, { remark: value });
      if (ok) {
        if (state.currentCaseId === remarkTarget) {
          state.remark = value;
          if (state.currentResult) {
            state.currentResult.input.remark = value;
            renderResult(state.currentResult);
          }
        }
        renderCases();
        toast('备注已保存');
      } else {
        toast('保存失败');
      }
    }
    $('remark-modal').classList.add('hidden');
    remarkTarget = null;
  }

  var editCaseTarget = null;
  var editCaseGender = 1;

  function openCaseEditor(id) {
    var c = CaseStore.get(id);
    if (!c) { toast('命例不存在'); return; }
    editCaseTarget = id;
    editCaseGender = c.gender === 0 ? 0 : 1;
    $('case-edit-name').value = c.name || '';
    $('case-edit-category').value = c.category || '';
    refreshCategoryOptions();
    document.querySelectorAll('#case-edit-gender .gender-option').forEach(function (b) {
      b.classList.toggle('selected', Number(b.dataset.gender) === editCaseGender);
    });
    $('case-edit-modal').classList.remove('hidden');
    setTimeout(function () { $('case-edit-name').focus(); }, 50);
  }

  function saveCaseEdit() {
    if (!editCaseTarget) return;
    var name = $('case-edit-name').value.trim();
    var category = $('case-edit-category').value.trim();
    var ok = CaseStore.update(editCaseTarget, { name: name, gender: editCaseGender, category: category });
    if (!ok) { toast('保存失败'); return; }
    // 性别影响大运顺逆：若当前结果页正显示该命例，重新排盘
    if (state.currentCaseId === editCaseTarget) {
      state.name = name;
      state.category = category;
      state.gender = editCaseGender;
      if (state.currentResult) {
        try {
          var r = Bazi.compute(currentInput());
          state.currentResult = r;
          renderResult(r);
        } catch (e) {}
      }
    }
    renderCases();
    $('case-edit-modal').classList.add('hidden');
    editCaseTarget = null;
    toast('命例已更新');
  }

  function openBatchCategory() {
    var ids = selectedIds();
    if (!ids.length) { toast('请先勾选命例'); return; }
    $('category-modal-note').textContent = '将选中的 ' + ids.length + ' 条命例设为同一分类';
    $('batch-category').value = '';
    refreshCategoryOptions();
    $('category-modal').classList.remove('hidden');
  }

  function applyBatchCategory(value) {
    var ids = selectedIds();
    if (!ids.length) { toast('请先勾选命例'); return; }
    var n = 0;
    ids.forEach(function (id) { if (CaseStore.update(id, { category: value })) n++; });
    state.selected = {};
    renderCases();
    $('category-modal').classList.add('hidden');
    toast(value ? ('已将 ' + n + ' 条命例归入「' + value + '」') : ('已清除 ' + n + ' 条命例的分类'));
  }

  function unassignCases(ids) {
    var n = 0;
    ids.forEach(function (id) { if (CaseStore.update(id, { category: '' })) n++; });
    state.selected = {};
    renderCases();
    toast('已移出 ' + n + ' 条命例，仍保留在“全部”中');
  }

  function categoryName() {
    return state.categoryFilter === '' ? '未分类' : String(state.categoryFilter || '');
  }

  function askConfirm(title, message, action) {
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    state.confirmAction = action;
    $('confirm-modal').classList.remove('hidden');
  }

  function selectedIds() {
    return Object.keys(state.selected).filter(function (k) { return state.selected[k]; });
  }

  function exportResults(inputs, baseName) {
    var results = [];
    for (var i = 0; i < inputs.length; i++) {
      try { results.push(Bazi.compute(inputs[i])); }
      catch (e) { toast('第 ' + (i + 1) + ' 例计算失败'); }
    }
    if (!results.length) return;
    WordExport.exportWord(results, baseName, state.display).then(function (ok) {
      toast(ok ? 'Word 已导出' : '导出失败');
    }).catch(function () { toast('导出失败'); });
  }

  /* ---------- 导出命例选择 ---------- */
  function openExportModal() {
    var cases = CaseStore.list();
    if (!cases.length) { toast('没有可导出的命例'); return; }
    state.exportSelected = {};
    cases.forEach(function (c) { state.exportSelected[c.id] = true; });
    renderExportList();
    $('export-modal').classList.remove('hidden');
  }

  function renderExportList() {
    var cases = CaseStore.list();
    $('export-list').innerHTML = cases.map(function (c) {
      var meta = (c.calendar === 'lunar' && c.displayDate && c.displayDate.year)
        ? formatDisplayDate('lunar', c.displayDate) : '公历：' + c.date + ' ' + c.time;
      return '<label class="export-item">'
        + '<input type="checkbox" class="export-check" data-id="' + esc(c.id) + '"'
        + (state.exportSelected[c.id] ? ' checked' : '') + '>'
        + '<span class="export-item-main">'
        + '<span class="export-item-name">' + esc(c.name || '未命名') + '（' + (c.gender === 0 ? '女' : '男') + '）</span>'
        + '<span class="export-item-time">' + esc(meta) + '</span>'
        + '</span></label>';
    }).join('');
  }

  function selectedExportIds() {
    return Object.keys(state.exportSelected).filter(function (k) { return state.exportSelected[k]; });
  }

  function doExportSelected() {
    var ids = selectedExportIds();
    if (!ids.length) { toast('请先选择要导出的命例'); return; }
    var inputs = ids.map(function (id) { return CaseStore.get(id); }).filter(Boolean);
    if (!inputs.length) { toast('命例不存在'); return; }
    $('export-modal').classList.add('hidden');
    exportResults(inputs, '八字命例_共' + inputs.length + '例');
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    $('btn-input-back').onclick = goBack;
    $('btn-goto-cases').onclick = function () { state.currentCaseId = null; showView('cases'); };
    $('btn-share-app').onclick = openShareModal;
    $('btn-share-system').onclick = shareToSystem;
    $('btn-share-copy-app').onclick = function () { copyToClipboard(APP_SHARE_URL, '软件地址已复制'); };
    $('btn-share-copy-github').onclick = function () { copyToClipboard(APP_GITHUB_URL, 'GitHub 地址已复制'); };
    $('btn-result-back').onclick = goBack;
    $('btn-result-to-input').onclick = function () {
      // 返回输入页保留刚输入的日期时间，只清关联避免覆盖
      state.currentCaseId = null;
      state.currentResult = null;
      syncInputUI();
      showView('input');
    };
    $('btn-cases-back').onclick = goBack;
    $('btn-empty-to-input').onclick = function () { resetForNewCase(); showView('input'); };

    $('input-name').oninput = function () { state.name = this.value; };
    $('input-remark').oninput = function () { state.remark = this.value; };
    $('input-category').oninput = function () { state.category = this.value.trim(); };

    document.querySelectorAll('.gender-option').forEach(function (b) {
      b.onclick = function () {
        state.gender = Number(this.dataset.gender);
        syncInputUI();
      };
    });

    $('switch-save').onclick = function () {
      state.save = !state.save;
      syncInputUI();
    };
    $('smart-switch-save').onclick = function () {
      state.save = !state.save;
      syncInputUI();
    };

    $('btn-pick-datetime').onclick = function () { unlockAudio(); openPicker(); };
    $('btn-quick-voice').onclick = function () { syncInputUI(); showView('smart'); };

    $('btn-smart-back').onclick = function () { goBack(); };
    $('btn-smart-home').onclick = function () {
      if (navStack.length > 1) goBack();
      else { setView('input'); syncInputUI(); }
    };
    $('btn-smart-clear').onclick = function () {
      $('smart-text').value = '';
      $('smart-convert').classList.add('hidden');
      setSmartStatus(SMART_HINT);
      $('smart-text').focus();
    };
    function smartSubmit() {
      var txt = $('smart-text').value.trim();
      if (!txt) { setSmartStatus('请先输入日期时间', 'err'); return; }
      if (!applySmartText(txt)) return;
      calculate();
    }
    $('btn-smart-apply').onclick = smartSubmit;
    $('smart-text').addEventListener('input', function () { previewSmartConvert(this.value); });
    $('smart-text').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); smartSubmit(); }
    });
    document.querySelectorAll('.cal-tab').forEach(function (b) {
      b.onclick = function () { switchCalendar(this.dataset.cal); };
    });
    $('btn-datetime-now').onclick = function () { unlockAudio(); setPickerNow(); };
    $('dt-sound-toggle').onclick = function () {
      picker.sound = !picker.sound;
      saveFeedback();
      syncFeedbackUI();
      if (picker.sound) { unlockAudio(); tickSound(); }
    };
    $('dt-vibrate-toggle').onclick = function () {
      picker.vibrate = !picker.vibrate;
      saveFeedback();
      syncFeedbackUI();
      if (picker.vibrate) tickVibration();
    };
    document.querySelectorAll('.wheel-col').forEach(function (col) {
      var key = col.dataset.key;
      col.addEventListener('scroll', onWheelScroll, { passive: true });
      col.addEventListener('touchstart', function () {
        picker.touching[key] = true;
        clearTimeout(picker.timers[key]);
        unlockAudio();
      }, { passive: true });
      var onTouchEnd = function () {
        picker.touching[key] = false;
        // 手指离开后惯性滚动还会继续，由后续 scroll 事件不断推迟吸附；
        // 之前推迟的联动刷新在吸附完成后再执行，防止月份列闪跳
        scheduleSnap(col, key, 60);
      };
      col.addEventListener('touchend', onTouchEnd, { passive: true });
      col.addEventListener('touchcancel', onTouchEnd, { passive: true });
      if ('onscrollend' in window) {
        col.addEventListener('scrollend', function () { scheduleSnap(col, key, 20); });
      }
    });
    $('btn-datetime-confirm').onclick = function () {
      // 以每列当前实际停在的格子为准，避免滚动事件滞后导致刚选的年份没被应用
      ['year', 'month', 'day', 'hour', 'minute'].forEach(function (key) {
        var col = document.querySelector('.wheel-col[data-key="' + key + '"]');
        if (!col || !col._items || !col._items.length) return;
        var idx = wheelIndex(col);
        if (col._items[idx]) picker[key] = col._items[idx].value;
      });
      resetWheelTimers();
      clampPicker();
      var s = pickerToSolar(picker);
      state.calendar = picker.cal;
      state.displayDate = {
        year: picker.year, month: picker.month, day: picker.day,
        hour: picker.hour, minute: picker.minute
      };
      state.date = s.year + '-' + pad(s.month) + '-' + pad(s.day);
      state.time = pad(s.hour) + ':' + pad(s.minute);
      syncInputUI();
      $('datetime-modal').classList.add('hidden');
    };

    $('btn-pick-region').onclick = function () {
      state.pendingRegionIndex = 0;
      renderRegionChips();
      $('picker-longitude').value = (typeof state.region.longitude === 'number') ? state.region.longitude : '';
      $('region-modal').classList.remove('hidden');
    };
    $('btn-region-confirm').onclick = function () {
      var custom = parseFloat($('picker-longitude').value);
      if (!isNaN(custom) && custom >= 70 && custom <= 140) {
        state.region = { name: '自定义东经' + custom + '°', longitude: custom };
      } else {
        var r = Bazi.REGIONS[state.pendingRegionIndex] || Bazi.REGIONS[0];
        state.region = { name: r.name, longitude: r.longitude };
      }
      syncInputUI();
      $('region-modal').classList.add('hidden');
    };

    $('btn-result-settings').onclick = function () {
      document.querySelectorAll('#settings-modal input[data-opt]').forEach(function (el) {
        el.checked = !!state.display[el.dataset.opt];
      });
      $('settings-modal').classList.remove('hidden');
    };
    $('btn-settings-save').onclick = function () {
      document.querySelectorAll('#settings-modal input[data-opt]').forEach(function (el) {
        state.display[el.dataset.opt] = el.checked;
      });
      saveDisplay(state.display);
      $('settings-modal').classList.add('hidden');
      if (state.currentResult) renderResult(state.currentResult);
      toast('显示设置已保存');
    };

    $('btn-calculate').onclick = function () { calculate(); };

    $('btn-export-current').onclick = function () {
      if (!state.currentResult) { toast('请先排盘'); return; }
      var name = state.currentResult.input.name || '八字命例';
      exportResults([currentInput()], name);
    };
    $('btn-save-current').onclick = function () {
      if (!state.currentResult) { toast('请先排盘'); return; }
      var hadId = !!state.currentCaseId;
      var id = persistCase(currentInput(), state.currentCaseId);
      if (id) {
        state.currentCaseId = id;
        renderResult(state.currentResult);
        toast(hadId ? '命例已更新' : '命例已保存');
      } else {
        state.currentCaseId = null;
        renderResult(state.currentResult);
        toast('保存失败，本地存储空间可能已满');
      }
    };

    $('btn-sort-cases').onclick = function () {
      state.sortAsc = !state.sortAsc;
      renderCases();
      toast(state.sortAsc ? '已按最早在前排列' : '已按最新在前排列');
    };
    $('btn-manage-cases').onclick = function () {
      state.manageMode = !state.manageMode;
      if (!state.manageMode) state.selected = {};
      renderCases();
    };
    $('btn-search-cases').onclick = function () {
      state.searchOpen = !state.searchOpen;
      $('search-bar').classList.toggle('hidden', !state.searchOpen);
      if (state.searchOpen) {
        $('search-input').focus();
      } else {
        state.searchQuery = '';
        $('search-input').value = '';
        renderCases();
      }
    };
    $('search-input').oninput = function () {
      state.searchQuery = this.value;
      renderCases();
    };
    $('btn-search-clear').onclick = function () {
      $('search-input').value = '';
      state.searchQuery = '';
      renderCases();
      $('search-input').focus();
    };
    $('btn-select-all').onclick = function () {
      var cases = visibleCases();
      var ids = cases.map(function (c) { return c.id; });
      var allSelected = ids.length > 0 && ids.every(function (id) { return state.selected[id]; });
      state.selected = {};
      if (!allSelected) ids.forEach(function (id) { state.selected[id] = true; });
      renderCases();
    };
    $('btn-export-selected').onclick = function () {
      var ids = selectedIds();
      if (!ids.length) { toast('请先勾选命例'); return; }
      var inputs = ids.map(function (id) { return CaseStore.get(id); }).filter(Boolean);
      exportResults(inputs, '八字命例_共' + inputs.length + '例');
    };
    $('btn-delete-selected').onclick = function () {
      var ids = selectedIds();
      if (!ids.length) { toast('请先勾选命例'); return; }
      if (state.categoryFilter !== null && state.categoryFilter !== '') {
        askConfirm('批量移出分类', '确定把选中的 ' + ids.length + ' 条命例从「' + categoryName() + '」移出吗？命例仍会保留在“全部”中。', function () {
          unassignCases(ids);
        });
      } else {
        askConfirm('批量删除', '确定删除选中的 ' + ids.length + ' 条命例吗？此操作不可恢复。', function () {
          var n = CaseStore.remove(ids);
          state.selected = {};
          renderCases();
          toast('已删除 ' + n + ' 条命例');
        });
      }
    };
    $('btn-set-category').onclick = openBatchCategory;
    $('btn-category-save').onclick = function () { applyBatchCategory($('batch-category').value.trim()); };
    $('btn-category-clear').onclick = function () { applyBatchCategory(''); };
    $('btn-export-all').onclick = openExportModal;
    $('btn-export-select-all').onclick = function () {
      CaseStore.list().forEach(function (c) { state.exportSelected[c.id] = true; });
      renderExportList();
    };
    $('btn-export-clear').onclick = function () {
      state.exportSelected = {};
      renderExportList();
    };
    $('btn-export-do').onclick = doExportSelected;
    $('export-list').addEventListener('change', function (e) {
      var box = e.target.closest ? e.target.closest('.export-check') : null;
      if (box) state.exportSelected[box.dataset.id] = box.checked;
    });
    $('btn-backup-cases').onclick = function () {
      var cases = CaseStore.list();
      if (!cases.length) { toast('没有可备份的命例'); return; }
      var blob = new Blob([CaseStore.exportJSON()], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '八字命例备份_' + todayStr() + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      toast('已备份 ' + cases.length + ' 条命例');
    };
    $('btn-import-cases').onclick = function () { $('file-import').click(); };
    $('file-import').onchange = function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        var n = CaseStore.importJSON(String(reader.result));
        renderCases();
        toast(n ? '成功导入 ' + n + ' 条命例' : '导入失败或没有有效命例');
      };
      reader.readAsText(file, 'utf-8');
      this.value = '';
    };

    document.addEventListener('click', function (e) {
      var close = e.target.closest('[data-close]');
      if (close) { $(close.dataset.close).classList.add('hidden'); return; }
      var gsTrigger = e.target.closest('#guansha-trigger');
      if (gsTrigger) {
        var tsMenu0 = $('taisui-menu');
        if (tsMenu0) tsMenu0.classList.add('hidden');
        var tsTrig0 = $('taisui-trigger');
        if (tsTrig0) tsTrig0.setAttribute('aria-expanded', 'false');
        var gsMenu = $('guansha-menu');
        if (gsMenu) {
          var nowOpen = gsMenu.classList.toggle('hidden');
          gsTrigger.setAttribute('aria-expanded', nowOpen ? 'false' : 'true');
        }
        return;
      }
      var gsItemEl = e.target.closest('.gs-item');
      if (gsItemEl && gsItemEl.dataset.age) {
        state.guanshaAge = parseInt(gsItemEl.dataset.age, 10) || 1;
        var rowEl = document.querySelector('.taisui-row');
        if (rowEl && state.currentResult) {
          var newHtml = guanshaRowHtml(state.currentResult, state.guanshaAge);
          if (newHtml) rowEl.outerHTML = newHtml;
        }
        return;
      }
      var tsTrigger = e.target.closest('#taisui-trigger');
      if (tsTrigger) {
        var gsMenu1 = $('guansha-menu');
        if (gsMenu1) gsMenu1.classList.add('hidden');
        var gsTrig1 = $('guansha-trigger');
        if (gsTrig1) gsTrig1.setAttribute('aria-expanded', 'false');
        var tsMenu = $('taisui-menu');
        if (tsMenu) {
          var tsNowOpen = tsMenu.classList.toggle('hidden');
          tsTrigger.setAttribute('aria-expanded', tsNowOpen ? 'false' : 'true');
        }
        return;
      }
      var tsItemEl = e.target.closest('.ts-item');
      if (tsItemEl) {
        state.taisuiYear = parseInt(tsItemEl.dataset.year, 10) || new Date().getFullYear();
        var rowEl2 = document.querySelector('.taisui-row');
        if (rowEl2 && state.currentResult) {
          var newHtml2 = taisuiRowHtml(state.currentResult, state.taisuiYear);
          if (newHtml2) rowEl2.outerHTML = newHtml2;
        }
        return;
      }
      var openMenu = $('guansha-menu');
      if (openMenu && !openMenu.classList.contains('hidden') && !e.target.closest('#guansha-age')) {
        openMenu.classList.add('hidden');
        var trig = $('guansha-trigger');
        if (trig) trig.setAttribute('aria-expanded', 'false');
      }
      var openTsMenu = $('taisui-menu');
      if (openTsMenu && !openTsMenu.classList.contains('hidden') && !e.target.closest('#taisui-year')) {
        openTsMenu.classList.add('hidden');
        var tsTrig = $('taisui-trigger');
        if (tsTrig) tsTrig.setAttribute('aria-expanded', 'false');
      }
      var catChip = e.target.closest('.category-chip');
      if (catChip) {
        var raw = catChip.dataset.cat;
        state.categoryFilter = raw === '__all__' ? null : raw;
        renderCases();
        return;
      }
      var remark = e.target.closest('[data-edit-remark]');
      if (remark) { openRemarkEditor(remark.dataset.editRemark); return; }
      var editCase = e.target.closest('[data-edit-case]');
      if (editCase) {
        e.stopPropagation();
        openCaseEditor(editCase.dataset.editCase);
        return;
      }
      var unassign = e.target.closest('[data-unassign]');
      if (unassign) {
        e.stopPropagation();
        var uid = unassign.dataset.unassign;
        askConfirm('移出分类', '确定把这条命例从「' + categoryName() + '」移出吗？命例仍会保留在“全部”中。', function () {
          unassignCases([uid]);
        });
        return;
      }
      var del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        var id = del.dataset.del;
        askConfirm('删除命例', '确定删除这条命例吗？此操作不可恢复。', function () {
          CaseStore.remove([id]);
          if (state.currentCaseId === id) state.currentCaseId = null;
          delete state.selected[id];
          renderCases();
          toast('已删除');
        });
        return;
      }
      var check = e.target.closest('.case-check');
      if (check) {
        state.selected[check.dataset.id] = check.checked;
        check.closest('.case-item').classList.toggle('selected', check.checked);
        return;
      }
      var open = e.target.closest('[data-open]');
      if (open) { openCase(open.dataset.open); return; }
      var chip = e.target.closest('.region-chip');
      if (chip) {
        state.pendingRegionIndex = Number(chip.dataset.index);
        renderRegionChips();
      }
    });

    $('btn-remark-save').onclick = saveRemark;
    $('btn-case-edit-save').onclick = saveCaseEdit;
    document.querySelectorAll('#case-edit-gender .gender-option').forEach(function (b) {
      b.onclick = function () {
        editCaseGender = Number(this.dataset.gender);
        document.querySelectorAll('#case-edit-gender .gender-option').forEach(function (x) {
          x.classList.toggle('selected', Number(x.dataset.gender) === editCaseGender);
        });
      };
    });
    $('btn-confirm-ok').onclick = function () {
      $('confirm-modal').classList.add('hidden');
      var fn = state.confirmAction;
      state.confirmAction = null;
      if (fn) fn();
    };

    bindSwipeBack();
  }

  // 左边缘右滑返回上一页
  function bindSwipeBack() {
    var EDGE = 40;        // 从屏幕左侧 40px 内开始
    var THRESHOLD = 70;   // 右滑超过 70px 触发返回
    var sx = 0, sy = 0, active = false, view = null, moved = false, blocked = false;

    function anyModalOpen() {
      return !!document.querySelector('.modal:not(.hidden)');
    }

    function resetView() {
      if (view) {
        view.style.transition = '';
        view.style.transform = '';
        view.style.opacity = '';
      }
      view = null;
    }

    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      var t = e.touches[0];
      if (t.clientX > EDGE) { blocked = false; return; }
      // 弹层打开时：接管手势但不返回，避免触发浏览器级边缘滑动导航
      if (anyModalOpen()) { blocked = true; active = false; return; }
      // 不在可横向滚动的表格内开始，避免与表格滑动冲突
      if (t.target.closest && t.target.closest('.yun-scroll')) { blocked = false; return; }
      blocked = false;
      sx = t.clientX;
      sy = t.clientY;
      active = true;
      moved = false;
      view = document.querySelector('.view.active');
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
      if (blocked) {
        // 弹层打开时阻止浏览器把边缘右滑当作页面导航
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (!active || !view) return;
      var t = e.touches[0];
      var dx = t.clientX - sx;
      var dy = t.clientY - sy;
      if (dx < 0) return;
      if (dx <= Math.abs(dy)) return; // 以水平滑动为主才响应
      moved = true;
      if (e.cancelable) e.preventDefault();
      var offset = Math.min(dx, window.innerWidth * 0.6);
      view.style.transition = 'none';
      view.style.transform = 'translateX(' + offset + 'px)';
      view.style.opacity = String(Math.max(0.6, 1 - dx / (window.innerWidth * 2)));
    }, { passive: false });

    document.addEventListener('touchend', function (e) {
      if (blocked) { blocked = false; return; }
      if (!active) return;
      active = false;
      if (!view) return;
      var t = e.changedTouches[0];
      var dx = t.clientX - sx;
      var dy = t.clientY - sy;
      var shouldBack = moved && dx >= THRESHOLD && dx > Math.abs(dy);
      if (shouldBack) {
        view.style.transition = 'transform .2s ease, opacity .2s ease';
        view.style.transform = 'translateX(100%)';
        var target = view;
        setTimeout(function () {
          target.style.transform = '';
          target.style.opacity = '';
          target.style.transition = '';
          goBack();
        }, 180);
      } else {
        view.style.transition = 'transform .18s ease, opacity .18s ease';
        view.style.transform = '';
        view.style.opacity = '';
        setTimeout(function () { if (view) { view.style.transition = ''; } }, 200);
      }
      view = null;
    }, { passive: true });

    document.addEventListener('touchcancel', function () {
      active = false;
      blocked = false;
      resetView();
    }, { passive: true });
  }

  function renderRegionChips() {
    $('region-list').innerHTML = Bazi.REGIONS.map(function (r, i) {
      return '<button type="button" class="region-chip' + (i === state.pendingRegionIndex ? ' selected' : '') + '" data-index="' + i + '">' + esc(r.name) + '</button>';
    }).join('');
  }

  /* ---------- 启动 ---------- */
  var versionEl = $('app-version');
  if (versionEl) versionEl.textContent = '八字排盘 · 版本 ' + APP_VERSION + ' · 修改日期 ' + APP_DATE;
  // 根历史记录 + 一条 guard 哨兵：安卓系统返回手势/返回键先在应用内生效，不会直接退出
  try {
    history.replaceState({ baziIdx: 0, baziView: 'input' }, '');
    history.pushState(navState(0, 'input'), '');
  } catch (e) {}
  syncInputUI();
  bind();
  syncFeedbackUI();
})();
