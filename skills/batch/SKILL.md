---
name: batch
description: "Convert 2–10 PNG, JPEG or WebP images into separate SVG files, resume a batch or export an icon set."
---

# Convert multiple images to SVG

1. Identify only the requested images or revisions. For existing designs, skip tracing. If names are ambiguous, compare up to four saved designs with `list_vectorizations` and `preview: true`.
2. Submit at most ten images per batch. Use `batch_vectorize_files` for attachments or `batch_vectorize` for `image_urls`, small inline `images` or hosted `upload_ids`. Follow the client’s file schema. Use the actual absolute path for a path input or the host-provided `file_id` and `download_url` for a file object. If only a preview is visible, ask for the file or a public link. Never guess a file reference or redraw a trace. Batch results include links. Omit `output` and match results to inputs by index. Use a UUID as `operation_id`. Each successfully traced image costs one credit.
3. Return each completed SVG or its `svg_url` and `edit_url` when provided. For pending work call `get_batch_status` with the batch ID. Reuse the original UUID and the same inputs after an interrupted request. Never rerun successful items. For failures, correct just the affected inputs and submit them with a new UUID.
4. Use `download_svg` with saved IDs for individual files or to renew links. For an icon set, call `export_icon_set` with `icons` containing up to ten pairs of `id` and distinct PascalCase `name` values. Choose `sprite` or `zip`. A ZIP includes SVGs, React components, a TypeScript index and a sprite.
5. Save to the destination the user requested when supported. Keep signed links private, check the returned digest and report any unresolved items. Avoid overwriting user files without permission.
6. For a brand kit, use `export_icon_set` with `format: "zip"`. Put the palette reference first in the ZIP. The root files keep the requested colors. The `brand/` folder contains matched SVG and React copies, a matching sprite, `tokens.css`, `kit.json` and a light/dark preview. The kit uses a square grid of `size` pixels (default 24). Masks, translucent paints and designs with more than 12 inks keep their colors. Check `kit.json` for exceptions.
