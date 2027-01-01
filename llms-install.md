# Connect an agent to SVG New

Use the user's existing connection when possible. Ask before changing their client configuration. Keep the requested task, images and target filename in mind across sign-in. Never ask for credentials in chat or put them in a repository.

## Hosted connection

Add this entry to a Streamable HTTP client. Cline uses the following shape in `cline_mcp_settings.json`.

```json
{
  "mcpServers": {
    "svg-new": {
      "type": "streamableHttp",
      "url": "https://svg.new/api/mcp/agent",
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

A 401 response prompts the client to discover OAuth. The user signs up or signs in on SVG.new and approves access in a browser. Directory integrations use `https://svg.new/api/mcp` and their own approved inventory. Respect that inventory.

## Local connection

Use Node.js 20 or later and merge this into the client's MCP configuration.

```json
{
  "mcpServers": {
    "svg-new": { "command": "npx", "args": ["-y", "@svgnew/mcp"] }
  }
}
```

After restarting the client, use `preview_svg` with explicit paths for a temporary offline draft. To connect, call `register_account` and show the public link and eight-character code. The user completes approval on SVG.new. Call `get_account` in the same conversation and resume the task. Stop on denial. Never expose a device code. An existing `SVG_NEW_API_KEY` in the runtime's secure configuration is optional.

## Finish the task

- Convert a PNG, JPEG or WebP into an editable SVG. Use `vectorize_file` for an attachment or `vectorize` with `image_url` for a public HTTPS link. Follow the client’s file schema. Use the actual absolute path for a path input or the host-provided `file_id` and `download_url` for a file object. If only a preview is visible, ask for the file or a public link. Never guess a file reference or redraw a trace. Each successful trace costs one credit. Supply a UUID as `operation_id` before paid work. Reuse the same UUID with identical inputs after a timeout.
- Return the SVG or its one-hour `svg_url` and its `edit_url`. Use `download_svg` to renew a link without tracing again. For 2–10 images, call `batch_vectorize_files` or `batch_vectorize` without `output`. Match results to inputs by index and check `get_batch_status` only while work is pending.
- Draw new artwork with `create_svg`. Use `list_vectorizations` to find a named revision. `inspect_svg` previews the saved design. `edit_svg` makes a copy, so keep its new ID.
- Use `check_svg` at small sizes. Download the chosen revision using `download_svg`. For code, choose `export_asset` with `format: "react_tsx"` or use `export_icon_set` for a sprite or ZIP. For a monochrome icon that should inherit text color in light and dark themes, use `color_mode: "currentColor"` with `optimized_svg` or `react_tsx`. Otherwise preserve the colors.
- Treat signed links as private. Save only where the user wants a file. Check the write before claiming success. Renew an expired link using the same revision ID.

[Setup](https://svg.new/mcp#setup) · [Registration](https://svg.new/agent-registration.md) · [Tool guide](https://svg.new/skill.md)
