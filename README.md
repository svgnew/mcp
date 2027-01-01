# @svgnew/mcp

Convert PNG, JPEG or WebP images into editable SVGs. Attach an image in a client that supports file transfers or paste a direct public image link.

> Convert this image to an editable SVG. Keep the original colors and give me the file and editor link.

One successful trace uses one credit. The result includes a one-hour download link and an editor link. Keep both private.

## Connect

Use Node.js 20+ and merge this server into your client's MCP configuration.

```json
{
  "mcpServers": {
    "svg-new": { "command": "npx", "args": ["-y", "@svgnew/mcp"] }
  }
}
```

Restart the client and ask it to connect SVG.new. The agent calls `register_account` and shows a link and an eight-character code. Sign up or sign in on SVG.new, enter the code and approve within ten minutes. Return to the same conversation and say “I approved SVG.new. Check my account and continue.”

The local server uses `get_account` to finish connecting. It stores a revocable credential for 30 days in `~/.config/svg.new/mcp.json`. Revoke it in [API keys](https://svg.new/account#api-keys). A preconfigured `SVG_NEW_API_KEY` takes precedence. Keep keys out of prompts and project files. A custom `SVG_NEW_API_URL` uses session-only registration and never reads the default credential.

Prefer a hosted connection? Add `https://svg.new/api/mcp/agent` as a Streamable HTTP server and complete the client's OAuth sign-in. See [client setup](https://svg.new/mcp#setup).

## Convert an image

- Already connected? Trace the original directly. Use `vectorize_file` for an attachment with a host-provided `file_id` and `download_url`. A preview or filename alone is insufficient. Ask for the file or a link if needed.
- For a public HTTPS link call `vectorize` with `image_url`. For a small local file, use a base64 data URL in `image`. With a hosted connection, an agent that can read a local file can also use `create_upload`, PUT the image, then use `upload_id`. Choose one source.
- For 2–10 images, use `batch_vectorize_files` for attachments or `batch_vectorize` for links and data URLs. Check pending jobs with `get_batch_status`. Retry only corrected failures.
- Return the original `svg_url` and `edit_url`. Request `output: "inline"` for source or `"auto"` for source up to 64 KiB. Renew an expired link with `download_svg` and the saved ID. No new trace is needed.
- Supply an `operation_id` UUID before a paid operation. After a timeout, reuse that UUID and the same inputs to recover a saved result without another debit. Use a new UUID for new work.

## Optional follow-ups

- `list_vectorizations`, `inspect_svg`, `edit_svg` and `download_svg` work with saved IDs. Each edit preserves the original. Downloads last one hour and can be renewed. These calls use no credits.
- Use `list_vectorizations` with `query`, UTC dates `since` and `before` or a parent `source_id`. Set `preview: true` to see up to four matching revisions.
- `check_svg` tests the selected version at 16, 24 and 32 pixels on light and dark backgrounds. Request a preview to see the results.
- `export_asset` produces `react_tsx`, `optimized_svg` or `png`. For example, ask “Export that version as a React component called Logo. Keep the original colors and show me a preview.” Use `currentColor` for monochrome icons only.
- `export_icon_set` bundles up to ten named revisions as a sprite or a ZIP of SVGs, TSX components, a TypeScript index and the sprite. Put the palette reference first in the ZIP. The root files keep the requested colors. The `brand/` folder contains matched SVG and React copies, a matching sprite, `tokens.css`, `kit.json` and a light/dark preview. The kit uses a square grid of `size` pixels (default 24). Masks, translucent paints and designs with more than 12 inks keep their colors. Check `kit.json` for exceptions. These checks and exports use no credits. Treat signed links as private and renew expired files with the same IDs.
- `recolor_svg` and `simplify_svg` work on SVG text or links. To remove a background, send the SVG and its original raster image to `remove_background` or `remove_background_file` for one additional credit.
- For new artwork, `create_svg` saves original paths. Give it a short `name` to find it later. The local `preview_svg` tool renders up to 32 paths without a connection, uploads or saved files. `generate_svg` sends a new design brief to Replicate and traces the result for one credit on success.
- When requested, `get_billing_options` lists terms and prices. `create_checkout` prepares a review link. Only you can confirm payment on Stripe. `get_checkout_status` checks when it has been applied.

[Registration guide](https://svg.new/agent-registration.md) · [API](https://svg.new/developers) · [Privacy](https://svg.new/privacy)
