(function attachParser(root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.PointTransferParser = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window, function createParser() {
  const TRANSFER_MARKER = /点数\s*(?:转|转到|转给)|转\s*点数|转店铺点数/g;
  const STORE_STOP_WORDS = new Set([
    "小红书",
    "微信",
    "抖音",
    "抖店",
    "淘宝",
    "拼多多",
    "快手",
    "小时达",
    "平台",
    "点数",
    "转",
    "转到",
    "转给",
    "店铺",
    "客户",
    "截图",
    "麻烦",
    "帮忙",
    "无",
    "暂无",
    "没有",
    "未识别",
    "未提供",
    "未知",
    "空",
    "none",
    "null"
  ]);

  const PLATFORM_RULES = [
    { keyword: /小红书|小紅書|xhs/i, includes: ["小红书"], fallback: "小红书-稿定商品" },
    { keyword: /微信小店|微信小商店|视频号|微信/i, includes: ["微信小店", "微信小商店", "微信"], fallback: "微信小店-稿定商品" },
    { keyword: /抖店|抖音/i, includes: ["抖音"], fallback: "抖音-稿定商品" },
    { keyword: /淘宝|天猫/i, includes: ["淘宝"], fallback: "淘宝-欢乐逛（TBGR）" },
    { keyword: /拼多多|pdd/i, includes: ["拼多多"], fallback: "拼多多-稿定商品" },
    { keyword: /京东|jd/i, includes: ["京东"], fallback: "京东-稿定商品" },
    { keyword: /快手/i, includes: ["快手"], fallback: "快手-稿定商品" },
    { keyword: /1688/i, includes: ["1688"], fallback: "1688-欢乐逛" }
  ];

  function normalizeText(input) {
    return String(input || "")
      .replace(/\r/g, "\n")
      .replace(/[：]/g, ":")
      .replace(/[，]/g, ",")
      .replace(/[；]/g, ";")
      .replace(/[（）]/g, function replaceParen(char) {
        return char === "（" ? "(" : ")";
      })
      .replace(/[“”]/g, "\"")
      .replace(/[‘’]/g, "'")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function uniq(items) {
    const seen = new Set();
    const output = [];
    for (const item of items) {
      const key = item.trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      output.push(key);
    }
    return output;
  }

  function cleanupStoreName(raw) {
    let name = String(raw || "")
      .replace(/^(?:平台|来源店铺|来源店铺名|接收的?店铺|接收店铺|目标店铺|转入店铺|转出店铺|扣除店铺|原店铺|卖家ID|店铺|店名|用户|点数数字|转移方向|方向|赠送量|扣除量|点数)\s*[:=]?\s*/g, "")
      .replace(/^[\s,;、。.!！?？:：\-—>到给]+/, "")
      .replace(/[\s,;、。.!！?？:：\-—>到给]+$/, "")
      .replace(/^(?:平台|来源店铺|来源店铺名|接收的?店铺|接收店铺|目标店铺|转入店铺|转出店铺|扣除店铺|原店铺|卖家ID|店铺|店名|用户|点数数字|转移方向|方向|赠送量|扣除量|点数)\s*[:=]?\s*/g, "")
      .replace(/^(接收的?店铺|接收店铺|目标店铺|转入店铺|转给|转到|给|到)\s*/g, "")
      .replace(/^(转出店铺|扣除店铺|来源店铺|原店铺|卖家ID)\s*/g, "")
      .replace(/\s*(店铺|店名|卖家ID)$/g, "")
      .trim();

    name = name.replace(/\s{2,}/g, " ");
    const normalizedName = name.toLowerCase();
    if (STORE_STOP_WORDS.has(name) || STORE_STOP_WORDS.has(normalizedName)) return "";
    if (isPlatformValue(name)) return "";
    if (/^\d+$/.test(name)) return "";
    if (name.length < 2 || name.length > 32) return "";
    return name;
  }

  function isPlatformValue(name) {
    const value = String(name || "");
    return /(稿定商品|稳定商品|欢乐逛|TBGR|小时达|微信小店|微信小商店|分销)/i.test(value) &&
      PLATFORM_RULES.some((rule) => {
        rule.keyword.lastIndex = 0;
        return rule.keyword.test(value);
      });
  }

  function splitStoreCandidates(segment) {
    return String(segment || "")
      .split(/[\n,;、。.!！?？|/\\]+|\s{1,}/g)
      .map(cleanupStoreName)
      .filter(Boolean);
  }

  function pickStoreAtEnd(segment) {
    const candidates = splitStoreCandidates(segment);
    return candidates[candidates.length - 1] || "";
  }

  function pickStoreAtStart(segment) {
    const candidates = splitStoreCandidates(segment);
    return candidates[0] || "";
  }

  function normalizePlatformOptions(options) {
    if (Array.isArray(options)) return uniq(options.map(String).map((item) => item.trim()).filter(Boolean));
    return uniq(String(options || "")
      .split(/[\n,，;；]+/)
      .map((item) => item.trim())
      .filter(Boolean));
  }

  function chooseConfiguredPlatform(rule, options) {
    for (const includeText of rule.includes || []) {
      const matched = options.find((option) => option.includes(includeText));
      if (matched) return matched;
    }
    return rule.fallback;
  }

  function inferPlatform(text, settings) {
    const options = normalizePlatformOptions(settings.platformOptions);
    if (/(抖店|抖音)/i.test(text) && /小时达/i.test(text)) {
      return options.find((option) => option.includes("抖音") && option.includes("小时达")) || "抖音-稿定商品（小时达）";
    }
    for (const rule of PLATFORM_RULES) {
      if (rule.keyword.test(text)) return chooseConfiguredPlatform(rule, options);
    }
    return settings.platformFallback || options[0] || "";
  }

  function parseExplicitAmount(text) {
    const patterns = [
      /(?:赠送量|扣除量|转出量|扣点|扣点数|点数)\s*[:=]?\s*(-?\d{1,9})/i,
      /(-?\d{1,9})\s*(?:点|点数)/i,
      /扣\s*(-?\d{1,9})/i
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (!match) continue;
      const value = Number.parseInt(match[1], 10);
      if (Number.isFinite(value)) return value > 0 ? -value : value;
    }
    return null;
  }

  function parseGiftAmount(text) {
    const value = parseExplicitAmount(text);
    return value === null ? null : Math.abs(value);
  }

  function stripSingleGiftNoise(text) {
    return normalizeText(text)
      .replace(/(?:赠送量|赠送|加点数|加点|加|补点数|补点|点数)\s*[:=]?\s*-?\d{1,9}\s*(?:点|点数)?/gi, " ")
      .replace(/-?\d{1,9}\s*(?:点|点数)/gi, " ")
      .replace(/\b-?\d{1,9}\b/g, " ")
      .replace(/(?:平台|来源店铺|接收店铺|目标店铺|点数数字|转移方向|请|麻烦|帮忙|给|向|给店铺|店铺|卖家ID|赠送|加点数|加点|加|补点数|补点|点数|无|暂无|未识别|未提供)/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function parseTransferPairs(text) {
    const normalized = normalizeText(text);
    const markers = [];
    let match;
    TRANSFER_MARKER.lastIndex = 0;
    while ((match = TRANSFER_MARKER.exec(normalized)) !== null) {
      markers.push({ index: match.index, end: match.index + match[0].length });
    }

    if (markers.length === 0) {
      const stores = splitStoreCandidates(normalized);
      return { sources: stores.slice(0, Math.max(0, stores.length - 1)), targets: stores.slice(-1) };
    }

    const sources = [];
    const targets = [];

    for (let i = 0; i < markers.length; i += 1) {
      const previousEnd = i === 0 ? 0 : markers[i - 1].end;
      const nextStart = i + 1 < markers.length ? markers[i + 1].index : normalized.length;
      const before = normalized.slice(previousEnd, markers[i].index);
      const after = normalized.slice(markers[i].end, nextStart);
      const source = pickStoreAtEnd(before);
      const target = pickStoreAtStart(after);
      if (source) sources.push(source);
      if (target) targets.push(target);
    }

    return { sources: uniq(sources), targets: uniq(targets) };
  }

  function chooseTarget(targets) {
    if (targets.length <= 1) return targets[0] || "";
    const counts = new Map();
    for (const target of targets) {
      counts.set(target, (counts.get(target) || 0) + 1);
    }
    return targets
      .slice()
      .sort(function sortByCount(a, b) {
        return (counts.get(b) || 0) - (counts.get(a) || 0);
      })[0];
  }

  function parseTransferRequest(input, options) {
    const text = normalizeText(input);
    const settings = options || {};
    const pairs = parseTransferPairs(text);
    const target = chooseTarget(pairs.targets);
    const sources = uniq(pairs.sources).filter(function removeTargetFromSources(source) {
      return source !== target;
    });
    const hasTransferMarker = (() => {
      TRANSFER_MARKER.lastIndex = 0;
      return TRANSFER_MARKER.test(text);
    })();
    const singleCandidates = hasTransferMarker ? [] : splitStoreCandidates(stripSingleGiftNoise(text));

    if (!hasTransferMarker && singleCandidates.length === 1) {
      const singleStore = singleCandidates[0];
      return {
        rawText: text,
        mode: "singleGift",
        platform: inferPlatform(text, settings),
        singleStore,
        sourceStores: [],
        targetStore: "",
        sourceQuery: singleStore,
        explicitAmount: parseGiftAmount(text),
        reason: settings.reason || "1",
        confidence: singleStore ? "high" : "needs_review"
      };
    }

    if (!hasTransferMarker && sources.length === 0 && target && singleCandidates.length <= 1) {
      const singleStore = singleCandidates[0] || target;
      return {
        rawText: text,
        mode: "singleGift",
        platform: inferPlatform(text, settings),
        singleStore,
        sourceStores: [],
        targetStore: "",
        sourceQuery: singleStore,
        explicitAmount: parseGiftAmount(text),
        reason: settings.reason || "1",
        confidence: singleStore ? "high" : "needs_review"
      };
    }

    return {
      rawText: text,
      mode: "transfer",
      platform: inferPlatform(text, settings),
      singleStore: "",
      sourceStores: sources,
      targetStore: target,
      sourceQuery: sources.join(","),
      explicitAmount: parseExplicitAmount(text),
      reason: settings.reason || "1",
      confidence: sources.length > 0 && Boolean(target) ? "high" : "needs_review"
    };
  }

  return {
    normalizeText,
    parseTransferRequest,
    _private: {
      cleanupStoreName,
      splitStoreCandidates,
      parseTransferPairs,
      parseExplicitAmount,
      normalizePlatformOptions
    }
  };
});
