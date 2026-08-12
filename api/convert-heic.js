// POST /api/convert-heic
// Reliable server-side fallback for iPhone HEIC/HEIF uploads.
// The client first tries native decoding and heic2any; this endpoint is used
// when the browser cannot decode HEIC or a CDN converter is unavailable.
const convert = require("heic-convert");

// Vercel must not JSON/body-parse the binary HEIC request.
module.exports.config = { api: { bodyParser: false, responseLimit: "20mb" } };

const MAX_BYTES = 20 * 1024 * 1024;

async function readBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  if (typeof req.body === "string") return Buffer.from(req.body, "binary");

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BYTES) throw new Error("HEIC file is larger than 12MB.");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const type = String(req.headers["content-type"] || "").toLowerCase();
    if (!type.includes("heic") && !type.includes("heif") && !type.includes("octet-stream")) {
      return res.status(415).json({ error: "Expected a HEIC or HEIF photo." });
    }

    const input = await readBody(req);
    if (!input.length) return res.status(400).json({ error: "The uploaded photo is empty." });
    if (input.length > MAX_BYTES) return res.status(413).json({ error: "HEIC file is larger than 12MB." });

    const output = await convert({
      buffer: input,
      format: "JPEG",
      quality: 0.92,
    });

    const jpeg = Buffer.isBuffer(output) ? output : Buffer.from(output);
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Length", String(jpeg.length));
    return res.status(200).send(jpeg);
  } catch (err) {
    console.error("HEIC conversion error:", err);
    return res.status(422).json({ error: "This HEIC photo could not be converted on this deployment." });
  }
};
