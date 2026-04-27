const DEFAULT_PLATFORM_OPTIONS = [
  "小红书-稿定商品",
  "微信小店-稿定商品",
  "微信小商店-稿定商品",
  "抖音-稿定商品",
  "抖音-稿定商品（小时达）",
  "拼多多-稿定商品",
  "京东-稿定商品",
  "淘宝-欢乐逛（TBGR）",
  "快手-稿定商品",
  "1688-欢乐逛",
  "1688-分销"
].join("\n");

const DEFAULT_SETTINGS = {
  platformFallback: "小红书-稿定商品",
  platformOptions: DEFAULT_PLATFORM_OPTIONS,
  minDeductAmount: 10000,
  reason: "1",
  minimaxApiKey: "",
  minimaxApiHost: "https://api.minimaxi.com"
};

const fields = Object.keys(DEFAULT_SETTINGS);

function load() {
  chrome.storage.local.get(DEFAULT_SETTINGS, (items) => {
    items.platformFallback = normalizeLegacyPlatform(items.platformFallback || DEFAULT_SETTINGS.platformFallback);
    if (!items.platformOptions) items.platformOptions = DEFAULT_SETTINGS.platformOptions;
    for (const field of fields) {
      const input = document.getElementById(field);
      if (input) input.value = items[field] ?? DEFAULT_SETTINGS[field];
    }
  });
}

function save() {
  const next = {};
  for (const field of fields) {
    const input = document.getElementById(field);
    next[field] = field === "minDeductAmount"
      ? Number.parseInt(input.value, 10) || DEFAULT_SETTINGS.minDeductAmount
      : normalizeSettingValue(field, input.value);
  }
  chrome.storage.local.set(next, () => {
    const status = document.getElementById("status");
    status.textContent = "已保存";
    window.setTimeout(() => {
      status.textContent = "";
    }, 1800);
  });
}

document.getElementById("save").addEventListener("click", save);
load();

function normalizeLegacyPlatform(platform) {
  return platform === "小红书-稳定商品" ? "小红书-稿定商品" : platform;
}

function normalizeSettingValue(field, value) {
  if (field === "platformFallback") return normalizeLegacyPlatform(value.trim());
  if (field === "platformOptions") {
    const lines = value
      .split(/[\n,，;；]+/)
      .map((item) => normalizeLegacyPlatform(item.trim()))
      .filter(Boolean);
    return Array.from(new Set(lines)).join("\n");
  }
  return value.trim();
}
