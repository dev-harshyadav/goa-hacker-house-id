// GET /api/card?img=<public blob url>
// Stateless HTML page: reads the image URL straight from the query string
// (no database lookup) and renders it with OG/Twitter meta tags so X's
// crawler shows a real image preview when someone shares this link. Only
// accepts URLs on our own Blob storage host to stop this becoming an open
// image-preview proxy for arbitrary URLs.

const ALLOWED_HOST = /\.public\.blob\.vercel-storage\.com$/;

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

module.exports = async function handler(req, res) {
  const raw = typeof req.query.img === "string" ? req.query.img : "";
  const home = `https://${req.headers.host}/`;

  let imageUrl = "";
  try {
    const u = new URL(raw);
    if (u.protocol === "https:" && ALLOWED_HOST.test(u.hostname)) imageUrl = u.toString();
  } catch (_) {
    /* invalid or missing url — falls through to redirect below */
  }

  res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");

  if (!imageUrl) {
    res.statusCode = 302;
    res.setHeader("Location", home);
    return res.end();
  }

  const title = "HH Goa 2026 // Builder ID";
  const desc = "Just built my HH Goa 2026 Builder ID. Meet me at the builder side of Goa. #FrameInGoa";
  const safeImg = escapeHtml(imageUrl);
  const safeHome = escapeHtml(home);
  const canonical = escapeHtml(`${home}api/card?img=${encodeURIComponent(imageUrl)}`);

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${safeImg}">
<meta property="og:type" content="website">
<meta property="og:url" content="${canonical}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1080">
<meta property="og:image:height" content="1350">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${safeImg}">
<meta name="twitter:image:alt" content="HH Goa 2026 Builder ID card">
<style>
  :root{color-scheme:dark}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;background:#032a19;color:#fbf4dd;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;padding:26px}
  img{max-width:min(90vw,420px);width:100%;height:auto;border-radius:2px;
    box-shadow:0 24px 60px rgba(0,0,0,.45);display:block}
  a.cta{font-family:ui-monospace,"JetBrains Mono",monospace;font-weight:700;font-size:13px;
    letter-spacing:.5px;text-transform:uppercase;text-decoration:none;color:#032a19;
    background:#e9ff3f;padding:14px 22px;border-radius:3px;box-shadow:5px 5px 0 #ff2f92}
  p{font-family:ui-monospace,"JetBrains Mono",monospace;font-size:11px;letter-spacing:1px;
    text-transform:uppercase;opacity:.6;margin:0}
</style>
</head>
<body>
  <img src="${safeImg}" alt="HH Goa 2026 builder ID card">
  <p>#FrameInGoa</p>
  <a class="cta" href="${safeHome}">Make your own Builder ID →</a>
</body>
</html>`);
};
