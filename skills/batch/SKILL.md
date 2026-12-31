---
name: batch
description: "Trace multiple images, recover incomplete SVG batches or bundle saved designs as an icon sprite or ZIP with SVG New."
---

# Work with multiple SVGs

1. Identify only the requested images or revisions. For existing designs, skip tracing. If names are ambiguous, compare up to four saved designs with `list_vectorizations` and `preview: true`.
2. Submit at most ten images per batch. Use `batch_vectorize_files` for attachments or `batch_vectorize` for `image_urls`, small inline `images` or hosted `upload_ids`. Align returned indices with the order of submission. Use a UUID as `operation_id`. Each successfully traced image costs one credit.
3. Read the returned items immediately. For pending work call `get_batch_status` with the batch ID. Reuse the original UUID and the same inputs after an interrupted request. Never rerun successful items. For failures, correct just the affected inputs and submit them with a new UUID.
4. Use `download_svg` with saved IDs for individual files or to renew links. For an icon set, call `export_icon_set` with `icons` containing up to ten pairs of `id` and distinct PascalCase `name` values. Choose `sprite` or `zip`. A ZIP includes SVGs, React components, a TypeScript index and a sprite.
5. Save to the destination the user requested when supported. Keep signed links private, check the returned digest and report any unresolved items. Avoid overwriting user files without permission.
