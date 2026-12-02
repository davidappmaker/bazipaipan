/* 命例本地存储模块 */
(function (global) {
  'use strict';

  var KEY = 'bazi_pwa_cases_v1';

  function readRaw() {
    try {
      var raw = global.localStorage.getItem(KEY);
      if (!raw) return [];
      var data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch (e) {
      return [];
    }
  }

  function writeRaw(list) {
    try {
      global.localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  // 老数据没有序号时按创建时间补上；以后序号固定跟随命例，排序不再改动
  function migrateSeq() {
    var all = readRaw();
    var need = false;
    all.slice().sort(function (a, b) {
      return String(a.createdAt).localeCompare(String(b.createdAt));
    }).forEach(function (c, i) {
      if (!(Number(c.seq) > 0)) { c.seq = i + 1; need = true; }
    });
    if (need) writeRaw(all);
    return all;
  }

  function read() {
    return migrateSeq();
  }

  function write(list) {
    return writeRaw(list);
  }

  function uid() {
    return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function normalize(input) {
    return {
      id: input.id || uid(),
      name: String(input.name || '').trim(),
      gender: input.gender === 0 ? 0 : 1,
      remark: String(input.remark || '').trim(),
      category: String(input.category || '').trim().slice(0, 20),
      seq: Number(input.seq) > 0 ? Number(input.seq) : 0,
      date: String(input.date || ''),
      time: String(input.time || ''),
      calendar: input.calendar === 'lunar' ? 'lunar' : 'solar',
      displayDate: (input.displayDate && input.displayDate.year) ? {
        year: Number(input.displayDate.year),
        month: Number(input.displayDate.month),
        day: Number(input.displayDate.day),
        hour: Number(input.displayDate.hour),
        minute: Number(input.displayDate.minute)
      } : null,
      region: input.region || { name: '未知地-即北京时间', longitude: null },
      createdAt: input.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  function list() {
    return read().sort(function (a, b) {
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
  }

  function get(id) {
    var all = read();
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === id) return all[i];
    }
    return null;
  }

  function add(input) {
    var all = read();
    var item = normalize(input);
    var maxSeq = 0;
    all.forEach(function (c) { if (Number(c.seq) > maxSeq) maxSeq = Number(c.seq); });
    item.seq = maxSeq + 1;
    all.push(item);
    return write(all) ? item.id : null;
  }

  function update(id, patch) {
    var all = read();
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === id) {
        all[i] = normalize(Object.assign({}, all[i], patch, { id: id, createdAt: all[i].createdAt }));
        return write(all);
      }
    }
    return false;
  }

  function remove(ids) {
    if (!Array.isArray(ids)) ids = [ids];
    var set = {};
    ids.forEach(function (id) { set[id] = true; });
    var all = read();
    var kept = all.filter(function (item) { return !set[item.id]; });
    // 删除后剩余命例重新连续编号
    kept.sort(function (a, b) { return (Number(a.seq) || 0) - (Number(b.seq) || 0); });
    kept.forEach(function (c, i) { c.seq = i + 1; });
    return write(kept) ? (all.length - kept.length) : 0;
  }

  function clear() {
    return write([]);
  }

  // 所有已用过的分类（去重、排序），供筛选与输入联想使用
  function categories() {
    var set = {};
    read().forEach(function (c) {
      var v = String(c.category || '').trim();
      if (v) set[v] = true;
    });
    return Object.keys(set).sort(function (a, b) { return a.localeCompare(b, 'zh-CN'); });
  }

  function exportJSON() {
    return JSON.stringify({
      app: '八字排盘',
      version: 2,
      exportedAt: new Date().toISOString(),
      cases: list()
    }, null, 2);
  }

  function importJSON(text) {
    try {
      var data = JSON.parse(text);
      var incoming = Array.isArray(data) ? data : data.cases;
      if (!Array.isArray(incoming)) return 0;
      var all = read();
      var existing = {};
      var maxSeq = 0;
      all.forEach(function (c) { existing[c.id] = true; if (Number(c.seq) > maxSeq) maxSeq = Number(c.seq); });
      var added = 0;
      incoming.forEach(function (raw) {
        if (!raw || !raw.date || !raw.time) return;
        var item = normalize(raw);
        if (!item.id || existing[item.id]) item.id = uid();
        item.seq = ++maxSeq;
        all.push(item);
        added++;
      });
      return write(all) ? added : 0;
    } catch (e) {
      return 0;
    }
  }

  global.CaseStore = {
    list: list,
    get: get,
    add: add,
    update: update,
    remove: remove,
    clear: clear,
    categories: categories,
    exportJSON: exportJSON,
    importJSON: importJSON
  };
})(window);
