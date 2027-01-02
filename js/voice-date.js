/* 语音 / 文字日期时间解析：支持新历(公历)、农历、上午下午凌晨、十二时辰 */
(function (global) {
  'use strict';

  var CN_DIGIT = {
    '零': 0, '〇': 0, '○': 0, '一': 1, '壹': 1, '二': 2, '贰': 2, '两': 2,
    '三': 3, '叁': 3, '四': 4, '肆': 4, '五': 5, '伍': 5, '六': 6, '陆': 6,
    '七': 7, '柒': 7, '八': 8, '捌': 8, '九': 9, '玖': 9
  };
  var CN_MONTH_NAME = { '正': 1, '冬': 11, '腊': 12 };
  var SHICHEN_START = {
    '子': 0, '丑': 1, '寅': 3, '卯': 5, '辰': 7, '巳': 9,
    '午': 11, '未': 13, '申': 15, '酉': 17, '戌': 19, '亥': 21
  };
  var CN_MONTH_CHARS = '[一二两三四五六七八九十]';

  function cnToInt(s) {
    if (!s) return null;
    if (/^\d+$/.test(s)) return parseInt(s, 10);
    // 逐位读法，如「二零二〇」
    if (s.length > 1 && !/[十百千廿卅]/.test(s)) {
      var digits = '';
      for (var i = 0; i < s.length; i++) {
        if (CN_DIGIT[s[i]] == null) return null;
        digits += CN_DIGIT[s[i]];
      }
      return parseInt(digits, 10);
    }
    var total = 0;
    var cur = 0;
    var matched = false;
    for (var j = 0; j < s.length; j++) {
      var ch = s[j];
      if (CN_DIGIT[ch] != null) {
        cur = CN_DIGIT[ch];
        matched = true;
      } else if (ch === '十' || ch === '拾') {
        total += (cur || 1) * 10;
        cur = 0;
        matched = true;
      } else if (ch === '廿' || ch === '卅') {
        total += (ch === '廿' ? 20 : 30) + cur;
        cur = 0;
        matched = true;
      } else {
        return null;
      }
    }
    return matched ? total + cur : null;
  }

  // 两位年份补全：不超过当前年份的按 2000+（01→2001、12→2012），其余按 1900+（88→1988、98→1998）
  function expandYear(yy) {
    var curYY = new Date().getFullYear() % 100;
    return yy <= curYY ? 2000 + yy : 1900 + yy;
  }

  function normalize(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); });
    s = s.replace(/\s+/g, '');
    s = s.replace(/零晨/g, '凌晨');
    s = s.replace(/新历|阳历|公元/g, '公历');
    s = s.replace(/阴历|旧历/g, '农历');
    s = s.replace(/点整|点钟/g, '点');
    return s;
  }

  function parse(text, currentCal) {
    var t = normalize(text);
    if (!t) return null;

    var out = {
      cal: null, year: null, month: null, day: null,
      hour: null, minute: null, shichen: null, period: null, raw: String(text)
    };

    // 1. 历法：只有明确写了「新历/公历/阳历/公元」才按新历，其余一律默认农历（安卓与苹果一致）
    var hasLunarWord = /农历/.test(t);
    var hasSolarWord = /公历/.test(t);
    if (hasLunarWord && !hasSolarWord) out.cal = 'lunar';
    else if (hasSolarWord && !hasLunarWord) out.cal = 'solar';
    else if (hasSolarWord && hasLunarWord) {
      // 同时出现时以先出现者为准
      out.cal = t.indexOf('公历') < t.indexOf('农历') ? 'solar' : 'lunar';
    } else out.cal = 'lunar';
    var isLunar = out.cal === 'lunar';

    // 2. 年份：四位数字/四位中文数字，或两位数字/两位中文数字（88年→1988，01年→2001）
    var m = t.match(/(?:公历|农历)?(\d{4})年/);
    if (m) out.year = parseInt(m[1], 10);
    else {
      var mCn = t.match(/(?:公历|农历)?([零〇一二两三四五六七八九]{4})年/);
      if (mCn) out.year = cnToInt(mCn[1]);
      else {
        var m2 = t.match(/(?:公历|农历)?(\d{2})年/);
        if (m2) out.year = expandYear(parseInt(m2[1], 10));
        else {
          var m2Cn = t.match(/(?:公历|农历)?([零〇一二两三四五六七八九]{2})年/);
          if (m2Cn) {
            var yy = cnToInt(m2Cn[1]);
            if (yy != null) out.year = expandYear(yy);
          }
        }
      }
    }

    // 3. 月份：先匹配农历月名 / 闰月，再匹配数字月
    var monthMatch = null;
    var monthEnd = -1;
    var reLunarMonth = new RegExp('(闰)?(正|冬|腊|十[一二]|' + CN_MONTH_CHARS + ')月');
    if (isLunar) {
      monthMatch = t.match(reLunarMonth);
      if (monthMatch) monthEnd = t.indexOf(monthMatch[0]) + monthMatch[0].length;
      if (monthMatch) {
        var base = CN_MONTH_NAME[monthMatch[2]] || cnToInt(monthMatch[2]);
        if (base >= 1 && base <= 12) out.month = monthMatch[1] ? -base : base;
      }
    }
    if (out.month == null) {
      m = t.match(/(\d{1,2})月/);
      if (m) {
        out.month = parseInt(m[1], 10);
        monthEnd = t.indexOf(m[0]) + m[0].length;
      }
    }
    if (out.month == null) {
      m = t.match(new RegExp('(十[一二]|' + CN_MONTH_CHARS + ')月'));
      if (m) {
        out.month = cnToInt(m[1]);
        monthEnd = t.indexOf(m[0]) + m[0].length;
      }
    }
    if (out.month != null && (out.month < -12 || out.month > 12 || out.month === 0)) out.month = null;

    // 4. 日期：农历「初X / 廿X / 三十」优先（初3 这种数字写法也支持），其次带「日/号」的数字或中文数字
    m = t.match(/(初(?:[一二两三四五六七八九十]|\d{1,2})|廿[一二三四五六七八九]?|卅[一二]?|三十)[日号]?/);
    if (m) {
      var dRaw = m[1];
      if (/^初/.test(dRaw)) {
        out.day = cnToInt(dRaw.slice(1));
      } else if (/^廿/.test(dRaw)) {
        out.day = 20 + (dRaw.length > 1 ? cnToInt(dRaw.slice(1)) : 0);
      } else if (/^卅/.test(dRaw)) {
        out.day = 30 + (dRaw.length > 1 ? cnToInt(dRaw.slice(1)) : 0);
      } else {
        out.day = 30;
      }
    }
    if (out.day == null) {
      m = t.match(/(\d{1,2})[日号]/);
      if (m) out.day = parseInt(m[1], 10);
    }
    if (out.day == null) {
      m = t.match(new RegExp('(' + CN_MONTH_CHARS + '{1,3})[日号]'));
      if (m) out.day = cnToInt(m[1]);
    }
    // 月份后没有「日/号」的写法：如「9月24」「9月24下午3点」「农历二月初三申时」
    if (out.day == null && monthEnd >= 0) {
      var rest = t.slice(monthEnd);
      m = rest.match(/^(\d{1,2})(?![月点时日号])/);
      if (m) out.day = parseInt(m[1], 10);
      else {
        m = rest.match(new RegExp('^(' + CN_MONTH_CHARS + '{1,3})(?![月点时日号])'));
        if (m) out.day = cnToInt(m[1]);
      }
    }
    if (out.day != null && (out.day < 1 || out.day > 31)) out.day = null;

    // 5. 时间：数字时间优先；否则十二时辰取该时辰范围内的起始整点
    m = t.match(/(凌晨|早上|早晨|清晨|上午|中午|下午|傍晚|晚上|夜里|半夜)?(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})[点时](?:半|一刻|两刻|(\d{1,2}|[零〇一二两三四五六七八九十]{1,3})分?)?/);
    if (m) {
      var period = m[1] || '';
      var hour = cnToInt(m[2]);
      out.period = period || null;
      if (hour != null) {
        if (/下午|傍晚|晚上|夜里/.test(period) && hour < 12) hour += 12;
        else if (/中午/.test(period) && hour < 11) hour += 12;
        else if (/凌晨|早上|早晨|清晨|上午|半夜/.test(period) && hour === 12) hour = 0;
        if (hour >= 0 && hour <= 23) out.hour = hour;
      }
      var minPart = m[3];
      if (out.hour != null) {
        if (/半$/.test(m[0]) || /两刻/.test(m[0])) out.minute = 30;
        else if (/一刻/.test(m[0])) out.minute = 15;
        else if (minPart) {
          var mm = cnToInt(minPart);
          out.minute = (mm != null && mm >= 0 && mm < 60) ? mm : 0;
        } else out.minute = 0;
      }
    }
    if (out.hour == null) {
      m = t.match(/(早|晚|夜|半夜)?(子|丑|寅|卯|辰|巳|午|未|申|酉|戌|亥)时(?:辰)?/);
      if (m) {
        var prefix = m[1] || '';
        var zhi = m[2];
        out.shichen = zhi;
        // 子时：晚子时/夜子时取 23:00，其余取 00:00（当日早子时）
        out.hour = (zhi === '子' && /晚|夜/.test(prefix)) ? 23 : SHICHEN_START[zhi];
        out.minute = 0;
      }
    }

    var hasAny = out.year != null || out.month != null || out.day != null || out.hour != null;
    return hasAny ? out : null;
  }

  global.VoiceDate = { parse: parse, cnToInt: cnToInt, normalize: normalize };
})(typeof window !== 'undefined' ? window : globalThis);
