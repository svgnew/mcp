# SVG.new for Cursor

Cursor plugin that connects the agent to the hosted [SVG.new](https://svg.new) MCP server at `https://svg.new/api/mcp`.

Convert PNG, JPEG or WebP images into editable SVG files. Attach an image or share a public HTTPS link.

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

“Convert this image to an editable SVG. Keep the original colors and give me the file and editor link.”

Use `vectorize_file` for an attachment or `vectorize` for a public image link. If only a preview is available, ask for the original file or a public link. Return the SVG or its one-hour `svg_url` and the `edit_url`. For a new drawing, use `create_svg`. Preview saved designs with `inspect_svg`. `edit_svg` saves a separate version. Export the returned ID with `download_svg`, `export_asset` or `export_icon_set`. Each successful trace or background removal costs one credit. Saving paths, inspecting, editing saved files and exporting use no credits.

[Supported tools](https://svg.new/mcp) · [Account and privacy](https://svg.new/privacy)
