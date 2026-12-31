import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ApiFailure, batchResult, outputShapes } from './tool-results';
import type { AgentConnection } from './connection';
import {
  createFields,
  designId,
  editFields,
  productCode,
  shapeOffset,
  svgFilename,
  checkFields,
  exportFields,
  setFields,
  historyFields,
  pathDocument,
} from './tool-inputs';

const imageFileSchema = z.object({
  download_url: z.string(),
  file_id: z.string(),
  mime_type: z.string().optional(),
  file_name: z.string().optional(),
});

const operationId = z
  .string()
  .uuid()
  .optional()
  .describe(
    'A UUID for this job. Reuse it with the same inputs after a timeout. Use a fresh UUID to start a different job.'
  );

// A host reissues signed URLs for a file reference. Bind automatic retries to
// the ordered attachment IDs, transform and path. Other sources can be mutable.
function attachmentOperation(
  kind: string,
  files: z.infer<typeof imageFileSchema>[],
  smooth = 'off'
) {
  const refs = files.map((file) => {
    const url = new URL(file.download_url);
    return [file.file_id, url.origin, url.pathname, ...(!file.file_id ? [url.search] : [])];
  });
  const hex = createHash('sha256')
    .update(JSON.stringify([kind, refs, smooth]))
    .digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-');
}

// Inline SVGs above this size are returned as a download link instead (see `output`), so a
// large result does not have to travel through the model's context.
const INLINE_SVG_LIMIT = 64 * 1024;

const outputSchema = z
  .enum(['auto', 'inline', 'url'])
  .optional()
  .describe(
    'How to return the SVG: "inline" (the SVG text), "url" (a one-hour download link plus size and path count), or "auto" (default: inline up to 64 KB, link above).'
  );

const traceOutput = outputSchema.describe(
  'Default "url" returns a one-hour download link. Use "inline" for SVG source or "auto" for source up to 64 KiB and a link above that.'
);

const smoothSchema = z
  .enum(['off', 'low', 'med', 'high'])
  .optional()
  .describe(
    'Border and shape smoothing: "off" (default, exact trace), "low", "med", or "high". Smooths noisy or bumpy borders into cleaner curves.'
  );

/** The image argument shared by vectorize, remove_background and the batch tool: one of three forms. */
const imageArgs = {
  image: z
    .string()
    .optional()
    .describe('Base64 image data URL ("data:image/png;base64,…"), practical up to about 100 KB'),
  image_url: z
    .string()
    .optional()
    .describe(
      'Public HTTPS URL of a PNG, JPEG or WebP (direct link, no redirect, up to 20 MB); the API fetches it'
    ),
  upload_id: z
    .string()
    .optional()
    .describe(
      'Id of an uploaded image file (hosted svg.new MCP server only), up to 20 MB; the API reads it from storage'
    ),
};

/** The SVG argument shared by the editing tools: inline text or a public HTTPS URL (e.g. the link a vectorize result gave). */
const svgArgs = {
  svg: z.string().optional().describe('SVG content as a string (small SVGs)'),
  svg_url: z
    .string()
    .optional()
    .describe(
      'Public HTTPS URL of the SVG, such as a download link from an earlier result (up to 20 MB); the API fetches it'
    ),
};

/** What a host provides so clients can send files over HTTP instead of inline base64. */
export type UploadHooks = {
  /** Mints an upload for the authenticated caller: a signed storage URL the client PUTs the file to. */
  create(): Promise<{ put_url: string; upload_id: string; expires_at: string; max_bytes: number }>;
};

type ImageArgs = { image?: string; image_url?: string; upload_id?: string };
type SvgArgs = { svg?: string; svg_url?: string };

/**
 * The image fields to send to the API: exactly one of `image`, `image_url`, `upload_id`. The API
 * fetches URLs and reads uploads itself, so no bytes pass through here except an inline `image`.
 */
export function imageFields(args: ImageArgs, uploadsAvailable: boolean): Record<string, string> {
  const given = [args.image, args.image_url, args.upload_id].filter(
    (v) => typeof v === 'string' && v.length > 0
  ).length;
  if (given !== 1) {
    throw new Error(
      'Give the image one way: `image` (base64 data URL), `image_url` (public HTTPS link) or `upload_id` (from create_upload)'
    );
  }
  if (args.image) {
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,/.test(args.image)) {
      throw new Error('`image` must be a data:image/<png|jpeg|webp>;base64,… URL');
    }
    return { image: args.image };
  }
  if (args.upload_id) {
    if (!uploadsAvailable)
      throw new Error('Uploads are not available on this server; use `image` or `image_url`');
    return { upload_id: args.upload_id };
  }
  return { image_url: args.image_url! };
}

/** The SVG fields to send to the API: exactly one of `svg`, `svg_url`. */
export function svgFields(args: SvgArgs): Record<string, string> {
  const given = [args.svg, args.svg_url].filter(
    (v) => typeof v === 'string' && v.length > 0
  ).length;
  if (given !== 1)
    throw new Error('Give the SVG one way: `svg` (the text) or `svg_url` (a public HTTPS link)');
  return args.svg ? { svg: args.svg } : { svg_url: args.svg_url! };
}

/** The text a client gets back from create_upload: the exact command to run, then what to call. */
export function uploadInstructions(t: Awaited<ReturnType<UploadHooks['create']>>): string {
  return [
    `Upload ${t.upload_id} (valid until ${t.expires_at}, up to ${Math.floor((t.max_bytes / 1_000_000) * 10) / 10} MB, PNG/JPEG/WebP).`,
    'Send the file with this command (replace the path; set Content-Type to image/png, image/jpeg or image/webp):',
    `curl -sS -X PUT -H "Content-Type: image/png" --upload-file /path/to/image.png "${t.put_url}"`,
    `Then call vectorize with { "upload_id": "${t.upload_id}" } (remove_background and batch_vectorize take it too). The upload works once.`,
  ].join('\n');
}

/** Campaign tags on links to svg.new pages in tool responses, so visits that start in an MCP client can be counted. */
const MCP_UTM = { utm_source: 'mcp', utm_medium: 'agent' } as const;

function tagLink(link: string): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return link;
  }
  if (url.hostname !== 'svg.new' && url.hostname !== 'www.svg.new') return link;
  // Keep credentials, private handoffs and shareable editor IDs out of campaign tracking.
  if (
    /^\/(api|storage|_next|\.well-known|edit|v|oauth|mcp\/(connect|checkout))(\/|$)/.test(
      url.pathname
    )
  )
    return link;
  if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return link;
  if ([...url.searchParams.keys()].some((key) => /^utm_|token|sig|expires|^x-amz-/i.test(key)))
    return link;
  for (const [key, value] of Object.entries(MCP_UTM)) url.searchParams.set(key, value);
  return url.toString();
}

/**
 * Adds utm_source=mcp&utm_medium=agent to links to svg.new pages (account, pricing, docs and
 * the like) in `text`. Signed, download and storage links come back unchanged.
 */
export function tagSvgNewLinks(text: string): string {
  return text.replace(/https?:\/\/[^\s"'<>()[\]{}`]+/g, (match) => {
    const [, link, trailing] = /^(.*?)([.,;:!?]*)$/.exec(match)!;
    return tagLink(link) + trailing;
  });
}

/** Tags page links in a tool result's text. SVG markup is the user's content and passes through as is. */
function tagResultLinks<T extends { content?: unknown }>(result: T): T {
  if (!Array.isArray(result.content)) return result;
  return {
    ...result,
    content: result.content.map((item) =>
      item?.type === 'text' &&
      typeof item.text === 'string' &&
      !item.text.trimStart().startsWith('<')
        ? { ...item, text: tagSvgNewLinks(item.text) }
        : item
    ),
  };
}

/** Size and shape count of an SVG, for the status line. */
export function svgStats(svg: string) {
  const bytes = Buffer.byteLength(svg);
  const paths = (svg.match(/<path\b/g) || []).length;
  return { bytes, paths, kb: Math.round(bytes / 1024) };
}

type SvgOutput = {
  id?: string | null;
  svg?: string;
  svg_url?: string;
  png_url?: string;
  svg_bytes?: number;
  paths?: number;
  metadata?: { credits_remaining?: number };
};

export const SVG_SERVER_INFO = { name: 'svg-new', title: 'SVG New', version: '1.5.1' };

export function mcpInstructions(direct: boolean, uploadsAvailable: boolean, connection = false) {
  return (
    (connection
      ? 'If disconnected, use register_account to start signup or sign-in. Show the user the link and code, then check get_account after approval. Never ask for a password, key or payment details. '
      : '') +
    (direct
      ? 'For a new design from text use generate_svg (one credit). Return the SVG or download link and the editor link. Only discuss billing when asked. State the total and any renewal before preparing a checkout the user chose. The user must open the review link and pay personally. Never collect payment details, enter them or submit payment for the user. '
      : '') +
    'For PNG, JPEG or WebP tracing, use vectorize_file or batch_vectorize_files with the file input the client exposes. ' +
    'For a path, use the actual absolute path. For a file object, use the host-provided file_id and download_url. Use vectorize for a public HTTPS image_url up to 20 MB or exact bytes as a small base64 data URL. ' +
    (uploadsAvailable
      ? 'If the client can read a local file but the attachment tool cannot take it, use create_upload for up to 20 MB, then vectorize with upload_id. '
      : '') +
    'If all you have is an image preview, ask for a usable file or public link. Never guess file references or redraw a trace. ' +
    'Use create_svg for original vector paths. Find saved designs with list_vectorizations. Use the saved ID to inspect_svg, edit_svg or download_svg. Edits save a new copy. ' +
    'Use the new ID for subsequent edits or downloads. Check icon sizes with check_svg. ' +
    'Export a known revision with export_asset for React, PNG or optimized SVG. For a known monochrome icon that should inherit text color, one SVG or React export with color_mode="currentColor" works in both light and dark themes. For a sprite or ZIP use export_icon_set. ' +
    'Trace once per source. Tracing and background removal each cost one credit per image. Reuse the same operation_id if a paid request times out. Drawing, inspection, editing saved designs, checks, exports and downloads use no credits. ' +
    'Use recolor_svg or simplify_svg for unsaved SVG text or an svg_url. Request output "url" for a one-hour download link. When asked to download, save the file if the client supports it or provide the link to the user.'
  );
}

export function createSvgNewMcpServer(
  apiKey: string | AgentConnection,
  apiBase = 'https://svg.new',
  options: {
    uploads?: UploadHooks;
    direct?: boolean;
    measureDownload?: boolean;
    preview?: (svg: string, width: number, height: number) => Promise<Buffer>;
  } = {}
) {
  const uploadsAvailable = !!options.uploads;
  const connection = typeof apiKey === 'string' ? undefined : apiKey;
  // Explicit server configuration only. Never select the directory's tool set
  // from client headers, query parameters, or arguments supplied by the model.
  const direct = options.direct === true;

  async function request(path: string, payload?: string) {
    const key = typeof apiKey === 'string' ? apiKey : await apiKey.token();
    if (!key)
      throw new Error(
        connection?.status().content[0].text ?? 'Connect your SVG.new account to continue.'
      );
    const res = await fetch(`${apiBase}${path}`, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      redirect: 'error',
      ...(payload ? { method: 'POST', body: payload } : {}),
    });
    if (res.status === 401 && connection) {
      connection.forget();
      throw new Error(
        'The SVG.new connection expired or was revoked. Call register_account to reconnect.'
      );
    }
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object')
      throw new Error('Could not read the SVG.new response. Check your history before retrying.');
    if (!res.ok) throw new ApiFailure(res, data);
    return data;
  }

  function apiCall(path: string, body: Record<string, unknown>) {
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 4_000_000) {
      throw new Error('Image payload exceeds the hosted 4 MB request limit');
    }
    return request(path, payload);
  }

  const apiGet = (path: string) => request(path);

  const server = new McpServer(SVG_SERVER_INFO, {
    instructions:
      mcpInstructions(direct, uploadsAvailable, !!connection) +
      (options.preview ? ' preview_svg renders explicit paths locally without a connection.' : ''),
  });

  // Every tool registers through this, so links to svg.new pages in its text carry campaign tags.
  const shapes = outputShapes(direct);
  const registerTool: typeof server.registerTool = (name, config, cb) =>
    server.registerTool(name, { ...config, outputSchema: shapes[name] }, (async (
      ...args: unknown[]
    ) => {
      try {
        return tagResultLinks(
          await (cb as (...a: unknown[]) => Promise<{ content?: unknown }>)(...args)
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : 'SVG.new request failed';
        // Some SDK clients validate any structuredContent against the success
        // schema, even for isError. Keep the success schema strict. Expose safe
        // recovery fields both to the model and to clients that read metadata.
        const details = error instanceof ApiFailure ? error.details : undefined;
        const recovery =
          details &&
          ['remaining', 'required', 'retry_after_seconds', 'batch_id'].some(
            (key) => key in details
          );
        return tagResultLinks({
          content: [
            { type: 'text', text: 'Error: ' + message },
            ...(recovery ? [{ type: 'text', text: JSON.stringify(details) }] : []),
          ],
          isError: true,
          ...(details && { _meta: { 'svg.new/error': details } }),
        });
      }
    }) as typeof cb);

  async function accountResult(includeEmail = false) {
    const { email: address, plan, credits_remaining } = await apiGet('/api/agent/account');
    const email = includeEmail ? address : undefined;
    return {
      structuredContent: {
        connected: true,
        ...(email && { email }),
        ...(direct ? { plan } : {}),
        credits_remaining,
      },
      content: [
        {
          type: 'text' as const,
          text: `Connected to SVG.new${email ? ` as ${email}` : ''}${direct ? ` (${plan})` : ''}. Credits remaining: ${credits_remaining}.`,
        },
      ],
    };
  }

  if (options.preview) {
    const render = options.preview;
    registerTool(
      'preview_svg',
      {
        title: 'Preview SVG paths locally',
        description:
          'Before connecting, render explicit vector paths as a PNG on this computer. No account, files, network, storage or credits. Up to 32 paths and 64 KiB. Use create_svg to save after connecting.',
        annotations: {
          title: 'Preview SVG paths locally',
          readOnlyHint: true,
          openWorldHint: false,
          destructiveHint: false,
        },
        inputSchema: {
          width: createFields.width,
          height: createFields.height,
          paths: createFields.paths.max(32),
        },
      },
      async ({ width, height, paths }) => {
        const svg = pathDocument({ width, height, paths });
        const png = await render(svg, width, height);
        return {
          structuredContent: {
            saved: false,
            width,
            height,
            paths: paths.length,
            svg_bytes: Buffer.byteLength(svg),
          },
          content: [
            { type: 'text' as const, text: 'Local preview only. No SVG was uploaded or saved.' },
            { type: 'image' as const, mimeType: 'image/png', data: png.toString('base64') },
          ],
        };
      }
    );
  }

  if (connection) {
    registerTool(
      'register_account',
      {
        title: 'Connect or create an SVG.new account',
        description:
          'Start an SVG.new account registration or connect an existing account. Show the user the returned link and code. They approve on SVG.new. Call get_account after approval. Never request passwords or API keys.',
        inputSchema: {
          login_hint: z
            .string()
            .trim()
            .email()
            .max(254)
            .optional()
            .describe(
              'Only if the user chose an email. Approval must come from that verified address.'
            ),
          restart: z
            .boolean()
            .optional()
            .describe(
              'Replace a pending code only when the user asks to start over, for example after entering the wrong email.'
            ),
        },
        annotations: {
          title: 'Connect or create an SVG.new account',
          readOnlyHint: false,
          openWorldHint: true,
          destructiveHint: false,
        },
      },
      async ({ login_hint, restart }) =>
        (await connection.register(login_hint, restart)) ?? accountResult()
    );
  }

  registerTool(
    'get_account',
    {
      title: 'Check the connected SVG.new account',
      description: direct
        ? 'Check connection, plan and remaining credits. Uses no credits.'
        : 'Check connection and remaining credits. Uses no credits.',
      inputSchema: {
        include_email: z
          .boolean()
          .optional()
          .describe('Only include the connected email address if the user requests it.'),
      },
      annotations: {
        title: 'Check the connected SVG.new account',
        readOnlyHint: !connection,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ include_email }) => {
      if (connection && !(await connection.token())) return connection.status();
      return accountResult(include_email);
    }
  );

  if (options.uploads) {
    const uploads = options.uploads;
    registerTool(
      'create_upload',
      {
        title: 'Get an upload link for a local image',
        description:
          'Get an upload URL for sending a local image file to svg.new over HTTP (up to 20 MB) without pasting base64. Returns an upload_id and the curl command that sends the file.',
        inputSchema: {},
        annotations: {
          title: 'Get an upload link for a local image',
          readOnlyHint: false,
          openWorldHint: true,
          destructiveHint: false,
        },
      },
      async () => {
        const ticket = await uploads.create();
        return {
          structuredContent: { ...ticket },
          content: [{ type: 'text', text: uploadInstructions(ticket) }],
        };
      }
    );
  }

  /** The vectorize result: inline SVG, or a download link for large output / on request. */
  async function vectorizeResult(
    data: SvgOutput,
    output: 'auto' | 'inline' | 'url' | undefined,
    label = 'Vectorization complete'
  ) {
    const svg: string | undefined = typeof data.svg === 'string' ? data.svg : undefined;
    const stats = svg
      ? svgStats(svg)
      : {
          bytes: data.svg_bytes ?? 0,
          paths: data.paths ?? 0,
          kb: Math.round((data.svg_bytes ?? 0) / 1024),
        };
    const edit_url = data.id ? `${apiBase}/edit/${encodeURIComponent(data.id)}` : undefined;
    const credits_remaining = data.metadata?.credits_remaining;
    const saved = edit_url ? `ID: ${data.id}` : 'not saved to history';
    const status = `${label} (${saved}): ${stats.kb} KB, ${stats.paths} paths. Credits remaining: ${credits_remaining ?? 'unknown'}`;
    let link: string | undefined = data.svg_url;
    if (!svg && !link) {
      return {
        content: [
          {
            type: 'text' as const,
            text: `${status} (the API returned neither the SVG nor a link)`,
          },
        ],
        isError: true,
      };
    }
    const asLink = output !== 'inline' && stats.bytes > INLINE_SVG_LIMIT;
    if (!link && asLink && data.id) {
      try {
        link = (await apiGet(`/api/vectorizations/${encodeURIComponent(data.id)}`)).svg_url;
      } catch {
        // The SVG text is still available if the storage link is unavailable.
      }
    }
    const content = [{ type: 'text' as const, text: status }];
    if (link) {
      content.push({
        type: 'text',
        text: `SVG download (valid for one hour): ${link}\nUse download_svg with the saved ID for a new link.`,
      });
    } else if (svg) {
      content.push({ type: 'text', text: svg });
    }
    if (edit_url) content.push({ type: 'text', text: 'Edit this SVG on SVG.new: ' + edit_url });
    return {
      content,
      structuredContent: {
        saved: Boolean(edit_url),
        ...(data.id && { id: data.id, edit_url }),
        credits_remaining,
        paths: stats.paths,
        svg_bytes: stats.bytes,
        ...(link ? { svg_url: link, expires_in: 3600 } : {}),
      },
    };
  }

  if (direct) {
    registerTool(
      'get_billing_options',
      {
        title: 'Check available SVG.new billing options',
        description:
          'On request, show the available monthly subscription and one-time credit packs with their full USD prices and terms. Makes no purchase.',
        inputSchema: {},
        annotations: {
          title: 'Check available SVG.new billing options',
          readOnlyHint: true,
          openWorldHint: true,
          destructiveHint: false,
        },
      },
      async () => {
        const data = await apiGet('/api/agent/billing');
        const choices = data.products.map(
          (p: { product: string; description: string }) => p.product + ' — ' + p.description
        );
        return {
          structuredContent: data,
          content: [
            {
              type: 'text' as const,
              text: [
                ...choices,
                'Ask the user which option they want before preparing checkout.',
              ].join('\n'),
            },
          ],
        };
      }
    );
    registerTool(
      'create_checkout',
      {
        title: 'Prepare an SVG.new checkout for review',
        description:
          'Prepare a review link only for a product and total the user explicitly chose. The account owner completes payment on Stripe. This tool cannot charge a card.',
        inputSchema: {
          product: productCode.describe('The exact subscription or credit pack the user chose.'),
        },
        annotations: {
          title: 'Prepare an SVG.new checkout for review',
          readOnlyHint: false,
          openWorldHint: true,
          destructiveHint: false,
        },
      },
      async ({ product }) => {
        const data = await apiCall('/api/agent/checkout', { product });
        if (data.status === 'processing')
          return {
            structuredContent: data,
            content: [
              {
                type: 'text' as const,
                text:
                  'A previous payment is still processing. Do not pay again. Check status with checkout ID ' +
                  data.checkout_id,
              },
            ],
          };
        return {
          structuredContent: data,
          content: [
            {
              type: 'text' as const,
              text: `${data.description}\nReview on SVG.new: ${data.checkout_url}\nOnly the account owner can continue to Stripe and confirm payment. No charge has been made. Checkout ID: ${data.checkout_id}`,
            },
          ],
        };
      }
    );
    registerTool(
      'get_checkout_status',
      {
        title: 'Check SVG.new payment status',
        description:
          'Check whether a checkout for the connected account has been applied. Returns open, processing, paid, failed or expired. Makes no purchase.',
        inputSchema: {
          checkout_id: z.string().uuid().describe('The SVG.new checkout ID from the review link.'),
        },
        annotations: {
          title: 'Check SVG.new payment status',
          readOnlyHint: true,
          openWorldHint: true,
          destructiveHint: false,
        },
      },
      async ({ checkout_id }) => {
        const data = await apiGet('/api/agent/checkout?id=' + checkout_id);
        const next: Record<string, string> = {
          open: 'Awaiting the account owner’s approval on Stripe.',
          processing:
            'Payment is processing. Wait before checking again. Do not submit another payment.',
          paid: 'Payment confirmed. Check the remaining credits and resume the requested task.',
          expired: 'This link expired. Ask the user before preparing a new checkout.',
          failed: 'Payment failed. Check the account balance and ask the user before trying again.',
        };
        return {
          structuredContent: data,
          content: [
            { type: 'text' as const, text: next[data.status] ?? 'Payment status unavailable.' },
          ],
        };
      }
    );
    registerTool(
      'generate_svg',
      {
        title: 'Generate an editable SVG design',
        description:
          'Create an editable SVG design from a text brief. The brief is sent to Replicate and the result saved to SVG.new history. Uses one credit per completed design.',
        inputSchema: {
          operation_id: operationId,
          prompt: z
            .string()
            .trim()
            .min(1)
            .max(2000)
            .describe(
              'Design subject, style and colors. Omit private or unrelated conversation details.'
            ),
          kind: z
            .enum(['icon', 'logo', 'badge', 'pattern', 'illustration'])
            .optional()
            .describe('Design asset to create. Defaults to icon.'),
          smooth: smoothSchema,
          output: outputSchema,
        },
        annotations: {
          title: 'Generate an editable SVG design',
          readOnlyHint: false,
          openWorldHint: true,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({ prompt, kind, smooth, output, operation_id }) => {
        const data = await apiCall('/api/agent/generate', {
          prompt,
          kind,
          smooth,
          output,
          operation_id,
        });
        return vectorizeResult(data, output, 'SVG generated');
      }
    );
  }

  // Tool: vectorize an image
  registerTool(
    'vectorize',
    {
      title: 'Vectorize an image',
      description:
        'Trace a PNG, JPEG or WebP into editable SVG paths. Costs one credit. Give the image inline (`image`, base64 data URL) or as a public HTTPS link (`image_url`).',
      inputSchema: {
        ...imageArgs,
        operation_id: operationId,
        smooth: smoothSchema,
        output: traceOutput,
      },
      annotations: {
        title: 'Vectorize an image',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
      },
    },
    async ({ image, image_url, upload_id, smooth, output, operation_id }) => {
      // References are passed through: the API fetches URLs and reads uploads itself, and
      // answers with a link when the result is large or when asked.
      const data = await apiCall('/api/agent/vectorize', {
        ...imageFields({ image, image_url, upload_id }, uploadsAvailable),
        operation_id: operation_id ?? upload_id,
        ...(smooth && smooth !== 'off' ? { smooth } : {}),
        output: output ?? 'url',
      });
      return await vectorizeResult(data, output);
    }
  );

  registerTool(
    'vectorize_file',
    {
      title: 'Vectorize an attached image',
      description:
        'Trace one attached image. Follow the file input schema. For a path, use the actual absolute path. For an object, use the host-provided file_id and download_url. A preview or name alone is insufficient. Use vectorize for a public image URL and batch_vectorize_files for multiple images. Costs one credit.',
      inputSchema: {
        file: imageFileSchema,
        smooth: smoothSchema,
        output: traceOutput,
        operation_id: operationId,
      },
      annotations: {
        title: 'Vectorize an attached image',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
      },
      _meta: { 'openai/fileParams': ['file'] },
    },
    async ({ file, smooth, output, operation_id }) => {
      const data = await apiCall('/api/agent/vectorize', {
        image_url: file.download_url,
        file_id: file.file_id,
        operation_id: operation_id ?? attachmentOperation('trace', [file], smooth),
        ...(smooth && smooth !== 'off' ? { smooth } : {}),
        output: output ?? 'url',
      });
      return await vectorizeResult(data, output);
    }
  );

  /** An editing result: the SVG text when the API sent it, else its download link. */
  function svgResult(data: SvgOutput, lead?: string) {
    const parts: { type: 'text'; text: string }[] = [];
    if (lead) parts.push({ type: 'text', text: lead });
    if (typeof data.svg === 'string') parts.push({ type: 'text', text: data.svg });
    else if (data.svg_url)
      parts.push({
        type: 'text',
        text: `SVG download (valid for one hour): ${data.svg_url}${data.png_url ? `\nTransparent PNG: ${data.png_url}` : ''}\nSave it with: curl -sL -o output.svg "${data.svg_url}"`,
      });
    else
      return {
        content: [
          { type: 'text' as const, text: 'Error: the API returned neither the SVG nor a link' },
        ],
        isError: true,
      };
    const stats = data.svg ? svgStats(data.svg) : { bytes: data.svg_bytes, paths: data.paths };
    return {
      content: parts,
      structuredContent: {
        svg_bytes: stats.bytes,
        paths: stats.paths,
        ...(data.svg_url && { svg_url: data.svg_url, expires_in: 3600 }),
        ...(data.png_url && { png_url: data.png_url }),
        ...('colors_before' in data && 'colors_after' in data
          ? { colors_before: data.colors_before, colors_after: data.colors_after }
          : {}),
      },
    };
  }

  registerTool(
    'create_svg',
    {
      title: 'Create an SVG from vector paths',
      description:
        'Draw an original icon, logo or diagram from explicit vector paths. Saves a new editable design for free. Never use this to trace or recreate a supplied raster from a visual guess. For a trace, use the original file with a vectorization tool. If only a preview is available, ask for the file or its URL. Redraw existing artwork only when the user explicitly asks for an approximation.',
      inputSchema: { ...createFields, output: outputSchema },
      annotations: {
        title: 'Create an SVG from vector paths',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ width, height, paths, output, name }) => {
      const data = await apiCall('/api/agent/svg', { width, height, paths, output, name });
      const edit_url = `${apiBase}/edit/${encodeURIComponent(data.id)}`;
      return {
        ...svgResult(data, `Saved an editable SVG (ID: ${data.id}).\nEdit on SVG.new: ${edit_url}`),
        structuredContent: {
          id: data.id,
          ...(data.name && { name: data.name }),
          edit_url,
          paths: data.paths ?? svgStats(data.svg).paths,
          svg_bytes: data.svg_bytes ?? Buffer.byteLength(data.svg),
          ...(data.svg_url ? { svg_url: data.svg_url, expires_in: 3600 } : {}),
        },
      };
    }
  );

  registerTool(
    'inspect_svg',
    {
      title: 'Inspect a saved SVG',
      description:
        'Read dimensions, the 32 most frequent fill and gradient colors, and up to 50 indexed shapes from a saved SVG. Set offset to a path’s index to see its d attribute (up to 8192 characters). Uses no credits.',
      inputSchema: {
        id: designId,
        offset: shapeOffset.optional(),
        preview: z
          .boolean()
          .optional()
          .describe('Include a small PNG preview to visually check the saved version.'),
      },
      annotations: {
        title: 'Inspect a saved SVG',
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ id, offset, preview }) => {
      const { preview_png, ...data } = await apiGet(
        `/api/agent/svg/${id}?view=inspect&offset=${offset ?? 0}${preview ? '&preview=true' : ''}`
      );
      return {
        structuredContent: data,
        content: [
          { type: 'text' as const, text: JSON.stringify(data) },
          ...(preview_png
            ? [{ type: 'image' as const, data: preview_png, mimeType: 'image/png' }]
            : []),
        ],
      };
    }
  );

  registerTool(
    'edit_svg',
    {
      title: 'Edit a copy of a saved SVG',
      description:
        'Recolor, resize, simplify, move, outline or remove shapes from a saved SVG. Saves a new version to this account and preserves the original. Uses no credits.',
      inputSchema: { id: designId, ...editFields, output: outputSchema },
      annotations: {
        title: 'Edit a copy of a saved SVG',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ id, ...changes }) => {
      const data = await apiCall(`/api/agent/svg/${id}`, changes);
      const edit_url = `${apiBase}/edit/${encodeURIComponent(data.id)}`;
      return {
        ...svgResult(
          data,
          `Saved a new version (ID: ${data.id}). Original unchanged.\nEdit the copy on SVG.new: ${edit_url}`
        ),
        structuredContent: {
          id: data.id,
          source_id: id,
          ...(data.name && { name: data.name }),
          edit_url,
          width: data.width,
          height: data.height,
          shape_count: data.shape_count,
          color_count: data.color_count,
          palette: data.palette,
          paths: data.paths ?? svgStats(data.svg).paths,
          svg_bytes: data.svg_bytes ?? Buffer.byteLength(data.svg),
          ...(data.svg_url ? { svg_url: data.svg_url, expires_in: 3600 } : {}),
        },
      };
    }
  );

  registerTool(
    'download_svg',
    {
      title: 'Download a saved SVG',
      description:
        'Get a fresh one-hour download link for a saved SVG in this account. The link can be shared with the user or saved by the client. Uses no credits.',
      inputSchema: {
        id: designId,
        filename: svgFilename.optional(),
        inline: z
          .boolean()
          .optional()
          .describe(
            'Include the SVG as an embedded resource for clients without web access. Up to 64 KiB. Larger files return the link only.'
          ),
      },
      annotations: {
        title: 'Download a saved SVG',
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ id, filename, inline }) => {
      const query = new URLSearchParams();
      if (filename) query.set('filename', filename);
      if (options.measureDownload) query.set('measure', 'true');
      else if (inline) query.set('inline', 'true');
      const { svg, ...data } = await apiGet(`/api/agent/svg/${id}${query.size ? '?' + query : ''}`);
      return {
        structuredContent: data,
        content: [
          {
            type: 'text' as const,
            text: `Download ${data.filename} (valid for one hour): ${data.svg_url}`,
          },
          {
            type: 'resource_link' as const,
            uri: data.svg_url,
            name: data.filename,
            mimeType: 'image/svg+xml',
          },
          ...(inline && svg
            ? [
                {
                  type: 'resource' as const,
                  resource: { uri: data.svg_url, mimeType: 'image/svg+xml', text: svg },
                },
              ]
            : []),
        ],
      };
    }
  );

  // Tool: recolor SVG shapes
  function assetResult(data: Record<string, unknown>) {
    const { source, preview_png, ...details } = data;
    const link = String(details.download_url);
    const filename = String(details.filename);
    const mimeType = String(details.mime_type);
    return {
      structuredContent: details,
      content: [
        {
          type: 'text' as const,
          text: `Download ${filename} (${details.bytes} bytes, valid for one hour): ${link}`,
        },
        { type: 'resource_link' as const, uri: link, name: filename, mimeType },
        ...(typeof source === 'string'
          ? [
              {
                type: 'resource' as const,
                resource: { uri: link, name: filename, text: source, mimeType },
              },
            ]
          : []),
        ...(typeof preview_png === 'string'
          ? [{ type: 'image' as const, data: preview_png, mimeType: 'image/png' }]
          : []),
      ],
    };
  }

  registerTool(
    'export_asset',
    {
      title: 'Export a saved SVG as React, PNG or optimized SVG',
      description:
        'Export a saved design by ID as a TypeScript React component with SVG props and instance-safe IDs, an optimized SVG or a transparent PNG. For a monochrome icon that follows CSS text color, use currentColor with optimized_svg or react_tsx. Otherwise preserve the colors. The private link lasts one hour. Set inline for small source files. No credits.',
      inputSchema: exportFields,
      annotations: {
        title: 'Export a saved SVG as React, PNG or optimized SVG',
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => assetResult(await apiCall('/api/agent/assets', { action: 'export', ...args }))
  );

  registerTool(
    'export_icon_set',
    {
      title: 'Export an SVG sprite or icon ZIP',
      description:
        'Combine up to 10 named saved designs as a sprite or ZIP. The ZIP includes SVGs, React TSX, an index, a sprite and a brand kit. Put the palette reference first for matching copies on a square grid. No credits.',
      inputSchema: setFields,
      annotations: {
        title: 'Export an SVG sprite or icon ZIP',
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    async (args) => assetResult(await apiCall('/api/agent/assets', { action: 'set', ...args }))
  );

  registerTool(
    'check_svg',
    {
      title: 'Check a saved SVG at icon sizes',
      description:
        'Check an owned SVG for blank or clipped artwork, embedded images, broken references and visibility at 16, 24 and 32 pixels. Optional preview shows white above dark. Visibility is a heuristic, not an accessibility certification. No credits.',
      inputSchema: checkFields,
      annotations: {
        title: 'Check a saved SVG at icon sizes',
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async (args) => {
      const { preview_png, ...details } = await apiCall('/api/agent/assets', {
        action: 'check',
        ...args,
      });
      return {
        structuredContent: details,
        content: [
          { type: 'text' as const, text: JSON.stringify(details) },
          ...(preview_png
            ? [{ type: 'image' as const, data: preview_png, mimeType: 'image/png' }]
            : []),
        ],
      };
    }
  );

  registerTool(
    'recolor_svg',
    {
      title: 'Recolor an SVG',
      description:
        'Change colors in an SVG (given inline or by svg_url). Provide a mapping of old colors to new colors.',
      inputSchema: {
        ...svgArgs,
        color_map: z
          .record(z.string(), z.string())
          .describe('Map of old hex colors to new hex colors, e.g. {"#ff0000": "#0000ff"}'),
        output: outputSchema,
      },
      annotations: {
        title: 'Recolor an SVG',
        readOnlyHint: true,
        openWorldHint: true,
        destructiveHint: false,
      },
    },
    async ({ svg, svg_url, color_map, output }) => {
      const data = await apiCall('/api/agent/edit/recolor', {
        ...svgFields({ svg, svg_url }),
        color_map,
        output: output ?? 'auto',
      });
      return svgResult(data);
    }
  );

  // Tool: simplify SVG (reduce colors)
  registerTool(
    'simplify_svg',
    {
      title: "Reduce an SVG's colors",
      description:
        'Reduce the number of colors in an SVG (given inline or by svg_url) by quantizing the palette.',
      inputSchema: {
        ...svgArgs,
        max_colors: z
          .number()
          .int()
          .min(1)
          .max(256)
          .describe('Maximum number of colors to keep (1-256)'),
        output: outputSchema,
      },
      annotations: {
        title: "Reduce an SVG's colors",
        readOnlyHint: true,
        openWorldHint: true,
        destructiveHint: false,
      },
    },
    async ({ svg, svg_url, max_colors, output }) => {
      const data = await apiCall('/api/agent/edit/simplify', {
        ...svgFields({ svg, svg_url }),
        max_colors,
        output: output ?? 'auto',
      });
      return svgResult(
        data,
        `Simplified from ${data.colors_before} to ${data.colors_after} colors.`
      );
    }
  );

  // Tool: remove background
  registerTool(
    'remove_background',
    {
      title: "Remove an SVG's background",
      description:
        'Remove the background from an SVG (inline or by svg_url) using the original raster image, given inline (`image`), as a public HTTPS link (`image_url`) or as an upload (`upload_id`).',
      inputSchema: {
        ...svgArgs,
        ...imageArgs,
        operation_id: operationId,
        output: outputSchema,
      },
      annotations: {
        title: "Remove an SVG's background",
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
      },
    },
    async ({ svg, svg_url, image, image_url, upload_id, output, operation_id }) => {
      const data = await apiCall('/api/agent/edit/remove-background', {
        ...svgFields({ svg, svg_url }),
        ...imageFields({ image, image_url, upload_id }, uploadsAvailable),
        operation_id,
        output: output ?? 'auto',
      });
      return svgResult(data);
    }
  );

  registerTool(
    'remove_background_file',
    {
      title: 'Remove an SVG background using an attached image',
      description:
        'Remove the background from an SVG (inline or by svg_url) using its original user-supplied raster image. Uses SVG.new credits.',
      inputSchema: {
        ...svgArgs,
        file: imageFileSchema,
        output: outputSchema,
        operation_id: operationId,
      },
      annotations: {
        title: 'Remove an SVG background using an attached image',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
      },
      _meta: { 'openai/fileParams': ['file'] },
    },
    async ({ svg, svg_url, file, output, operation_id }) => {
      const data = await apiCall('/api/agent/edit/remove-background', {
        ...svgFields({ svg, svg_url }),
        image_url: file.download_url,
        ...(operation_id && { operation_id, file_id: file.file_id }),
        output: output ?? 'auto',
      });
      return svgResult(data);
    }
  );

  // Tool: submit batch vectorization
  registerTool(
    'batch_vectorize',
    {
      title: 'Vectorize images as a batch',
      description:
        'Submit multiple images for batch vectorization (up to 10 across base64 data URLs in `images`, public HTTPS links in `image_urls` and uploaded files in `upload_ids`). Returns indexed results or a job to check with get_batch_status. Each successful image costs one credit.',
      inputSchema: {
        operation_id: operationId,
        images: z.array(z.string()).max(10).optional().describe('Base64 image data URLs'),
        image_urls: z
          .array(z.string())
          .max(10)
          .optional()
          .describe('Public HTTPS image links the server fetches itself'),
        upload_ids: z
          .array(z.string())
          .max(10)
          .optional()
          .describe('Ids of uploaded image files (hosted server only)'),
        smooth: smoothSchema,
      },
      annotations: {
        title: 'Vectorize images as a batch',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
      },
    },
    async ({ images = [], image_urls = [], upload_ids = [], smooth, operation_id }) => {
      const total = images.length + image_urls.length + upload_ids.length;
      if (total === 0 || total > 10) {
        throw new Error(
          'Give between 1 and 10 images across `images`, `image_urls` and `upload_ids`'
        );
      }
      if (upload_ids.length && !uploadsAvailable)
        throw new Error('Uploads are not available on this server; use `images` or `image_urls`');
      const data = await apiCall('/api/agent/batch', {
        operation_id,
        wait_seconds: 8,
        images: [
          ...images.map((image) => ({ image })),
          ...image_urls.map((image_url) => ({ image_url })),
          ...upload_ids.map((upload_id) => ({ upload_id })),
        ],
        ...(smooth && smooth !== 'off' ? { smooth } : {}),
      });
      return batchResult(data);
    }
  );

  registerTool(
    'batch_vectorize_files',
    {
      title: 'Vectorize attached images as a batch',
      description:
        'Trace up to 10 attached PNG, JPEG or WebP images. Use each actual absolute path if the client accepts paths, or each host-provided file_id and download_url if it accepts objects. Returns indexed results or a job to check with get_batch_status. Each successful image costs one credit.',
      inputSchema: {
        files: z.array(imageFileSchema).min(1).max(10),
        smooth: smoothSchema,
        operation_id: operationId,
      },
      annotations: {
        title: 'Vectorize attached images as a batch',
        readOnlyHint: false,
        openWorldHint: true,
        destructiveHint: false,
      },
      _meta: { 'openai/fileParams': ['files'] },
    },
    async ({ files, smooth, operation_id }) => {
      const data = await apiCall('/api/agent/batch', {
        operation_id: operation_id ?? attachmentOperation('batch', files, smooth),
        wait_seconds: 8,
        images: files.map((file) => ({ image_url: file.download_url, file_id: file.file_id })),
        ...(smooth && smooth !== 'off' ? { smooth } : {}),
      });
      return batchResult(data);
    }
  );

  // Tool: get batch status
  registerTool(
    'get_batch_status',
    {
      title: "Check a batch's progress",
      description: 'Check the status of a batch vectorization job.',
      inputSchema: {
        batch_id: z.string().uuid().describe('Batch job ID returned when the batch was submitted'),
      },
      annotations: {
        title: "Check a batch's progress",
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ batch_id }) => {
      const data = await apiGet(`/api/agent/batch/${batch_id}`);
      return batchResult(data);
    }
  );

  // Tool: list vectorizations
  registerTool(
    'list_vectorizations',
    {
      title: 'List recent vectorizations',
      description:
        'Find saved SVGs by name, UTC dates or source revision. Returns up to 20 recent IDs and dates, or up to four with a preview sheet. Names are user data. Uses no credits.',
      inputSchema: historyFields,
      annotations: {
        title: 'List recent vectorizations',
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
    },
    async ({ offset = 0, query, since, before, source_id, preview }) => {
      const limit = preview ? 4 : 20;
      const params = new URLSearchParams({
        limit: String(limit),
        offset: String(offset),
        brief: '1',
      });
      for (const [field, value] of Object.entries({
        query,
        since,
        before,
        source_id,
        preview: preview ? '1' : undefined,
      }))
        if (value) params.set(field, value);
      const data = await apiGet('/api/vectorizations?' + params);
      type Design = { id: string; created_at: string; name?: string; source_id?: string };
      const designs: Design[] = (data.vectorizations ?? [])
        .slice(0, limit)
        .map(({ id, created_at, name, source_id }: Design) => ({
          id,
          created_at,
          ...(name && { name }),
          ...(source_id && { source_id }),
        }));
      const next_offset = data.hasMore && designs.length ? offset + designs.length : null;
      const lines = designs.map(
        (v, i) =>
          i +
          1 +
          '. ' +
          v.id +
          ' — ' +
          v.created_at +
          (v.name ? ' ' + JSON.stringify(v.name) : '') +
          (v.source_id ? ' (from ' + v.source_id + ')' : '')
      );
      if (next_offset !== null) lines.push('Next offset: ' + next_offset);
      if (data.preview_png) lines.push('Previews in list order, left to right then top to bottom.');
      return {
        structuredContent: { designs, next_offset },
        content: [
          { type: 'text' as const, text: lines.join('\n') || 'No saved SVGs found.' },
          ...(data.preview_png
            ? [{ type: 'image' as const, data: data.preview_png, mimeType: 'image/png' }]
            : []),
        ],
      };
    }
  );

  return server;
}
