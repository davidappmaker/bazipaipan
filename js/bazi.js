/* 八字排盘计算模块：基于 lunar-javascript（本地化，无需联网） */
(function (global) {
  'use strict';

  var Solar = global.Solar;
  var Lunar = global.Lunar;
  var LunarUtil = global.LunarUtil;

  var SHEN_ABBR = {
    '日主': '日',
    '比肩': '比', '劫财': '劫',
    '食神': '食', '伤官': '伤',
    '正财': '才', '偏财': '财',
    '正官': '官', '七杀': '杀', '偏官': '杀',
    '正印': '印', '偏印': '枭'
  };

  var DISHI_ABBR = {
    '长生': '长', '沐浴': '沐', '冠带': '冠', '临官': '临',
    '帝旺': '帝', '衰': '衰', '病': '病', '死': '死',
    '墓': '墓', '绝': '绝', '胎': '胎', '养': '养'
  };

  // 五行统计：四柱天干 + 四支藏干（每个藏干各计 1）
  var WUXING_GAN = {
    '甲': '木', '乙': '木', '丙': '火', '丁': '火', '戊': '土',
    '己': '土', '庚': '金', '辛': '金', '壬': '水', '癸': '水'
  };
  var WUXING_ORDER = ['金', '木', '水', '火', '土'];

  // 太岁十二神煞：从命宫地支逆数到流年地支（命宫起 1，逆数一格加 1），按数对应
  var TAI_SUI_MAP = [
    '安太岁',       // 1
    '忌高空，水边', // 2
    '丧门太岁',     // 3
    '太阴',         // 4
    '五鬼太岁',     // 5
    '死符太岁',     // 6
    '岁破太岁',     // 7
    '龙德',         // 8
    '白虎太岁',     // 9
    '福德',         // 10
    '天狗太岁',     // 11
    '病符太岁'      // 12
  ];

  function zhiIndex(zhi) {
    return LunarUtil.ZHI.indexOf(zhi) - 1; // 子=0 ... 亥=11
  }

  function calcTaiSui(minggongGanzhi, liunianZhi) {
    if (!minggongGanzhi || minggongGanzhi.length < 2 || !liunianZhi) return null;
    var mgZhi = minggongGanzhi.charAt(1);
    var mgIdx = zhiIndex(mgZhi);
    var lnIdx = zhiIndex(liunianZhi);
    if (mgIdx < 0 || lnIdx < 0) return null;
    var num = ((mgIdx - lnIdx) % 12 + 12) % 12 + 1; // 1..12
    return {
      num: num,
      name: TAI_SUI_MAP[num - 1],
      minggongZhi: mgZhi,
      liunianZhi: liunianZhi
    };
  }

  // 小儿关煞：出生年地支起太岁顺时针安十二神；十二宫从命宫逆时针排
  var GUANSHA_MAP = [
    '太岁关',       // 1 太岁
    '忌高空，水边', // 2 太阳
    '丧门关',       // 3 丧门
    '无',           // 4 太阴
    '五鬼关',       // 5 五鬼
    '死符关',       // 6 死符
    '岁破关',       // 7 岁破
    '无',           // 8 龙德
    '白虎关',       // 9 白虎
    '无',           // 10 福德
    '天狗关',       // 11 天狗
    '病符关'        // 12 病符
  ];
  // 从命宫起逆时针排列（地支递减方向）
  var BOY_GONGGONG = ['命', '财帛', '兄弟', '田宅', '子女', '奴仆', '夫妻', '疾厄', '迁移', '官禄', '福德', '相貌'];
  var GIRL_GONGGONG = ['命', '金钗', '妯娌', '嫁妆', '男女', '女仆', '夫主', '疾厄', '闺房', '诰封', '衣禄', '美貌'];
  // 童限：虚岁 -> 宫名（男孩与十二宫顺序不同，女孩亦为独立表）
  var BOY_TONGXIAN = { '命': 1, '财帛': 2, '疾厄': 3, '夫妻': 4, '福德': 5, '官禄': 6, '迁移': 7, '奴仆': 8, '子女': 9, '田宅': 10, '兄弟': 11, '相貌': 12 };
  var GIRL_TONGXIAN = { '命': 1, '美貌': 2, '奴仆': 3, '夫主': 4, '疾厄': 5, '金钗': 6, '诰封': 7, '衣禄': 8, '男女': 9, '嫁妆': 10, '妯娌': 11, '闺房': 12 };
  var GIRL_GONG_ALIAS = { '奴仆': '女仆' }; // 童限称「奴仆」，十二宫称「女仆」

  function childGuanSha(minggongGanzhi, birthYearZhi, gender, xuAge) {
    if (!minggongGanzhi || minggongGanzhi.length < 2 || !birthYearZhi || !xuAge) return null;
    if (xuAge < 1 || xuAge > 12) return null;
    var mgIdx = zhiIndex(minggongGanzhi.charAt(1));
    var byIdx = zhiIndex(birthYearZhi);
    if (mgIdx < 0 || byIdx < 0) return null;
    var isBoy = gender !== 0;
    var order = isBoy ? BOY_GONGGONG : GIRL_GONGGONG;
    var txMap = isBoy ? BOY_TONGXIAN : GIRL_TONGXIAN;
    var gong = '';
    for (var k in txMap) {
      if (Object.prototype.hasOwnProperty.call(txMap, k) && txMap[k] === xuAge) { gong = k; break; }
    }
    if (!gong) return null;
    var gongName = isBoy ? gong : (GIRL_GONG_ALIAS[gong] || gong);
    var gongIdx = order.indexOf(gongName);
    if (gongIdx < 0) return null;
    // 命宫逆时针走 gongIdx 格 -> 地支递减
    var zhiIdx = ((mgIdx - gongIdx) % 12 + 12) % 12;
    // 出生年支顺时针起太岁 -> 地支递增
    var shenNum = ((zhiIdx - byIdx) % 12 + 12) % 12 + 1;
    return {
      xuAge: xuAge,
      gender: isBoy ? 1 : 0,
      gong: gong,
      zhi: LunarUtil.ZHI[zhiIdx + 1],
      shenNum: shenNum,
      name: GUANSHA_MAP[shenNum - 1]
    };
  }

  // 指定公历年的年干支（以立春为界，与流年一致）
  function ganzhiOfYear(year) {
    return LunarYear.fromYear(year).getGanZhi();
  }

  // 按指定年份计算太岁神煞（供结果页下拉切换年份用）
  function taiSuiForYear(minggongGanzhi, year) {
    var gz = ganzhiOfYear(year);
    if (!gz || gz.length < 2) return null;
    var t = calcTaiSui(minggongGanzhi, gz.charAt(1));
    if (!t) return null;
    t.year = year;
    t.ganzhi = gz;
    return t;
  }

  function countWuxing(pillars) {
    var counts = { '金': 0, '木': 0, '水': 0, '火': 0, '土': 0 };
    function addGan(g) {
      var wx = WUXING_GAN[g];
      if (wx) counts[wx] += 1;
    }
    pillars.forEach(function (p) {
      addGan(p.gan);
      // p.hide 为藏干拼接字符串，如 "戊辛丁"，逐个计
      String(p.hide || '').split('').forEach(addGan);
    });
    return WUXING_ORDER.map(function (name) {
      return { name: name, count: counts[name] };
    });
  }

  var REGIONS = [
    { name: '未知地-即北京时间', longitude: null },
    { name: '北京', longitude: 116.4 },
    { name: '上海', longitude: 121.5 },
    { name: '广州', longitude: 113.3 },
    { name: '深圳', longitude: 114.1 },
    { name: '成都', longitude: 104.1 },
    { name: '重庆', longitude: 106.5 },
    { name: '杭州', longitude: 120.2 },
    { name: '南京', longitude: 118.8 },
    { name: '武汉', longitude: 114.3 },
    { name: '西安', longitude: 108.9 },
    { name: '天津', longitude: 117.2 },
    { name: '沈阳', longitude: 123.4 },
    { name: '哈尔滨', longitude: 126.6 },
    { name: '香港', longitude: 114.2 },
    { name: '台北', longitude: 121.5 },
    { name: '乌鲁木齐', longitude: 87.6 },
    { name: '拉萨', longitude: 91.1 }
  ];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function parseDateTime(dateStr, timeStr) {
    var d = String(dateStr || '').split('-');
    var t = String(timeStr || '00:00').split(':');
    return {
      year: parseInt(d[0], 10),
      month: parseInt(d[1], 10),
      day: parseInt(d[2], 10),
      hour: parseInt(t[0], 10),
      minute: parseInt(t[1], 10)
    };
  }

  function shiftMinutes(dt, minutes) {
    var base = new Date(dt.year, dt.month - 1, dt.day, dt.hour, dt.minute, 0);
    var shifted = new Date(base.getTime() + minutes * 60000);
    return {
      year: shifted.getFullYear(),
      month: shifted.getMonth() + 1,
      day: shifted.getDate(),
      hour: shifted.getHours(),
      minute: shifted.getMinutes()
    };
  }

  function fmtBeijing(dt) {
    return dt.year + '年' + dt.month + '月' + dt.day + '日' + pad(dt.hour) + '时' + pad(dt.minute) + '分';
  }

  function fmtShort(dt) {
    return dt.year + '-' + pad(dt.month) + '-' + pad(dt.day) + ' ' + pad(dt.hour) + ':' + pad(dt.minute);
  }

  function ageText(dt) {
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var birthday = new Date(now.getFullYear(), dt.month - 1, dt.day);
    var age = now.getFullYear() - dt.year;
    if (today < birthday) {
      age -= 1;
      birthday = new Date(now.getFullYear() - 1, dt.month - 1, dt.day);
    }
    var days = Math.floor((today - birthday) / 86400000);
    if (days < 0) days = 0;
    return age + '岁,' + days + '天';
  }

  function timeZhiName(hour) {
    var idx = Math.floor(((hour % 24) + 1) / 2) % 12;
    return LunarUtil.ZHI[idx + 1] + '时';
  }

  function shen(dayGan, gan) {
    var full = LunarUtil.SHI_SHEN[dayGan + gan];
    return SHEN_ABBR[full] || full || '';
  }

  function diShiIndex(dayGan, zhi) {
    var offset = LunarUtil.CHANG_SHENG_OFFSET[dayGan];
    // 地支索引用 0-11（子=0），与库内部 getZhiIndex 一致
    var zhiIndex = LunarUtil.ZHI.indexOf(zhi) - 1;
    var ganIndex = LunarUtil.GAN.indexOf(dayGan) - 1;
    var index = offset + (ganIndex % 2 === 0 ? zhiIndex : -zhiIndex);
    return ((index % 12) + 12) % 12;
  }

  function dishi(dayGan, zhi) {
    var full = LunarUtil.CHANG_SHENG[diShiIndex(dayGan, zhi)];
    return DISHI_ABBR[full] || full || '';
  }

  function dishiFull(dayGan, zhi) {
    return LunarUtil.CHANG_SHENG[diShiIndex(dayGan, zhi)] || '';
  }

  /**
   * 计算八字
   * @param {Object} input
   *   date: 'YYYY-MM-DD'（北京时间日期）
   *   time: 'HH:mm'（北京时间）
   *   gender: 1 男 / 0 女
   *   region: {name, longitude}
   */
  function compute(input) {
    var beijing = parseDateTime(input.date, input.time);
    var longitude = input.region && typeof input.region.longitude === 'number'
      ? input.region.longitude : null;

    var solarTime = beijing;
    var correctionMinutes = null;
    if (longitude !== null) {
      correctionMinutes = (longitude - 120) * 4;
      solarTime = shiftMinutes(beijing, correctionMinutes);
    }

    var solar = Solar.fromYmdHms(
      solarTime.year, solarTime.month, solarTime.day,
      solarTime.hour, solarTime.minute, 0
    );
    var lunar = solar.getLunar();
    var ec = lunar.getEightChar();

    var dayGan = ec.getDayGan();
    var names = ['年', '月', '日', '时'];
    var ganzhi = [ec.getYear(), ec.getMonth(), ec.getDay(), ec.getTime()];
    var hideGans = [ec.getYearHideGan(), ec.getMonthHideGan(), ec.getDayHideGan(), ec.getTimeHideGan()];
    var hideShens = [ec.getYearShiShenZhi(), ec.getMonthShiShenZhi(), ec.getDayShiShenZhi(), ec.getTimeShiShenZhi()];
    var ganShens = [ec.getYearShiShenGan(), ec.getMonthShiShenGan(), ec.getDayShiShenGan(), ec.getTimeShiShenGan()];
    var dishis = [ec.getYearDiShi(), ec.getMonthDiShi(), ec.getDayDiShi(), ec.getTimeDiShi()];
    var nayins = [ec.getYearNaYin(), ec.getMonthNaYin(), ec.getDayNaYin(), ec.getTimeNaYin()];
    var taiyuan = ec.getTaiYuan ? ec.getTaiYuan() : '';
    var minggong = ec.getMingGong ? ec.getMingGong() : '';

    var pillars = [];
    for (var i = 0; i < 4; i++) {
      pillars.push({
        label: names[i],
        ganShen: SHEN_ABBR[ganShens[i]] || ganShens[i],
        gan: ganzhi[i].charAt(0),
        zhi: ganzhi[i].charAt(1),
        hide: (hideGans[i] || []).map(function (g) { return g; }).join(''),
        hideShen: (hideShens[i] || []).map(function (s) { return SHEN_ABBR[s] || s; }).join(''),
        dishi: DISHI_ABBR[dishis[i]] || dishis[i],
        nayin: nayins[i]
      });
    }

    // 大运（性别 1=男，0=女；1=1 派排法）
    var yun = ec.getYun(input.gender === 0 ? 0 : 1, 1);
    var startSolar = yun.getStartSolar();
    var startLunar = Solar.fromYmd(startSolar.getYear(), startSolar.getMonth(), startSolar.getDay()).getLunar();
    var dayunRaw = yun.getDaYun(9).slice(1);
    var dayun = dayunRaw.map(function (d) {
      var gz = d.getGanZhi() || '';
      var gan = gz.charAt(0);
      var zhi = gz.charAt(1);
      // 该步大运覆盖的 10 个流年
      var liunianList = (d.getLiuNian() || []).map(function (ln) {
        var gz = ln.getGanZhi() || '';
        var lg = gz.charAt(0);
        var lz = gz.charAt(1);
        return {
          year: ln.getYear(),
          ganzhi: gz,
          gan: lg,
          zhi: lz,
          shen: lg ? shen(dayGan, lg) : '',
          dishi: lz ? dishi(dayGan, lz) : '',
          nayin: LunarUtil.NAYIN[gz] || ''
        };
      });
      return {
        shen: gan ? shen(dayGan, gan) : '',
        gan: gan,
        zhi: zhi,
        age: d.getStartAge(),
        year: d.getStartYear(),
        endYear: d.getEndYear ? d.getEndYear() : (d.getStartYear() + 9),
        dishi: zhi ? dishi(dayGan, zhi) : '',
        dishiFull: zhi ? dishiFull(dayGan, zhi) : '',
        liunian: liunianList
      };
    });

    // 流年（当前公历年的太岁干支，十神与长生相对日主）
    var liunianYear = new Date().getFullYear();
    var liunianGanzhi = LunarYear.fromYear(liunianYear).getGanZhi();
    var liunianGan = liunianGanzhi.charAt(0);
    var liunianZhi = liunianGanzhi.charAt(1);
    var liunian = {
      year: liunianYear,
      ganzhi: liunianGanzhi,
      gan: liunianGan,
      zhi: liunianZhi,
      shen: liunianGan ? shen(dayGan, liunianGan) : '',
      dishi: liunianZhi ? dishi(dayGan, liunianZhi) : '',
      nayin: LunarUtil.NAYIN[liunianGanzhi] || ''
    };

    var correctionText = null;
    if (correctionMinutes !== null) {
      var sign = correctionMinutes >= 0 ? '+' : '−';
      correctionText = '真太阳时：' + fmtShort(solarTime) + '（经度校正 ' + sign + Math.abs(Math.round(correctionMinutes)) + ' 分钟）';
    }

    return {
      input: {
        name: input.name || '',
        gender: input.gender === 0 ? 0 : 1,
        remark: input.remark || '',
        date: input.date,
        time: input.time,
        region: input.region || REGIONS[0]
      },
      beijing: beijing,
      solarTime: solarTime,
      correctionText: correctionText,
      beijingText: fmtBeijing(beijing),
      lunarText: lunar.getYear() + '年' + lunar.getMonthInChinese() + '月' + lunar.getDayInChinese() + '日' + timeZhiName(solarTime.hour),
      weekday: '星期' + solar.getWeekInChinese(),
      ageText: ageText(beijing),
      xuAge: (Lunar.fromDate(new Date()).getYear() - lunar.getYear() + 1),
      pillars: pillars,
      wuxing: countWuxing(pillars),
      taiyuan: {
        ganzhi: taiyuan,
        nayin: LunarUtil.NAYIN[taiyuan] || ''
      },
      minggong: {
        ganzhi: minggong,
        nayin: LunarUtil.NAYIN[minggong] || ''
      },
      liunian: liunian,
      taisui: calcTaiSui(minggong, liunian.zhi),
      guansha: childGuanSha(minggong, pillars[0].zhi, input.gender, (Lunar.fromDate(new Date()).getYear() - lunar.getYear() + 1)),
      yun: {
        startText: '命主从' + yun.getStartYear() + '岁' + yun.getStartMonth() + '月' + yun.getStartDay() + '天开始行大运',
        jiaoText: '于每一交运年的' + startLunar.getMonthInChinese() + '月' + startLunar.getDayInChinese() + '日交运',
        list: dayun
      }
    };
  }

  global.Bazi = {
    compute: compute,
    REGIONS: REGIONS,
    formatShort: fmtShort,
    ganzhiOfYear: ganzhiOfYear,
    taiSuiForYear: taiSuiForYear,
    childGuanSha: childGuanSha,
    shenAbbr: function (s) { return SHEN_ABBR[s] || s; }
  };
})(window);
