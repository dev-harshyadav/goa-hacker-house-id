// POST /api/upload
// Accepts a small base64 image (the share-preview render, not the full-res
// download) and stores it in Vercel Blob so X can unfurl a real image
// preview from a link. No database, no auth, no cookies — the response is
// a stateless URL built from the blob's own public address.
//
// Requires the BLOB_READ_WRITE_TOKEN env var, which Vercel sets
// automatically once a Blob store is attached to the project (Storage tab
// -> Create Database -> Blob). If that token isn't present (e.g. running
// on a plain static host, or Blob not yet attached), this endpoint returns
// 501 and the client falls back to the existing local-only share flow —
// nothing breaks.

const { put } = require("@vercel/blob");

const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // share preview is a compact JPEG, well under this

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(501).json({ error: "Blob storage isn't configured on this deployment." });
  }

  try {
    const body = req.body || {};
    const image = typeof body.image === "string" ? body.image : "";
    const rawId = typeof body.id === "string" ? body.id : "";

    const match = image.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: "Expected a base64 PNG or JPEG data URL." });
    }
    const contentType = match[1];
    const base64 = match[2];
    const buffer = Buffer.from(base64, "base64");

    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: "Image is empty or too large." });
    }

    const safeId = rawId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 24) || "card";
    const ext = contentType === "image/png" ? "png" : "jpg";
    const pathname = `cards/${safeId}-${Date.now().toString(36)}.${ext}`;

    const blob = await put(pathname, buffer, {
      access: "public",
      contentType,
      addRandomSuffix: false,
    });

    const forwardedProto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
    const origin = `${forwardedProto}://${req.headers.host}`;
    const resultUrl = `${origin}/api/card?img=${encodeURIComponent(blob.url)}`;

    return res.status(200).json({ imageUrl: blob.url, resultUrl });
  } catch (err) {
    console.error("upload error:", err);
    return res.status(500).json({ error: "Upload failed." });
  }
};
