# HH Goa 2026 — Builder ID (V2 Selection-Ready)

This build preserves the V2 visual direction and hardens the product flow against the selection criteria.

## End-to-end flow
1. Upload JPG/JPEG, PNG, WebP, HEIC/HEIF (including iPhone photos).
2. Adjust with Auto Fit, zoom, X/Y sliders, or direct drag.
3. Enter name + stack/role; Builder Class is derived immediately.
4. Pick one of seven card art directions. The surrounding website remains HH Goa dark green.
5. Generate the real PNG in the browser and reveal it immediately.
6. Download a crisp 2160×2700 PNG.
7. Share to X with a pre-filled caption and `#FrameInGoa`. When Vercel Blob is configured, the X intent includes a result URL whose OG/Twitter image is the actual generated card.

## Photo handling
- Common image formats are accepted.
- HEIC/HEIF is converted client-side with `heic-to` (modern libheif), with `heic2any` and a server-side `heic-convert` fallback.
- HEIC conversion is warmed after first paint for faster iPhone uploads, and the modern converter is loaded before the older fallback.
- EXIF orientation is respected where `createImageBitmap(..., { imageOrientation: "from-image" })` is supported, with a standard Image fallback.
- Portrait, landscape, off-center, and arbitrary aspect ratios use cover-fit math with the same crop state for preview and export.
- Very large images are downscaled to a safe working size before rendering.

## Speed
Generation has no artificial 380ms/240ms waits. The result is revealed as soon as the canvas PNG is produced. Share-link preparation happens in the background and never blocks result reveal or download.

## Share / OG preview
`/api/upload.js` stores a compact preview image in Vercel Blob and returns a stateless `/api/card?img=...` URL. `/api/card.js` exposes the generated image through `og:image` and Twitter card metadata, allowing X to show the real graphic as the link preview.

## Backend preservation
`/api/upload.js` and `/api/card.js` remain the existing serverless architecture; no database or authentication gate is introduced.
