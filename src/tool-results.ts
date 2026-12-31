import { z } from 'zod';

const text = () => z.string();
const count = () => z.number().int().nonnegative();
const account = {
  connected: z.boolean(),
  credits_remaining: count().optional(),
  email: text().optional(),
  status: text().optional(),
  verification_uri: text().optional(),
  user_code: text().optional(),
  expires_at: text().optional(),
  retry_after_seconds: count().optional(),
};
const svg = {
  svg_bytes: count(),
  paths: count(),
  svg_url: text().optional(),
  png_url: text().optional(),
  expires_in: count().optional(),
};
const trace = {
  ...svg,
  saved: z.boolean(),
  id: text().optional(),
  edit_url: text().optional(),
  credits_remaining: count().optional(),
};
const dimensions = {
  width: z.number().nullable().optional(),
  height: z.number().nullable().optional(),
  shape_count: count().optional(),
  color_count: count().optional(),
  palette: z.array(text()).optional(),
};
const product = {
  product: text().optional(),
  description: text().optional(),
  currency: text().optional(),
  interval: text().optional(),
  credits: count().optional(),
  amount_cents: count().optional(),
};
const checkout = {
  ...product,
  checkout_id: text(),
  status: text().optional(),
  checkout_url: text().optional(),
  expires_at: text().optional(),
};
const artifact = {
  filename: text(),
  mime_type: text(),
  bytes: count(),
  sha256: text(),
  download_url: text().optional(),
  expires_in: count(),
};
const item = z.object({
  index: count(),
  status: text(),
  prompt_id: text().optional(),
  svg_url: text().optional(),
  error: text().optional(),
});
const batch = {
  batch_id: text(),
  status: text(),
  total_items: count(),
  completed_items: count(),
  failed_items: count(),
  items: z.array(item),
  failed_indices: z.array(count()),
  next_action: text().optional(),
};

// Keep actual tool results small. Large SVG text() and preview images belong in content only.
export function outputShapes(direct: boolean): Record<string, z.ZodRawShape> {
  return {
    preview_svg: {
      saved: z.literal(false),
      width: count(),
      height: count(),
      paths: count(),
      svg_bytes: count(),
    },
    register_account: { ...account, plan: text().optional() },
    get_account: { ...account, ...(direct ? { plan: text().optional() } : {}) },
    create_upload: { upload_id: text(), put_url: text(), expires_at: text(), max_bytes: count() },
    get_billing_options: { products: z.array(z.object(product)), credits_remaining: count() },
    create_checkout: checkout,
    get_checkout_status: checkout,
    generate_svg: trace,
    vectorize: trace,
    vectorize_file: trace,
    export_asset: { id: text(), ...artifact },
    export_icon_set: {
      ...artifact,
      icon_count: count(),
      icons: z.array(z.object({ id: text(), name: text() })),
    },
    check_svg: {
      id: text(),
      width: z.number(),
      height: z.number(),
      view_box: z.array(z.number()),
      svg_bytes: count(),
      shape_count: count(),
      warnings: z.array(text()),
      samples: z.array(
        z.object({ size: count(), coverage: z.number(), light: z.number(), dark: z.number() })
      ),
    },
    create_svg: { ...svg, name: text().optional(), id: text(), edit_url: text() },
    edit_svg: {
      ...svg,
      ...dimensions,
      name: text().optional(),
      id: text(),
      source_id: text(),
      edit_url: text(),
    },
    inspect_svg: {
      ...dimensions,
      id: text(),
      next_offset: count().nullable().optional(),
      shapes: z.array(
        z.object({
          index: count(),
          type: text(),
          fill: text().nullable(),
          stroke: text().optional(),
          stroke_width: z.number().nullable().optional(),
          opacity: z.number().nullable().optional(),
          transform: text().optional(),
          d: text().optional(),
        })
      ),
    },
    download_svg: {
      id: text(),
      filename: text(),
      expires_in: count(),
      svg_url: text().optional(),
      svg_bytes: count().optional(),
    },
    recolor_svg: svg,
    simplify_svg: { ...svg, colors_before: count(), colors_after: count() },
    remove_background: svg,
    remove_background_file: svg,
    batch_vectorize: batch,
    batch_vectorize_files: batch,
    get_batch_status: batch,
    list_vectorizations: {
      designs: z.array(
        z.object({
          id: text(),
          created_at: text(),
          name: text().optional(),
          source_id: text().optional(),
        })
      ),
      next_offset: count().nullable(),
    },
  };
}

type Batch = {
  batch_id?: string;
  id?: string;
  status?: string;
  total_items: number;
  completed_items?: number;
  failed_items?: number;
  items?: Array<{
    index: number;
    status: string;
    prompt_id?: string | null;
    svg_url?: string | null;
    error?: string | null;
  }>;
};

export function batchResult(data: Batch) {
  const batch_id = data.batch_id ?? data.id;
  if (!batch_id) throw new Error('The batch ID is missing. Check history before retrying.');
  const items = (data.items ?? []).map(({ index, status, prompt_id, svg_url, error }) => ({
    index,
    status,
    ...(prompt_id && { prompt_id }),
    ...(svg_url && { svg_url }),
    ...(error && { error }),
  }));
  const failed_indices = items.filter((i) => i.status === 'failed').map((i) => i.index);
  const status = data.status ?? 'processing';
  const completed_items = data.completed_items ?? 0;
  const failed_items = data.failed_items ?? 0;
  const next_action =
    status === 'processing' || status === 'pending' || items.length < data.total_items
      ? 'Check get_batch_status with this batch_id. Do not resubmit completed images.'
      : failed_indices.length
        ? 'Correct and resubmit only failed indices: ' + failed_indices.join(', ') + '.'
        : undefined;
  const lines = [
    `Batch ${batch_id} (${status}). Completed: ${completed_items}/${data.total_items}. Failed: ${failed_items}.`,
    ...items.map(
      (i) =>
        `Item ${i.index}: ${i.status}${i.prompt_id ? ' (ID: ' + i.prompt_id + ')' : ''}${i.svg_url ? ' — ' + i.svg_url : ''}${i.error ? ' — ' + i.error : ''}`
    ),
    ...(next_action ? [next_action] : []),
  ];
  return {
    structuredContent: {
      batch_id,
      status,
      total_items: data.total_items,
      completed_items,
      failed_items,
      items,
      failed_indices,
      ...(next_action && { next_action }),
    },
    content: [{ type: 'text' as const, text: lines.join('\n') }],
  };
}

export class ApiFailure extends Error {
  readonly details: Record<string, unknown>;
  constructor(res: Response, data: Record<string, unknown>) {
    super(typeof data.error === 'string' ? data.error : `API error: ${res.status}`);
    const codes: Record<number, string> = {
      400: 'invalid_input',
      401: 'unauthorized',
      402: 'insufficient_credits',
      403: 'forbidden',
      404: 'not_found',
      409: 'conflict',
      413: 'too_large',
      415: 'unsupported_type',
      422: 'invalid_input',
      429: 'rate_limited',
      504: 'timeout',
    };
    const seconds = res.headers.get('Retry-After');
    const retry =
      seconds !== null && /^\d+$/.test(seconds) ? Number(seconds) : data.retry_after_seconds;
    this.details = {
      code:
        res.status === 403 && data.remaining === 0
          ? 'insufficient_credits'
          : (codes[res.status] ?? 'service_error'),
      status: res.status,
      ...(z.string().uuid().safeParse(data.batch_id).success && { batch_id: data.batch_id }),
      ...(count().safeParse(data.required).success && { required: data.required }),
      ...(count().safeParse(data.remaining).success && { remaining: data.remaining }),
      ...(count().safeParse(retry).success && { retry_after_seconds: retry }),
    };
  }
}
