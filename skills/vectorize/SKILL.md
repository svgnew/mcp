---
name: vectorize
description: "Trace a PNG, JPEG or WebP, edit a saved SVG or export a React component, optimized SVG or PNG from SVG New."
---

# Trace and deliver an SVG

1. Locate the user-selected image. For a saved SVG, find its ID with `list_vectorizations` and skip tracing. Search by `query` or a UTC date range, adding `preview: true` to compare up to four designs.
2. For a new trace, use one source. Call `vectorize_file` for a host attachment. For `vectorize`, pass a public HTTPS `image_url`, a small base64 data URL as `image`, or a hosted `upload_id`. Use `create_upload` only for the requested file when that tool is available. Never put an account token in a storage request. Do not upload unrelated files.
3. A successful trace costs one credit. Supply an `operation_id` UUID and keep it for retries of the same input. Set `output: "inline"` for source or use the default one-hour link. When the local server is disconnected, show the link and public code from `register_account` on request. Wait for the user to approve and call `get_account`. Never ask for a key in chat.
4. To change a saved design, inspect it with `inspect_svg`, apply only requested changes with `edit_svg` and use the returned copy's ID. To check small icons, request a preview from `check_svg`.
5. For SVG use `download_svg`. For React TSX, an optimized SVG or PNG use `export_asset`. Keep the colors unless the user requests a change. Deliver a private link or save the exact bytes to the requested path, verifying the digest when provided. Never overwrite existing work without permission.
