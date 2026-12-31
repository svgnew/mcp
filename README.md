# @svgnew/mcp

Create editable SVGs, trace PNG, JPEG and WebP images, preview and edit copies, and download files from an MCP client.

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

## Try it

“Draw a two-color sailboat with vector paths. Show me a preview, change the sail to blue, resize a copy to 64 pixels and save it as sailboat.svg.”

- `create_svg` saves original paths. `generate_svg` sends a short design brief to Replicate and traces the result for one credit on success.
- `vectorize` traces an image for one credit. Supply a public HTTPS image URL or a small base64 data URL. Hosted clients can also use `create_upload`.
- `list_vectorizations`, `inspect_svg`, `edit_svg` and `download_svg` work with saved IDs. Each edit preserves the original. Downloads last one hour and can be renewed. These calls use no credits.
- `recolor_svg` and `simplify_svg` work on SVG text or links. `remove_background` also takes the original image. Use `batch_vectorize` and `get_batch_status` for up to 10 images.
- When requested, `get_billing_options` lists terms and prices. `create_checkout` prepares a review link. Only you can confirm payment on Stripe. `get_checkout_status` checks when it has been applied.

[Registration guide](https://svg.new/agent-registration.md) · [API](https://svg.new/developers) · [Privacy](https://svg.new/privacy)
