# SVG.new for Cursor

Cursor plugin that connects the agent to the hosted [SVG.new](https://svg.new) MCP server at `https://svg.new/api/mcp`.

Trace PNG, JPEG and WebP images, edit saved SVGs and export React components, PNGs or icon sets.

## Install

1. Open **Cursor Settings → Plugins** and search for **SVG.new**.
2. Click **Install**, then sign in with your SVG.new account when Cursor asks. There is no API key to copy.

## MCP

```json
{
  "mcpServers": {
    "svg-new": {
      "type": "http",
      "url": "https://svg.new/api/mcp"
    }
  }
}
```

Sign-in is OAuth. The server answers `401` until you sign in, and Cursor finds the sign-in page from `https://svg.new/.well-known/oauth-protected-resource`. Keep credentials out of prompts and project files.

## Try it

“Trace this logo, check it at icon sizes on light and dark backgrounds, then export the approved version as Logo.tsx.”

Use `create_svg` for original paths, `vectorize` for raster artwork, and `inspect_svg` to preview it. `edit_svg` saves a separate version. Export the returned ID with `download_svg`, `export_asset` or `export_icon_set`. Each successful trace or background removal costs one credit. Saving paths, inspecting, editing saved files and exporting use no credits.

[Supported tools](https://svg.new/mcp) · [Account and privacy](https://svg.new/privacy)
