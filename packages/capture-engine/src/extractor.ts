import type { CaptureRegion, captureLimits, RawBlock, RawCapture, RawLink } from "@morph/contracts";

export interface ExtractorOptions {
  /** Time the extractor may spend before returning what it has, marked partial. */
  timeBudgetMs: number;
  limits: typeof captureLimits;
}

/**
 * MORPH's capture extractor (AD-42). It runs inside a website's isolated world through the
 * application's fixed capture script and returns a JSON string matching `rawCaptureSchema`.
 *
 * It must stay self-contained: it is serialized with `Function.prototype.toString`, so it may
 * reference nothing outside its own body (type-only imports are erased). It reads the rendered
 * DOM only. It never mutates the page, reads form values, storage or cookies, follows links,
 * scrolls, focuses, or evaluates page-supplied code. Hidden content, scripts, styles, form
 * controls and editable regions are skipped. Pages with visible credential, payment or
 * one-time-code fields, a signed-in session or a `noai` robots directive are withheld entirely:
 * those signals are read first, and no content is traversed when one is present.
 */
export function extractPage(options: ExtractorOptions): string {
  type Region = CaptureRegion;
  type Field = Extract<RawBlock, { kind: "records" }>["records"][number]["fields"][number];
  type ListBlock = Extract<RawBlock, { kind: "list" }>;
  type TableBlock = Extract<RawBlock, { kind: "table" }>;
  type RecordsBlock = Extract<RawBlock, { kind: "records" }>;
  interface State {
    hidden: boolean;
    /** The element's own text is not visible (visibility, transparent or tiny text). */
    quiet: boolean;
    block: boolean;
    pre: boolean;
    fixed: boolean;
    /** Lays its children out in a flex row. */
    row: boolean;
    /** A table cell (of a layout table walked as content). */
    cell: boolean;
    style: CSSStyleDeclaration | null;
  }
  interface Ctx {
    region: Region;
    sectioning: boolean;
    pre: boolean;
    quiet: boolean;
    caption: string | null;
    depth: number;
    /** The parent lays this element out in a flex row. */
    row: boolean;
  }
  interface Inline {
    text: string;
    links: RawLink[];
  }

  const started = performance.now();
  const deadline = started + options.timeBudgetMs;
  const L = options.limits;
  const doc = document;
  const MAX_DEPTH = 400;
  const docWidth = Math.max(doc.documentElement.scrollWidth, window.innerWidth);
  const scrollY = window.scrollY;

  const limits = new Set<RawCapture["limits"][number]>();
  const stats = {
    elements: doc.getElementsByTagName("*").length,
    hidden: 0,
    controls: 0,
    editable: 0,
    sensitiveFields: 0,
    footnoteMarkers: 0,
    decorativeImages: 0,
  };
  const unsupported = { frames: 0, canvas: 0, video: 0, audio: 0, embeds: 0, graphics: 0 };
  const blocks: RawBlock[] = [];
  const navigation: RawLink[] = [];
  let totalText = 0;
  let stopped = false;
  let work = 0;
  let recordGroups = 0;
  let headingAnchor: string | null = null;
  /** While record candidates are measured, nothing is counted: they may be walked again. */
  let probing = false;

  const clip = (value: string, max: number) => (value.length > max ? value.slice(0, max) : value);
  const squash = (value: string) => value.replace(/\s+/g, " ").trim();
  const count = (key: keyof typeof stats) => {
    if (!probing) stats[key] += 1;
  };
  const tick = () => {
    work += 1;
    if ((work & 255) === 0 && !stopped && performance.now() > deadline) {
      limits.add("time");
      stopped = true;
    }
    return stopped;
  };

  // ---------------------------------------------------------------- vocabulary
  const SKIP = new Set([
    "script",
    "style",
    "template",
    "noscript",
    "head",
    "meta",
    "link",
    "title",
    "base",
    "param",
    "source",
    "track",
    "area",
    "map",
    "wbr",
  ]);
  const CONTROLS = new Set([
    "button",
    "input",
    "select",
    "option",
    "optgroup",
    "datalist",
    "textarea",
    "progress",
    "meter",
    "output",
    "label",
  ]);
  const CONTROL_ROLES = new Set([
    "button",
    "checkbox",
    "combobox",
    "listbox",
    "menu",
    "menubar",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "radio",
    "radiogroup",
    "scrollbar",
    "searchbox",
    "slider",
    "spinbutton",
    "switch",
    "tab",
    "tablist",
    "textbox",
    "toolbar",
    "tooltip",
    "tree",
    "treeitem",
  ]);
  const FRAMES = new Set(["iframe", "frame", "frameset", "portal", "fencedframe"]);
  const EMBEDS = new Set(["object", "embed", "applet"]);
  const MEDIA = new Set(["canvas", "video", "audio", "svg"]);
  const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
  const LISTS = new Set(["ul", "ol", "menu", "dl"]);
  /** Elements that are never record units: text, and structures that are content already. */
  const TEXT_LEVEL = new Set([
    "p",
    "span",
    "a",
    "em",
    "strong",
    "b",
    "i",
    "u",
    "s",
    "small",
    "code",
    "pre",
    "blockquote",
    "img",
    "br",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "sup",
    "sub",
    "abbr",
    "cite",
    "q",
    "mark",
    "time",
    "dt",
    "dd",
    "figure",
    "hr",
    // Document structures of their own: a run of them is content, not records.
    "dl",
    "ul",
    "ol",
    "table",
  ]);
  const ROLE_REGIONS: Record<string, Region> = {
    main: "main",
    navigation: "navigation",
    search: "navigation",
    complementary: "complementary",
    banner: "header",
    contentinfo: "footer",
    dialog: "dialog",
    alertdialog: "dialog",
  };
  const STATE_CLASS =
    /^(?:is-|has-|js-|ng-|was-)|--|^(?:active|selected|current|open|closed|hidden|visible|odd|even|first|last|focus|hover|disabled|expanded|collapsed|new|read|unread|clearfix|loaded|lazy|in|show|fade)$/i;
  /** Presentational utility classes (Tailwind, Bootstrap, Tachyons ...): never field names. */
  const UTILITY_CLASS =
    /^(?:[mp][trblxyse]?-|-?(?:inset|top|left|right|bottom|z|order|gap|space|divide|ring|outline|opacity|duration|delay|ease|rotate|scale|translate|skew|origin|leading|tracking|line-clamp|basis|grow|shrink|columns|aspect|object|fill|stroke|cursor|select|pointer|align|place|self|content|justify|items|text|font|bg|from|via|to|d|col|w|h|size|min|max|border|rounded|shadow|color|position|float|overflow|whitespace|break|decoration|underline-offset|list|transition|animate|backdrop|blur|brightness|contrast|grayscale|invert|saturate|sepia|drop-shadow|v-align|lh|f|fw|fs|css|sc|jsx|svelte|emotion|tw)-|f\d|(?:inline-)?(?:block|flex|grid|table)$|^(?:hidden|visible|invisible|relative|absolute|static|sticky|fixed|contents|container|truncate|uppercase|lowercase|capitalize|italic|underline|antialiased|transition|grow|shrink|row|clearfix|sr-only|not-sr-only|prose|flow-root)$)/i;
  const MONO = /mono|courier|consolas|menlo|monaco|code/i;

  // ---------------------------------------------------------------- rendering
  const alpha = (color: string) => {
    if (color === "transparent") return 0;
    const match = /rgba?\(([^)]+)\)/.exec(color);
    if (!match?.[1]) return 1;
    const parts = match[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 4) return 1;
    const value = parts[3] ?? "1";
    return value.endsWith("%") ? Number.parseFloat(value) / 100 : Number.parseFloat(value);
  };
  const HIDDEN: State = {
    hidden: true,
    quiet: true,
    block: false,
    pre: false,
    fixed: false,
    row: false,
    cell: false,
    style: null,
  };

  /** Whether an element renders, and how its own text renders. */
  const measure = (el: Element): State => {
    const cs = getComputedStyle(el);
    const display = cs.display;
    if (display === "none") return HIDDEN;
    const contents = display === "contents";
    if (!contents && !el.checkVisibility()) return HIDDEN;
    if (Number.parseFloat(cs.opacity) === 0) return HIDDEN;
    const position = cs.position;
    const positioned = position === "absolute" || position === "fixed";
    const transformed = cs.transform !== "none";
    const clipped = cs.clipPath !== "none" || cs.clip !== "auto";
    const overflowing = cs.overflow !== "visible";
    if (!contents && (positioned || transformed || overflowing || clipped)) {
      if (/inset\((?:50|100)%/.test(cs.clipPath)) return HIDDEN;
      const rect = el.getBoundingClientRect();
      // Screen-reader-only and collapsed boxes: tiny and clipped.
      if ((rect.width < 2 || rect.height < 2) && (overflowing || clipped)) return HIDDEN;
      // Moved off the page.
      if (positioned || transformed) {
        const top = position === "fixed" ? rect.bottom : rect.bottom + scrollY;
        if (rect.right <= 0 || top <= 0 || rect.left >= docWidth) return HIDDEN;
      }
    }
    const fill = (cs as CSSStyleDeclaration & { webkitTextFillColor?: string }).webkitTextFillColor;
    const clipText =
      cs.backgroundClip === "text" ||
      (cs as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip ===
        "text";
    const quiet =
      cs.visibility !== "visible" ||
      Number.parseFloat(cs.fontSize) < 2 ||
      Number.parseFloat(cs.textIndent) <= -999 ||
      (alpha(fill || cs.color) === 0 && !clipText);
    return {
      hidden: false,
      quiet,
      block: !contents && !display.startsWith("inline") && !display.startsWith("ruby"),
      pre: /^pre|break-spaces/.test(cs.whiteSpace),
      fixed: position === "fixed",
      row: /^(?:inline-)?flex$/.test(display) && cs.flexDirection.startsWith("row"),
      cell: display === "table-cell",
      style: cs,
    };
  };
  // The page cannot change during extraction, so each element is measured once.
  const states = new Map<Element, State>();
  const inspect = (el: Element): State => {
    let state = states.get(el);
    if (!state) {
      state = measure(el);
      states.set(el, state);
    }
    return state;
  };

  const countHidden = (el: Element) => {
    if ((el.textContent ?? "").trim()) count("hidden");
  };
  const role = (el: Element) =>
    (el.getAttribute("role") ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
  const isControl = (el: Element) => CONTROLS.has(el.localName) || CONTROL_ROLES.has(role(el));
  const isEditable = (el: Element) =>
    (el as HTMLElement).isContentEditable === true && el.getAttribute("contenteditable") !== null;
  const hrefOf = (el: Element): string | null => {
    if (el.localName !== "a" || role(el) === "button") return null;
    const href = (el as HTMLAnchorElement).href;
    return typeof href === "string" && href ? href : null;
  };
  const idOf = (el: Element | null | undefined): string | null =>
    el?.id ? clip(el.id, 256) : null;

  /** Composed-tree children: an open shadow root renders instead of light children. */
  const childrenOf = (node: Node): ArrayLike<Node> => {
    if (node.nodeType === 1) {
      const el = node as Element;
      if (el.shadowRoot) return el.shadowRoot.childNodes;
      if (el.localName === "slot") {
        const assigned = (el as HTMLSlotElement).assignedNodes({ flatten: true });
        return assigned.length > 0 ? assigned : el.childNodes;
      }
    }
    return node.childNodes;
  };
  const elementChildren = (node: Node): Element[] => {
    const out: Element[] = [];
    const kids = childrenOf(node);
    for (let i = 0; i < kids.length; i++) {
      const kid = kids[i];
      if (kid?.nodeType === 1) out.push(kid as Element);
    }
    return out;
  };
  const elementCount = (node: Node) =>
    node.nodeType === 1 && (node as Element).shadowRoot
      ? ((node as Element).shadowRoot?.childElementCount ?? 0)
      : ((node as Element).childElementCount ?? 0);

  const isFootnoteMarker = (el: Element) => {
    const text = (el.textContent ?? "").trim();
    return (
      text.length <= 10 &&
      /^\[?[\p{L}\p{N}\s,–-]{1,8}\]?$/u.test(text) &&
      el.querySelector('a[href^="#"]') !== null
    );
  };
  /** Permalink icons (#, ¶, §, 🔗) are page chrome, not text. */
  const isAnchorIcon = (el: Element) => {
    if (el.localName !== "a" || !(el.getAttribute("href") ?? "").startsWith("#")) return false;
    const text = (el.textContent ?? "").trim();
    return text.length <= 2 && !/[\p{L}\p{N}]/u.test(text);
  };
  const anchorOf = (el: Element): string | null => {
    if (el.id) return clip(el.id, 256);
    const inner = el.querySelector("[id], a[name]");
    const value = inner ? inner.id || inner.getAttribute("name") || "" : "";
    return value ? clip(value, 256) : null;
  };

  // ---------------------------------------------------------------- signals
  // Open shadow roots are collected first so that eligibility sees every field and link.
  const roots: (Document | ShadowRoot)[] = [doc];
  for (let r = 0; r < roots.length && roots.length < 2000; r++) {
    const root = roots[r];
    if (!root) continue;
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) roots.push(el.shadowRoot);
  }
  const all = (selector: string) => roots.flatMap((root) => [...root.querySelectorAll(selector)]);
  const shown = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const PASSWORD = 'input[type="password" i]';
  const PAYMENT =
    'input[autocomplete*="cc-number" i], input[autocomplete*="cc-csc" i], input[autocomplete*="cc-exp" i], input[name*="cardnumber" i], input[name*="card_number" i], input[name*="card-number" i], input[name*="cvv" i], input[name*="cvc" i]';
  const OTP = 'input[autocomplete~="one-time-code" i]';
  const passwords = all(PASSWORD);
  const payments = all(PAYMENT);
  const codes = all(OTP);
  stats.sensitiveFields = passwords.length + payments.length + codes.length;

  // A same-site sign-out link or form means a signed-in session.
  const LOGOUT_PATH =
    /(?:^|[/_.=-])(?:log-?out|sign-?out|log_out|sign_out|log-?off|sign-?off|userlogout)(?:$|[/_.?#=&-])/i;
  const LOGOUT_TEXT = /^(?:log ?out|sign ?out|log ?off|sign ?off)$/i;
  const site = (host: string) => host.split(".").slice(-2).join(".");
  const pageSite = site(location.hostname);
  const sameSiteLogout = (target: string) => {
    try {
      const url = new URL(target, doc.baseURI);
      return site(url.hostname) === pageSite && LOGOUT_PATH.test(url.pathname + url.search);
    } catch {
      return false;
    }
  };
  let signedIn = all("a[href], form[action]").some((el) =>
    sameSiteLogout(el.getAttribute(el.localName === "form" ? "action" : "href") ?? ""),
  );
  if (!signedIn)
    signedIn = all('a, button, [role="menuitem"], [role="button"]').some((el) => {
      const text = (el.textContent ?? "").trim();
      return text.length <= 12 && LOGOUT_TEXT.test(text);
    });
  const visiblePasswordFields = passwords.filter(shown).length;
  const signals = {
    visiblePasswordFields,
    hiddenPasswordFields: passwords.length - visiblePasswordFields,
    paymentFields: payments.filter(shown).length,
    oneTimeCodeFields: codes.filter(shown).length,
    signedIn,
    noAi: [...doc.querySelectorAll('meta[name="robots" i]')].some((m) =>
      /\bnoai\b/i.test(m.getAttribute("content") ?? ""),
    ),
  };
  const withheld =
    signals.visiblePasswordFields > 0 ||
    signals.paymentFields > 0 ||
    signals.oneTimeCodeFields > 0 ||
    signals.signedIn ||
    signals.noAi;

  const metaContent = (selector: string) => {
    const value = doc.querySelector(selector)?.getAttribute("content")?.trim();
    return value ? clip(value, 2000) : null;
  };
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel~="canonical" i][href]');
  const meta = {
    description:
      metaContent('meta[name="description" i]') ?? metaContent('meta[property="og:description" i]'),
    siteName:
      metaContent('meta[property="og:site_name" i]') ??
      metaContent('meta[name="application-name" i]'),
    type: metaContent('meta[property="og:type" i]'),
    author: metaContent('meta[name="author" i]'),
    published: metaContent('meta[property="article:published_time" i]'),
    modified: metaContent('meta[property="article:modified_time" i]'),
    canonical: canonical && canonical.href.length <= L.maxUrl ? canonical.href : null,
  };

  // ---------------------------------------------------------------- output
  const accept = (text: number) => {
    if (blocks.length >= L.maxBlocks) {
      limits.add("blocks");
      stopped = true;
      return false;
    }
    if (totalText + text > L.maxTotalText) {
      limits.add("text");
      stopped = true;
      return false;
    }
    totalText += text;
    return true;
  };
  const emit = (block: RawBlock, textLength: number) => {
    if (accept(textLength)) blocks.push(block);
  };
  const linkList = (links: RawLink[]) => {
    if (links.length > L.maxInlineLinks) limits.add("inline-links");
    return links.slice(0, L.maxInlineLinks);
  };
  const pushLink = (links: RawLink[], text: string, href: string) => {
    const label = squash(text);
    if (label && href.length <= L.maxUrl) links.push({ text: clip(label, L.maxLinkText), href });
  };

  // ---------------------------------------------------------------- inline text
  /** Visible text of a subtree with its links. Block boundaries become `separator`. */
  const inline = (
    root: Element,
    opts: { pre?: boolean; skipLists?: boolean; separator?: string } = {},
  ): Inline => {
    let text = "";
    const links: RawLink[] = [];
    const separator = opts.separator ?? "\n";
    const add = (value: string, pre: boolean) => {
      if (pre) {
        text += value;
        return;
      }
      const collapsed = value.replace(/[ \t\n\r\f\v]+/g, " ");
      text += text === "" || /\s$/.test(text) ? collapsed.replace(/^ /, "") : collapsed;
    };
    const visit = (node: Node, quiet: boolean, pre: boolean, depth: number) => {
      if (depth > MAX_DEPTH) {
        limits.add("depth");
        return;
      }
      const kids = childrenOf(node);
      for (let i = 0; i < kids.length && !stopped; i++) {
        const child = kids[i];
        if (!child) continue;
        if (child.nodeType === 3) {
          if (!quiet) add((child as Text).data, pre);
          continue;
        }
        if (child.nodeType !== 1 || tick()) continue;
        const el = child as Element;
        const tag = el.localName;
        if (SKIP.has(tag) || MEDIA.has(tag) || FRAMES.has(tag) || EMBEDS.has(tag)) continue;
        if (tag === "img") continue;
        if (isControl(el)) {
          count("controls");
          continue;
        }
        if (tag === "br") {
          text += "\n";
          continue;
        }
        if (opts.skipLists && LISTS.has(tag)) continue;
        const state = inspect(el);
        if (state.hidden) {
          countHidden(el);
          continue;
        }
        if (isEditable(el)) {
          count("editable");
          continue;
        }
        if (tag === "sup" && isFootnoteMarker(el)) {
          count("footnoteMarkers");
          continue;
        }
        if (isAnchorIcon(el)) continue;
        if (state.block && text && !/\s$/.test(text)) text += separator;
        const href = hrefOf(el);
        const before = text.length;
        visit(el, state.quiet, pre || state.pre, depth + 1);
        if (href) pushLink(links, text.slice(before), href);
        if (state.block && text && !/\s$/.test(text)) text += separator;
      }
    };
    const own = inspect(root);
    visit(root, own.quiet, Boolean(opts.pre) || own.pre, 0);
    return {
      text: opts.pre ? text : text.replace(/[ \t]*\n[ \t]*/g, "\n").trim(),
      links,
    };
  };

  // ---------------------------------------------------------------- lists
  const emitList = (el: Element, ctx: Ctx) => {
    const items: ListBlock["items"] = [];
    let truncated = 0;
    let length = 0;
    const style =
      el.localName === "dl" ? "definition" : el.localName === "ol" ? "ordered" : "unordered";
    const addItem = (depth: number, term: string | null, value: Inline) => {
      if (!value.text && !term) return;
      if (items.length >= L.maxListItems) {
        truncated += 1;
        limits.add("list-items");
        return;
      }
      length += value.text.length + (term?.length ?? 0);
      items.push({
        depth: Math.min(depth, L.maxListDepth),
        term: term === null ? null : clip(term, L.maxCellText),
        text: clip(value.text, L.maxBlockText),
        links: linkList(value.links),
      });
    };
    const walkList = (list: Element, depth: number) => {
      if (list.localName === "dl") {
        let term: string | null = null;
        const entries = elementChildren(list).flatMap((child) =>
          child.localName === "div" ? elementChildren(child) : [child],
        );
        for (const entry of entries) {
          if (tick()) return;
          if (inspect(entry).hidden) {
            countHidden(entry);
            continue;
          }
          if (entry.localName === "dt") {
            if (term !== null) addItem(depth, term, { text: "", links: [] });
            term = squash(inline(entry, { separator: " " }).text);
          } else if (entry.localName === "dd") {
            addItem(depth, term, inline(entry));
            term = null;
          }
        }
        if (term !== null) addItem(depth, term, { text: "", links: [] });
        return;
      }
      for (const item of elementChildren(list)) {
        if (tick()) return;
        if (item.localName !== "li") continue;
        if (inspect(item).hidden) {
          countHidden(item);
          continue;
        }
        const nests = depth < L.maxListDepth;
        addItem(depth, null, inline(item, { skipLists: nests }));
        if (!nests) continue;
        const sublists: Element[] = [];
        const collect = (node: Element) => {
          for (const child of elementChildren(node)) {
            if (LISTS.has(child.localName)) sublists.push(child);
            else if (!isControl(child) && !SKIP.has(child.localName)) collect(child);
          }
        };
        collect(item);
        for (const sub of sublists)
          if (inspect(sub).hidden) countHidden(sub);
          else walkList(sub, depth + 1);
      }
    };
    walkList(el, 0);
    if (items.length === 0) return;
    emit(
      {
        kind: "list",
        region: ctx.region,
        anchor: idOf(el) ?? headingAnchor,
        style,
        items,
        truncated,
      },
      length,
    );
  };

  // ---------------------------------------------------------------- tables
  /** Layout tables are walked as ordinary content; data tables become table blocks. */
  const isDataTable = (table: HTMLTableElement) => {
    const r = role(table);
    if (r === "presentation" || r === "none") return false;
    if (r === "table" || r === "grid" || r === "treegrid") return true;
    if (table.querySelector("table")) return false;
    if (table.caption || table.tHead) return true;
    for (const row of table.rows)
      for (const cell of row.cells) if (cell.localName === "th") return true;
    if (table.rows.length < 2) return false;
    const widths = new Set<number>();
    for (const row of table.rows) widths.add(row.cells.length);
    return widths.size === 1 && (table.rows[0]?.cells.length ?? 0) >= 2;
  };

  const emitTable = (table: HTMLTableElement, ctx: Ctx) => {
    const rows: TableBlock["rows"] = [];
    let truncatedRows = 0;
    let truncatedColumns = 0;
    let length = 0;
    let hiddenRows = 0;
    const total = table.rows.length;
    for (let r = 0; r < total && !stopped; r++) {
      const row = table.rows[r];
      if (!row || tick()) break;
      if (inspect(row).hidden) {
        countHidden(row);
        hiddenRows += 1;
        continue;
      }
      if (rows.length >= L.maxTableRows) {
        truncatedRows = total - r;
        limits.add("table-rows");
        break;
      }
      const section = row.parentElement?.localName;
      const cells: TableBlock["rows"][number]["cells"] = [];
      for (const cell of row.cells) {
        if (cells.length >= L.maxTableColumns) {
          truncatedColumns = Math.max(truncatedColumns, row.cells.length - L.maxTableColumns);
          limits.add("table-columns");
          break;
        }
        if (inspect(cell).hidden) {
          countHidden(cell);
          continue;
        }
        const content = inline(cell, { separator: " " });
        length += content.text.length;
        const scope = (cell.getAttribute("scope") ?? "").toLowerCase();
        cells.push({
          text: clip(content.text, L.maxCellText),
          links: linkList(content.links),
          header: cell.localName === "th" || section === "thead",
          scope:
            scope === "col" || scope === "row" || scope === "colgroup" || scope === "rowgroup"
              ? scope
              : null,
          colspan: Math.min(Math.max(cell.colSpan || 1, 1), L.maxTableColumns),
          rowspan: Math.min(Math.max(cell.rowSpan || total - r, 1), L.maxTableRows),
        });
      }
      if (cells.length === 0) continue;
      rows.push({
        section: section === "thead" ? "head" : section === "tfoot" ? "foot" : "body",
        cells,
      });
    }
    const caption =
      table.caption && !inspect(table.caption).hidden
        ? clip(squash(inline(table.caption).text), L.maxCellText) || null
        : null;
    // A collapsed table shows only its header: its data is hidden, so it is not content.
    if (rows.length === 0 || (hiddenRows > 0 && rows.every((r) => r.cells.every((c) => c.header))))
      return;
    emit(
      {
        kind: "table",
        region: ctx.region,
        anchor: idOf(table) ?? headingAnchor,
        caption,
        rows,
        truncatedRows,
        truncatedColumns,
      },
      length,
    );
  };

  // ---------------------------------------------------------------- code, quotes, images
  const codeLanguage = (el: Element): string | null => {
    const candidates = [
      el,
      el.querySelector("code"),
      el.parentElement,
      el.parentElement?.parentElement,
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const className = candidate.getAttribute("class") ?? "";
      const match =
        /(?:^|\s)(?:language|lang|highlight-source|brush|highlight)[-:]([a-z0-9+#.-]{1,32})(?:\s|$)/i.exec(
          className,
        );
      if (match?.[1]) return match[1].toLowerCase();
      const data = candidate.getAttribute("data-lang") ?? candidate.getAttribute("data-language");
      if (data && /^[a-z0-9+#.-]{1,32}$/i.test(data)) return data.toLowerCase();
    }
    return null;
  };
  const isCodeLike = (el: Element, state: State) =>
    el.localName === "pre" ||
    (state.block && state.pre && MONO.test(state.style?.fontFamily ?? ""));

  const emitCode = (elements: Element[], ctx: Ctx) => {
    const text = elements.map((el) => inline(el, { pre: true }).text.replace(/\n$/, "")).join("\n");
    const first = elements[0];
    if (!first || !text.trim()) return;
    emit(
      {
        kind: "code",
        region: ctx.region,
        anchor: idOf(first) ?? headingAnchor,
        text: clip(text, L.maxBlockText),
        language: codeLanguage(first),
      },
      text.length,
    );
  };

  /** Images large enough to carry content, with a usable source or description. */
  const isMeaningfulImage = (img: HTMLImageElement, quiet: boolean) => {
    const alt = img.getAttribute("alt");
    const rect = img.getBoundingClientRect();
    const source = img.currentSrc || img.src;
    return !(
      quiet ||
      alt === "" ||
      role(img) === "presentation" ||
      role(img) === "none" ||
      rect.width < 48 ||
      rect.height < 48 ||
      (!/^https?:/i.test(source ?? "") && !alt?.trim())
    );
  };
  const emitImage = (img: HTMLImageElement, ctx: Ctx) => {
    const alt = img.getAttribute("alt");
    const rect = img.getBoundingClientRect();
    const source = img.currentSrc || img.src;
    const src = source && /^https?:/i.test(source) && source.length <= L.maxUrl ? source : null;
    const label = alt === null ? null : clip(squash(alt), L.maxCellText) || null;
    emit(
      {
        kind: "image",
        region: ctx.region,
        anchor: idOf(img) ?? headingAnchor,
        src,
        alt: label,
        caption: ctx.caption ? clip(ctx.caption, L.maxCellText) : null,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      (label ?? "").length,
    );
  };

  // ---------------------------------------------------------------- records
  const meaningfulClass = (el: Element) => {
    for (const name of el.classList)
      if (
        /^[a-z][a-z0-9_-]{1,40}$/i.test(name) &&
        !STATE_CLASS.test(name) &&
        !UTILITY_CLASS.test(name)
      )
        return name;
    return null;
  };
  /** Plain lowercase class names read as field labels; hashed or generated ones do not. */
  const labelClass = (el: Element) => {
    for (const name of el.classList)
      if (
        // Letters only: names with digits are generated or hashed (c84e15be, Df995acb, fw6).
        /^[a-z]{3,30}(?:[-_]{1,2}[a-z]{2,30}){0,3}$/.test(name) &&
        !STATE_CLASS.test(name) &&
        !UTILITY_CLASS.test(name)
      )
        return name;
    return null;
  };
  /** Ids that frameworks generate per render (React useId, Radix, Headless UI, Ember, MUI). */
  const GENERATED_ID =
    /_R_|:r[0-9a-z]+:|«r|^:|^(?:radix|headlessui|ember|mui|react-aria|rc-tabs)[-_:]/i;
  const recordKey = (units: Element[]): string | null => {
    for (const el of units) {
      if (el.id && /^[\w:.-]{1,128}$/.test(el.id) && !GENERATED_ID.test(el.id)) return el.id;
      const itemid = el.getAttribute("itemid");
      if (itemid) return clip(itemid, 512);
      for (const attribute of el.attributes)
        if (/^data-(?:[\w-]*-)?(?:id|key)$/i.test(attribute.name) && attribute.value)
          return clip(attribute.value, 512);
    }
    return null;
  };

  interface Shape {
    fields: Field[];
    /** Text directly in a unit's root, outside any field container. */
    rootText: number;
    total: number;
    /** Fields that read as prose: long text blocks. */
    prose: number;
    /** Fields from block, heading, image or time elements: the unit has structure of its own. */
    structured: number;
  }
  /** Fields of one record: text grouped by structural containers, links, times and images. */
  const recordFields = (units: Element[], ctx: Ctx): Shape => {
    const fields = new Map<string, Field>();
    let rootText = 0;
    let total = 0;
    let structured = 0;
    const field = (
      path: string,
      kind: Field["role"],
      label: string | null,
      labelSource: Field["labelSource"],
    ) => {
      const existing = fields.get(path);
      if (existing) return existing;
      // Candidates include empty containers, pruned below; past this bound, text joins the
      // enclosing field instead of being lost.
      if (fields.size >= L.maxRecordFields * 4) return null;
      const entry: Field = {
        path: clip(path, 256),
        role: kind,
        label: label ? clip(label, 80) : null,
        labelSource: label ? labelSource : null,
        text: "",
        href: null,
        datetime: null,
      };
      fields.set(path, entry);
      return entry;
    };
    const append = (entry: Field | null, value: string, root: boolean) => {
      const text = squash(value);
      if (!entry || !text) return;
      entry.text = clip(entry.text ? `${entry.text} ${text}` : text, L.maxCellText);
      total += text.length;
      if (root) rootText += text.length;
    };
    /**
     * Walks a unit's subtree into fields. Headings and times are atomic: all text beneath them is
     * theirs. Inside a named text field (a classed container such as a comment body), unnamed
     * blocks are that field's paragraphs, not fields of their own.
     */
    const walk = (
      node: Node,
      path: string,
      current: Field | null,
      root: boolean,
      quiet: boolean,
      depth: number,
      link: string | null,
      mode: "open" | "named" | "atomic",
    ) => {
      if (depth > MAX_DEPTH) return;
      const seen = new Map<string, number>();
      const kids = childrenOf(node);
      for (let i = 0; i < kids.length && !stopped; i++) {
        const child = kids[i];
        if (!child) continue;
        if (child.nodeType === 3) {
          if (!quiet) append(current, (child as Text).data, root);
          continue;
        }
        if (child.nodeType !== 1 || tick()) continue;
        const el = child as Element;
        const tag = el.localName;
        if (SKIP.has(tag) || MEDIA.has(tag) || FRAMES.has(tag) || EMBEDS.has(tag)) continue;
        if (isControl(el)) {
          count("controls");
          continue;
        }
        const state = inspect(el);
        if (state.hidden) {
          countHidden(el);
          continue;
        }
        if (isEditable(el)) {
          count("editable");
          continue;
        }
        if (tag === "sup" && isFootnoteMarker(el)) {
          count("footnoteMarkers");
          continue;
        }
        if (isAnchorIcon(el)) continue;
        const href = hrefOf(el);
        if (mode === "atomic") {
          if (tag === "img") continue;
          // A heading's own link names the record: it stays on the heading field.
          if (href && current && !current.href && href.length <= L.maxUrl) current.href = href;
          walk(el, path, current, root, state.quiet, depth + 1, href ?? link, "atomic");
          continue;
        }
        const segmentOf = (base: string) => {
          const n = seen.get(base) ?? 0;
          seen.set(base, n + 1);
          return `${path}/${base}${n ? `:${n}` : ""}`;
        };
        const named = meaningfulClass(el);
        const itemprop = el.getAttribute("itemprop");
        const ariaLabel = el.getAttribute("aria-label");
        const shortAria = ariaLabel && ariaLabel.length <= 40 ? ariaLabel : null;
        const label = itemprop ?? shortAria ?? labelClass(el);
        const labelSource: Field["labelSource"] =
          itemprop !== null ? "itemprop" : shortAria !== null ? "aria-label" : "class";
        if (tag === "img") {
          const alt = el.getAttribute("alt");
          const rect = el.getBoundingClientRect();
          if (!alt?.trim() || rect.width < 32 || rect.height < 32 || state.quiet) continue;
          const entry = field(
            segmentOf(`img${named ? `.${named}` : ""}`),
            "image",
            label,
            labelSource,
          );
          structured += 1;
          if (entry) {
            append(entry, alt, false);
            const src = (el as HTMLImageElement).currentSrc || (el as HTMLImageElement).src;
            if (src && /^https?:/i.test(src) && src.length <= L.maxUrl) entry.href ??= src;
          }
          continue;
        }
        const heading = HEADINGS.has(tag) || role(el) === "heading";
        const container =
          href !== null ||
          tag === "time" ||
          heading ||
          el.hasAttribute("itemprop") ||
          named !== null ||
          (state.block && mode === "open");
        if (!container) {
          walk(el, path, current, root, state.quiet, depth + 1, link, mode);
          continue;
        }
        if (state.block || heading || tag === "time") structured += 1;
        const kind: Field["role"] = href
          ? "link"
          : tag === "time"
            ? "time"
            : heading
              ? "heading"
              : "text";
        const entry = field(
          segmentOf(`${tag}${named ? `.${named}` : ""}`),
          kind,
          label,
          labelSource,
        );
        const target = href ?? (heading ? link : null);
        // A heading inside a link that wraps the record is that record's link.
        if (entry && target && target.length <= L.maxUrl) entry.href ??= target;
        if (entry && tag === "time")
          entry.datetime ??= clip(el.getAttribute("datetime") ?? "", 64) || null;
        const next =
          heading || tag === "time"
            ? "atomic"
            : kind === "text" && named !== null
              ? "named"
              : "open";
        if (entry) walk(el, entry.path, entry, false, state.quiet, depth + 1, href ?? link, next);
        else walk(el, path, current, root, state.quiet, depth + 1, href ?? link, mode);
      }
    };
    units.forEach((unit, index) => {
      const state = inspect(unit);
      if (state.hidden) return;
      const prefix = String(index);
      const href = hrefOf(unit);
      const root = field(prefix, href ? "link" : "text", null, null);
      if (root && href && href.length <= L.maxUrl) root.href = href;
      walk(unit, prefix, root, true, ctx.quiet || state.quiet, 0, href, "open");
    });
    let prose = 0;
    for (const [path, entry] of fields) {
      // Glue text (separators, brackets) is not a field; a link without text still carries its URL.
      if (!/[\p{L}\p{N}]/u.test(entry.text)) entry.text = "";
      if (!entry.text && !entry.href) fields.delete(path);
      else if (entry.role === "text" && entry.text.length >= 160) prose += 1;
    }
    const kept = [...fields.values()];
    if (kept.length > L.maxRecordFields && !probing) limits.add("record-fields");
    return { fields: kept.slice(0, L.maxRecordFields), rootText, total, prose, structured };
  };

  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  };

  /**
   * Validates a candidate run of repeated units: units must be similar in size and shape, have
   * at least two fields, and not read as prose (paragraph runs, document sections).
   */
  const isRecordRun = (groups: Element[][], ctx: Ctx, list: boolean) => {
    const step = Math.max(1, Math.floor(groups.length / 8));
    const sample = groups.filter((_, i) => i % step === 0).slice(0, 8);
    const sizes = sample.map((g) =>
      g.reduce((n, el) => n + el.getElementsByTagName("*").length, 1),
    );
    if (median(sizes) > 400) return false;
    const texts = groups.map((g) =>
      g.reduce((n, el) => n + (el.textContent ?? "").trim().length, 0),
    );
    const sum = texts.reduce((a, b) => a + b, 0);
    if (sum === 0 || Math.max(...texts) > sum * 0.5) return false;
    probing = true;
    let shapes: Shape[];
    try {
      shapes = sample.map((g) => recordFields(g, ctx));
    } finally {
      probing = false;
    }
    if (median(shapes.map((s) => s.fields.length)) < 2) return false;
    // Records are short and simply shaped; long or intricate units are document sections.
    if (median(shapes.map((s) => s.total)) > 1500) return false;
    if (median(shapes.map((s) => s.fields.length)) > 16) return false;
    if (median(shapes.map((s) => s.prose)) >= 2) return false;
    // List items are already a list: they become records only with structure of their own
    // (cards with headings, images, blocks), not as citations or link lists.
    if (list && median(shapes.map((s) => s.structured)) < 2) return false;
    const proseUnits = shapes.filter((s) => s.rootText > 40 && s.rootText > s.total * 0.5);
    if (proseUnits.length * 2 > shapes.length) return false;
    const sets = shapes.map((s) => new Set(s.fields.map((f) => f.path)));
    let overlap = 0;
    let pairs = 0;
    for (let a = 0; a < sets.length; a++)
      for (let b = a + 1; b < sets.length; b++) {
        const x = sets[a];
        const y = sets[b];
        if (!x || !y) continue;
        let shared = 0;
        for (const path of x) if (y.has(path)) shared += 1;
        overlap += shared / Math.max(1, x.size + y.size - shared);
        pairs += 1;
      }
    return pairs === 0 || overlap / pairs >= 0.25;
  };

  /**
   * Repeated sibling structures in a container. Siblings get a signature (tag, role and the
   * classes shared by a meaningful share of same-tag siblings); runs of one to three signatures
   * repeating at least three times are candidates, scanned greedily left to right. When class
   * signatures find nothing, tag and role alone are tried. Spacer elements never break a run.
   */
  const findRecords = (container: Node, ctx: Ctx): Element[][][] => {
    const list = container.nodeType === 1 && LISTS.has((container as Element).localName);
    if (recordGroups >= L.maxRecordGroups || elementCount(container) < 3) return [];
    const items: Element[] = [];
    for (const kid of elementChildren(container)) {
      if (SKIP.has(kid.localName)) continue;
      if (kid.childElementCount === 0 && !kid.shadowRoot && !(kid.textContent ?? "").trim())
        continue;
      if (inspect(kid).hidden) continue;
      items.push(kid);
    }
    if (items.length < 3) return [];
    const perTag = new Map<string, { count: number; classes: Map<string, number> }>();
    for (const el of items) {
      const entry = perTag.get(el.localName) ?? { count: 0, classes: new Map<string, number>() };
      entry.count += 1;
      for (const name of el.classList) entry.classes.set(name, (entry.classes.get(name) ?? 0) + 1);
      perTag.set(el.localName, entry);
    }
    const coarse = items.map((el) => {
      const r = role(el);
      return `${el.localName}${r ? `[${r}]` : ""}`;
    });
    const fine = items.map((el, i) => {
      const entry = perTag.get(el.localName);
      const kept = [...el.classList]
        .filter((name) => {
          if (STATE_CLASS.test(name) || /\d{3,}/.test(name)) return false;
          const n = entry?.classes.get(name) ?? 0;
          return n >= 3 && n * 4 >= (entry?.count ?? 1);
        })
        .sort();
      return `${coarse[i]}${kept.length ? `.${kept.join(".")}` : ""}`;
    });
    const scan = (sigs: string[], periods: number) => {
      const runs: Element[][][] = [];
      let i = 0;
      while (i + 3 <= sigs.length) {
        let best: { period: number; units: number } | null = null;
        for (let period = 1; period <= periods; period++) {
          if (i + period * 3 > sigs.length) break;
          if (period > 1 && new Set(sigs.slice(i, i + period)).size < period) continue;
          let units = 1;
          while (i + (units + 1) * period <= sigs.length) {
            let same = true;
            for (let j = 0; j < period; j++)
              if (sigs[i + units * period + j] !== sigs[i + j]) {
                same = false;
                break;
              }
            if (!same) break;
            units += 1;
          }
          if (units >= 3 && (!best || units * period > best.units * best.period))
            best = { period, units };
        }
        if (!best) {
          i += 1;
          continue;
        }
        const first = items[i];
        const groups: Element[][] = [];
        for (let u = 0; u < best.units; u++)
          groups.push(items.slice(i + u * best.period, i + (u + 1) * best.period));
        if (first && !TEXT_LEVEL.has(first.localName) && isRecordRun(groups, ctx, list))
          runs.push(groups);
        i += best.units * best.period;
      }
      return runs;
    };
    const runs = scan(fine, 3);
    return runs.length > 0 ? runs : scan(coarse, 1);
  };

  const emitRecords = (groups: Element[][], ctx: Ctx) => {
    recordGroups += 1;
    const records: RecordsBlock["records"] = [];
    let truncated = 0;
    let length = 0;
    for (const units of groups) {
      if (stopped) break;
      if (records.length >= L.maxRecords) {
        truncated += 1;
        limits.add("records");
        continue;
      }
      const shape = recordFields(units, ctx);
      if (shape.fields.length === 0) continue;
      length += shape.total;
      records.push({ key: recordKey(units), fields: shape.fields });
    }
    const first = groups[0];
    if (!first || records.length === 0) return;
    emit(
      {
        kind: "records",
        region: ctx.region,
        anchor: idOf(first[0]?.parentElement) ?? headingAnchor,
        period: Math.min(Math.max(first.length, 1), 3),
        signature: clip(first.map((el) => el.localName).join("|"), 512),
        records,
        truncated,
      },
      length,
    );
  };

  // ---------------------------------------------------------------- flow
  let buffer = {
    text: "",
    links: [] as RawLink[],
    region: "unknown" as Region,
    anchor: null as string | null,
  };
  let flushes = 0;
  const flush = () => {
    flushes += 1;
    const text = buffer.text.replace(/[ \t]*\n[ \t]*/g, "\n").trim();
    if (text)
      emit(
        {
          kind: "paragraph",
          region: buffer.region,
          anchor: buffer.anchor ?? headingAnchor,
          text: clip(text, L.maxBlockText),
          links: linkList(buffer.links),
        },
        text.length,
      );
    buffer = { text: "", links: [], region: buffer.region, anchor: null };
  };
  const write = (value: string, ctx: Ctx, pre = ctx.pre) => {
    if (buffer.region !== ctx.region) {
      flush();
      buffer.region = ctx.region;
    }
    if (pre) {
      buffer.text += value;
      return;
    }
    const collapsed = value.replace(/[ \t\n\r\f\v]+/g, " ");
    buffer.text +=
      buffer.text === "" || /\s$/.test(buffer.text) ? collapsed.replace(/^ /, "") : collapsed;
  };

  const regionOf = (el: Element, state: State, ctx: Ctx): Region => {
    const fromRole = ROLE_REGIONS[role(el)];
    if (fromRole) return fromRole;
    switch (el.localName) {
      case "main":
        return "main";
      case "nav":
        return "navigation";
      case "aside":
        return "complementary";
      case "dialog":
        return "dialog";
      case "header":
        return ctx.sectioning ? ctx.region : "header";
      case "footer":
        return ctx.sectioning ? ctx.region : "footer";
    }
    if (el.getAttribute("aria-modal") === "true") return "dialog";
    if (state.fixed && ctx.region !== "dialog") return "overlay";
    return ctx.region;
  };

  /** Navigation landmarks contribute their visible links, never content blocks. */
  const collectNavigation = (root: Element) => {
    for (const a of root.querySelectorAll("a[href]")) {
      if (navigation.length >= L.maxNavigationLinks) {
        limits.add("navigation");
        return;
      }
      if (tick()) return;
      const href = hrefOf(a);
      if (href && shown(a) && !inspect(a).hidden) pushLink(navigation, a.textContent ?? "", href);
    }
  };

  const flow = (node: Node, ctx: Ctx) => {
    if (ctx.depth > MAX_DEPTH) {
      limits.add("depth");
      return;
    }
    const runs = findRecords(node, ctx);
    const starts = new Map<Element, Element[][]>();
    const ends = new Set<Element>();
    for (const run of runs) {
      const head = run[0]?.[0];
      const tail = run.at(-1)?.at(-1);
      if (head && tail) {
        starts.set(head, run);
        ends.add(tail);
      }
    }
    let skipping = false;
    const kids = childrenOf(node);
    for (let i = 0; i < kids.length && !stopped; i++) {
      const child = kids[i];
      if (!child) continue;
      if (child.nodeType === 3) {
        if (!skipping && !ctx.quiet) write((child as Text).data, ctx);
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const run = starts.get(el);
      if (run) {
        flush();
        emitRecords(run, ctx);
        skipping = true;
      }
      if (skipping) {
        if (ends.has(el)) skipping = false;
        continue;
      }
      i += visitElement(el, ctx, kids, i);
    }
  };

  /** Visits one element; returns how many following siblings it consumed (code line runs). */
  const visitElement = (
    el: Element,
    ctx: Ctx,
    siblings: ArrayLike<Node>,
    index: number,
  ): number => {
    if (tick()) return 0;
    const tag = el.localName;
    if (SKIP.has(tag)) return 0;
    if (isControl(el)) {
      count("controls");
      return 0;
    }
    if (tag === "br") {
      write("\n", ctx, true);
      return 0;
    }
    if (FRAMES.has(tag) || EMBEDS.has(tag) || MEDIA.has(tag)) {
      if (shown(el)) {
        const rect = el.getBoundingClientRect();
        const large = rect.width * rect.height >= 2500;
        if (FRAMES.has(tag) && large) unsupported.frames += 1;
        else if (EMBEDS.has(tag) && large) unsupported.embeds += 1;
        else if (tag === "canvas" && large) unsupported.canvas += 1;
        else if (tag === "video") unsupported.video += 1;
        else if (tag === "audio") unsupported.audio += 1;
        else if (tag === "svg" && rect.width >= 100 && rect.height >= 100)
          unsupported.graphics += 1;
      }
      return 0;
    }
    const state = inspect(el);
    if (state.hidden) {
      countHidden(el);
      return 0;
    }
    if (isEditable(el)) {
      count("editable");
      return 0;
    }
    const region = regionOf(el, state, ctx);
    if (region !== ctx.region) flush();
    if (region === "navigation") {
      collectNavigation(el);
      return 0;
    }
    const next: Ctx = {
      region,
      sectioning:
        ctx.sectioning ||
        tag === "article" ||
        tag === "section" ||
        tag === "main" ||
        tag === "aside",
      pre: ctx.pre || state.pre,
      quiet: state.quiet,
      caption: ctx.caption,
      depth: ctx.depth + 1,
      row: state.row,
    };

    if (HEADINGS.has(tag) || role(el) === "heading") {
      flush();
      const level = HEADINGS.has(tag)
        ? Number(tag.slice(1))
        : Math.min(Math.max(Number(el.getAttribute("aria-level")) || 2, 1), 6);
      const content = inline(el, { separator: " " });
      const text = squash(content.text);
      headingAnchor = anchorOf(el);
      if (text)
        emit(
          {
            kind: "heading",
            region,
            anchor: headingAnchor,
            level,
            text: clip(text, L.maxBlockText),
            links: linkList(content.links),
          },
          text.length,
        );
      return 0;
    }
    if (tag === "sup" && isFootnoteMarker(el)) {
      count("footnoteMarkers");
      return 0;
    }
    if (isAnchorIcon(el)) return 0;
    if (tag === "img") {
      // Only a meaningful image ends the paragraph around it; icons are skipped in place.
      if (isMeaningfulImage(el as HTMLImageElement, state.quiet)) {
        flush();
        emitImage(el as HTMLImageElement, next);
      } else count("decorativeImages");
      return 0;
    }
    if (isCodeLike(el, state)) {
      flush();
      const run = [el];
      let consumed = 0;
      if (tag !== "pre") {
        // Code viewers render one element per line: consecutive line elements are one block.
        for (let j = index + 1; j < siblings.length; j++) {
          const sibling = siblings[j];
          if (!sibling) continue;
          if (sibling.nodeType === 3 && !(sibling as Text).data.trim()) continue;
          if (sibling.nodeType !== 1) break;
          const candidate = sibling as Element;
          if (candidate.localName !== tag || candidate.className !== el.className) break;
          if (inspect(candidate).hidden) break;
          run.push(candidate);
          consumed = j - index;
        }
      }
      emitCode(run, next);
      return consumed;
    }
    if (tag === "blockquote") {
      flush();
      const content = inline(el);
      const cite = (el as HTMLQuoteElement).cite;
      if (content.text)
        emit(
          {
            kind: "quote",
            region,
            anchor: idOf(el) ?? headingAnchor,
            text: clip(content.text, L.maxBlockText),
            links: linkList(content.links),
            cite: cite && cite.length <= L.maxUrl ? cite : null,
          },
          content.text.length,
        );
      return 0;
    }
    const richDefinitions =
      tag === "dl" &&
      el.querySelector(":scope > dd :is(p, pre, ul, ol, table, dl, blockquote, h3, h4, h5, h6)") !==
        null;
    if (LISTS.has(tag) && !richDefinitions) {
      flush();
      const runs = findRecords(el, next);
      const run = runs[0];
      // A list is records only when one run covers nearly all of it.
      if (run && runs.length === 1 && run.flat().length * 10 >= elementCount(el) * 9)
        emitRecords(run, next);
      else emitList(el, next);
      return 0;
    }
    if (tag === "table" && isDataTable(el as HTMLTableElement)) {
      flush();
      emitTable(el as HTMLTableElement, next);
      return 0;
    }
    if (tag === "figure") {
      flush();
      const figcaption = elementChildren(el).find((child) => child.localName === "figcaption");
      const caption =
        figcaption && el.querySelector("img") && !inspect(figcaption).hidden
          ? squash(inline(figcaption).text) || null
          : null;
      const inner: Ctx = { ...next, caption };
      const kids = elementChildren(el);
      for (let k = 0; k < kids.length && !stopped; k++) {
        const child = kids[k];
        if (child && !(caption !== null && child === figcaption))
          k += visitElement(child, inner, kids, k);
      }
      flush();
      return 0;
    }
    const href = hrefOf(el);
    // Flex items are blockified and table cells are blocks, yet short items laid out in one row
    // read as one line of text (bylines, metadata bars, tag rows, rows of layout tables). Tall
    // items, such as layout columns, stay blocks.
    const block =
      state.block && !((ctx.row || state.cell) && el.getBoundingClientRect().height <= 44);
    if (block) {
      flush();
      buffer.region = region;
      buffer.anchor = idOf(el);
    } else if (state.block) write(" ", next);
    const before = buffer.text.length;
    const flushed = flushes;
    flow(el, next);
    // A link is recorded with its paragraph when its text stayed within that paragraph.
    if (href && flushes === flushed) pushLink(buffer.links, buffer.text.slice(before), href);
    if (block) flush();
    else if (state.block) write(" ", next);
    return 0;
  };

  // ---------------------------------------------------------------- run
  const html = /^(?:text\/html|application\/xhtml\+xml)$/i.test(doc.contentType ?? "");
  if (!withheld && html && doc.body) {
    flow(doc.body, {
      region: "unknown",
      sectioning: false,
      pre: false,
      quiet: false,
      caption: null,
      depth: 0,
      row: false,
    });
    flush();
  }
  const out: RawCapture = {
    version: 1,
    url: clip(doc.URL, 8192),
    title: clip(doc.title ?? "", 2000),
    lang: clip(doc.documentElement.lang ?? "", 35) || null,
    contentType: clip(doc.contentType ?? "", 128),
    meta,
    signals,
    withheld,
    blocks: withheld ? [] : blocks,
    navigation: withheld ? [] : navigation,
    stats,
    unsupported,
    limits: [...limits],
    timing: { extractMs: 0 },
  };
  out.timing.extractMs = performance.now() - started;
  let json = JSON.stringify(out);
  while (json.length > L.maxPayloadChars && out.blocks.length > 0) {
    limits.add("payload");
    out.limits = [...limits];
    out.blocks = out.blocks.slice(0, Math.floor(out.blocks.length * 0.8));
    json = JSON.stringify(out);
  }
  return json;
}
