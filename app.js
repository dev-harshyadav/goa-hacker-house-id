/* ==========================================================================
   HH GOA 2026 // BUILDER ID
   Vanilla JS, no build step. All image processing is client-side.
   ========================================================================== */
(() => {
  "use strict";

  /* ---------------------------------------------------------------------
   * DOM refs
   * ------------------------------------------------------------------- */
  const $ = (id) => document.getElementById(id);

  const els = {
    ctaStart: $("cta-start"),
    formView: $("form-view"),
    resultView: $("result-view"),
    drop: $("drop"),
    dropEmpty: $("drop-empty"),
    dropLive: $("drop-live"),
    liveCanvas: $("live-canvas"),
    btnReplace: $("btn-replace"),
    file: $("file"),
    errPhoto: $("err-photo"),
    photoControls: $("photo-controls"),
    zoom: $("zoom"),
    posx: $("posx"),
    posy: $("posy"),
    btnAutofit: $("btn-autofit"),
    btnResetPhoto: $("btn-reset-photo"),
    name: $("name"),
    errName: $("err-name"),
    role: $("role"),
    errRole: $("err-role"),
    classPreview: $("class-preview"),
    classPreviewValue: $("class-preview-value"),
    btnGenerate: $("btn-generate"),
    status: $("status"),
    canvas: $("canvas"),
    btnDownload: $("btn-download"),
    btnShare: $("btn-share"),
    btnAgain: $("btn-again"),
    resultStatus: $("result-status"),
    heroCardRig: $("hero-card-rig"),
    themeSwatches: $("theme-swatches"),
  };

  const ctx = els.canvas.getContext("2d");
  const liveCtx = els.liveCanvas.getContext("2d");

  /* ---------------------------------------------------------------------
   * State
   * ------------------------------------------------------------------- */
  const DEFAULT_ZOOM = 1;
  const DEFAULT_FOCAL_X = 0.5;
  const DEFAULT_FOCAL_Y = 0.32; // slight upward bias — faces usually sit above center

  const state = {
    image: null, // decoded HTMLImageElement, ready to draw
    fileName: "",
    zoom: DEFAULT_ZOOM,
    focalX: DEFAULT_FOCAL_X,
    focalY: DEFAULT_FOCAL_Y,
    builderId: makeBuilderId(),
    outputBlob: null, // full-res PNG for Download
    shareLinkPromise: null, // resolves to a public result URL, or null
    genToken: 0, // guards against a stale background upload writing into a newer session
  };

  const MAX_FILE_BYTES = 30 * 1024 * 1024; // 30MB — generous, covers modern phone photos
  const MAX_DECODE_MEGAPIXELS = 40; // guard against multi-hundred-MP images freezing the tab
  const BASE_W = 1080;
  const BASE_H = 1350;
  const EXPORT_SCALE = 2; // retina-quality export
  const SHARE_LINK_TIMEOUT_MS = 4500; // how long Share will wait on a slow upload before falling back

  /* ---------------------------------------------------------------------
   * Theme engine — 7 editions of the same product. Each entry mirrors the
   * [data-theme] token overrides in styles.css so the swatch UI is built
   * from the same source of truth as the CSS.
   * ------------------------------------------------------------------- */
  const THEME_STORAGE_KEY = "hh-goa-theme";
  const THEMES = [
    { id: "goa-night",     name: "Light Sky",          primary: "#0b4660", secondary: "#8be8f0", accent: "#ff7a9f", surface: "#e9fbff", card: "#0b3042", card2: "#12627a", display: "Bebas Neue" },
    { id: "lime-signal",   name: "Tropical Light",     primary: "#07523d", secondary: "#c8f56a", accent: "#4ee4c2", surface: "#f0ffe7", card: "#063a2d", card2: "#0e7353", display: "Oswald" },
    { id: "sunset-signal", name: "Goa Sunset Pink",    primary: "#742b3d", secondary: "#ff8a91", accent: "#ffb66d", surface: "#fff0e9", card: "#4a1829", card2: "#9a3e58", display: "Archivo Black" },
    { id: "pink-wave",     name: "Pink + White",       primary: "#7b315d", secondary: "#ffd5e5", accent: "#ff719d", surface: "#fff7fb", card: "#4b1738", card2: "#8d3d6d", display: "DM Serif Display" },
    { id: "ocean-current", name: "Blue + White",       primary: "#07517d", secondary: "#dffaff", accent: "#38d7e8", surface: "#f1fcff", card: "#073657", card2: "#0b6b9c", display: "League Spartan" },
    { id: "cream-club",    name: "Sunset Tropical",    primary: "#6a2b13", secondary: "#ffb347", accent: "#ff5e7d", surface: "#fff3df", card: "#45180d", card2: "#9b431b", display: "Anton" },
    { id: "midnight",      name: "Night Neon Tropical", primary: "#06251e", secondary: "#5ff7e1", accent: "#a7ff3d", surface: "#eafff7", card: "#031613", card2: "#0c4437", display: "Bebas Neue" },
  ];
  const DEFAULT_THEME = "midnight";

  function getSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return THEMES.some((t) => t.id === saved) ? saved : DEFAULT_THEME;
    } catch (e) {
      return DEFAULT_THEME;
    }
  }

  function applyTheme(id, { silent } = {}) {
    const theme = THEMES.some((t) => t.id === id) ? id : DEFAULT_THEME;
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(THEME_STORAGE_KEY, theme); } catch (e) {}

    if (els.themeSwatches) {
      els.themeSwatches.querySelectorAll(".theme-swatch").forEach((btn) => {
        const selected = btn.dataset.theme === theme;
        btn.classList.toggle("is-selected", selected);
        btn.setAttribute("aria-selected", String(selected));
      });
    }

    if (!silent) {
      // Re-paint whatever's currently on screen — live preview, or the
      // already-generated result card — so the theme feels instantly applied.
      if (state.image) renderLivePreview();
      if (!els.resultView.hidden) renderResultPreview();
    }
  }

  function buildThemeSwatches() {
    if (!els.themeSwatches) return;
    els.themeSwatches.innerHTML = "";
    THEMES.forEach((theme) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "theme-swatch";
      btn.dataset.theme = theme.id;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", "false");
      btn.setAttribute("aria-label", theme.name + " theme");
      btn.style.setProperty("--swatch-primary", theme.primary);
      btn.style.setProperty("--swatch-secondary", theme.secondary);
      btn.style.setProperty("--swatch-accent", theme.accent);
      btn.style.setProperty("--swatch-surface", theme.card || theme.surface);
      btn.innerHTML =
        '<span class="theme-swatch-check">✓</span>' +
        '<span class="theme-swatch-dots"><span></span><span></span><span></span><span></span></span>' +
        '<span class="theme-swatch-name">' + theme.name + "</span>";
      btn.addEventListener("click", () => applyTheme(theme.id));
      li.appendChild(btn);
      els.themeSwatches.appendChild(li);
    });
  }

  buildThemeSwatches();
  applyTheme(getSavedTheme(), { silent: true });

  /* ---------------------------------------------------------------------
   * Hero card parallax — a very subtle pointer-driven tilt on the hanging
   * example ID. Disabled on touch/coarse pointers and reduced-motion.
   * ------------------------------------------------------------------- */
  (function heroParallax() {
    const rig = els.heroCardRig;
    if (!rig) return;
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarsePointer = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (reduceMotion || coarsePointer) return;

    const wrap = rig.closest(".hero-right") || rig.parentElement;
    let raf = null;
    wrap.addEventListener("pointermove", (e) => {
      const rect = wrap.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width - 0.5; // -0.5..0.5
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const rotY = px * 10; // subtle
        const rotX = -py * 8;
        rig.style.transform = `rotateY(${rotY}deg) rotateX(${rotX}deg)`;
      });
    });
    wrap.addEventListener("pointerleave", () => {
      if (raf) cancelAnimationFrame(raf);
      rig.style.transform = "";
    });
  })();

  /* ---------------------------------------------------------------------
   * Builder Class engine — deterministic, no external calls
   * ------------------------------------------------------------------- */
  // Ordered most-specific -> most-generic. First match wins.
  const CLASS_RULES = [
    { test: /full[\s-]?stack/, title: "THE SHIPPER" },
    { test: /\b(ai|ml|machine learning|llm|deep learning|data scien|nlp)\b/, title: "THE AI ALCHEMIST" },
    { test: /front[\s-]?end|\breact\b|\bui engineer/, title: "THE INTERFACE ARCHITECT" },
    { test: /back[\s-]?end|\binfra|devops|\bapi\b|systems? eng/, title: "THE SYSTEM BREAKER" },
    { test: /founder|\bceo\b|\bcofounder|co-founder|startup/, title: "THE VISION SHIPPER" },
    { test: /product manager|\bpm\b|\bproduct\b/, title: "THE PRODUCT ALCHEMIST" },
    { test: /design|\bui\b|\bux\b/, title: "THE PIXEL PUSHER" },
    { test: /research|scientist/, title: "THE EXPERIMENTER" },
    { test: /student|learning to code|beginner/, title: "THE CURIOUS BUILDER" },
    { test: /creative|artist|content|marketing|growth|community/, title: "THE CULTURE HACKER" },
    { test: /develop|engineer|\bswe\b|\bcode\b|programmer/, title: "THE CODE FORGER" },
  ];

  // Deterministic, flavorful fallback pool for anything unmatched — picked by
  // a hash of the input so the same text always yields the same class.
  const FALLBACK_TITLES = [
    "THE WILDCARD BUILDER",
    "THE RELENTLESS TINKERER",
    "THE LATE-NIGHT SHIPPER",
    "THE UNCATEGORIZED GENIUS",
    "THE CHAOS ENGINEER",
    "THE FIRST PRINCIPLES BUILDER",
  ];

  function hashString(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (h << 5) - h + str.charCodeAt(i);
      h |= 0;
    }
    return Math.abs(h);
  }

  function getBuilderClass(roleText) {
    const clean = (roleText || "").trim().toLowerCase();
    if (!clean) return "";
    for (const rule of CLASS_RULES) {
      if (rule.test.test(clean)) return rule.title;
    }
    return FALLBACK_TITLES[hashString(clean) % FALLBACK_TITLES.length];
  }

  function makeBuilderId() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    const bytes = new Uint8Array(5);
    (window.crypto || {}).getRandomValues
      ? window.crypto.getRandomValues(bytes)
      : bytes.forEach((_, i) => (bytes[i] = Math.floor(Math.random() * 256)));
    for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
    return `HHGOA-${out}`;
  }

  function slugify(text) {
    return (text || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
  }

  /* ---------------------------------------------------------------------
   * Smooth scroll to studio
   * ------------------------------------------------------------------- */
  els.ctaStart.addEventListener("click", () => {
    document.getElementById("studio").scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => els.drop.focus({ preventScroll: true }), 400);
  });

  /* ---------------------------------------------------------------------
   * Field validation + live builder-class preview
   * ------------------------------------------------------------------- */
  function setFieldError(el, msg, inputEl) {
    if (msg) {
      el.textContent = msg;
      el.classList.add("visible");
      if (inputEl) inputEl.classList.add("input-error");
    } else {
      el.textContent = "";
      el.classList.remove("visible");
      if (inputEl) inputEl.classList.remove("input-error");
    }
  }

  function updateClassPreview() {
    const cls = getBuilderClass(els.role.value);
    if (cls) {
      els.classPreviewValue.textContent = cls;
      els.classPreview.hidden = false;
    } else {
      els.classPreview.hidden = true;
    }
  }

  function maybeRenderLive() {
    if (state.image) renderLivePreview();
  }

  els.role.addEventListener("input", () => {
    setFieldError(els.errRole, "", els.role);
    updateClassPreview();
    maybeRenderLive();
  });
  els.name.addEventListener("input", () => {
    setFieldError(els.errName, "", els.name);
    maybeRenderLive();
  });

  // Convenience: Enter in either text field triggers Generate.
  [els.name, els.role].forEach((el) =>
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        els.btnGenerate.click();
      }
    })
  );

  /* ---------------------------------------------------------------------
   * Photo upload: click / keyboard / drag-drop / camera
   * ------------------------------------------------------------------- */
  els.drop.addEventListener("click", (e) => {
    if (e.target === els.btnReplace) return;
    els.file.click();
  });
  els.drop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      if (e.target !== els.drop) return; // let the canvas handle its own keys, if any
      e.preventDefault();
      els.file.click();
    }
  });
  els.btnReplace.addEventListener("click", (e) => {
    e.stopPropagation();
    els.file.click();
  });

  ["dragover", "dragenter"].forEach((evt) =>
    els.drop.addEventListener(evt, (e) => {
      e.preventDefault();
      els.drop.classList.add("drag");
    })
  );
  ["dragleave", "dragend"].forEach((evt) =>
    els.drop.addEventListener(evt, () => els.drop.classList.remove("drag"))
  );
  els.drop.addEventListener("drop", (e) => {
    e.preventDefault();
    els.drop.classList.remove("drag");
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) handleFile(f);
  });

  els.file.addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) handleFile(f);
    els.file.value = ""; // allow re-selecting the same file
  });

  function isHeic(file) {
    const type = (file.type || "").toLowerCase();
    const name = (file.name || "").toLowerCase();
    return type.includes("heic") || type.includes("heif") || /\.(heic|heif)$/.test(name);
  }

  async function handleFile(file) {
    setFieldError(els.errPhoto, "", els.drop);

    const isSupportedType =
      /^image\//.test(file.type) || isHeic(file) || file.type === "";
    if (!isSupportedType) {
      setFieldError(els.errPhoto, "That file type isn't supported. Try a JPG, PNG, WebP, or HEIC photo.", els.drop);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFieldError(els.errPhoto, "That photo is too large (30MB max). Try a smaller export or screenshot.", els.drop);
      return;
    }

    els.status.textContent = "Loading photo…";
    els.status.classList.remove("is-error");
    els.drop.classList.add("is-processing");

    try {
      let blob = file;

      if (isHeic(file)) {
        els.status.textContent = "Preparing iPhone photo…";
        blob = await convertHeic(file);
      }

      const img = await decodeImage(blob);
      const safeImg = await guardResolution(img);

      if (state.image && typeof state.image.close === "function") state.image.close();
      state.image = safeImg;
      state.fileName = file.name || "photo";
      resetPhotoAdjustments({ silent: true });
      showLivePreview();
      els.status.textContent = "Photo ready ✓ — that's your live preview above";
    } catch (err) {
      console.error(err);
      const msg = isHeic(file)
        ? "We could not decode this HEIC photo. Please try uploading the original iPhone photo again."
        : "That photo couldn't be read. It may be corrupted — try a different file.";
      setFieldError(els.errPhoto, msg, els.drop);
      els.status.textContent = "";
    } finally {
      els.drop.classList.remove("is-processing");
    }
  }

  // HEIC support is deliberately layered. Newer iPhone HEIC files can use
  // newer HEVC features that older heic2any builds do not decode reliably.
  // heic-to tracks modern libheif releases in a browser-safe IIFE build, so
  // it is our primary converter. Native decoding and heic2any remain useful
  // fallbacks, followed by the server endpoint as a final safety net.
  let heicConverterPromise = null;
  function loadHeicConverter() {
    if (window.HeicTo) return Promise.resolve({ kind: "heic-to", api: window.HeicTo });
    if (window.heic2any) return Promise.resolve({ kind: "heic2any", api: window.heic2any });
    if (heicConverterPromise) return heicConverterPromise;

    const sources = [
      {
        src: "https://cdn.jsdelivr.net/npm/heic-to@1.5.2/dist/iife/heic-to.js",
        ready: () => !!window.HeicTo,
        kind: "heic-to"
      },
      {
        src: "https://unpkg.com/heic-to@1.5.2/dist/iife/heic-to.js",
        ready: () => !!window.HeicTo,
        kind: "heic-to"
      },
      {
        src: "https://cdnjs.cloudflare.com/ajax/libs/heic2any/0.0.4/heic2any.min.js",
        ready: () => !!window.heic2any,
        kind: "heic2any"
      },
      {
        src: "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js",
        ready: () => !!window.heic2any,
        kind: "heic2any"
      },
      {
        src: "https://unpkg.com/heic2any@0.0.4/dist/heic2any.min.js",
        ready: () => !!window.heic2any,
        kind: "heic2any"
      }
    ];

    heicConverterPromise = new Promise((resolve, reject) => {
      let index = 0;
      const next = () => {
        if (window.HeicTo) return resolve({ kind: "heic-to", api: window.HeicTo });
        if (window.heic2any) return resolve({ kind: "heic2any", api: window.heic2any });
        if (index >= sources.length) return reject(new Error("HEIC converter unavailable"));

        const source = sources[index++];
        const script = document.createElement("script");
        script.src = source.src;
        script.async = true;
        script.crossOrigin = "anonymous";
        script.onload = () => source.ready() ? resolve({ kind: source.kind, api: source.kind === "heic-to" ? window.HeicTo : window.heic2any }) : next();
        script.onerror = next;
        document.head.appendChild(script);
      };
      next();
    });
    return heicConverterPromise;
  }

  const warmHeic = () => loadHeicConverter().catch(() => null);
  if ("requestIdleCallback" in window) requestIdleCallback(warmHeic, { timeout: 1200 });
  else setTimeout(warmHeic, 900);

  async function bitmapToJpegBlob(bitmap) {
    const { width, height } = getImageSize(bitmap);
    if (!width || !height) throw new Error("HEIC decoded with invalid dimensions");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d", { alpha: false }).drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error("JPEG encoding failed")), "image/jpeg", 0.94);
    });
    return blob;
  }

  async function convertHeic(file) {
    // Safari can decode some HEIC files natively. Normalize the result back
    // into a JPEG Blob so the rest of the application always receives the
    // same predictable image type.
    try {
      const native = await decodeImage(file);
      if (native && getImageSize(native).width > 0 && getImageSize(native).height > 0) {
        const jpeg = await bitmapToJpegBlob(native);
        if (native !== file && typeof native.close === "function") native.close();
        return jpeg;
      }
    } catch (_) {}

    // Primary converter: heic-to 1.5.x uses a recent libheif build and is
    // specifically intended for modern iPhone HEIC/HEIF files.
    try {
      const converter = await loadHeicConverter();
      if (converter.kind === "heic-to") {
        const jpeg = await converter.api({ blob: file, type: "image/jpeg", quality: 0.94 });
        if (jpeg instanceof Blob) return jpeg;
      } else {
        const result = await converter.api({ blob: file, toType: "image/jpeg", quality: 0.94 });
        const jpeg = Array.isArray(result) ? result[0] : result;
        if (jpeg instanceof Blob) return jpeg;
      }
    } catch (clientError) {
      console.warn("Browser HEIC conversion failed; trying server fallback", clientError);
    }

    // Final fallback. This path is kept for browsers/networks where the
    // browser converter cannot be loaded.
    const response = await fetch("/api/convert-heic", {
      method: "POST",
      headers: { "Content-Type": file.type || "image/heic" },
      body: file
    });
    if (!response.ok) {
      let detail = "HEIC conversion failed";
      try {
        const data = await response.json();
        if (data && data.error) detail = data.error;
      } catch (_) {}
      throw new Error(detail);
    }
    return response.blob();
  }

  async function decodeImage(blobOrFile) {
    // createImageBitmap can honor EXIF orientation on browsers that support
    // it, which is important for portrait iPhone photos. Fall back to the
    // normal Image decoder for Safari/older browsers.
    if (window.createImageBitmap) {
      try {
        const bitmap = await createImageBitmap(blobOrFile, { imageOrientation: "from-image" });
        return bitmap;
      } catch (_) {
        // fall through to the broadly supported Image path
      }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blobOrFile);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("decode failed"));
      };
      img.src = url;
    });
  }

  // Downscales absurdly large images (e.g. 100MP+ camera shots) onto an
  // intermediate canvas so later drawing stays fast and doesn't lock the tab.
  async function guardResolution(img) {
    const { width, height } = getImageSize(img);
    const mp = (width * height) / 1_000_000;
    if (mp <= MAX_DECODE_MEGAPIXELS) return img;

    const scale = Math.sqrt(MAX_DECODE_MEGAPIXELS / mp);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    off.getContext("2d").drawImage(img, 0, 0, w, h);
    return decodeImage(await new Promise((res) => off.toBlob(res, "image/jpeg", 0.92)));
  }

  function showLivePreview() {
    els.dropEmpty.hidden = true;
    els.dropLive.hidden = false;
    els.btnReplace.hidden = false;
    els.drop.classList.add("has-image");
    els.photoControls.hidden = false;
    renderLivePreview();
  }

  /* ---------------------------------------------------------------------
   * Zoom / position controls
   * ------------------------------------------------------------------- */
  function syncSlidersFromState() {
    els.zoom.value = Math.round(state.zoom * 100);
    els.posx.value = Math.round(state.focalX * 100);
    els.posy.value = Math.round(state.focalY * 100);
  }

  function resetPhotoAdjustments({ silent } = {}) {
    state.zoom = DEFAULT_ZOOM;
    state.focalX = DEFAULT_FOCAL_X;
    state.focalY = DEFAULT_FOCAL_Y;
    syncSlidersFromState();
    if (!silent && state.image) renderLivePreview();
  }

  els.zoom.addEventListener("input", () => {
    state.zoom = Number(els.zoom.value) / 100;
    renderLivePreview();
  });
  els.posx.addEventListener("input", () => {
    state.focalX = Number(els.posx.value) / 100;
    renderLivePreview();
  });
  els.posy.addEventListener("input", () => {
    state.focalY = Number(els.posy.value) / 100;
    renderLivePreview();
  });
  els.btnAutofit.addEventListener("click", () => resetPhotoAdjustments());
  els.btnResetPhoto.addEventListener("click", () => resetPhotoAdjustments());

  // Drag directly on the live preview to reposition the photo. Coordinates
  // are translated from on-screen (CSS) pixels to the canvas's backing-store
  // pixels, then to a focal-point fraction using the same math drawCard uses.
  let dragState = null;
  els.liveCanvas.addEventListener("pointerdown", (e) => {
    if (!state.image) return;
    const rect = els.liveCanvas.getBoundingClientRect();
    dragState = {
      startX: e.clientX,
      startY: e.clientY,
      startFocalX: state.focalX,
      startFocalY: state.focalY,
      pxPerCssX: els.liveCanvas.width / rect.width,
      pxPerCssY: els.liveCanvas.height / rect.height,
    };
    els.liveCanvas.setPointerCapture(e.pointerId);
  });
  els.liveCanvas.addEventListener("pointermove", (e) => {
    if (!dragState || !state.image) return;
    const { cx, cy, r } = photoCircleGeometry();
    const { nw, nh } = coverRect(state.image, r * 2, r * 2, state.zoom, 0.5, 0.5);
    const maxOffX = Math.max(1, nw - r * 2);
    const maxOffY = Math.max(1, nh - r * 2);

    const deltaXBacking = (e.clientX - dragState.startX) * dragState.pxPerCssX;
    const deltaYBacking = (e.clientY - dragState.startY) * dragState.pxPerCssY;

    state.focalX = clamp(dragState.startFocalX - deltaXBacking / maxOffX, 0, 1);
    state.focalY = clamp(dragState.startFocalY - deltaYBacking / maxOffY, 0, 1);
    syncSlidersFromState();
    renderLivePreview();
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((evt) =>
    els.liveCanvas.addEventListener(evt, () => { dragState = null; })
  );

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  /* ---------------------------------------------------------------------
   * Canvas rendering — single source of truth used for the live preview,
   * the final result canvas, and the export canvas.
   * ------------------------------------------------------------------- */
  // Reads the live theme tokens straight off the DOM, so the card drawn on
  // canvas (live preview, result, export) always matches whichever of the
  // 7 Builder ID themes is currently selected — one source of truth.
  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function getActiveTheme() {
    const id = document.documentElement.getAttribute("data-theme") || DEFAULT_THEME;
    return THEMES.find((theme) => theme.id === id) || THEMES.find((theme) => theme.id === DEFAULT_THEME);
  }

  // Themes are intentionally CARD-ONLY. The V2 HH Goa website keeps its
  // dark-green brand system while the generated collectible gets a complete
  // art-direction change for each edition.
  function getPalette() {
    const t = getActiveTheme();
    return {
      green: t.primary,
      greenDeep: "#032a19",
      yellow: t.secondary,
      pink: t.accent,
      cream: t.surface,
      ink: "#0d130f",
      card: t.card,
      card2: t.card2,
      cardText: t.surface,
      cardMuted: "rgba(251,244,221,.72)",
      display: t.display || "Bebas Neue",
    };
  }
  function hexToRgba(hex, alpha) {
    const h = hex.replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const r = parseInt(full.slice(0, 2), 16) || 0;
    const g = parseInt(full.slice(2, 4), 16) || 0;
    const b = parseInt(full.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // Header height + top margin are fixed, so the photo circle's geometry is
  // constant across the card — used by both drawCard and the drag handler.
  function photoCircleGeometry() {
    const r = 218;
    const cx = BASE_W / 2;
    const cy = 410;
    return { cx, cy, r };
  }

  // Cover-fit math with adjustable zoom and focal point (0..1 on each axis).
  // focalX/focalY = 0.5 centers the image; 0 aligns it to the top/left edge
  // of the crop box, 1 to the bottom/right — this is what the zoom/position
  // sliders and the drag handler manipulate.
  function getImageSize(img) {
    return {
      width: img.naturalWidth || img.videoWidth || img.width,
      height: img.naturalHeight || img.videoHeight || img.height,
    };
  }

  function coverRect(img, boxW, boxH, zoom, focalX, focalY) {
    const { width, height } = getImageSize(img);
    const baseScale = Math.max(boxW / width, boxH / height);
    const scale = baseScale * Math.max(1, zoom || 1);
    const nw = width * scale;
    const nh = height * scale;
    const maxOffX = Math.max(0, nw - boxW);
    const maxOffY = Math.max(0, nh - boxH);
    const dx = -maxOffX * (focalX ?? 0.5);
    const dy = -maxOffY * (focalY ?? 0.5);
    return { nw, nh, dx, dy };
  }

  function wrapText(context, text, maxWidth) {
    const words = text.split(" ");
    const lines = [];
    let line = "";
    for (const w of words) {
      const trial = (line + " " + w).trim();
      if (context.measureText(trial).width > maxWidth && line) {
        lines.push(line);
        line = w;
      } else {
        line = trial;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  // Draws the full card into `context` at the given `scale`. All coordinates
  // are authored against BASE_W x BASE_H, then scaled — so live preview,
  // result view, and export share one drawing routine with no duplicated
  // layout logic (what you see while adjusting is exactly what you get).
  function roundRectPath(context, x, y, w, h, radius) {
    const r = Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  function fitCanvasText(context, text, maxWidth, startSize, family, weight = 400, minSize = 42) {
    let size = startSize;
    while (size > minSize) {
      context.font = `${weight} ${size}px ${family}`;
      if (context.measureText(text).width <= maxWidth) return size;
      size -= 2;
    }
    context.font = `${weight} ${minSize}px ${family}`;
    return minSize;
  }

  function splitBuilderName(rawName) {
    const clean = String(rawName || "YOUR BUILDER").trim().replace(/\s+/g, " ");
    const parts = clean.split(" ");
    if (parts.length === 1) return { first: parts[0], rest: "" };
    return { first: parts.shift(), rest: parts.join(" ") };
  }

  function drawPalmMark(context, x, y, scale, color, alpha = 0.18) {
    context.save();
    context.globalAlpha = alpha;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = 6 * scale;
    context.lineCap = "round";
    context.beginPath();
    context.moveTo(x, y + 120 * scale);
    context.quadraticCurveTo(x + 6 * scale, y + 66 * scale, x + 3 * scale, y + 18 * scale);
    context.stroke();
    context.lineWidth = 4 * scale;
    for (let i = 0; i < 7; i++) {
      const a = (-150 + i * 25) * Math.PI / 180;
      context.beginPath();
      context.moveTo(x + 3 * scale, y + 20 * scale);
      context.quadraticCurveTo(
        x + Math.cos(a) * 44 * scale,
        y + 4 * scale,
        x + Math.cos(a) * 82 * scale,
        y + Math.sin(a) * 52 * scale
      );
      context.stroke();
    }
    context.restore();
  }

  function drawCard(context, scale, { image, name, role, builderClass, builderId, zoom, focalX, focalY }) {
    const P = getPalette();
    context.save();
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, BASE_W, BASE_H);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.textBaseline = "alphabetic";

    const W = BASE_W, H = BASE_H;
    const cx = W / 2;

    // ------------------------------------------------------------------
    // 01. COLLECTIBLE BACKDROP — Goa night + ocean + sunset atmosphere
    // ------------------------------------------------------------------
    const bg = context.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, P.card);
    bg.addColorStop(.42, P.card2);
    bg.addColorStop(1, P.greenDeep);
    context.fillStyle = bg;
    context.fillRect(0, 0, W, H);

    const sunset = context.createRadialGradient(840, 910, 20, 840, 910, 480);
    sunset.addColorStop(0, hexToRgba(P.yellow, .30));
    sunset.addColorStop(.18, hexToRgba(P.pink, .19));
    sunset.addColorStop(.55, hexToRgba(P.pink, .07));
    sunset.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = sunset;
    context.fillRect(0, 0, W, H);

    const ocean = context.createLinearGradient(0, 820, 0, H);
    ocean.addColorStop(0, "rgba(0,0,0,0)");
    ocean.addColorStop(.55, hexToRgba(P.greenDeep, .12));
    ocean.addColorStop(1, hexToRgba(P.greenDeep, .48));
    context.fillStyle = ocean;
    context.fillRect(0, 780, W, H - 780);

    // Technical grid.
    context.save();
    context.globalAlpha = .055;
    context.strokeStyle = P.cardText;
    context.lineWidth = 1;
    for (let x = 54; x < W; x += 42) {
      context.beginPath(); context.moveTo(x, 0); context.lineTo(x, H); context.stroke();
    }
    for (let y = 36; y < H; y += 42) {
      context.beginPath(); context.moveTo(0, y); context.lineTo(W, y); context.stroke();
    }
    context.restore();

    // Large atmospheric palms behind the content.
    drawPalmMark(context, 105, 820, 2.05, P.cardText, .12);
    drawPalmMark(context, 965, 900, 1.55, P.cardText, .13);
    drawPalmMark(context, 920, 1015, .82, P.yellow, .10);

    // Sunset disc / horizon glow.
    context.save();
    context.globalAlpha = .7;
    context.fillStyle = P.yellow;
    context.shadowColor = hexToRgba(P.yellow, .55);
    context.shadowBlur = 55;
    context.beginPath(); context.arc(820, 936, 34, 0, Math.PI * 2); context.fill();
    context.restore();

    // Distant island silhouettes.
    context.save();
    context.fillStyle = hexToRgba(P.greenDeep, .72);
    context.beginPath();
    context.moveTo(0, 1010);
    context.quadraticCurveTo(120, 970, 250, 1005);
    context.quadraticCurveTo(360, 1032, 500, 995);
    context.quadraticCurveTo(640, 955, 790, 1005);
    context.quadraticCurveTo(930, 1050, 1080, 1000);
    context.lineTo(1080, 1110); context.lineTo(0, 1110); context.closePath();
    context.fill();
    context.restore();

    // Ocean wave lines — intentional, not decorative clutter.
    context.save();
    context.globalAlpha = .32;
    context.lineWidth = 3;
    for (let j = 0; j < 6; j++) {
      context.strokeStyle = j % 2 ? P.pink : P.yellow;
      context.beginPath();
      const y = 1005 + j * 34;
      context.moveTo(-30, y);
      context.bezierCurveTo(160, y - 52, 320, y + 42, 510, y - 4);
      context.bezierCurveTo(700, y - 48, 850, y + 46, 1110, y - 8);
      context.stroke();
    }
    context.restore();

    // Sparse builder particles / markers.
    context.save();
    const marks = [[105,760],[145,790],[930,740],[974,772],[100,925],[970,950],[190,1005],[890,1030]];
    marks.forEach(([x,y], i) => {
      context.fillStyle = i % 2 ? P.yellow : P.pink;
      context.globalAlpha = .68;
      context.beginPath(); context.arc(x, y, i % 3 === 0 ? 5 : 3, 0, Math.PI * 2); context.fill();
    });
    context.restore();

    // ------------------------------------------------------------------
    // 02. DIMENSIONAL COLLECTIBLE SHELL
    // ------------------------------------------------------------------
    roundRectPath(context, 38, 42, W - 76, H - 76, 44);
    context.fillStyle = "rgba(0,0,0,.30)";
    context.fill();

    roundRectPath(context, 24, 24, W - 48, H - 48, 42);
    const shell = context.createLinearGradient(0, 0, W, H);
    shell.addColorStop(0, hexToRgba(P.yellow, .95));
    shell.addColorStop(.38, hexToRgba(P.pink, .85));
    shell.addColorStop(.72, hexToRgba(P.cardText, .45));
    shell.addColorStop(1, hexToRgba(P.yellow, .70));
    context.strokeStyle = shell;
    context.lineWidth = 6;
    context.stroke();

    roundRectPath(context, 42, 42, W - 84, H - 84, 34);
    context.strokeStyle = hexToRgba(P.cardText, .20);
    context.lineWidth = 2;
    context.stroke();

    // Corner brackets.
    context.strokeStyle = P.yellow;
    context.lineWidth = 5;
    [[60,60,1,1],[W-60,60,-1,1],[60,H-60,1,-1],[W-60,H-60,-1,-1]].forEach(([x,y,sx,sy]) => {
      context.beginPath();
      context.moveTo(x, y + sy * 48); context.lineTo(x, y); context.lineTo(x + sx * 48, y);
      context.stroke();
    });

    // ------------------------------------------------------------------
    // 03. HEADER
    // ------------------------------------------------------------------
    const header = context.createLinearGradient(58, 0, W - 58, 0);
    header.addColorStop(0, hexToRgba(P.greenDeep, .92));
    header.addColorStop(.55, hexToRgba(P.green, .50));
    header.addColorStop(1, hexToRgba(P.pink, .22));
    roundRectPath(context, 58, 58, W - 116, 114, 24);
    context.fillStyle = header; context.fill();
    context.fillStyle = P.yellow; context.fillRect(58, 164, W - 116, 5);

    context.textAlign = "left";
    context.fillStyle = P.cardText;
    context.font = `400 62px "${P.display}"`;
    context.fillText("HH GOA", 86, 120);
    context.fillStyle = P.yellow;
    context.font = "700 12px 'JetBrains Mono'";
    context.fillText("BUILDER ID", 88, 148);

    context.textAlign = "right";
    context.fillStyle = P.cardText;
    context.font = "700 17px 'JetBrains Mono'";
    context.fillText("2026", W - 86, 106);
    context.fillStyle = P.cardMuted;
    context.font = "600 11px 'JetBrains Mono'";
    context.fillText("GOA · INDIA", W - 86, 130);
    context.fillText("#FRAMEINGOA", W - 86, 151);

    // ------------------------------------------------------------------
    // 04. PHOTO HERO — large, centered, multi-ring collectible frame
    // ------------------------------------------------------------------
    const photo = photoCircleGeometry();
    const r = photo.r, py = photo.cy;

    const halo = context.createRadialGradient(cx, py, r - 10, cx, py, r + 120);
    halo.addColorStop(0, hexToRgba(P.yellow, .18));
    halo.addColorStop(.48, hexToRgba(P.pink, .13));
    halo.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = halo;
    context.fillRect(cx - r - 130, py - r - 130, (r + 130) * 2, (r + 130) * 2);

    // Shadowed offset disc.
    context.beginPath(); context.arc(cx + 11, py + 14, r + 48, 0, Math.PI * 2);
    context.strokeStyle = "rgba(0,0,0,.44)"; context.lineWidth = 20; context.stroke();

    if (image) {
      const { nw, nh, dx, dy } = coverRect(image, r * 2, r * 2, zoom, focalX, focalY);
      context.save();
      context.beginPath(); context.arc(cx, py, r, 0, Math.PI * 2); context.clip();
      context.fillStyle = P.card2; context.fillRect(cx-r, py-r, r*2, r*2);
      context.drawImage(image, cx-r+dx, py-r+dy, nw, nh);
      context.restore();
    } else {
      context.beginPath(); context.arc(cx, py, r, 0, Math.PI * 2);
      context.fillStyle = P.greenDeep; context.fill();
      context.fillStyle = P.cardText; context.font = `400 34px "${P.display}"`;
      context.textAlign = "center"; context.fillText("YOUR PHOTO", cx, py + 12);
    }

    // Multi-ring frame.
    context.beginPath(); context.arc(cx, py, r + 7, 0, Math.PI * 2);
    context.strokeStyle = P.cardText; context.lineWidth = 5; context.stroke();
    context.beginPath(); context.arc(cx, py, r + 20, 0, Math.PI * 2);
    context.strokeStyle = P.yellow; context.lineWidth = 12; context.stroke();
    context.beginPath(); context.arc(cx, py, r + 37, 0, Math.PI * 2);
    context.strokeStyle = P.pink; context.lineWidth = 7; context.stroke();
    context.beginPath(); context.arc(cx, py, r + 49, 0, Math.PI * 2);
    context.setLineDash([3, 20]); context.lineWidth = 4; context.strokeStyle = hexToRgba(P.cardText, .72); context.stroke();
    context.setLineDash([]);

    [0,45,90,135,180,225,270,315].forEach((deg, i) => {
      const a = deg * Math.PI / 180;
      const mx = cx + Math.cos(a) * (r + 49), my = py + Math.sin(a) * (r + 49);
      context.fillStyle = i % 2 ? P.yellow : P.pink;
      context.beginPath(); context.arc(mx, my, i % 2 ? 5 : 7, 0, Math.PI*2); context.fill();
    });

    // FrameInGoa floating tag.
    context.save();
    context.translate(cx + 132, py + 190); context.rotate(-6 * Math.PI / 180);
    context.shadowColor = "rgba(0,0,0,.38)"; context.shadowBlur = 16; context.shadowOffsetY = 8;
    roundRectPath(context, -10, -20, 210, 48, 13);
    const tag = context.createLinearGradient(-10, 0, 200, 0);
    tag.addColorStop(0, P.pink); tag.addColorStop(1, P.secondary || P.yellow);
    context.fillStyle = tag; context.fill();
    context.shadowColor = "transparent";
    context.fillStyle = P.cardText; context.font = "700 14px 'JetBrains Mono'";
    context.textAlign = "left"; context.fillText("#FRAMEINGOA", 8, 10);
    context.restore();

    // ------------------------------------------------------------------
    // 05. BUILDER CLASS BADGE — deliberately separated from the name
    // ------------------------------------------------------------------
    const classText = (builderClass || "THE BUILDER").toUpperCase();
    context.font = "700 18px 'JetBrains Mono'";
    const classMax = 720;
    const classSize = fitCanvasText(context, classText, classMax, 22, "'JetBrains Mono'", 800, 14);
    context.font = `800 ${classSize}px 'JetBrains Mono'`;
    const classW = Math.min(760, Math.max(390, context.measureText(classText).width + 92));
    const classH = 72;
    const classY = 682;
    const classX = (W - classW) / 2;

    roundRectPath(context, classX + 9, classY + 10, classW, classH, 20);
    context.fillStyle = "rgba(0,0,0,.30)"; context.fill();
    roundRectPath(context, classX, classY, classW, classH, 20);
    const classBg = context.createLinearGradient(classX, classY, classX + classW, classY);
    classBg.addColorStop(0, P.pink); classBg.addColorStop(1, P.yellow);
    context.fillStyle = classBg; context.fill();

    // Small crown/marker.
    context.fillStyle = P.greenDeep;
    context.beginPath();
    context.moveTo(classX + 28, classY + 47); context.lineTo(classX + 36, classY + 28);
    context.lineTo(classX + 47, classY + 42); context.lineTo(classX + 59, classY + 24);
    context.lineTo(classX + 70, classY + 42); context.lineTo(classX + 82, classY + 28);
    context.lineTo(classX + 88, classY + 47); context.closePath(); context.fill();

    context.textAlign = "center";
    context.fillStyle = P.greenDeep;
    context.font = "700 11px 'JetBrains Mono'";
    context.fillText("BUILDER CLASS", cx, classY + 21);
    context.font = `800 ${classSize}px 'JetBrains Mono'`;
    context.fillText(classText, cx, classY + 56);

    // ------------------------------------------------------------------
    // 06. NAME HERO — fixed vertical rhythm; never drifts upward
    // ------------------------------------------------------------------
    const cleanName = (name || "YOUR BUILDER").trim().replace(/\s+/g, " ").toUpperCase();
    const parts = splitBuilderName(cleanName);
    const lines = [];
    if (parts.first) lines.push(parts.first);
    if (parts.rest) {
      wrapText(context, parts.rest, 850).forEach((line) => lines.push(line));
    }
    if (!lines.length) lines.push("YOUR BUILDER");

    // Name area starts AFTER the class badge. This is the key alignment fix.
    const nameTop = classY + classH + 54;
    const maxNameWidth = 850;
    const longest = lines.reduce((a,b) => a.length > b.length ? a : b, "");
    const nameSize = fitCanvasText(context, longest, maxNameWidth, lines.length > 2 ? 72 : 92, `"${P.display}"`, 400, 42);
    const lineH = Math.max(64, Math.round(nameSize * .88));
    const nameBaselines = lines.map((_, i) => nameTop + nameSize + i * lineH);

    context.textAlign = "center";
    lines.forEach((line, i) => {
      context.font = `400 ${nameSize}px "${P.display}"`;
      context.fillStyle = i === lines.length - 1 ? P.yellow : P.cardText;
      context.shadowColor = "rgba(0,0,0,.30)";
      context.shadowBlur = 8;
      context.fillText(line, cx, nameBaselines[i]);
    });
    context.shadowColor = "transparent";

    // Name accent rule — always below the complete name block.
    const ruleY = nameBaselines[nameBaselines.length - 1] + 34;
    context.fillStyle = P.pink; context.fillRect(cx - 90, ruleY, 178, 5);
    context.fillStyle = P.yellow; context.fillRect(cx + 100, ruleY, 38, 5);

    // ------------------------------------------------------------------
    // 07. ROLE / STACK
    // ------------------------------------------------------------------
    const roleText = (role || "YOUR STACK / ROLE").trim().toUpperCase();
    const roleSize = fitCanvasText(context, roleText, 720, 22, "'JetBrains Mono'", 700, 13);
    context.font = `700 ${roleSize}px 'JetBrains Mono'`;
    const roleW = Math.min(800, Math.max(300, context.measureText(roleText).width + 80));
    const roleH = 58;
    const roleY = ruleY + 34;
    roundRectPath(context, (W-roleW)/2 + 7, roleY + 8, roleW, roleH, 18);
    context.fillStyle = "rgba(0,0,0,.28)"; context.fill();
    roundRectPath(context, (W-roleW)/2, roleY, roleW, roleH, 18);
    context.fillStyle = hexToRgba(P.cardText, .08); context.fill();
    context.strokeStyle = hexToRgba(P.cardText, .38); context.lineWidth = 2; context.stroke();
    context.fillStyle = P.cardText;
    context.fillText(roleText, cx, roleY + 37);

    // ------------------------------------------------------------------
    // 08. EVENT FOOTER — only useful information
    // ------------------------------------------------------------------
    const footerY = 1112;
    context.strokeStyle = hexToRgba(P.cardText, .18); context.lineWidth = 2;
    context.beginPath(); context.moveTo(82, footerY); context.lineTo(W-82, footerY); context.stroke();

    context.textAlign = "left"; context.fillStyle = P.cardText;
    context.font = "700 17px 'JetBrains Mono'"; context.fillText("GOA / INDIA", 82, footerY + 45);
    context.textAlign = "right"; context.fillStyle = P.yellow;
    context.fillText("28–31 OCT 2026", W-82, footerY + 45);

    context.textAlign = "left"; context.fillStyle = P.cardMuted;
    context.font = "600 12px 'JetBrains Mono'"; context.fillText("HH GOA 2026 · BUILDER ID", 82, footerY + 73);
    context.textAlign = "right"; context.fillText("#FRAMEINGOA", W-82, footerY + 73);

    // Bottom wave + HH collector medallion.
    context.save();
    context.globalAlpha = .8; context.lineWidth = 4;
    context.strokeStyle = P.pink;
    context.beginPath(); context.moveTo(82, 1248); context.bezierCurveTo(210,1196,310,1286,430,1242); context.stroke();
    context.strokeStyle = P.yellow;
    context.beginPath(); context.moveTo(430, 1242); context.bezierCurveTo(550,1198,660,1286,790,1242); context.stroke();
    context.restore();

    context.fillStyle = P.pink;
    context.beginPath(); context.arc(W-112, 1242, 40, 0, Math.PI*2); context.fill();
    context.fillStyle = P.cardText; context.font = `400 30px "${P.display}"`;
    context.textAlign = "center"; context.fillText("HH", W-112, 1252);

    context.fillStyle = P.yellow;
    context.font = "700 10px 'JetBrains Mono'";
    context.textAlign = "left"; context.fillText("GOA // 15.2993°N 74.1240°E", 82, 1288);
    context.textAlign = "right"; context.fillText("BUILD · SHARE · 2026", W-82, 1288);

    context.restore();
  }

  function currentCardData() {
    return {
      image: state.image,
      name: els.name.value,
      role: els.role.value,
      builderClass: getBuilderClass(els.role.value),
      builderId: state.builderId,
      zoom: state.zoom,
      focalX: state.focalX,
      focalY: state.focalY,
    };
  }

  let liveRAF = null;
  function renderLivePreview() {
    if (liveRAF) cancelAnimationFrame(liveRAF);
    liveRAF = requestAnimationFrame(() => {
      drawCard(liveCtx, 1, currentCardData());
      liveRAF = null;
    });
  }

  function renderResultPreview() {
    drawCard(ctx, 1, currentCardData());
  }

  /* ---------------------------------------------------------------------
   * Generate
   * ------------------------------------------------------------------- */
  els.btnGenerate.addEventListener("click", async () => {
    let ok = true;
    if (!state.image) {
      setFieldError(els.errPhoto, "Upload a photo to continue.", els.drop);
      ok = false;
    }
    if (!els.name.value.trim()) {
      setFieldError(els.errName, "Add your name.", els.name);
      ok = false;
    }
    if (!els.role.value.trim()) {
      setFieldError(els.errRole, "Tell us what you build.", els.role);
      ok = false;
    }
    if (!ok) return;

    const myToken = ++state.genToken;
    els.btnGenerate.disabled = true;
    els.btnGenerate.classList.add("is-loading");
    setGenerateLabel("Building your ID…");
    els.status.classList.remove("is-error");
    els.status.textContent = "Building your ID…";

    try {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 350)),
        ]);
      }
      if (myToken !== state.genToken) return; // superseded by a newer generate/reset

      els.status.textContent = "Identity found ✓";
      setGenerateLabel("Identity found ✓");

      const cardData = currentCardData();
      renderResultPreview();

      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = BASE_W * EXPORT_SCALE;
      exportCanvas.height = BASE_H * EXPORT_SCALE;
      drawCard(exportCanvas.getContext("2d"), EXPORT_SCALE, cardData);

      state.outputBlob = await new Promise((resolve) =>
        exportCanvas.toBlob(resolve, "image/png", 1)
      );

      // Best-effort, non-blocking: try to get a public share-preview link so
      // Share to X can show a real image instead of text-only. This never
      // delays reveal, download, or the rest of the UI — if it fails or
      // isn't configured, Share silently falls back to the local-only flow.
      state.shareLinkPromise = prepareShareLink(myToken);

      if (myToken !== state.genToken) return;
      revealResult();
    } catch (err) {
      console.error(err);
      if (myToken !== state.genToken) return;
      els.status.classList.add("is-error");
      els.status.textContent = "Something went wrong generating your ID. Please try again.";
    } finally {
      if (myToken === state.genToken) {
        els.btnGenerate.disabled = false;
        els.btnGenerate.classList.remove("is-loading");
        setGenerateLabel("Generate My ID");
      }
    }
  });

  function setGenerateLabel(text) {
    const label = els.btnGenerate.querySelector(".btn-generate-label");
    if (label) label.textContent = text;
  }

  // Renders a compact JPEG (from the already-drawn result canvas — no extra
  // full render) and uploads it to /api/upload. Resolves to a public result
  // URL, or null if the endpoint is unavailable/unconfigured/slow. Never
  // throws; Share always has a safe fallback.
  async function prepareShareLink(myToken) {
    try {
      const shareBlob = await new Promise((resolve) =>
        els.canvas.toBlob(resolve, "image/jpeg", 0.85)
      );
      if (!shareBlob || myToken !== state.genToken) return null;

      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(shareBlob);
      });

      const res = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: dataUrl, id: state.builderId }),
      });

      if (!res.ok) return null;
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) return null; // e.g. a static host's 404 page

      const data = await res.json();
      return myToken === state.genToken && data && data.resultUrl ? data.resultUrl : null;
    } catch (err) {
      console.warn("Share-link upload unavailable, using local-only share.", err);
      return null;
    }
  }

  function revealResult() {
    els.formView.hidden = true;
    els.resultView.hidden = false;
    els.resultStatus.textContent = "";
    els.resultView.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------------------------------------------------------------------
   * Download
   * ------------------------------------------------------------------- */
  els.btnDownload.addEventListener("click", () => {
    if (!state.outputBlob) {
      els.resultStatus.textContent = "Nothing to download yet — generate your ID first.";
      return;
    }
    try {
      const a = document.createElement("a");
      const url = URL.createObjectURL(state.outputBlob);
      const nameSlug = slugify(els.name.value) || state.builderId.toLowerCase();
      a.href = url;
      a.download = `HH-Goa-2026-Builder-ID-${nameSlug}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      els.resultStatus.textContent = "Downloaded ✓";
    } catch (err) {
      console.error(err);
      els.resultStatus.textContent = "Download failed — try again, or long-press the image to save it.";
    }
  });

  /* ---------------------------------------------------------------------
   * Share to X
   *
   * Priority order:
   *  1. Native Web Share API with the real PNG file attached (best UX,
   *     where the browser/OS supports it — mostly mobile).
   *  2. A link to /api/card?img=... — a stateless serverless page with real
   *     OG/Twitter image tags pointing at the card stored in Vercel Blob,
   *     so X's crawler unfurls the actual graphic. Built in prepareShareLink().
   *  3. Text-only X intent with an honest reminder to attach the downloaded
   *     PNG — used only if Blob storage isn't configured on this deployment
   *     or the upload didn't finish in time.
   * No option ever claims a browser can silently auto-attach a local file;
   * that capability doesn't exist.
   * ------------------------------------------------------------------- */
  els.btnShare.addEventListener("click", async () => {
    const caption = "Just built my HH Goa 2026 Builder ID ⚡\nMeet me at the builder side of Goa.\n#FrameInGoa #HHGoa2026";

    // X cannot accept a local browser file through a web intent. The most
    // reliable cross-device solution is therefore: upload the already-drawn
    // card, open X's pre-filled composer with that result URL, and let X
    // render the real card through /api/card's OG/Twitter metadata.
    let resultUrl = null;
    if (state.shareLinkPromise) {
      els.resultStatus.textContent = "Preparing your X preview…";
      resultUrl = await Promise.race([
        state.shareLinkPromise,
        new Promise((resolve) => setTimeout(() => resolve(null), SHARE_LINK_TIMEOUT_MS)),
      ]).catch(() => null);
    }

    const intent = "https://twitter.com/intent/tweet?text=" + encodeURIComponent(caption) +
      (resultUrl ? "&url=" + encodeURIComponent(resultUrl) : "");

    window.open(intent, "_blank", "noopener,noreferrer");
    els.resultStatus.textContent = resultUrl
      ? "X is open — your generated card is attached as the link preview ✓"
      : "X is open — your caption is ready. Download the PNG if you also want to attach the image manually.";
  });

  /* ---------------------------------------------------------------------
   * Create another
   * ------------------------------------------------------------------- */
  els.btnAgain.addEventListener("click", () => {
    state.genToken++; // invalidate any in-flight generate/upload from the previous card
    if (state.image && typeof state.image.close === "function") state.image.close();
    state.image = null;
    state.outputBlob = null;
    state.shareLinkPromise = null;
    state.builderId = makeBuilderId();
    resetPhotoAdjustments({ silent: true });

    els.name.value = "";
    els.role.value = "";
    setFieldError(els.errPhoto, "", els.drop);
    setFieldError(els.errName, "", els.name);
    setFieldError(els.errRole, "", els.role);
    els.classPreview.hidden = true;

    els.dropLive.hidden = true;
    els.dropEmpty.hidden = false;
    els.btnReplace.hidden = true;
    els.photoControls.hidden = true;
    els.drop.classList.remove("has-image");

    els.status.textContent = "";
    els.status.classList.remove("is-error");

    els.resultView.hidden = true;
    els.formView.hidden = false;
    els.formView.scrollIntoView({ behavior: "smooth", block: "start" });
  });
})();
