(() => {
  const $ = (sel) => document.querySelector(sel);

  const mdInput = $("#mdInput");
  const preview = $("#preview");
  const editorMeta = $("#editorMeta");
  const btnCopy = $("#btnCopy");
  const btnClear = $("#btnClear");
  const toast = $("#toast");
  const guideGrid = $("#guideGrid");

  const GUIDE = [
    { title: "Bold", badge: "** **", example: "**bold text**" },
    { title: "Italic", badge: "* *", example: "*italic text*" },
    { title: "Underline", badge: "__ __", example: "__underlined__" },
    { title: "Strikethrough", badge: "~~ ~~", example: "~~struck~~" },
    { title: "Inline code", badge: "` `", example: "`const x = 1;`" },
    {
      title: "Code block",
      badge: "``` ```",
      example: "```js\nconsole.log('hello');\n```",
    },
    { title: "Quote", badge: ">", example: "> quoted line\n> second line" },
    { title: "Spoiler", badge: "|| ||", example: "||spoiler text||" },
    { title: "Heading", badge: "#", example: "# Heading 1\n## Heading 2\n### Heading 3" },
    { title: "Lists", badge: "- / 1.", example: "- item one\n- item two\n\n1. first\n2. second" },
    { title: "Link", badge: "[ ]( )", example: "[Discord](https://discord.com)" },
    { title: "Mentions", badge: "@", example: "Hello @someone — nice to meet you!" },
    { title: "Horizontal rule", badge: "---", example: "---" },
  ];

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("toast--show");
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => toast.classList.remove("toast--show"), 1100);
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function slugifyHeading(text) {
    return text
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 64);
  }

  function renderInlineDiscordish(text) {
    // Work on an already-escaped string (safe), inserting HTML tags.
    let s = text;

    // Links: [label](url)
    s = s.replace(
      /\[([^\]]+?)\]\((https?:\/\/[^\s)]+)\)/g,
      (_m, label, url) =>
        `<a href="${url}" target="_blank" rel="noreferrer noopener">${label}</a>`
    );

    // Spoilers: ||text||
    s = s.replace(/\|\|([\s\S]+?)\|\|/g, (_m, inner) => {
      return `<span class="spoiler" data-spoiler="1">${inner}</span>`;
    });

    // Inline code: `code`
    // Avoid matching across backticks repeatedly; keep simple.
    s = s.replace(/`([^`]+?)`/g, (_m, inner) => `<code>${inner}</code>`);

    // Bold: **text**
    s = s.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>");

    // Underline: __text__
    s = s.replace(/__([\s\S]+?)__/g, "<u>$1</u>");

    // Strikethrough: ~~text~~
    s = s.replace(/~~([\s\S]+?)~~/g, "<s>$1</s>");

    // Italic: *text* or _text_ (basic, avoid underscores in words)
    s = s.replace(/(^|[^\*])\*([^\s][\s\S]*?[^\s])\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^_])_([^\s][\s\S]*?[^\s])_(?!_)/g, "$1<em>$2</em>");

    // Mentions: @word (approximation)
    s = s.replace(/(^|[\s(])@([a-zA-Z0-9_]{2,32})\b/g, '$1<span class="mention">@$2</span>');

    // Newline in inline context should be handled by block renderer (we insert <br> there).
    return s;
  }

  function renderBlocksDiscordish(markdown) {
    const src = markdown.replace(/\r\n/g, "\n");

    // Pull out fenced code blocks first, replace with tokens.
    const codeBlocks = [];
    let text = src.replace(/```([a-zA-Z0-9_-]+)?\n([\s\S]*?)```/g, (_m, lang, body) => {
      const token = `@@CODEBLOCK_${codeBlocks.length}@@`;
      codeBlocks.push({ lang: (lang || "").trim(), body });
      return token;
    });

    // Escape everything else (prevents HTML injection).
    text = escapeHtml(text);

    // Re-inject code blocks as safe HTML (still escaped).
    for (let i = 0; i < codeBlocks.length; i++) {
      const { lang, body } = codeBlocks[i];
      const safeBody = escapeHtml(body).replace(/\n$/, "");
      const langLabel = lang ? `<span class="pill">${escapeHtml(lang)}</span>` : "";
      const block = `${langLabel}<pre><code>${safeBody}</code></pre>`;
      text = text.replace(`@@CODEBLOCK_${i}@@`, block);
    }

    // Split into lines and build blocks.
    const lines = text.split("\n");
    const out = [];

    let i = 0;
    const pushParagraph = (buffer) => {
      if (!buffer.length) return;
      const joined = buffer.join("\n");
      const withBreaks = renderInlineDiscordish(joined).replace(/\n/g, "<br>");
      out.push(`<p>${withBreaks}</p>`);
      buffer.length = 0;
    };

    const isHr = (l) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l);
    const isHeading = (l) => /^\s{0,3}#{1,3}\s+\S/.test(l);
    const isUl = (l) => /^\s*[-*]\s+/.test(l);
    const isOl = (l) => /^\s*\d+\.\s+/.test(l);
    const isQuote = (l) => /^\s*&gt;\s?/.test(l); // because '>' is escaped to &gt;

    const paragraph = [];

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) {
        pushParagraph(paragraph);
        i++;
        continue;
      }

      // HR
      if (isHr(line)) {
        pushParagraph(paragraph);
        out.push("<hr>");
        i++;
        continue;
      }

      // Heading (1..3)
      if (isHeading(line)) {
        pushParagraph(paragraph);
        const m = line.match(/^\s{0,3}(#{1,3})\s+([\s\S]+)$/);
        const level = m[1].length;
        const inner = m[2].trim();
        const id = slugifyHeading(inner);
        out.push(`<h${level} id="${id}">${renderInlineDiscordish(inner)}</h${level}>`);
        i++;
        continue;
      }

      // Blockquote group
      if (isQuote(line)) {
        pushParagraph(paragraph);
        const q = [];
        while (i < lines.length && isQuote(lines[i])) {
          q.push(lines[i].replace(/^\s*&gt;\s?/, ""));
          i++;
        }
        const inner = renderInlineDiscordish(q.join("\n")).replace(/\n/g, "<br>");
        out.push(`<blockquote>${inner}</blockquote>`);
        continue;
      }

      // Unordered list group
      if (isUl(line)) {
        pushParagraph(paragraph);
        const items = [];
        while (i < lines.length && isUl(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
          i++;
        }
        out.push(`<ul>${items.map((it) => `<li>${renderInlineDiscordish(it)}</li>`).join("")}</ul>`);
        continue;
      }

      // Ordered list group
      if (isOl(line)) {
        pushParagraph(paragraph);
        const items = [];
        while (i < lines.length && isOl(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
          i++;
        }
        out.push(`<ol>${items.map((it) => `<li>${renderInlineDiscordish(it)}</li>`).join("")}</ol>`);
        continue;
      }

      // Code blocks were already injected as <pre> in the escaped stream. Keep them as standalone blocks:
      if (line.includes("<pre><code>") || line.includes("</pre>") || line.includes("@@CODEBLOCK_")) {
        pushParagraph(paragraph);
        out.push(line);
        i++;
        continue;
      }

      paragraph.push(line);
      i++;
    }

    pushParagraph(paragraph);
    return out.join("\n");
  }

  function update() {
    const val = mdInput.value || "";
    editorMeta.textContent = `${val.length.toLocaleString()} chars`;
    preview.innerHTML = renderBlocksDiscordish(val);
  }

  function insertExample(example) {
    const current = mdInput.value || "";
    const needsGap = current && !current.endsWith("\n");
    const next = current + (needsGap ? "\n\n" : "") + example + "\n";
    mdInput.value = next;
    mdInput.focus();
    mdInput.setSelectionRange(next.length, next.length);
    update();
  }

  function buildGuide() {
    guideGrid.innerHTML = "";
    for (const item of GUIDE) {
      const card = document.createElement("div");
      card.className = "card";

      const top = document.createElement("div");
      top.className = "card__top";

      const title = document.createElement("div");
      title.className = "card__title";
      title.textContent = item.title;

      const badge = document.createElement("div");
      badge.className = "pill";
      badge.textContent = item.badge;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "exampleBtn";
      btn.textContent = item.example;
      btn.addEventListener("click", () => {
        insertExample(item.example);
        showToast("Example added to editor");
      });

      top.appendChild(title);
      top.appendChild(badge);
      card.appendChild(top);
      card.appendChild(btn);
      guideGrid.appendChild(card);
    }
  }

  function wireSpoilers() {
    preview.addEventListener("click", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains("spoiler")) return;
      target.classList.toggle("spoiler--revealed");
    });
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(mdInput.value || "");
      showToast("Copied markdown");
    } catch {
      showToast("Copy failed (clipboard blocked)");
    }
  }

  function clearEditor() {
    mdInput.value = "";
    update();
    showToast("Cleared");
  }

  // Boot
  buildGuide();
  wireSpoilers();

  mdInput.addEventListener("input", update);
  btnCopy.addEventListener("click", copyMarkdown);
  btnClear.addEventListener("click", clearEditor);

  // Starter content (only if empty)
  if (!mdInput.value.trim()) {
    mdInput.value =
      "**Welcome!**\n\n" +
      "This is a Discord-style markdown maker.\n\n" +
      "- Try __underline__ and ~~strikethrough~~\n" +
      "- Use `inline code` or a code block:\n\n" +
      "```js\n" +
      "console.log('Hello, Discord night theme');\n" +
      "```\n\n" +
      "> Click spoilers to reveal: ||secret||\n";
  }

  update();
})();
