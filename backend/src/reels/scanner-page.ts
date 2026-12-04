// Fungsi ini diserialisasi Playwright; semua helper DOM harus berada di dalamnya.
export function installScannerObserver(user: string) {
  const w = window as any;
  if (w.__reelrange) return;
  const state = w.__reelrange = {
    links: new Map(), shortcodes: new Set<string>(), version: 0,
    gridVersion: 0, loadingVersion: 0, loading: false, signature: "",
  };
  const visible = (el: Element) => {
    const style = getComputedStyle(el);
    return el.getClientRects().length > 0 && style.display !== "none" &&
      style.visibility !== "hidden";
  };
  const parse = (a: HTMLAnchorElement) => {
    try { return new URL(a.getAttribute("href") || "", document.baseURI); }
    catch { return undefined; }
  };
  const instagram = (url: URL) => ["https:", "http:"].includes(url.protocol) &&
    ["instagram.com", "www.instagram.com"].includes(url.hostname) &&
    !url.username && !url.password && !url.port;
  const excluded = 'nav, aside, header, [role="dialog"], [role="navigation"], ' +
    '[aria-label*="recommend" i], [aria-label*="suggest" i], ' +
    '[aria-label*="rekomendasi" i], [aria-label*="disarankan" i], ' +
    '[data-testid*="recommend" i], [data-testid*="suggest" i]';
  const identity = (root: Element) => {
    const heading = Array.from(root.querySelectorAll("header, h1, h2, [role=heading]"))
      .some((el) => visible(el) && new RegExp(`(^|[^a-z0-9_.])${user.replace(/\./g, "\\.")}([^a-z0-9_.]|$)`, "i")
        .test(el.textContent || ""));
    const tab = Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]")).some((a) => {
      const url = parse(a);
      return url && instagram(url) && url.pathname.toLowerCase().replace(/\/$/, "") === `/${user}/reels`;
    });
    return heading || tab;
  };
  const scope = () => {
    const mains = Array.from(document.querySelectorAll<HTMLElement>('main, [role="main"]'))
      .filter(visible);
    const main = mains.find(identity) || (mains.length === 1 ? mains[0] : undefined);
    if (main) return { root: main, kind: main.tagName === "MAIN" ? "main" : "role_main" };
    // Tanpa main: perlu bukti profil dan grid eksplisit dalam wrapper terbatas.
    // Tidak pernah fallback ke seluruh body/feed.
    for (const grid of Array.from(document.querySelectorAll<HTMLElement>(
      'article, [role="grid"], [role="tabpanel"]',
    ))) {
      if (!visible(grid) || grid.closest(excluded)) continue;
      for (let parent = grid.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (identity(parent)) return { root: parent, kind: "profile_wrapper" };
      }
    }
    return { root: undefined, kind: "none" };
  };
  const shortcode = (a: HTMLAnchorElement) =>
    parse(a)!.pathname.split("/").filter(Boolean).pop()!;
  const imageUrl = (value: string | null | undefined) => {
    if (!value?.trim()) return "";
    try {
      const url = new URL(value, document.baseURI);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
    } catch { return ""; }
  };
  const srcsetUrl = (value: string | null | undefined) => (value || "")
    .split(",")
    .map((entry) => {
      const [url, size] = entry.trim().split(/\s+/);
      return { url: imageUrl(url), size: parseFloat(size) || 0 };
    })
    .filter((entry) => entry.url)
    .sort((a, b) => b.size - a.size)[0]?.url || "";
  const thumbnail = (a: HTMLAnchorElement) => {
    // Selalu baca media DI DALAM anchor shortcode ini, bukan indeks grid.
    for (const img of Array.from(a.querySelectorAll("img"))) {
      const src = imageUrl(img.currentSrc) || srcsetUrl(img.getAttribute("srcset")) ||
        imageUrl(img.getAttribute("src"));
      if (src) return src;
      for (const attr of ["data-srcset", "data-lazy-srcset"]) {
        const lazy = srcsetUrl(img.getAttribute(attr));
        if (lazy) return lazy;
      }
      for (const attr of ["data-src", "data-lazy-src", "data-original", "data-original-src"]) {
        const lazy = imageUrl(img.getAttribute(attr));
        if (lazy) return lazy;
      }
    }
    for (const source of Array.from(a.querySelectorAll("picture source"))) {
      const src = srcsetUrl(source.getAttribute("srcset") || source.getAttribute("data-srcset"));
      if (src) return src;
    }
    const poster = imageUrl(a.querySelector("video")?.getAttribute("poster"));
    if (poster) return poster;
    for (const el of [a, ...Array.from(a.querySelectorAll<HTMLElement>("div, span, [role=img]"))]) {
      const match = getComputedStyle(el).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
      const src = imageUrl(match?.[1]);
      if (src) return src;
    }
    return "";
  };
  const inspect = () => {
    const { root, kind } = scope();
    const candidates = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))
      .filter((a) => /\/reels?\//i.test(parse(a)?.pathname || a.getAttribute("href") || ""));
    const gridCandidates = candidates.filter((a) => root?.contains(a) && !a.closest(excluded));
    const boundaries = Array.from(root?.querySelectorAll("h1, h2, h3, h4, [role=heading]") || [])
      .filter((el) => visible(el) &&
        /suggested|recommended|more posts from|you might like|disarankan|rekomendasi/i.test(el.textContent || ""));
    const here = new URL(location.href);
    const correctTab = instagram(here) && here.pathname.toLowerCase().replace(/\/$/, "") === `/${user}/reels`;
    const current = gridCandidates.filter((a) => {
      const url = parse(a);
      if (!correctTab || !url || !instagram(url) || !visible(a) ||
        !/^\/(?:[A-Za-z0-9_][A-Za-z0-9._]{0,29}\/)?reels?\/([A-Za-z0-9_-]{1,64})\/?$/.test(url.pathname))
        return false;
      if (boundaries.some((heading) => heading.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING))
        return false;
      // Tidak mensyaratkan img: thumbnail lazy/background/role=img juga sah.
      const media = a.querySelector('img, video, picture, canvas, [role="img"]') ||
        Array.from(a.querySelectorAll<HTMLElement>("div, span")).find((el) =>
          getComputedStyle(el).backgroundImage !== "none");
      const explicitGrid = a.closest('[role="grid"], [role="tabpanel"]');
      const rect = a.getBoundingClientRect();
      return !!media || getComputedStyle(a).backgroundImage !== "none" ||
        (!!explicitGrid && root?.contains(explicitGrid) && rect.width >= 50 && rect.height >= 50);
    });
    return { root, kind, candidates: candidates.length, gridCandidates: gridCandidates.length,
      current, profileVisible: !!root && identity(root) };
  };
  const collect = () => {
    const details = inspect();
    const current = details.current;
    const signature = current.map(shortcode).join("|");
    if (signature !== state.signature) {
      state.signature = signature;
      state.gridVersion++;
    }
    const changed = [];
    for (const a of current) {
      const id = shortcode(a);
      const img = a.querySelector("img");
      const previous = state.links.get(id);
      const value = {
        href: `https://www.instagram.com/reel/${id}/`,
        title: img?.alt || a.getAttribute("aria-label") || a.title || previous?.title || "",
        thumbnail: thumbnail(a) || previous?.thumbnail || "",
      };
      if (!state.shortcodes.has(id)) {
        state.shortcodes.add(id);
        state.version++;
      }
      if (!previous || previous.title !== value.title || previous.thumbnail !== value.thumbnail)
        changed.push(value);
      state.links.set(id, value);
    }
    const loading = Array.from((details.root || document).querySelectorAll(
      '[role="progressbar"], [role="status"], [aria-busy="true"], ' +
      '[aria-label*="Loading" i], [aria-label*="Memuat" i]',
    )).some((el) => !el.closest(excluded) && visible(el) && (
      el.getAttribute("role") !== "status" ||
      /loading|memuat/i.test(el.textContent || "") || el.getAttribute("aria-busy") === "true"
    ));
    if (loading !== state.loading) state.loadingVersion++;
    state.loading = loading;
    // Kirim segera, termasuk saat kartu kemudian dihapus oleh virtualisasi.
    if (changed.length) void w.__reelrangeFound(changed).catch(() => {});
    return details;
  };
  const scrollRoot = (current: HTMLAnchorElement[]) => {
    // Cari leluhur kartu, bukan parent main secara arbitrer. Ini juga bekerja
    // untuk overflow grid ketika dokumen sendiri masih dapat digulir.
    let el: HTMLElement | null = current[current.length - 1] ||
      scope().root || null;
    while (el && el !== document.body && el !== document.documentElement) {
      if (/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY) &&
        el.scrollHeight > el.clientHeight + 1) return el;
      el = el.parentElement;
    }
    return (document.scrollingElement || document.documentElement) as HTMLElement;
  };
  w.__reelrange.sample = () => {
    const details = collect();
    const current = details.current;
    const root = scrollRoot(current);
    const documentRoot = root === document.scrollingElement || root === document.documentElement;
    return {
      target: documentRoot ? "document" : "container",
      top: Math.round(root.scrollTop), height: root.scrollHeight, viewport: root.clientHeight,
      visibleLinks: current.filter((a) => {
        if (!visible(a)) return false;
        const rect = a.getBoundingClientRect();
        const bounds = documentRoot ? { top: 0, bottom: window.innerHeight } : root.getBoundingClientRect();
        return rect.bottom > Math.max(0, bounds.top) &&
          rect.top < Math.min(window.innerHeight, bounds.bottom);
      }).length,
      domLinks: current.length, version: state.version, gridVersion: state.gridVersion,
      loading: state.loading, loadingVersion: state.loadingVersion,
      pageCandidates: details.candidates, gridCandidates: details.gridCandidates,
      scope: details.kind,
    };
  };
  w.__reelrange.scroll = () => {
    const current = collect().current;
    const root = scrollRoot(current);
    const last = current[current.length - 1];
    // Bawa kartu terakhir ke viewport untuk memicu IntersectionObserver.
    last?.scrollIntoView({ block: "end", inline: "nearest", behavior: "instant" });
    const distance = Math.max(root.clientHeight * 0.85, 600);
    if (root === document.scrollingElement || root === document.documentElement)
      window.scrollBy({ top: distance, behavior: "instant" });
    else root.scrollBy({ top: distance, behavior: "instant" });
  };
  w.__reelrange.profile = () => {
    const details = inspect();
    return { text: details.root?.innerText || "", profileVisible: details.profileVisible };
  };
  new MutationObserver(collect).observe(document.documentElement, {
    childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ["href", "src", "srcset", "alt", "title", "aria-label",
      "data-src", "data-srcset", "data-lazy-src", "data-lazy-srcset",
      "data-original", "data-original-src", "poster", "sizes", "media",
      "aria-busy", "role", "hidden", "style", "class"],
  });
  // currentSrc dapat berubah setelah pemilihan picture/srcset tanpa mutasi atribut.
  document.addEventListener("load", (event) => {
    if (event.target instanceof HTMLImageElement) collect();
  }, true);
  collect();
}

export interface ScrollSample {
  target: "document" | "container";
  top: number;
  height: number;
  viewport: number;
  visibleLinks: number;
  domLinks: number;
  version: number;
  gridVersion: number;
  loading: boolean;
  loadingVersion: number;
  pageCandidates: number;
  gridCandidates: number;
  scope: string;
}
