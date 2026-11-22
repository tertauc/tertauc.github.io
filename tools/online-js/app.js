/* =========================================================
   JavaScript 在线运行：语法高亮、交互式执行、自动补全
   ========================================================= */
(function () {
  "use strict";

  var logEl = document.getElementById("console-log");
  var input = document.getElementById("code");
  var highlight = document.getElementById("highlight");
  var promptEl = document.getElementById("prompt");
  var replLine = document.getElementById("repl-line");
  var completionEl = document.getElementById("completion");
  var consoleEl = document.getElementById("console");
  if (!logEl || !input || !highlight || !replLine || !completionEl) return;

  /* ========================= 基础工具 ========================= */

  function esc(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  var TOKEN_RE = new RegExp(
    "(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)" +
      "|(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|`(?:\\\\.|[^`\\\\])*`)" +
      "|\\b(const|let|var|function|return|if|else|for|while|do|switch|case|default|break|continue|new|class|extends|super|try|catch|finally|throw|typeof|instanceof|in|of|async|await|yield|delete|void|import|export|from|true|false|null|undefined|this)\\b" +
      "|\\b(\\d+(?:\\.\\d+)?)\\b" +
      "|\\b(console|Math|JSON|Object|Array|String|Number|Boolean|Promise|Date|Map|Set|RegExp|Symbol|document|window|localStorage|sessionStorage|fetch|parseInt|parseFloat|isNaN|setTimeout|setInterval|clearTimeout|clearInterval)\\b",
    "g"
  );

  function highlightCode(code) {
    var out = "";
    var last = 0;
    var match;
    TOKEN_RE.lastIndex = 0;
    while ((match = TOKEN_RE.exec(code))) {
      out += esc(code.slice(last, match.index));
      var cls = match[1]
        ? "tok-comment"
        : match[2]
        ? "tok-string"
        : match[3]
        ? "tok-keyword"
        : match[4]
        ? "tok-number"
        : "tok-builtin";
      out += '<span class="' + cls + '">' + esc(match[0]) + "</span>";
      last = match.index + match[0].length;
    }
    out += esc(code.slice(last));
    return out;
  }

  function scrollToEnd() {
    logEl.scrollTop = logEl.scrollHeight;
  }

  /* 输出始终插在输入行之前，保证“输入 → 输出 → 新输入行”的顺序 */
  function addLine(html, className) {
    var line = document.createElement("div");
    line.className = "console-line " + (className || "");
    line.innerHTML = html;
    logEl.insertBefore(line, replLine);
    scrollToEnd();
  }

  function formatValue(value, depth) {
    depth = depth || 0;
    var type = typeof value;

    if (type === "string") return '<span class="tok-string">"' + esc(value) + '"</span>';
    if (type === "number" || type === "bigint") return '<span class="tok-number">' + esc(String(value)) + "</span>";
    if (type === "boolean") return '<span class="tok-keyword">' + value + "</span>";
    if (value === null) return '<span class="tok-null">null</span>';
    if (value === undefined) return '<span class="tok-null">undefined</span>';
    if (type === "symbol") return '<span class="tok-null">' + esc(String(value)) + "</span>";
    if (type === "function") {
      return '<span class="tok-function">ƒ ' + esc(value.name || "anonymous") + "()</span>";
    }
    if (typeof Node !== "undefined" && value instanceof Node) {
      return '<span class="tok-null">' + esc(String(value).slice(0, 90)) + "</span>";
    }
    if (depth > 1) return '<span class="tok-punct">' + (Array.isArray(value) ? "[…]" : "{…}") + "</span>";

    if (Array.isArray(value)) {
      var items = value.slice(0, 50).map(function (item) {
        return formatValue(item, depth + 1);
      });
      var suffix = value.length > 50 ? '<span class="tok-punct">, … ' + (value.length - 50) + " 项</span>" : "";
      return '<span class="tok-punct">[</span>' + items.join('<span class="tok-punct">, </span>') + suffix + '<span class="tok-punct">]</span>';
    }

    var keys;
    try {
      keys = Object.keys(value);
    } catch (e) {
      keys = [];
    }
    if (!keys.length) return '<span class="tok-punct">{}</span>';

    var pairs = keys.slice(0, 30).map(function (key) {
      return '<span class="tok-prop">' + esc(key) + '</span><span class="tok-punct">: </span>' + formatValue(value[key], depth + 1);
    });
    var more = keys.length > 30 ? '<span class="tok-punct">, … ' + (keys.length - 30) + " 项</span>" : "";
    return '<span class="tok-punct">{</span>' + pairs.join('<span class="tok-punct">, </span>') + more + '<span class="tok-punct">}</span>';
  }

  /* ========================= 沙箱执行 ========================= */

  var sandboxStore = Object.create(null);

  function createSandbox(store) {
    var proxy = new Proxy(store, {
      has: function () {
        return true;
      },
      get: function (target, key) {
        if (key in target) return target[key];
        try {
          return window[key];
        } catch (e) {
          return undefined;
        }
      },
      set: function (target, key, value) {
        target[key] = value;
        return true;
      }
    });
    return proxy;
  }

  var sandbox = createSandbox(sandboxStore);
  var history = [];
  var historyIndex = 0;
  var pending = "";
  var continued = false;

  function output(className) {
    return function () {
      var parts = Array.prototype.slice.call(arguments).map(function (item) {
        return formatValue(item, 0);
      });
      addLine(parts.join(" "), className);
    };
  }

  var consoleProxy = {
    log: output("console-line--result"),
    info: output("console-line--result"),
    debug: output("console-line--result"),
    dir: output("console-line--result"),
    warn: output("console-line--warn"),
    error: output("console-line--error"),
    table: output("console-line--result"),
    clear: function () {
      Array.prototype.slice.call(logEl.querySelectorAll(".console-line")).forEach(function (line) {
        line.remove();
      });
    }
  };

  sandbox.console = consoleProxy;

  function runCode(source) {
    var text = source.trim();
    if (!text) return;

    if (text === "clear()" || text === "console.clear()") {
      consoleProxy.clear();
      return;
    }

    /* let/const/var 改写为普通赋值，配合 with 实现跨次执行保留变量 */
    var code = text.replace(/(^|[;{}\n])\s*(?:let|const|var)\s+(?=[A-Za-z_$])/g, "$1 ");

    try {
      var runner = new Function(
        "sandbox",
        "console",
        "with (sandbox) { return eval(" + JSON.stringify(code) + "); }"
      );
      var result = runner(sandbox, consoleProxy);
      if (result !== undefined) {
        addLine(formatValue(result, 0), "console-line--result");
      }
    } catch (err) {
      var message = err && err.name ? err.name + ": " + err.message : String(err);
      addLine('<span class="tok-null">Uncaught</span> ' + esc(message), "console-line--error");
    }
  }

  /* 花括号未闭合则视为代码块没写完 */
  function isUnfinished(code) {
    var open = (code.match(/\{/g) || []).length;
    var close = (code.match(/\}/g) || []).length;
    return open > close;
  }

  /* ========================= 自动补全 ========================= */

  var TOP_ITEMS = [
    ["console", "对象", "浏览器控制台"],
    ["Math", "对象", "数学函数"],
    ["JSON", "对象", "JSON 解析与序列化"],
    ["Object", "对象", "对象工具"],
    ["Array", "对象", "数组工具"],
    ["String", "对象", "字符串工具"],
    ["Number", "对象", "数字工具"],
    ["Boolean", "对象", "布尔工具"],
    ["Promise", "对象", "异步对象"],
    ["Date", "对象", "日期时间"],
    ["Map", "对象", "键值集合"],
    ["Set", "对象", "去重集合"],
    ["RegExp", "对象", "正则表达式"],
    ["document", "对象", "DOM 文档"],
    ["window", "对象", "浏览器窗口"],
    ["localStorage", "对象", "本地存储"],
    ["fetch", "函数", "网络请求"],
    ["parseInt", "函数", "解析整数"],
    ["parseFloat", "函数", "解析浮点数"],
    ["isNaN", "函数", "是否为 NaN"],
    ["setTimeout", "函数", "延时执行"],
    ["setInterval", "函数", "定时执行"],
    ["const", "关键字", "声明常量"],
    ["let", "关键字", "声明变量"],
    ["var", "关键字", "声明变量"],
    ["function", "关键字", "声明函数"],
    ["return", "关键字", "返回值"],
    ["if", "关键字", "条件判断"],
    ["else", "关键字", "否则"],
    ["for", "关键字", "循环"],
    ["while", "关键字", "循环"],
    ["switch", "关键字", "分支"],
    ["case", "关键字", "分支"],
    ["break", "关键字", "跳出"],
    ["continue", "关键字", "继续"],
    ["new", "关键字", "创建实例"],
    ["class", "关键字", "类"],
    ["extends", "关键字", "继承"],
    ["try", "关键字", "捕获异常"],
    ["catch", "关键字", "异常处理"],
    ["finally", "关键字", "最终执行"],
    ["throw", "关键字", "抛出异常"],
    ["typeof", "关键字", "类型判断"],
    ["instanceof", "关键字", "实例判断"],
    ["async", "关键字", "异步函数"],
    ["await", "关键字", "等待异步"],
    ["true", "常量", "真值"],
    ["false", "常量", "假值"],
    ["null", "常量", "空值"],
    ["undefined", "常量", "未定义"],
    ["this", "关键字", "当前上下文"]
  ];

  var MEMBERS = {
    console: ["log", "info", "warn", "error", "debug", "dir", "table", "clear"],
    Math: ["abs", "ceil", "floor", "round", "trunc", "max", "min", "pow", "sqrt", "random", "sign", "PI", "E"],
    JSON: ["stringify", "parse"],
    Object: ["keys", "values", "entries", "assign", "freeze", "fromEntries", "create"],
    Array: ["isArray", "from", "of"],
    String: ["fromCharCode", "raw"],
    Number: ["isInteger", "isNaN", "parseInt", "parseFloat", "MAX_SAFE_INTEGER"],
    Promise: ["all", "allSettled", "race", "resolve", "reject"],
    document: ["querySelector", "querySelectorAll", "getElementById", "getElementsByClassName", "createElement", "addEventListener", "body", "head", "title"],
    window: ["innerWidth", "innerHeight", "location", "navigator", "addEventListener", "setTimeout", "setInterval"],
    localStorage: ["getItem", "setItem", "removeItem", "clear", "key"],
    sessionStorage: ["getItem", "setItem", "removeItem", "clear", "key"]
  };

  var COMMON_METHODS = [
    "length", "map", "filter", "reduce", "forEach", "find", "findIndex", "some", "every",
    "slice", "splice", "concat", "join", "sort", "reverse", "flat", "includes", "indexOf",
    "lastIndexOf", "push", "pop", "shift", "unshift", "split", "replace", "replaceAll",
    "toUpperCase", "toLowerCase", "trim", "startsWith", "endsWith", "repeat", "padStart",
    "padEnd", "charAt", "match", "test", "exec", "toString", "valueOf", "keys", "values", "entries"
  ];

  /* 扩充全局对象与成员，贴近 devtools 的补全范围 */
  var EXTRA_GLOBALS = (
    "Symbol BigInt Function WeakMap WeakSet Error TypeError RangeError SyntaxError ReferenceError " +
    "EvalError URIError isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI " +
    "queueMicrotask requestAnimationFrame cancelAnimationFrame structuredClone atob btoa " +
    "alert confirm prompt navigator location history screen performance sessionStorage crypto " +
    "Intl URL URLSearchParams FormData Blob File FileReader Image Audio Event CustomEvent Node Element HTMLElement"
  ).split(" ");

  var OBJECT_GLOBALS = (
    "Symbol BigInt WeakMap WeakSet Error TypeError RangeError SyntaxError ReferenceError EvalError URIError " +
    "navigator location history screen performance sessionStorage crypto Intl URL URLSearchParams FormData " +
    "Blob File FileReader Image Audio Event CustomEvent Node Element HTMLElement"
  ).split(" ");

  EXTRA_GLOBALS.forEach(function (name) {
    TOP_ITEMS.push([name, OBJECT_GLOBALS.indexOf(name) === -1 ? "函数" : "对象", ""]);
  });

  Object.assign(MEMBERS, {
    console: ["log", "info", "warn", "error", "debug", "dir", "dirxml", "table", "trace",
      "group", "groupCollapsed", "groupEnd", "time", "timeEnd", "timeLog",
      "count", "countReset", "assert", "clear"],
    Math: ["abs", "acos", "acosh", "asin", "asinh", "atan", "atan2", "atanh", "cbrt", "ceil", "clz32",
      "cos", "cosh", "exp", "expm1", "floor", "fround", "hypot", "imul", "log", "log1p", "log2", "log10",
      "max", "min", "pow", "random", "round", "sign", "sin", "sinh", "sqrt", "tan", "tanh", "trunc",
      "PI", "E", "LN2", "LN10", "LOG2E", "LOG10E", "SQRT2", "SQRT1_2"],
    JSON: ["parse", "stringify"],
    Object: ["assign", "create", "defineProperty", "defineProperties", "entries", "freeze", "fromEntries",
      "getOwnPropertyDescriptor", "getOwnPropertyNames", "getPrototypeOf", "hasOwn", "is", "isFrozen",
      "keys", "seal", "setPrototypeOf", "values"],
    Array: ["from", "isArray", "of"],
    String: ["fromCharCode", "fromCodePoint", "raw"],
    Number: ["isFinite", "isInteger", "isNaN", "isSafeInteger", "parseFloat", "parseInt",
      "EPSILON", "MAX_SAFE_INTEGER", "MAX_VALUE", "MIN_SAFE_INTEGER", "MIN_VALUE", "NaN",
      "POSITIVE_INFINITY", "NEGATIVE_INFINITY"],
    Promise: ["all", "allSettled", "any", "race", "reject", "resolve", "withResolvers"],
    Date: ["now", "parse", "UTC"],
    document: ["querySelector", "querySelectorAll", "getElementById", "getElementsByClassName",
      "getElementsByTagName", "createElement", "createTextNode", "createDocumentFragment",
      "addEventListener", "removeEventListener", "body", "head", "documentElement", "title",
      "cookie", "readyState", "location", "forms", "images", "links", "scripts"],
    window: ["innerWidth", "innerHeight", "outerWidth", "outerHeight", "scrollX", "scrollY",
      "devicePixelRatio", "location", "navigator", "history", "screen", "performance",
      "localStorage", "sessionStorage", "document", "addEventListener", "removeEventListener",
      "scrollTo", "scrollBy", "open", "close", "alert", "confirm", "prompt",
      "requestAnimationFrame", "setTimeout"],
    navigator: ["userAgent", "language", "languages", "platform", "online", "clipboard",
      "geolocation", "mediaDevices", "hardwareConcurrency"],
    location: ["href", "origin", "protocol", "host", "hostname", "port", "pathname", "search", "hash",
      "reload", "assign", "replace"],
    history: ["back", "forward", "go", "pushState", "replaceState", "length"],
    screen: ["width", "height", "availWidth", "availHeight", "colorDepth", "pixelDepth"],
    performance: ["now", "getEntries", "getEntriesByType", "mark", "measure", "timeOrigin"],
    Intl: ["DateTimeFormat", "NumberFormat", "Collator", "RelativeTimeFormat", "ListFormat", "PluralRules"],
    URL: ["createObjectURL", "revokeObjectURL"],
    localStorage: ["getItem", "setItem", "removeItem", "clear", "key", "length"],
    sessionStorage: ["getItem", "setItem", "removeItem", "clear", "key", "length"]
  });

  COMMON_METHODS = COMMON_METHODS.concat([
    "charAt", "charCodeAt", "codePointAt", "endsWith", "includes", "indexOf", "lastIndexOf",
    "localeCompare", "match", "matchAll", "normalize", "padEnd", "padStart", "repeat", "replace",
    "replaceAll", "search", "slice", "split", "startsWith", "substring", "toLocaleLowerCase",
    "toLocaleUpperCase", "toLowerCase", "toUpperCase", "trim", "trimEnd", "trimStart", "at",
    "every", "filter", "find", "findIndex", "findLast", "findLastIndex", "flat", "flatMap",
    "forEach", "join", "map", "pop", "push", "reduce", "reduceRight", "reverse", "shift", "some",
    "sort", "splice", "unshift", "toFixed", "toPrecision", "toExponential", "then", "catch",
    "finally", "has", "get", "set", "delete", "add", "clear", "size"
  ]);

  var completionItems = [];
  var activeIndex = 0;
  var tokenStart = 0;

  function currentToken() {
    var caret = input.selectionStart || 0;
    var before = input.value.slice(0, caret);
    var memberMatch = before.match(/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.([A-Za-z_$][\w$]*)?$/);
    if (memberMatch) {
      var receiver = memberMatch[1].split(".").pop();
      var prefix = memberMatch[2] || "";
      return { receiver: receiver, prefix: prefix, start: caret - prefix.length };
    }
    var plainMatch = before.match(/[A-Za-z_$][\w$]*$/);
    if (!plainMatch) return null;
    return { receiver: null, prefix: plainMatch[0], start: caret - plainMatch[0].length };
  }

  var KIND_WEIGHT = { "变量": 0, "关键字": 1, "常量": 1.5, "函数": 2, "对象": 2, "成员": 3 };

  /* 模糊匹配：精确 > 前缀 > 包含 > 子序列（fn → function，sxe → SyntaxError） */
  function matchScore(label, query) {
    if (!query) return 4;
    var text = label.toLowerCase();
    var target = query.toLowerCase();
    if (text === target) return 0;
    if (text.indexOf(target) === 0) return 1;
    var index = text.indexOf(target);
    if (index > 0) return 2 + index / 1000;

    var matched = 0;
    var start = -1;
    var last = -1;
    for (var i = 0; i < text.length && matched < target.length; i++) {
      if (text[i] === target[matched]) {
        if (start < 0) start = i;
        last = i;
        matched++;
      }
    }
    if (matched < target.length) return -1;
    return 3 + start / 1000 + (last - start + 1 - target.length) / 10000;
  }

  function buildItems(receiver, prefix) {
    var items = [];
    var seen = Object.create(null);

    function push(label, kind, desc) {
      var key = label.toLowerCase();
      if (seen[key]) return;
      var score = matchScore(label, prefix);
      if (score < 0) return;
      seen[key] = true;
      items.push({
        label: label,
        kind: kind,
        desc: desc,
        score: score,
        weight: KIND_WEIGHT[kind] === undefined ? 2 : KIND_WEIGHT[kind]
      });
    }

    if (receiver) {
      var pool = (MEMBERS[receiver] || []).concat(COMMON_METHODS);
      pool.forEach(function (name) {
        push(name, "成员", receiver + "." + name);
      });
    } else {
      Object.keys(sandboxStore).forEach(function (name) {
        if (name !== "console") push(name, "变量", "当前作用域");
      });
      TOP_ITEMS.forEach(function (item) {
        push(item[0], item[1], item[2]);
      });
    }

    items.sort(function (a, b) {
      if (a.score !== b.score) return a.score - b.score;
      if (a.weight !== b.weight) return a.weight - b.weight;
      if (a.label.length !== b.label.length) return a.label.length - b.label.length;
      return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
    });

    return items.slice(0, 60);
  }

  function closeCompletion() {
    completionEl.hidden = true;
    completionEl.innerHTML = "";
    completionItems = [];
    activeIndex = 0;
  }

  /* 浮层贴着当前输入行显示：上方放不下就放到下方 */
  function positionCompletion() {
    if (completionEl.hidden) return;
    var rect = replLine.getBoundingClientRect();
    var height = completionEl.offsetHeight;
    var width = Math.min(Math.max(rect.width - 30, 260), 380);
    var left = Math.min(Math.max(rect.left + 30, 12), window.innerWidth - width - 12);
    var above = rect.top - height - 10;
    var top = above >= 12 ? above : rect.bottom + 10;
    completionEl.style.left = left + "px";
    completionEl.style.top = top + "px";
    completionEl.style.width = width + "px";
  }

  function renderCompletion() {
    if (!completionItems.length) {
      closeCompletion();
      return;
    }
    var html = completionItems
      .map(function (item, index) {
        return (
          '<div class="completion-item' + (index === activeIndex ? " is-active" : "") + '" role="option" data-index="' + index + '">' +
          '<span class="completion-kind">' + esc(item.kind) + "</span>" +
          '<span class="completion-label">' + esc(item.label) + "</span>" +
          '<span class="completion-desc">' + esc(item.desc) + "</span>" +
          "</div>"
        );
      })
      .join("");
    completionEl.innerHTML = html;
    completionEl.hidden = false;
    positionCompletion();

    var active = completionEl.querySelector(".is-active");
    if (active) active.scrollIntoView({ block: "nearest" });
  }

  function refreshCompletion(force) {
    var token = currentToken();
    if (!token) {
      if (!force) {
        closeCompletion();
        return;
      }
      token = { receiver: null, prefix: "", start: input.selectionStart || 0 };
    }
    if (!token.prefix && !force) {
      closeCompletion();
      return;
    }
    completionItems = buildItems(token.receiver, token.prefix);
    tokenStart = token.start;
    activeIndex = 0;
    renderCompletion();
  }

  function acceptCompletion(item) {
    if (!item) return;
    var caret = input.selectionStart || 0;
    var value = input.value;
    input.value = value.slice(0, tokenStart) + item.label + value.slice(caret);
    var nextCaret = tokenStart + item.label.length;
    input.setSelectionRange(nextCaret, nextCaret);
    closeCompletion();
    syncHighlight();
    input.focus();
  }

  function syncHighlight() {
    highlight.innerHTML = highlightCode(input.value) || "&nbsp;";
  }

  /* ========================= 执行流程 ========================= */

  function setPrompt(mark) {
    promptEl.textContent = mark;
  }

  function resetPending() {
    pending = "";
    continued = false;
    setPrompt(">");
  }

  function submitLine() {
    var line = input.value;
    var source = pending + line;
    var mark = continued ? "·" : ">";

    addLine('<span class="console-echo-mark">' + mark + "</span> " + highlightCode(line), "console-line--echo");

    input.value = "";
    syncHighlight();
    closeCompletion();

    if (isUnfinished(source)) {
      pending = source + "\n";
      continued = true;
      setPrompt("·");
      scrollToEnd();
      return;
    }

    if (source.trim()) {
      history.push(source);
      historyIndex = history.length;
    }

    resetPending();
    runCode(source);
  }

  /* ========================= 事件绑定 ========================= */

  input.addEventListener("input", function () {
    syncHighlight();
    refreshCompletion();
  });

  input.addEventListener("keydown", function (event) {
    var open = !completionEl.hidden && completionItems.length > 0;

    if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      activeIndex =
        event.key === "ArrowDown"
          ? (activeIndex + 1) % completionItems.length
          : (activeIndex - 1 + completionItems.length) % completionItems.length;
      renderCompletion();
      return;
    }

    if (event.key === "Tab") {
      /* 拦截浏览器默认的焦点切换：Tab 打开补全，再次按下逐个向下选择 */
      event.preventDefault();
      if (open) {
        var step = event.shiftKey ? -1 : 1;
        activeIndex = (activeIndex + step + completionItems.length) % completionItems.length;
        renderCompletion();
      } else {
        refreshCompletion(true);
      }
      return;
    }

    if (open && event.key === "Enter") {
      event.preventDefault();
      acceptCompletion(completionItems[activeIndex]);
      return;
    }

    if (event.key === "Escape") {
      if (open) {
        closeCompletion();
      } else if (continued) {
        resetPending();
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      submitLine();
      return;
    }

    if (!open && (event.key === "ArrowUp" || event.key === "ArrowDown") && history.length) {
      event.preventDefault();
      historyIndex = Math.max(
        0,
        Math.min(history.length, historyIndex + (event.key === "ArrowUp" ? -1 : 1))
      );
      input.value = historyIndex === history.length ? "" : history[historyIndex];
      syncHighlight();
    }
  });

  completionEl.addEventListener("mousedown", function (event) {
    var item = event.target.closest(".completion-item");
    if (!item) return;
    event.preventDefault();
    acceptCompletion(completionItems[Number(item.getAttribute("data-index"))]);
  });

  document.addEventListener("mousedown", function (event) {
    if (event.target === input) return;
    if (completionEl.contains(event.target)) return;
    closeCompletion();
  });

  logEl.addEventListener("scroll", closeCompletion);
  window.addEventListener("resize", closeCompletion);

  logEl.addEventListener("click", function () {
    var selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    input.focus();
  });

  /* ========================= 窗口红绿灯 ========================= */

  var closeBtn = document.getElementById("tl-close");
  var minBtn = document.getElementById("tl-min");
  var maxBtn = document.getElementById("tl-max");

  if (closeBtn) {
    closeBtn.addEventListener("click", function () {
      window.location.href = "../";
    });
  }

  if (minBtn && consoleEl) {
    minBtn.addEventListener("click", function () {
      consoleEl.classList.remove("console--max");
      document.body.classList.remove("console-fullscreen");
      consoleEl.classList.toggle("console--collapsed");
    });
  }

  if (maxBtn && consoleEl) {
    maxBtn.addEventListener("click", function () {
      consoleEl.classList.remove("console--collapsed");
      var maximized = consoleEl.classList.toggle("console--max");
      document.body.classList.toggle("console-fullscreen", maximized);
      scrollToEnd();
    });
  }

  /* ========================= 初始状态 ========================= */

  syncHighlight();
  input.focus();
})();
