# SVG New

This extension connects to `https://svg.new/api/mcp` over Streamable HTTP. If sign-in is needed, the user can run `/mcp auth svg-new` and approve in a browser. Keep credentials out of chat.

- Convert PNG, JPEG or WebP images to editable SVGs. Use `vectorize_file` for an attachment or `vectorize` with `image_url` for a public HTTPS link. Follow the client’s file schema. Use the actual absolute path for a path input or the host-provided `file_id` and `download_url` for a file object. If only a preview is visible, ask for the file or a public link. Never guess a file reference or redraw a trace.
- If a local image is readable but the attachment tool cannot accept it, use `create_upload`, send the selected bytes to the signed address without an account token, then pass the returned `upload_id`. Use a UUID as `operation_id` and reuse it for the same request after a timeout.
- Tracing and background removal cost one credit per successful image. For 2–10 images use `batch_vectorize_files` or `batch_vectorize`. Omit `output` on batches. Read indexed results and check progress only while work is pending. Retry corrected failures separately.
- Return the SVG or its one-hour `svg_url` and its `edit_url`. Renew a link with `download_svg` and the saved ID. Trace each image once. Use `create_svg` for new drawings with original paths.
- Use `list_vectorizations` to find saved designs, `inspect_svg` to preview them and `edit_svg` to save a copy. Use that copy's ID to check icon sizes with `check_svg` or download with `download_svg`. These steps are free.
- Use `export_asset` for React TSX, PNG or optimized SVG. For a monochrome icon that should inherit text color in light and dark themes, use `color_mode: "currentColor"` with `optimized_svg` or `react_tsx`. Otherwise preserve the colors. Use `export_icon_set` for a sprite or ZIP. Signed download links last one hour. Keep them private, and verify the file at the requested destination before reporting that it was saved.
