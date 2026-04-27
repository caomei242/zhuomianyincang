(function pointTransferAssistant() {
  if (window.__pointTransferAssistantLoaded) return;
  window.__pointTransferAssistantLoaded = true;

  const ASSISTANT_ID = "point-transfer-assistant-root";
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
    recentPlatforms: [],
    minDeductAmount: 10000,
    reason: "1",
    minimaxApiKey: "",
    minimaxApiHost: "https://api.minimaxi.com"
  };

  let settings = { ...DEFAULT_SETTINGS };
  let parsed = null;
  let collapsed = false;
  let busy = false;
  let pageBridgeInstalled = false;
  let pageBridgeSeq = 0;
  let draftPlatform = normalizeLegacyPlatform(DEFAULT_SETTINGS.platformFallback);
  let manualPlatformOverride = false;

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function visible(element) {
    if (!element || element.closest(`#${ASSISTANT_ID}`)) return false;
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  }

  function norm(value) {
    return String(value || "").replace(/\s+/g, "").trim();
  }

  function visibleText(element) {
    return String(element ? element.textContent || element.innerText || "" : "").trim();
  }

  function normalizePlatformOptions(options) {
    return window.PointTransferParser._private.normalizePlatformOptions(options);
  }

  function platformOptions() {
    const options = normalizePlatformOptions(settings.platformOptions);
    const fallback = normalizeLegacyPlatform(settings.platformFallback || DEFAULT_SETTINGS.platformFallback);
    return Array.from(new Set([fallback, ...options].filter(Boolean)));
  }

  function normalizeLegacyPlatform(platform) {
    return platform === "小红书-稳定商品" ? "小红书-稿定商品" : platform;
  }

  function normalizeRecentPlatforms(value) {
    const list = Array.isArray(value)
      ? value
      : String(value || "")
        .split(/[\n,，;；]+/)
        .map((item) => item.trim())
        .filter(Boolean);
    return Array.from(new Set(list.map(normalizeLegacyPlatform).filter(Boolean))).slice(0, 3);
  }

  function displayedPlatform() {
    return normalizeLegacyPlatform(
      (manualPlatformOverride && draftPlatform) ||
      parsed?.platform ||
      draftPlatform ||
      settings.platformFallback ||
      DEFAULT_SETTINGS.platformFallback
    );
  }

  async function rememberRecentPlatform(platform) {
    const selected = normalizeLegacyPlatform(platform);
    if (!selected) return;
    const recent = [selected, ...normalizeRecentPlatforms(settings.recentPlatforms)]
      .filter((item, index, list) => item && list.indexOf(item) === index)
      .slice(0, 3);
    settings.recentPlatforms = recent;
    const chromeApi = globalThis.chrome;
    if (chromeApi?.storage?.local) {
      await new Promise((resolve) => chromeApi.storage.local.set({ recentPlatforms: recent }, resolve));
    }
  }

  function applyPlatformSelection(platform, options = {}) {
    const selected = normalizeLegacyPlatform(platform);
    if (!selected) return;
    if (parsed) updateParsedFromInputs();
    draftPlatform = selected;
    manualPlatformOverride = options.manual !== false;
    if (parsed) parsed.platform = selected;
    renderResult();
    if (options.announce !== false) status(`当前平台已切换为：${selected}`);
  }

  function openSettingsPage() {
    const chromeApi = globalThis.chrome;
    if (chromeApi?.runtime?.openOptionsPage) {
      chromeApi.runtime.openOptionsPage(() => {
        if (!chromeApi.runtime.lastError) return;
        const url = chromeApi.runtime?.getURL?.("src/options.html");
        if (url) window.open(url, "_blank", "noopener,noreferrer");
        else status("请在扩展管理页打开设置。", "error");
      });
      return;
    }
    const url = chromeApi?.runtime?.getURL?.("src/options.html");
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      status("已打开设置页。");
      return;
    }
    status("请在扩展管理页打开设置。", "error");
  }

  function setNativeValue(element, value, options = {}) {
    if (!element) return false;
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    element.focus();
    try {
      element.setSelectionRange?.(0, String(element.value || "").length);
    } catch (_error) {}
    if (setter) setter.call(element, value);
    else element.value = value;
    if (typeof InputEvent === "function") {
      element.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        data: String(value),
        inputType: "insertText"
      }));
    } else {
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
    element.dispatchEvent(new Event("change", { bubbles: true }));
    element.dispatchEvent(new KeyboardEvent("keyup", { key: "Process", bubbles: true }));
    element.dispatchEvent(new CompositionEvent("compositionend", { data: String(value), bubbles: true }));
    syncFrameworkValue(element, value);
    if (options.blur !== false) element.dispatchEvent(new Event("blur", { bubbles: true }));
    return true;
  }

  function syncFrameworkValue(element, value) {
    let node = element;
    for (let depth = 0; node && depth < 7; depth += 1, node = node.parentElement) {
      try {
        const vue2 = node.__vue__;
        if (vue2?.$emit) {
          vue2.$emit("input", value);
          vue2.$emit("change", value);
          vue2.$emit("update:modelValue", value);
        }
        if (vue2?.$data && Object.prototype.hasOwnProperty.call(vue2.$data, "value")) {
          vue2.$data.value = value;
        }
      } catch (_error) {}

      try {
        const vue3 = node.__vueParentComponent;
        if (vue3?.emit) {
          vue3.emit("update:modelValue", value);
          vue3.emit("input", value);
          vue3.emit("change", value);
        }
      } catch (_error) {}
    }
  }

  function clickElement(element) {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    const x = rect.left + Math.min(Math.max(rect.width / 2, 4), Math.max(rect.width - 4, 4));
    const y = rect.top + Math.min(Math.max(rect.height / 2, 4), Math.max(rect.height - 4, 4));
    const target = document.elementFromPoint(x, y) || element;
    for (const type of ["mouseover", "mousemove", "mousedown", "mouseup", "click"]) {
      target.dispatchEvent(new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        button: 0
      }));
    }
    if (target !== element && typeof element.click === "function") element.click();
    return true;
  }

  function findByText(text, selector, root) {
    const wanted = norm(text);
    const scope = root || document;
    const elements = Array.from(scope.querySelectorAll(selector || "button,span,label,div,a"));
    return elements
      .filter(visible)
      .filter((element) => norm(visibleText(element)) === wanted || norm(visibleText(element)).includes(wanted))
      .sort((a, b) => visibleText(a).length - visibleText(b).length)[0] || null;
  }

  function labelMatches(element, text) {
    const wanted = norm(text);
    const label = norm(visibleText(element)).replace(/[：:]/g, "");
    return label === wanted || label.endsWith(wanted);
  }

  function findLabelElement(text) {
    const preferred = Array.from(document.querySelectorAll("label,.el-form-item__label"))
      .filter(visible)
      .filter((element) => labelMatches(element, text))
      .sort((a, b) => visibleText(a).length - visibleText(b).length);
    const fallback = Array.from(document.querySelectorAll("span,div"))
      .filter(visible)
      .filter((element) => labelMatches(element, text))
      .filter((element) => !element.querySelector("input,textarea,select,.el-select"))
      .sort((a, b) => visibleText(a).length - visibleText(b).length);
    return preferred[0] || fallback[0] || findByText(text, "label,.el-form-item__label");
  }

  function findControlNearLabel(text, selector) {
    const label = findLabelElement(text);
    if (!label) return null;

    const formItem = label.closest(".el-form-item");
    const formControl = formItem && Array.from(formItem.querySelectorAll(selector)).find(fieldVisible);
    if (formControl) return formControl;

    const labelRect = label.getBoundingClientRect();
    const labelCenterY = labelRect.top + labelRect.height / 2;
    const candidates = Array.from(document.querySelectorAll(selector))
      .filter(fieldVisible)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        const rowGap = Math.abs(centerY - labelCenterY);
        const horizontalGap = Math.max(0, rect.left - labelRect.right);
        const isAfterLabel = rect.left >= labelRect.left - 4;
        const score = (isAfterLabel ? 0 : 10000) + rowGap * 20 + horizontalGap;
        return { element, score, rowGap };
      })
      .filter((item) => item.rowGap < 90)
      .sort((a, b) => a.score - b.score);

    return candidates[0]?.element || null;
  }

  const selectRootSelector = ".el-select,.hlg-select,[class*='select']";
  const inputRootSelector = ".el-input,.hlg-input,[class*='input']";
  const dropdownSelector = ".el-select-dropdown,.hlg-select-dropdown,[class*='select-dropdown'],[class*='select__popper'],[role='listbox']";
  const optionSelector = ".el-select-dropdown__item,.hlg-select-option,[class*='select-option'],[role='option'],li";
  const closestSelectRoot = (element) => element?.closest(selectRootSelector) || null;
  const closestInputRoot = (element) => element?.closest(inputRootSelector) || null;
  const fieldVisible = (element) => visible(element) && !element.closest(dropdownSelector);

  function findFormItem(labelText) {
    const label = findLabelElement(labelText);
    if (!label) return null;
    return label.closest(".el-form-item") || label.parentElement || null;
  }

  function findControlByLabel(labelText, type) {
    const sellerControl = findSellerSearchControl(labelText);
    if (sellerControl) return sellerControl;

    const formItem = findFormItem(labelText);
    const selector = type === "textarea" ? "textarea" : "input,textarea";
    if (formItem) {
      const control = Array.from(formItem.querySelectorAll(selector)).find(fieldVisible);
      if (control) return control;
      let sibling = formItem.nextElementSibling;
      for (let i = 0; sibling && i < 3; i += 1, sibling = sibling.nextElementSibling) {
        const nearby = Array.from(sibling.querySelectorAll(selector)).find(fieldVisible);
        if (nearby) return nearby;
      }
    }

    const labels = Array.from(document.querySelectorAll("label,.el-form-item__label,span,div"))
      .filter(visible)
      .filter((element) => labelMatches(element, labelText));

    for (const label of labels) {
      let node = label;
      for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
        const control = Array.from(node.querySelectorAll(selector)).find(fieldVisible);
        if (control) return control;
      }
    }
    return findControlNearLabel(labelText, selector);
  }

  function findSellerSearchControl(labelText) {
    if (!norm(labelText).includes(norm("卖家ID"))) return null;
    const label = findLabelElement("卖家ID");
    if (!label) return null;

    const labelRect = label.getBoundingClientRect();
    const labelCenterY = labelRect.top + labelRect.height / 2;
    return Array.from(document.querySelectorAll("input,textarea"))
      .filter(fieldVisible)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const rowGap = Math.abs(rect.top + rect.height / 2 - labelCenterY);
        const context = visibleText(element.closest(".el-form-item,.hlg-form-item") || element.parentElement || element);
        const placeholder = element.placeholder || "";
        const selectRoot = closestSelectRoot(element);
        const hasSearchButton = Boolean((element.parentElement || element).querySelector("button,[role='button']"));
        const isSellerLike = /卖家|店铺/.test(`${placeholder}${context}`) || hasSearchButton;
        const isSelectLike = Boolean(selectRoot && !/卖家|店铺/.test(`${placeholder}${context}`));
        const isAfterLabel = rect.left >= labelRect.left - 4;
        const horizontalGap = Math.max(0, rect.left - labelRect.right);
        const score = (isSellerLike ? 0 : 300) + (isSelectLike ? 20000 : 0) + (isAfterLabel ? 0 : 10000) + rowGap * 100 + horizontalGap;
        return { element, rowGap, score, isAfterLabel, isSelectLike };
      })
      .filter((item) => item.rowGap < 55 && item.isAfterLabel && !item.isSelectLike)
      .sort((a, b) => a.score - b.score)[0]?.element || null;
  }

  async function selectDropdownValue(labelText, value) {
    const targetValue = normalizeLegacyPlatform(value);
    if (!targetValue) return true;
    let input = findControlByLabel(labelText);
    let wrapper = closestSelectRoot(input) || closestInputRoot(input) || input?.parentElement || input;
    const selected = () => norm(input.value).includes(norm(targetValue)) || norm(visibleText(wrapper)).includes(norm(targetValue));
    if (input && wrapper && selected()) return true;

    const pageResult = await selectElementUiValue(labelText, targetValue);
    await wait(350);
    input = findControlByLabel(labelText) || input;
    wrapper = closestSelectRoot(input) || closestInputRoot(input) || input?.parentElement || input;
    if (input && wrapper && pageResult.ok && selected()) return true;
    if (!input) throw new Error(`没有找到“${labelText}”输入框。${pageResult.error ? `后台诊断：${pageResult.error}` : ""}`);

    clickElement(wrapper);
    clickElement(input);
    await wait(250);
    let option = findDropdownOption(targetValue);
    if (!option) {
      const searchInput = findDropdownSearchInput();
      if (searchInput) {
        searchInput.focus();
        setNativeValue(searchInput, targetValue, { blur: false });
        searchInput.dispatchEvent(new KeyboardEvent("keydown", { key: targetValue.at(-1) || "", bubbles: true }));
        searchInput.dispatchEvent(new KeyboardEvent("keyup", { key: targetValue.at(-1) || "", bubbles: true }));
        await wait(350);
        option = findDropdownOption(targetValue);
      }
    }
    if (option) {
      option.scrollIntoView({ block: "center" });
      await wait(80);
      clickElement(option);
      await wait(500);
      if (selected()) return true;
    }
    const detail = pageResult.error ? `后台诊断：${pageResult.error}` : "请确认设置里的平台名称和后台下拉选项完全一致。";
    throw new Error(`平台没有选上：${targetValue}。${detail}`);
  }

  function installPageBridge() {
    if (pageBridgeInstalled) return;
    pageBridgeInstalled = true;
    const script = document.createElement("script");
    script.textContent = `(() => {
      if (window.__pointTransferAssistantPageBridge) return;
      window.__pointTransferAssistantPageBridge = true;

      const norm = (value) => String(value || "").replace(/\\s+/g, "").trim();
      const visibleText = (element) => String(element ? element.textContent || element.innerText || "" : "").trim();
      const visible = (element) => {
        if (!element || element.closest("#point-transfer-assistant-root")) return false;
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
      };
      const findByText = (text, selector, root) => {
        const wanted = norm(text);
        const scope = root || document;
        return Array.from(scope.querySelectorAll(selector || "label,span,div"))
          .filter(visible)
          .filter((element) => norm(visibleText(element)).includes(wanted))
          .sort((a, b) => visibleText(a).length - visibleText(b).length)[0] || null;
      };
      const findFormItem = (labelText) => {
        const label = findByText(labelText, "label,.el-form-item__label,span,div");
        return label ? label.closest(".el-form-item") || label.parentElement : null;
      };
      const collectOptions = (vm) => {
        const found = [];
        const optionSeen = new Set();
        const nodeSeen = new Set();
        const add = (option) => {
          if (!option || optionSeen.has(option)) return;
          optionSeen.add(option);
          if ("value" in option || "label" in option || "currentLabel" in option) found.push(option);
        };
        const walk = (node) => {
          if (!node || nodeSeen.has(node)) return;
          nodeSeen.add(node);
          add(node);
          for (const child of node.$children || []) walk(child);
        };
        for (const option of vm?.cachedOptions || []) add(option);
        for (const option of vm?.options || []) add(option);
        walk(vm);
        return found;
      };
      const labelOf = (option) => option?.currentLabel ?? option?.label ?? option?.value ?? "";

      window.addEventListener("pta-select-element-ui", (event) => {
        const id = event.detail && event.detail.id;
        const labelText = event.detail && event.detail.labelText;
        const targetValue = event.detail && event.detail.value;
        let response = { id, ok: false };

        try {
          const formItem = findFormItem(labelText);
          const selectElement = formItem && formItem.querySelector(".el-select");
          const vm = selectElement && selectElement.__vue__;
          if (!vm) throw new Error("没有找到 Element UI 平台组件");

          const wanted = norm(targetValue);
          const option = collectOptions(vm).find((item) => {
            return [item.value, item.label, item.currentLabel, labelOf(item)]
              .some((candidate) => norm(candidate) === wanted);
          });
          if (!option) throw new Error("没有找到平台选项：" + targetValue);

          if (typeof vm.handleOptionSelect === "function") {
            vm.handleOptionSelect(option, true);
          } else {
            vm.$emit && vm.$emit("input", option.value);
            vm.emitChange && vm.emitChange(option.value);
            vm.visible = false;
          }
          vm.$nextTick && vm.$nextTick(() => {
            window.dispatchEvent(new CustomEvent("pta-select-element-ui-result", {
              detail: { id, ok: true, value: labelOf(option) }
            }));
          });
          response = null;
        } catch (error) {
          response = { id, ok: false, error: error.message || String(error) };
        }

        if (response) {
          window.dispatchEvent(new CustomEvent("pta-select-element-ui-result", { detail: response }));
        }
      });
    })();`;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  }

  function selectElementUiValue(labelText, value) {
    const runtime = globalThis.chrome?.runtime;
    if (runtime?.sendMessage) {
      return sendRuntimeMessage(runtime, {
        type: "select-element-ui",
        labelText,
        value
      }).then((response) => {
        if (response?.ok && response.result?.ok !== false) {
          return { ok: true, result: response.result, source: "background" };
        }
        const error = response?.error || response?.result?.error || "扩展后台没有返回平台选择结果。";
        console.warn("[转点数助手] 扩展后台选择平台失败。", error);
        return { ok: false, error, source: "background" };
      }).catch((error) => {
        const message = error?.message || String(error);
        console.warn("[转点数助手] 扩展后台选择平台通道失败。", error);
        return { ok: false, error: message, source: "background" };
      });
    }

    return selectElementUiValueInPage(labelText, value);
  }

  function selectElementUiValueInPage(labelText, value) {
    installPageBridge();
    const id = `pta-${Date.now()}-${pageBridgeSeq += 1}`;
    return new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        window.removeEventListener("pta-select-element-ui-result", onResult);
        resolve({ ok: false, error: "页面内平台选择超时。", source: "page-bridge" });
      }, 1200);
      const onResult = (event) => {
        if (event.detail?.id !== id) return;
        window.clearTimeout(timeout);
        window.removeEventListener("pta-select-element-ui-result", onResult);
        resolve({
          ok: Boolean(event.detail.ok),
          error: event.detail.error || "",
          source: "page-bridge"
        });
      };
      window.addEventListener("pta-select-element-ui-result", onResult);
      window.dispatchEvent(new CustomEvent("pta-select-element-ui", {
        detail: { id, labelText, value }
      }));
    });
  }

  function findDropdownSearchInput() {
    return Array.from(document.querySelectorAll(`${dropdownSelector} input,input[placeholder*='搜索'],input[placeholder*='请输入搜索内容']`))
      .filter(visible)
      .filter((input) => !input.closest(`#${ASSISTANT_ID}`))
      .sort((a, b) => {
        const aInDropdown = a.closest(dropdownSelector) ? 0 : 1;
        const bInDropdown = b.closest(dropdownSelector) ? 0 : 1;
        return aInDropdown - bInDropdown;
      })[0] || null;
  }

  function findDropdownOption(value) {
    const wanted = norm(value);
    const dropdowns = Array.from(document.querySelectorAll(dropdownSelector)).filter(visible);
    const optionScope = dropdowns.length ? dropdowns : [document];
    const options = optionScope.flatMap((root) => Array.from(root.querySelectorAll(`${optionSelector},span,div`)))
      .filter(visible)
      .filter((element) => norm(visibleText(element)) === wanted)
      .map((element) => element.closest(optionSelector) || element)
      .filter(visible);
    if (options[0]) return options[0];

    const fuzzy = optionScope.flatMap((root) => Array.from(root.querySelectorAll(optionSelector)))
      .filter(visible)
      .filter((element) => norm(visibleText(element)).includes(wanted))
      .map((element) => element.closest(optionSelector) || element)
      .filter(visible);
    return fuzzy[0] || null;
  }

  function chooseRadio(text) {
    const node = findByText(text, ".el-radio,label,span");
    if (!node) return false;
    const clickable = node.closest("label") || node.closest(".el-radio") || node;
    return clickElement(clickable);
  }

  function clickButton(text, root) {
    const button = findByText(text, "button,.el-button,a,span", root);
    if (!button) return false;
    const target = button.closest("button") || button;
    const className = String(target.className || "");
    const disabled = target.disabled ||
      target.getAttribute("disabled") !== null ||
      target.getAttribute("aria-disabled") === "true" ||
      /\bis-disabled\b|\bdisabled\b/.test(className);
    if (disabled) return false;
    return clickElement(target);
  }

  function hasPointsGiftFields() {
    return Boolean(
      findLabelElement("赠送量") ||
      findLabelElement("扣除方式") ||
      findByText("转移点数", "button,.el-button,a,span")
    );
  }

  async function ensurePointsGiftTab() {
    if (hasPointsGiftFields()) return true;

    const tab = findByText("点数赠送", "a,span,div,li");
    if (!tab) {
      throw new Error("当前页面没有找到“点数赠送”页签，请先进入“用户权益 > 点数赠送”后再操作。");
    }

    clickElement(tab.closest("a,li,div,span") || tab);
    await wait(600);

    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (hasPointsGiftFields()) return true;
      await wait(200);
    }

    throw new Error("已尝试切到“点数赠送”页签，但页面还没有出现点数表单，请手动点一下“点数赠送”再试。");
  }

  function clickInputSearch(input) {
    if (!input) return false;
    const nearbyButton = findNearbySearchButton(input);
    if (nearbyButton) {
      clickElement(nearbyButton);
    }
    const wrapper = input.closest(".el-input,.hlg-input") ||
      input.parentElement?.closest?.(".el-input,.hlg-input") ||
      input.parentElement;
    const suffix = wrapper?.querySelector([
      "button",
      ".el-input__suffix .el-input__icon",
      ".el-input__icon",
      ".el-input__suffix",
      ".hlg-input__suffix .hlg-input__icon",
      ".hlg-input__icon",
      ".hlg-input__suffix",
      "[class*='input__suffix']",
      "[class*='search']"
    ].join(","));
    if (!nearbyButton && suffix && visible(suffix)) {
      clickElement(suffix);
    }
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
    return true;
  }

  function findNearbySearchButton(input) {
    const inputRect = input.getBoundingClientRect();
    const inputCenterY = inputRect.top + inputRect.height / 2;
    const maxRowGap = Math.max(18, inputRect.height * 0.75);
    const pointHit = findSearchButtonByPoint(inputRect, inputCenterY);
    if (pointHit) return pointHit;
    return Array.from(document.querySelectorAll("button,[role='button'],.el-input__icon,.hlg-input__icon,[class*='search']"))
      .filter(visible)
      .filter((element) => !element.closest(dropdownSelector))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const rowGap = Math.abs(rect.top + rect.height / 2 - inputCenterY);
        const isRightSide = rect.left >= inputRect.left;
        const text = visibleText(element);
        const className = String(element.className || "");
        const looksSearch = /搜|查|search|suffix|icon/.test(`${text}${className}`);
        const score = (looksSearch ? 0 : 1000) + (isRightSide ? 0 : 5000) + rowGap * 20 + Math.max(0, rect.left - inputRect.right);
        return { element, rowGap, score, isRightSide };
      })
      .filter((item) => item.rowGap < maxRowGap && item.isRightSide)
      .sort((a, b) => a.score - b.score)[0]?.element || null;
  }

  function findSearchButtonByPoint(inputRect, inputCenterY) {
    const points = [
      inputRect.right - 12,
      inputRect.right + 8,
      inputRect.right + 22,
      inputRect.right + 36
    ];
    for (const x of points) {
      const hit = document.elementFromPoint(x, inputCenterY);
      let node = hit;
      for (let depth = 0; node && depth < 5; depth += 1, node = node.parentElement) {
        if (!visible(node) || node.closest(dropdownSelector)) continue;
        const className = String(node.className || "");
        const text = visibleText(node);
        if (node.matches?.("button,[role='button']") || /search|suffix|icon|input__suffix/i.test(className) || /搜|查/.test(text)) {
          return node;
        }
      }
    }
    return null;
  }

  async function setPageFieldValue(labelText, value, options = {}) {
    const runtime = globalThis.chrome?.runtime;
    const fieldType = options.fieldType || options.type || "";
    if (runtime?.sendMessage) {
      try {
        const response = await sendRuntimeMessage(runtime, {
          type: "set-element-ui-field",
          labelText,
          value,
          fieldType,
          search: Boolean(options.search),
          blur: options.blur !== false
        });

        if (response?.ok && response.result?.ok !== false) {
          if (norm(labelText).includes(norm("卖家ID"))) {
            await wait(180);
            const control = findControlByLabel(labelText, fieldType);
            if (control && norm(control.value) === norm(value)) {
              if (options.search) {
                await wait(80);
                clickInputSearch(control);
              }
              return response.result || { ok: true };
            }
            console.warn("[转点数助手] 卖家ID字段未保持目标值，尝试页面内兜底。", {
              expected: value,
              actual: control?.value || ""
            });
          } else {
            return response.result || { ok: true };
          }
        }
        console.warn("[转点数助手] 扩展后台填写字段失败，尝试页面内兜底。", response?.error || response);
      } catch (error) {
        console.warn("[转点数助手] 扩展后台填写字段通道失败，尝试页面内兜底。", error);
      }
    }

    const control = findControlByLabel(labelText, fieldType);
    if (!control) throw new Error(`没有找到“${labelText}”输入框`);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      control.focus();
      setNativeValue(control, value, { blur: options.blur !== false });
      await wait(100);
      if (norm(control.value) === norm(value)) break;
    }
    if (norm(control.value) !== norm(value)) {
      throw new Error(`“${labelText}”没有填入成功，请手动检查后台字段。`);
    }
    if (options.search) clickInputSearch(control);
    return { ok: true, value: control.value };
  }

  function parseNumber(text) {
    const match = String(text || "").replace(/,/g, "").match(/-?\d+/);
    return match ? Number.parseInt(match[0], 10) : 0;
  }

  function tableRows(root) {
    const scope = root || document;
    const rows = [];
    for (const tr of Array.from(scope.querySelectorAll("tr"))) {
      if (!visible(tr)) continue;
      const cells = Array.from(tr.querySelectorAll("td"))
        .map((cell) => visibleText(cell))
        .filter(Boolean);
      if (cells.length >= 4) rows.push(cells);
    }
    return rows;
  }

  function normalizeStoreForMatch(value) {
    return norm(value)
      .replace(/(?:的)?店铺$/g, "")
      .replace(/(?:的)?店$/g, "")
      .replace(/卖家ID$/g, "");
  }

  function sourceMatchesRow(sourceName, rowName) {
    const source = normalizeStoreForMatch(sourceName);
    const row = normalizeStoreForMatch(rowName);
    if (!source || !row) return false;
    return source === row || source.includes(row) || row.includes(source);
  }

  function uniqueRows(rows) {
    const seen = new Set();
    return rows.filter((row) => {
      const key = `${row.name}|${row.version}|${row.expiresAt}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function readSourceResult() {
    const rows = tableRows(document).map((cells) => ({
      name: cells[0],
      version: cells[1],
      totalPoints: parseNumber(cells[2]),
      innerPoints: parseNumber(cells[3]),
      expiresAt: cells[4] || ""
    }));

    const expected = parsed?.sourceStores || [];
    let matched = expected.length === 0
      ? rows
      : rows.filter((row) => expected.some((sourceName) => sourceMatchesRow(sourceName, row.name)));

    if (expected.length > 0 && matched.length < expected.length && rows.length === expected.length) {
      matched = rows;
    }

    matched = uniqueRows(matched);
    const maxInner = matched.reduce((max, row) => Math.max(max, row.innerPoints || 0), 0);
    return { rows, matched, maxInner };
  }

  function computeDeductAmount(sourceResult) {
    if (parsed?.explicitAmount) return parsed.explicitAmount;
    const minAmount = Math.max(1, Number.parseInt(settings.minDeductAmount, 10) || 10000);
    const amount = Math.max(minAmount, (sourceResult?.maxInner || 0) + 1);
    return -amount;
  }

  function isSingleGiftMode() {
    return parsed?.mode === "singleGift";
  }

  function hasActionableParsedFields() {
    if (!parsed) return false;
    if (isSingleGiftMode()) return Boolean(parsed.singleStore);
    return parsed.sourceStores.length > 0 && Boolean(parsed.targetStore);
  }

  function isEmptyParsedResult() {
    return Boolean(parsed) &&
      !isSingleGiftMode() &&
      parsed.sourceStores.length === 0 &&
      !parsed.targetStore;
  }

  async function waitForSourceResult(expectedCount, timeoutMs = 4500) {
    const deadline = Date.now() + timeoutMs;
    let best = readSourceResult();

    while (Date.now() < deadline) {
      const current = readSourceResult();
      if (current.matched.length >= expectedCount || current.rows.length >= expectedCount) {
        return current;
      }
      if (current.matched.length > best.matched.length || current.rows.length > best.rows.length) {
        best = current;
      }
      await wait(250);
    }

    return best;
  }

  async function fillMainForm(openTransferDialog) {
    if (!parsed) throw new Error("请先解析客户信息");
    if (isSingleGiftMode()) {
      await fillSingleGiftForm();
      return;
    }
    if (!parsed.sourceStores.length || !parsed.targetStore) {
      throw new Error("来源店铺或接收店铺没有识别完整，请先手动修正");
    }

    await ensurePointsGiftTab();
    parsed.platform = normalizeLegacyPlatform(parsed.platform);
    await selectDropdownValue("平台", parsed.platform);
    await wait(700);

    await setPageFieldValue("卖家ID", parsed.sourceQuery, { search: true, blur: true });
    status(`已搜索来源店铺：${parsed.sourceQuery}`);

    await wait(500);
    chooseRadio("内购点数");

    const sourceResult = await waitForSourceResult(parsed.sourceStores.length);
    const amount = computeDeductAmount(sourceResult);
    await setPageFieldValue("赠送量", String(amount), { blur: false });

    chooseRadio("不限制时长");

    try {
      await setPageFieldValue("赠送原因", parsed.reason || settings.reason || "1", { fieldType: "textarea" });
    } catch (error) {
      console.warn("[转点数助手] 赠送原因自动填写失败。", error);
    }

    renderResult(sourceResult, amount);
    status(`已填入扣除量 ${amount}，来源店铺匹配 ${sourceResult.matched.length}/${parsed.sourceStores.length}`);

    if (openTransferDialog) {
      if (sourceResult.matched.length < parsed.sourceStores.length) {
        throw new Error(`来源店铺只匹配 ${sourceResult.matched.length}/${parsed.sourceStores.length}，已停止打开转移弹窗，请先核对卖家ID搜索结果。`);
      }
      await wait(250);
      if (!clickButton("转移点数")) {
        throw new Error("“转移点数”按钮不可用，请先确认来源店铺搜索结果和扣除量。");
      }
      await wait(600);
      await fillTransferDialog();
    }

    await rememberRecentPlatform(parsed.platform);
  }

  async function fillSingleGiftForm() {
    if (!parsed?.singleStore) {
      throw new Error("店铺没有识别完整，请先手动修正。");
    }

    await ensurePointsGiftTab();
    parsed.platform = normalizeLegacyPlatform(parsed.platform);
    await selectDropdownValue("平台", parsed.platform);
    await wait(700);

    await setPageFieldValue("卖家ID", parsed.singleStore, { search: true, blur: true });
    status(`已搜索店铺：${parsed.singleStore}`);

    await wait(500);
    chooseRadio("内购点数");

    const amountValue = parsed.explicitAmount === null || parsed.explicitAmount === undefined
      ? ""
      : String(Math.abs(parsed.explicitAmount));
    await setPageFieldValue("赠送量", amountValue, { blur: false });

    chooseRadio("不限制时长");

    try {
      await setPageFieldValue("赠送原因", parsed.reason || settings.reason || "1", { fieldType: "textarea" });
    } catch (error) {
      console.warn("[转点数助手] 赠送原因自动填写失败。", error);
    }

    renderResult(null, amountValue);
    const amountText = amountValue ? `，赠送量 ${amountValue}` : "，赠送量留空";
    status(`已填入赠送表单${amountText}。请核对后手动点击“赠送”或“强制赠送”。`);
    await rememberRecentPlatform(parsed.platform);
  }

  async function fillTransferDialog() {
    const dialog = Array.from(document.querySelectorAll(".el-dialog,.hlg-dialog,[role='dialog'],[class*='dialog'],[class*='modal']"))
      .filter(visible)
      .find((element) => norm(visibleText(element)).includes(norm("转移点数")));

    if (!dialog) {
      throw new Error("转移弹窗没有打开，请先确认来源店铺都命中。");
    }

    const receiverInput = Array.from(dialog.querySelectorAll("input"))
      .filter(visible)
      .find((input) => !input.value || input.value.includes(parsed.targetStore) || input.placeholder.includes("店铺")) ||
      findControlByLabel("接收的店铺");

    if (!receiverInput) throw new Error("没有找到弹窗里的“接收的店铺”输入框");
    setNativeValue(receiverInput, parsed.targetStore, { blur: false });

    const receiverResult = await queryReceiverStore(dialog, receiverInput);
    if (!receiverResult.matched.length) {
      throw new Error(`接收店铺没有查询到：${parsed.targetStore}。请先手动点弹窗里的“查询”核对。`);
    }
    status(`接收店铺已查询：${receiverResult.matched[0].name}。请核对弹窗内容后手动点“确认”。`);
  }

  function readReceiverResult(dialog) {
    const rows = tableRows(dialog).map((cells) => ({
      name: cells[0],
      version: cells[1],
      totalPoints: parseNumber(cells[2]),
      innerPoints: parseNumber(cells[3]),
      expiresAt: cells[4] || ""
    }));
    const matched = uniqueRows(rows.filter((row) => sourceMatchesRow(parsed.targetStore, row.name)));
    return { rows, matched };
  }

  async function queryReceiverStore(dialog, receiverInput) {
    let best = readReceiverResult(dialog);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (best.matched.length) return best;
      await wait(attempt === 0 ? 180 : 300);
      if (!clickButton("查询", dialog)) {
        clickInputSearch(receiverInput);
      }
      await wait(900);
      const current = readReceiverResult(dialog);
      if (current.matched.length || current.rows.length > best.rows.length) best = current;
    }
    return best;
  }

  async function loadSettings() {
    return new Promise((resolve) => {
      const chromeApi = globalThis.chrome;
      if (!chromeApi?.storage?.local) {
        resolve({ ...DEFAULT_SETTINGS });
        return;
      }
      chromeApi.storage.local.get(DEFAULT_SETTINGS, (items) => {
        const next = { ...items };
        next.platformFallback = normalizeLegacyPlatform(next.platformFallback || DEFAULT_SETTINGS.platformFallback);
        if (!next.platformOptions) next.platformOptions = DEFAULT_SETTINGS.platformOptions;
        next.recentPlatforms = normalizeRecentPlatforms(next.recentPlatforms);
        resolve(next);
      });
    });
  }

  function saveText(text) {
    const textarea = document.querySelector(`#${ASSISTANT_ID} textarea`);
    if (textarea) textarea.value = text;
    parseCurrentText();
  }

  function parseCurrentText() {
    const textarea = document.querySelector(`#${ASSISTANT_ID} textarea`);
    parsed = window.PointTransferParser.parseTransferRequest(textarea?.value || "", settings);
    if (manualPlatformOverride && draftPlatform) parsed.platform = draftPlatform;
    else draftPlatform = normalizeLegacyPlatform(parsed.platform || draftPlatform);
    renderResult();
    if (isSingleGiftMode() && parsed.confidence === "high") {
      status("已识别单店赠送信息，可以填入赠送表单。");
    } else if (parsed.confidence === "high") {
      status("已识别来源店铺和接收店铺，可以填入后台。");
    } else {
      status(isSingleGiftMode()
        ? "识别结果需要检查：请补全店铺。"
        : "识别结果需要检查：请补全来源店铺和接收店铺。");
    }
  }

  function updateParsedFromInputs() {
    const root = document.getElementById(ASSISTANT_ID);
    if (!root || !parsed) return;
    parsed.platform = normalizeLegacyPlatform(root.querySelector("[data-field='platform']").value.trim());
    draftPlatform = parsed.platform;
    manualPlatformOverride = true;
    if (isSingleGiftMode()) {
      parsed.singleStore = root.querySelector("[data-field='store']").value.trim();
      parsed.sourceStores = [];
      parsed.targetStore = "";
      parsed.sourceQuery = parsed.singleStore;
      parsed.reason = root.querySelector("[data-field='reason']").value.trim() || settings.reason || "1";
      const explicitAmount = root.querySelector("[data-field='amount']").value.trim();
      parsed.explicitAmount = explicitAmount ? Math.abs(Number.parseInt(explicitAmount, 10)) : null;
      return;
    }
    parsed.sourceStores = root.querySelector("[data-field='sources']").value
      .split(/[,，;；、\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    parsed.targetStore = root.querySelector("[data-field='target']").value.trim();
    parsed.sourceQuery = parsed.sourceStores.join(",");
    parsed.reason = root.querySelector("[data-field='reason']").value.trim() || settings.reason || "1";
    const explicitAmount = root.querySelector("[data-field='amount']").value.trim();
    parsed.explicitAmount = explicitAmount ? Number.parseInt(explicitAmount, 10) : null;
  }

  function updateActionControls() {
    const root = document.getElementById(ASSISTANT_ID);
    if (!root) return;
    const fillButton = root.querySelector("[data-action='fill']");
    const prepareButton = root.querySelector("[data-action='prepare']");
    if (!fillButton || !prepareButton) return;
    const singleMode = isSingleGiftMode();
    const canFill = hasActionableParsedFields();
    fillButton.textContent = singleMode ? "填入赠送表单" : "填入后台";
    fillButton.disabled = busy || !canFill;
    prepareButton.hidden = singleMode;
    prepareButton.disabled = busy || !canFill;
  }

  function renderResult(sourceResult, computedAmount) {
    const root = document.getElementById(ASSISTANT_ID);
    if (!root) return;
    const result = root.querySelector(".pta-result");
    if (!result) return;

    const selectedPlatform = displayedPlatform();
    const recentPlatforms = normalizeRecentPlatforms(settings.recentPlatforms);
    const shortcutPlatforms = recentPlatforms.length
      ? recentPlatforms
      : selectedPlatform ? [selectedPlatform] : [];
    const platformSelect = platformOptions().map((option) => {
      const selected = option === selectedPlatform ? " selected" : "";
      return `<option value="${escapeHtml(option)}"${selected}>${escapeHtml(option)}</option>`;
    }).join("");
    const shortcutButtons = shortcutPlatforms.map((option) => {
      const active = option === selectedPlatform ? " pta-platform-shortcut-active" : "";
      return `<button type="button" class="pta-platform-shortcut${active}" data-platform-button="${escapeHtml(option)}">${escapeHtml(option)}</button>`;
    }).join("");

    if (!parsed) {
      result.innerHTML = `
        <div class="pta-mode pta-mode-idle">等待解析：未进入任何模式</div>
        <label>平台<select data-field="platform">${platformSelect}</select></label>
        <div class="pta-shortcuts">
          ${shortcutButtons || '<div class="pta-empty">最近用过的平台会显示在这里。</div>'}
        </div>
        <div class="pta-hint">截图或文字里没带平台时，会先用这里的默认平台；你也可以先手动切换。</div>
        <div class="pta-empty">粘贴客户转点数文字后会在这里预览。</div>
      `;
      updateActionControls();
      return;
    }

    const amountValue = parsed.explicitAmount ?? computedAmount ?? "";
    if (isEmptyParsedResult()) {
      result.innerHTML = `
        <div class="pta-mode pta-mode-idle">未识别到可操作店铺</div>
        <label>平台<select data-field="platform">${platformSelect}</select></label>
        <div class="pta-shortcuts">
          ${shortcutButtons || '<div class="pta-empty">最近用过的平台会显示在这里。</div>'}
        </div>
        <div class="pta-hint">这类内容通常是 OCR 返回的空摘要，例如“来源店铺：无 / 接收店铺：无”。请粘贴客户原话，或直接把客户聊天截图重新粘进上方文本框。</div>
      `;
      updateActionControls();
      return;
    }

    if (isSingleGiftMode()) {
      result.innerHTML = `
        <div class="pta-mode pta-mode-single">当前模式：单店赠送/加点</div>
        <label>平台<select data-field="platform">${platformSelect}</select></label>
        <div class="pta-shortcuts">
          ${shortcutButtons || '<div class="pta-empty">最近用过的平台会显示在这里。</div>'}
        </div>
        <label>店铺<input data-field="store" value="${escapeHtml(parsed.singleStore)}"></label>
        <label>赠送原因<input data-field="reason" value="${escapeHtml(parsed.reason || settings.reason || "1")}"></label>
        <label>赠送量<input data-field="amount" placeholder="没写点数时留空，手动填写" value="${escapeHtml(amountValue)}"></label>
        <div class="pta-hint">识别依据：没有转移关键词，且只识别到 1 个店铺。只填赠送表单，不打开转移弹窗，不自动提交。</div>
      `;
      updateActionControls();
      return;
    }

    const matchedText = sourceResult
      ? `${sourceResult.matched.length}/${parsed.sourceStores.length} 个来源店铺，最大内购点数 ${sourceResult.maxInner}`
      : "填表后自动读取后台结果";

    result.innerHTML = `
      <div class="pta-mode pta-mode-transfer">当前模式：转移扣点</div>
      <label>平台<select data-field="platform">${platformSelect}</select></label>
      <div class="pta-shortcuts">
        ${shortcutButtons || '<div class="pta-empty">最近用过的平台会显示在这里。</div>'}
      </div>
      <label>来源店铺<input data-field="sources" value="${escapeHtml(parsed.sourceStores.join(","))}"></label>
      <label>接收店铺<input data-field="target" value="${escapeHtml(parsed.targetStore)}"></label>
      <label>赠送原因<input data-field="reason" value="${escapeHtml(parsed.reason || settings.reason || "1")}"></label>
      <label>固定扣除量<input data-field="amount" placeholder="留空则自动按后台点数计算" value="${escapeHtml(amountValue)}"></label>
      <div class="pta-hint">识别依据：检测到“点数转/转到/转给”等转移关键词，或识别到多个店铺。来源结果：${escapeHtml(matchedText)}</div>
    `;
    updateActionControls();
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function status(message, kind) {
    const node = document.querySelector(`#${ASSISTANT_ID} .pta-status`);
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind || "normal";
  }

  function setBusy(nextBusy) {
    busy = nextBusy;
    const root = document.getElementById(ASSISTANT_ID);
    if (!root) return;
    root.querySelectorAll("button").forEach((button) => {
      if (!button.classList.contains("pta-collapse")) button.disabled = busy;
    });
  }

  async function withBusy(action) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      console.error("[转点数助手]", error);
      status(error.message || String(error), "error");
    } finally {
      setBusy(false);
      updateActionControls();
    }
  }

  async function handlePaste(event) {
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    event.preventDefault();
    const file = imageItem.getAsFile();
    if (!file) return;

    if (!settings.minimaxApiKey) {
      status("已收到截图，但未配置 MiniMax API Key。可以先用系统图片取字复制文字，或到设置页填 Key。", "error");
      return;
    }

    await withBusy(async () => {
      status("正在识别截图文字...");
      const dataUrl = await fileToDataUrl(file);
      const extracted = await extractTextFromImage(dataUrl);
      saveText(extracted);
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function extractTextFromImage(dataUrl) {
    const runtime = globalThis.chrome?.runtime;
    if (runtime?.sendMessage) {
      try {
        const response = await sendRuntimeMessage(runtime, {
          type: "minimax-ocr",
          imageDataUrl: dataUrl,
          apiHost: settings.minimaxApiHost,
          apiKey: settings.minimaxApiKey
        });

        if (!response?.ok) {
          throw new Error(response?.error || "截图识别失败");
        }
        return response.text || "";
      } catch (error) {
        console.warn("[转点数助手] 扩展后台 OCR 通道失败，尝试直接请求 MiniMax。", error);
      }
    }

    return requestMiniMaxOcrDirect(dataUrl);
  }

  function sendRuntimeMessage(runtime, message) {
    return new Promise((resolve, reject) => {
      try {
        const maybePromise = runtime.sendMessage(message, (response) => {
          const lastError = runtime.lastError;
          if (lastError) reject(new Error(lastError.message));
          else resolve(response);
        });

        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(resolve, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  async function requestMiniMaxOcrDirect(dataUrl) {
    const apiKey = settings.minimaxApiKey || "";
    if (!apiKey) {
      throw new Error("未配置 MiniMax API Key，请先到设置页填写。");
    }

    const apiHost = normalizeMiniMaxHost(settings.minimaxApiHost);
    let response;
    try {
      response = await fetch(`${apiHost}/v1/coding_plan/vlm`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "MM-API-Source": "Minimax-MCP",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          prompt: buildOcrPrompt(),
          image_url: dataUrl
        })
      });
    } catch (error) {
      throw new Error(`MiniMax OCR 请求失败：${error.message || error}`);
    }

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error(`MiniMax OCR 返回非 JSON：HTTP ${response.status}`);
    }

    const statusCode = data?.base_resp?.status_code;
    if (!response.ok || statusCode !== 0) {
      const statusMsg = data?.base_resp?.status_msg || `HTTP ${response.status}`;
      throw new Error(`MiniMax OCR 失败：${statusMsg}`);
    }

    const content = String(data?.content || "").trim();
    if (!content) {
      throw new Error("MiniMax OCR 没有识别出文字。");
    }
    return content;
  }

  function normalizeMiniMaxHost(host) {
    const value = String(host || DEFAULT_SETTINGS.minimaxApiHost).trim().replace(/\/+$/, "");
    if (value === "https://api.minimax.io" || value === "https://api.minimaxi.com") return value;
    return DEFAULT_SETTINGS.minimaxApiHost;
  }

  function buildOcrPrompt() {
    return [
      "请从截图中提取与转店铺点数有关的文字。",
      "只输出原始有效信息，不要解释，不要加标题。",
      "必须保留平台、店铺名、点数数字、转移方向；如果只有一个店铺，也要保留这个店铺名。",
      "如果截图是微信聊天，只提取客户消息里要求操作的店铺信息。"
    ].join("\n");
  }

  function createPanel() {
    const root = document.createElement("section");
    root.id = ASSISTANT_ID;
    root.innerHTML = `
      <header>
        <strong>转点数助手</strong>
        <button class="pta-collapse" type="button" title="收起/展开">-</button>
      </header>
      <div class="pta-body">
        <textarea placeholder="粘贴微信客户文字。也可以直接粘贴截图，配置 MiniMax Key 后会自动取字。"></textarea>
        <div class="pta-actions">
          <button type="button" data-action="parse">解析</button>
          <button type="button" data-action="fill">填入后台</button>
          <button type="button" data-action="prepare">填入并打开转移</button>
        </div>
        <div class="pta-result"></div>
        <div class="pta-footer">
          <button type="button" data-action="options">设置</button>
          <button type="button" data-action="clear">清空</button>
        </div>
        <div class="pta-status">等待粘贴客户信息。</div>
      </div>
    `;

    root.querySelector("textarea").addEventListener("paste", handlePaste);
    root.querySelector(".pta-result").addEventListener("click", (event) => {
      const button = event.target.closest("[data-platform-button]");
      if (!button) return;
      applyPlatformSelection(button.dataset.platformButton);
    });
    root.querySelector(".pta-result").addEventListener("change", (event) => {
      if (!event.target.matches("[data-field='platform']")) return;
      applyPlatformSelection(event.target.value, { announce: false });
    });
    root.querySelector(".pta-result").addEventListener("input", (event) => {
      if (!event.target.matches("[data-field]")) return;
      updateParsedFromInputs();
      updateActionControls();
    });
    root.querySelector("[data-action='parse']").addEventListener("click", parseCurrentText);
    root.querySelector("[data-action='fill']").addEventListener("click", () => withBusy(async () => {
      updateParsedFromInputs();
      await fillMainForm(false);
    }));
    root.querySelector("[data-action='prepare']").addEventListener("click", () => withBusy(async () => {
      updateParsedFromInputs();
      await fillMainForm(true);
    }));
    root.querySelector("[data-action='options']").addEventListener("click", openSettingsPage);
    root.querySelector("[data-action='clear']").addEventListener("click", () => {
      root.querySelector("textarea").value = "";
      parsed = null;
      renderResult();
      status("已清空。");
    });
    root.querySelector(".pta-collapse").addEventListener("click", () => {
      collapsed = !collapsed;
      root.classList.toggle("pta-collapsed", collapsed);
      root.querySelector(".pta-collapse").textContent = collapsed ? "+" : "-";
    });

    document.body.appendChild(root);
    renderResult();
  }

  async function init() {
    settings = { ...DEFAULT_SETTINGS, ...(await loadSettings()) };
    draftPlatform = normalizeLegacyPlatform(settings.platformFallback || DEFAULT_SETTINGS.platformFallback);
    createPanel();
  }

  init();
})();
