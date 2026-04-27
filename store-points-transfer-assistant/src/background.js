const DEFAULT_SETTINGS = {
  minimaxApiKey: "",
  minimaxApiHost: "https://api.minimaxi.com"
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;

  if (message.type === "minimax-ocr") {
    handleMiniMaxOcr(message)
      .then((text) => sendResponse({ ok: true, text }))
      .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
    return true;
  }

  if (message.type === "select-element-ui") {
    handleElementUiSelect(message, sender)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
    return true;
  }

  if (message.type === "set-element-ui-field") {
    handleElementUiFieldSet(message, sender)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));
    return true;
  }

  return false;
});

async function handleElementUiSelect(message, sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) throw new Error("没有拿到当前后台标签页。");
  if (!chrome.scripting?.executeScript) {
    throw new Error("扩展缺少 scripting 权限，无法选择后台平台。");
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: selectElementUiInPage,
    args: [message.labelText || "平台", message.value || ""]
  });

  const result = results?.[0]?.result;
  if (!result?.ok) {
    throw new Error(result?.error || "后台平台组件没有返回选择结果。");
  }
  return result;
}

async function handleElementUiFieldSet(message, sender) {
  const tabId = sender?.tab?.id;
  if (!tabId) throw new Error("没有拿到当前后台标签页。");
  if (!chrome.scripting?.executeScript) {
    throw new Error("扩展缺少 scripting 权限，无法填写后台字段。");
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: setElementUiFieldInPage,
    args: [
      message.labelText || "",
      message.value || "",
      {
        fieldType: message.fieldType || "",
        search: Boolean(message.search),
        blur: message.blur !== false
      }
    ]
  });

  const result = results?.[0]?.result;
  if (!result?.ok) {
    throw new Error(result?.error || "后台字段没有返回填写结果。");
  }
  return result;
}

function setElementUiFieldInPage(labelText, value, options) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const norm = (input) => String(input || "").replace(/\s+/g, "").trim();
  const visibleText = (element) => String(element ? element.textContent || element.innerText || "" : "").trim();
  const visible = (element) => {
    if (!element || element.closest("#point-transfer-assistant-root")) return false;
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  };
  const setNativeValue = (element, nextValue) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    element.focus();
    try {
      element.setSelectionRange?.(0, String(element.value || "").length);
    } catch (_error) {}
    if (setter) setter.call(element, nextValue);
    else element.value = nextValue;
    if (typeof InputEvent === "function") {
      element.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        cancelable: true,
        data: String(nextValue),
        inputType: "insertText"
      }));
    } else {
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
    element.dispatchEvent(new Event("change", { bubbles: true }));
    element.dispatchEvent(new KeyboardEvent("keyup", { key: "Process", bubbles: true }));
    element.dispatchEvent(new CompositionEvent("compositionend", { data: String(nextValue), bubbles: true }));
    syncFrameworkValue(element, nextValue);
    if (options.blur) element.dispatchEvent(new Event("blur", { bubbles: true }));
  };
  const syncFrameworkValue = (element, nextValue) => {
    let node = element;
    for (let depth = 0; node && depth < 7; depth += 1, node = node.parentElement) {
      try {
        const vue2 = node.__vue__;
        if (vue2?.$emit) {
          vue2.$emit("input", nextValue);
          vue2.$emit("change", nextValue);
          vue2.$emit("update:modelValue", nextValue);
        }
        if (vue2?.$data && Object.prototype.hasOwnProperty.call(vue2.$data, "value")) {
          vue2.$data.value = nextValue;
        }
      } catch (_error) {}

      try {
        const vue3 = node.__vueParentComponent;
        if (vue3?.emit) {
          vue3.emit("update:modelValue", nextValue);
          vue3.emit("input", nextValue);
          vue3.emit("change", nextValue);
        }
      } catch (_error) {}
    }
  };
  const clickElement = (element) => {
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
    return true;
  };
  const findByText = (text, selector, root) => {
    const wanted = norm(text);
    const scope = root || document;
    return Array.from(scope.querySelectorAll(selector || "label,span,div"))
      .filter(visible)
      .filter((element) => norm(visibleText(element)).includes(wanted))
      .sort((a, b) => visibleText(a).length - visibleText(b).length)[0] || null;
  };
  const selectRootSelector = ".el-select,.hlg-select,[class*='select']";
  const inputRootSelector = ".el-input,.hlg-input,[class*='input']";
  const dropdownSelector = ".el-select-dropdown,.hlg-select-dropdown,[class*='select-dropdown'],[class*='select__popper'],[role='listbox']";
  const optionSelector = ".el-select-dropdown__item,.hlg-select-option,[class*='select-option'],[role='option'],li";
  const closestSelectRoot = (element) => element?.closest(selectRootSelector) || null;
  const closestInputRoot = (element) => element?.closest(inputRootSelector) || null;
  const fieldVisible = (element) => visible(element) && !element.closest(dropdownSelector);
  const labelMatches = (element, text) => {
    const wanted = norm(text);
    const label = norm(visibleText(element)).replace(/[：:]/g, "");
    return label === wanted || label.endsWith(wanted);
  };
  const findLabelElement = (text) => {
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
  };
  const findControlNearLabel = (text, selector) => {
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
  };
  const findFormItem = (text) => {
    const label = findLabelElement(text);
    return label ? label.closest(".el-form-item") || label.parentElement : null;
  };
  const findControlByLabel = (text, fieldType) => {
    const sellerControl = findSellerSearchControl(text);
    if (sellerControl) return sellerControl;

    const formItem = findFormItem(text);
    const selector = fieldType === "textarea" ? "textarea" : "input,textarea";
    if (formItem) {
      const control = Array.from(formItem.querySelectorAll(selector)).find(fieldVisible);
      if (control) return control;
      let sibling = formItem.nextElementSibling;
      for (let i = 0; sibling && i < 3; i += 1, sibling = sibling.nextElementSibling) {
        const nearby = Array.from(sibling.querySelectorAll(selector)).find(fieldVisible);
        if (nearby) return nearby;
      }
    }
    return findControlNearLabel(text, selector);
  };
  const findSellerSearchControl = (text) => {
    if (!norm(text).includes(norm("卖家ID"))) return null;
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
  };
  const findNearbySearchButton = (input) => {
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
  };
  const findSearchButtonByPoint = (inputRect, inputCenterY) => {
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
  };
  const clickInputSearch = (input) => {
    const nearbyButton = findNearbySearchButton(input);
    if (nearbyButton) {
      clickElement(nearbyButton);
    }
    const wrapper = input.closest(".el-input,.hlg-input") ||
      input.parentElement?.closest?.(".el-input,.hlg-input") ||
      input.parentElement;
    const target = wrapper?.querySelector([
      "button",
      ".el-input__suffix .el-input__icon",
      ".el-input__icon",
      ".el-input__suffix",
      ".hlg-input__suffix .hlg-input__icon",
      ".hlg-input__icon",
      ".hlg-input__suffix",
      "[class*='input__suffix']",
      "[class*='search']"
    ].join(",")) || input;
    if (!nearbyButton) clickElement(target);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
  };

  return (async () => {
    try {
      if (!labelText) throw new Error("字段标签为空。");
      let control = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        control = findControlByLabel(labelText, options.fieldType);
        if (control) break;
        await wait(120);
      }
      if (!control) throw new Error(`没有找到“${labelText}”字段。`);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        control.focus();
        setNativeValue(control, value);
        await wait(120);
        if (norm(control.value) === norm(value)) break;
      }

      if (norm(control.value) !== norm(value)) {
        throw new Error(`“${labelText}”没有填入成功。`);
      }
      if (options.search) {
        clickInputSearch(control);
      }
      return { ok: true, value: control.value };
    } catch (error) {
      return { ok: false, error: error.message || String(error) };
    }
  })();
}

function selectElementUiInPage(labelText, targetValue) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const norm = (value) => String(value || "").replace(/\s+/g, "").trim();
  const visibleText = (element) => String(element ? element.textContent || element.innerText || "" : "").trim();
  const visible = (element) => {
    if (!element || element.closest("#point-transfer-assistant-root")) return false;
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  };
  const setNativeValue = (element, value) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const clickElement = (element) => {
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
    return true;
  };
  const findByText = (text, selector, root) => {
    const wanted = norm(text);
    const scope = root || document;
    return Array.from(scope.querySelectorAll(selector || "label,span,div"))
      .filter(visible)
      .filter((element) => norm(visibleText(element)).includes(wanted))
      .sort((a, b) => visibleText(a).length - visibleText(b).length)[0] || null;
  };
  const selectRootSelector = ".el-select,.hlg-select,[class*='select']";
  const inputRootSelector = ".el-input,.hlg-input,[class*='input']";
  const dropdownSelector = ".el-select-dropdown,.hlg-select-dropdown,[class*='select-dropdown'],[class*='select__popper'],[role='listbox']";
  const optionSelector = ".el-select-dropdown__item,.hlg-select-option,[class*='select-option'],[role='option'],li";
  const closestSelectRoot = (element) => element?.closest(selectRootSelector) || null;
  const closestInputRoot = (element) => element?.closest(inputRootSelector) || null;
  const labelMatches = (element, text) => {
    const wanted = norm(text);
    const label = norm(visibleText(element)).replace(/[：:]/g, "");
    return label === wanted || label.endsWith(wanted);
  };
  const findLabelElement = (text) => {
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
  };
  const findFormItem = (text) => {
    const label = findLabelElement(text);
    return label ? label.closest(".el-form-item") || label.parentElement : null;
  };
  const findControlNearLabel = (text, selector) => {
    const label = findLabelElement(text);
    if (!label) return null;

    const formItem = label.closest(".el-form-item");
    const formControl = formItem && Array.from(formItem.querySelectorAll(selector)).find(visible);
    if (formControl) return formControl;

    const labelRect = label.getBoundingClientRect();
    const labelCenterY = labelRect.top + labelRect.height / 2;
    const candidates = Array.from(document.querySelectorAll(selector))
      .filter(visible)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        const rowGap = Math.abs(centerY - labelCenterY);
        const isAfterLabel = rect.left >= labelRect.left - 4;
        const horizontalGap = Math.max(0, rect.left - labelRect.right);
        const verticalGap = Math.max(0, rect.top - labelRect.bottom);
        const score = (isAfterLabel ? 0 : 10000) + rowGap * 20 + horizontalGap + verticalGap * 50;
        return { element, score, rowGap };
      })
      .filter((item) => item.rowGap < 80)
      .sort((a, b) => a.score - b.score);

    return candidates[0]?.element || null;
  };
  const findVue = (root) => {
    const nodes = [root, ...Array.from(root?.querySelectorAll?.("*") || [])].filter(Boolean);
    const vms = nodes.map((node) => node.__vue__).filter(Boolean);
    return vms.find((vm) => typeof vm.handleOptionSelect === "function") ||
      vms.find((vm) => vm.$options?.name === "ElSelect") ||
      vms.find((vm) => Array.isArray(vm.options) || Array.isArray(vm.cachedOptions)) ||
      null;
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
  const summarize = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 180);
  const optionSummary = (options) => options.slice(0, 12).map((option) => summarize(labelOf(option))).filter(Boolean);
  const selected = (input, wrapper, vm) => {
    const wanted = norm(targetValue);
    const safeRead = (reader) => {
      try {
        return reader();
      } catch (_error) {
        return "";
      }
    };
    return norm(input?.value).includes(wanted) ||
      norm(visibleText(wrapper)).includes(wanted) ||
      norm(safeRead(() => vm?.selectedLabel)).includes(wanted) ||
      norm(safeRead(() => vm?.currentPlaceholder)).includes(wanted);
  };

  return (async () => {
    try {
      if (!targetValue) throw new Error("平台值为空。");
      const formItem = findFormItem(labelText);
      if (!formItem) throw new Error(`没有找到“${labelText}”表单项。`);
      let input =
        findControlNearLabel(labelText, "input") ||
        formItem.querySelector("input");
      let selectElement = closestSelectRoot(input) ||
        findControlNearLabel(labelText, selectRootSelector) ||
        closestInputRoot(input) ||
        formItem.querySelector(selectRootSelector) ||
        formItem.querySelector(inputRootSelector) ||
        input?.parentElement ||
        formItem;
      if (selected(input, selectElement)) return { ok: true, method: "already-selected" };

      const vm = findVue(selectElement) || findVue(formItem);
      let vmOptions = [];
      let vueError = "";
      try {
        vmOptions = vm ? collectOptions(vm) : [];
      } catch (error) {
        vueError = error.message || String(error);
      }
      const wanted = norm(targetValue);
      if (vm && vmOptions.length) {
        try {
          const option = vmOptions.find((item) => {
            return [item.value, item.label, item.currentLabel, labelOf(item)]
              .some((candidate) => norm(candidate) === wanted);
          });
          if (option) {
            const optionValue = "value" in option ? option.value : labelOf(option);
            if (typeof vm.handleOptionSelect === "function") {
              vm.handleOptionSelect(option, true);
            } else {
              vm.$emit && vm.$emit("input", optionValue);
              vm.emitChange && vm.emitChange(optionValue);
            }
            vm.$emit && vm.$emit("input", optionValue);
            vm.emitChange && vm.emitChange(optionValue);
            vm.selectedLabel = labelOf(option);
            vm.visible = false;
            vm.$forceUpdate && vm.$forceUpdate();
            await wait(250);
            if (selected(input, selectElement, vm)) return { ok: true, method: "vue", value: labelOf(option) };
          }
        } catch (error) {
          vueError = error.message || String(error);
        }
      }

      clickElement(selectElement);
      if (input && input !== selectElement) {
        await wait(80);
        clickElement(input);
      }
      await wait(250);
      const searchInput = Array.from(document.querySelectorAll(`${dropdownSelector} input,input[placeholder*='搜索'],input[placeholder*='请输入搜索内容']`))
        .filter(visible)[0];
      if (searchInput) {
        searchInput.focus();
        setNativeValue(searchInput, targetValue);
        await wait(350);
      }
      const dropdowns = Array.from(document.querySelectorAll(dropdownSelector)).filter(visible);
      const optionScope = dropdowns.length ? dropdowns : [document];
      const optionElement = optionScope.flatMap((root) => Array.from(root.querySelectorAll(`${optionSelector},span,div`)))
        .filter(visible)
        .filter((element) => norm(visibleText(element)) === wanted)
        .map((element) => element.closest(optionSelector) || element)
        .filter(visible)[0] ||
        optionScope.flatMap((root) => Array.from(root.querySelectorAll(optionSelector)))
          .filter(visible)
          .filter((element) => norm(visibleText(element)).includes(wanted))
          .map((element) => element.closest(optionSelector) || element)
          .filter(visible)[0];
      if (optionElement) {
        optionElement.scrollIntoView({ block: "center" });
        await wait(100);
        clickElement(optionElement);
        await wait(350);
        if (selected(input, selectElement, vm)) return { ok: true, method: "dom-click" };
      }

      const dropdownSamples = Array.from(document.querySelectorAll(optionSelector))
        .filter(visible)
        .map((element) => summarize(visibleText(element)))
        .filter(Boolean)
        .slice(0, 12);
      const selectorCounts = {
        elSelect: document.querySelectorAll(".el-select").length,
        hlgSelect: document.querySelectorAll(".hlg-select").length,
        selectLike: document.querySelectorAll(selectRootSelector).length,
        elInput: document.querySelectorAll(".el-input").length,
        hlgInput: document.querySelectorAll(".hlg-input").length,
        inputs: document.querySelectorAll("input").length
      };
      const nearbyInputs = Array.from(document.querySelectorAll("input"))
        .filter(visible)
        .slice(0, 8)
        .map((element) => summarize(element.value || element.placeholder || element.className));
      return {
        ok: false,
        error: `平台没有选上：${targetValue}；诊断：${JSON.stringify({
          label: summarize(visibleText(formItem.querySelector("label,.el-form-item__label") || formItem)),
          input: summarize(input?.value),
          inputPlaceholder: summarize(input?.placeholder),
          inputClass: summarize(input?.className),
          selectText: summarize(visibleText(selectElement)),
          selectClass: summarize(selectElement?.className),
          vmName: summarize(vm?.$options?.name),
          selectedLabel: (() => {
            try {
              return summarize(vm?.selectedLabel);
            } catch (error) {
              return `读取失败：${error.message || String(error)}`;
            }
          })(),
          vueError,
          selectorCounts,
          optionCount: vmOptions.length,
          options: optionSummary(vmOptions),
          nearbyInputs,
          dropdown: dropdownSamples
        })}`
      };
    } catch (error) {
      return { ok: false, error: error.message || String(error) };
    }
  })();
}

async function handleMiniMaxOcr(message) {
  const settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
  const apiKey = settings.minimaxApiKey || message.apiKey || "";
  const apiHost = normalizeHost(settings.minimaxApiHost || message.apiHost || DEFAULT_SETTINGS.minimaxApiHost);

  if (!apiKey) {
    throw new Error("未配置 MiniMax API Key，请先到设置页填写。");
  }
  if (!message.imageDataUrl) {
    throw new Error("没有收到可识别的截图。");
  }

  const response = await fetch(`${apiHost}/v1/coding_plan/vlm`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "MM-API-Source": "Minimax-MCP",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      prompt: buildOcrPrompt(),
      image_url: message.imageDataUrl
    })
  });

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

function normalizeHost(host) {
  const value = String(host || DEFAULT_SETTINGS.minimaxApiHost).trim().replace(/\/+$/, "");
  if (value === "https://api.minimax.io" || value === "https://api.minimaxi.com") return value;
  return DEFAULT_SETTINGS.minimaxApiHost;
}

function buildOcrPrompt() {
  return [
    "请从截图中提取与转店铺点数有关的文字。",
    "只输出原始有效信息，不要解释，不要加标题。",
    "必须保留平台、来源店铺、接收店铺、点数数字、转移方向。",
    "如果截图是微信聊天，只提取客户消息里要求操作的店铺信息。"
  ].join("\n");
}
