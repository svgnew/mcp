---
name: vectorize
description: "Convert a PNG, JPEG or WebP image into an editable SVG. Return the file and editor link, or edit and download a saved design."
---

# Convert an image to SVG

1. Locate the user-selected image. For a saved SVG, find its ID with `list_vectorizations` and skip tracing. Search by `query` or a UTC date range, adding `preview: true` to compare up to four designs.
2. For a new trace, use one source. Call `vectorize_file` for a host attachment. Follow the client’s file schema. Use the actual absolute path for a path input or the host-provided `file_id` and `download_url` for a file object. If only a preview is visible, ask for the file or a public link. Never guess a file reference or redraw a trace. For `vectorize`, pass a public HTTPS `image_url`, a small base64 data URL as `image`, or a hosted `upload_id`. Use `create_upload` only for the requested file when that tool is available. Never put an account token in a storage request. Do not upload unrelated files.
3. A successful trace costs one credit. Supply an `operation_id` UUID and keep it for retries of the same input. Return the SVG or its one-hour `svg_url` and the `edit_url`. Set `output: "inline"` for source. When the local server is disconnected, show the link and public code from `register_account` on request. Wait for the user to approve and call `get_account`. Never ask for a key in chat.
4. To change a saved design, inspect it with `inspect_svg`, apply only requested changes with `edit_svg` and use the returned copy's ID. To check small icons, request a preview from `check_svg`.
5. Use `download_svg` with the saved ID for a new link without tracing again. For React TSX, an optimized SVG or PNG use `export_asset`. For a monochrome icon that should inherit text color in light and dark themes, use `color_mode: "currentColor"` with `optimized_svg` or `react_tsx`. Otherwise preserve the colors. Deliver a private link or save the exact bytes to the requested path, verifying the digest when provided. Never overwrite existing work without permission.
