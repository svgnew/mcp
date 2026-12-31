import { z } from 'zod';

// Shared by MCP and the API. Only structured edits can be saved in the editor.
// No arbitrary SVG, CSS, URL, JavaScript or filesystem paths are accepted here.
export const designId = z.string().uuid().describe('ID of a saved SVG in the connected account.');
export const svgFilename = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}\.svg$/)
  .describe('Download filename ending in .svg. Use letters, digits, hyphens and underscores.');
export const shapeOffset = z
  .number()
  .int()
  .min(0)
  .max(1_000_000)
  .describe('First zero-based shape index to return. Defaults to 0.');
// JSON Schema patterns have no /i flag. Spell out both cases and use fresh
// schemas for nested fields so clients need not resolve local references.
const hex = () => z.string().regex(/^#(?:[A-Fa-f0-9]{3}|[A-Fa-f0-9]{6})$/);
const dimension = () => z.number().int().min(1).max(16384);
const shift = () => z.number().finite().min(-100000).max(100000);
const paint = () => z.union([hex(), z.literal('none')]);
// Browsers silently draw a valid prefix of a malformed path. Check complete
// argument groups before saving, including implicit repeats and compact arc flags.
const arity: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};
function completePath(d: string) {
  let draws = false;
  const number = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)/y;
  for (const [, command, raw] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const op = command.toUpperCase();
    const args = raw.trim();
    if (op === 'Z') {
      if (args) return false;
      continue;
    }
    let count = 0;
    let pos = 0;
    while (pos < args.length) {
      if (count && args[pos] === ',') pos++;
      while (/\s/.test(args[pos])) pos++;
      const index = count % arity[op];
      if (op === 'A' && (index === 3 || index === 4)) {
        if (args[pos] !== '0' && args[pos] !== '1') return false;
        pos++;
      } else {
        number.lastIndex = pos;
        const match = number.exec(args);
        if (!match || Math.abs(Number(match[0])) > 1_000_000) return false;
        if (op === 'A' && index < 2 && Number(match[0]) < 0) return false;
        pos = number.lastIndex;
      }
      count++;
      while (/\s/.test(args[pos])) pos++;
    }
    if (!count || count % arity[op] !== 0) return false;
    if (op !== 'M' || count > 2) draws = true;
  }
  return draws;
}

const pathData = z
  .string()
  .trim()
  .min(5)
  .max(8192)
  .regex(/^[Mm][\d \t\r\n.,+MmZzLlHhVvCcSsQqTtAa-]+$/)
  .refine(
    completePath,
    'Use complete SVG path commands with decimal coordinates within ±1,000,000.'
  )
  .describe('SVG d attribute. Start with a move. Use decimal coordinates and path commands only.');
const pathPaint = {
  fill: paint().optional(),
  stroke: paint().optional(),
  stroke_width: z.number().min(0).max(1000).optional(),
  opacity: z.number().min(0).max(1).optional(),
};

const label = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^<>\u0000-\u001f\u007f]+$/);
const name = label
  .optional()
  .describe('Optional short name the user wants to use to find this revision later.');
export const historyFields = {
  query: label.optional().describe('Match text in a saved design name, case insensitive.'),
  since: z.string().date().optional().describe('On or after this UTC date (YYYY-MM-DD).'),
  before: z.string().date().optional().describe('Before this UTC date (YYYY-MM-DD).'),
  source_id: designId.optional().describe('Only show copies edited directly from this ID.'),
  preview: z
    .boolean()
    .optional()
    .describe('Include a preview sheet, up to four matches, left to right then top to bottom.'),
  offset: z
    .number()
    .int()
    .nonnegative()
    .max(1000000)
    .optional()
    .describe('Number of results to skip.'),
};

export const createFields = {
  name,
  width: dimension().describe('Canvas width in SVG units and pixels.'),
  height: dimension().describe('Canvas height in SVG units and pixels.'),
  paths: z
    .array(
      z
        .object({
          d: pathData,
          ...pathPaint,
          fill_rule: z.enum(['nonzero', 'evenodd']).optional(),
        })
        .strict()
    )
    .min(1)
    .max(128)
    .describe(
      'Vector paths in back-to-front order. Use hex colors or "none". Default fill is black.'
    ),
};

type Geometry = { width: number; height: number; paths: z.infer<typeof createFields.paths> };
export function pathDocument({ width, height, paths }: Geometry) {
  // Only the strictly validated scalar values above enter this document.
  const markup = paths.map((p) => {
    const attrs = ['d="' + p.d + '"', 'fill="' + (p.fill ?? '#000000') + '"'];
    if (p.stroke) attrs.push('stroke="' + p.stroke + '"');
    if (p.stroke_width !== undefined) attrs.push('stroke-width="' + p.stroke_width + '"');
    if (p.opacity !== undefined) attrs.push('opacity="' + p.opacity + '"');
    if (p.fill_rule) attrs.push('fill-rule="' + p.fill_rule + '"');
    return '<path ' + attrs.join(' ') + '/>';
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${markup.join('')}</svg>`;
  return svg;
}

export const editFields = {
  name,
  color_map: z
    .record(hex(), hex())
    .optional()
    .describe('Map current hex fills and gradient colors to new ones, e.g. {"#000000":"#3366ff"}.'),
  shapes: z
    .array(
      z
        .object({
          index: z.number().int().nonnegative(),
          ...pathPaint,
          d: pathData.optional(),
          dx: shift().optional(),
          dy: shift().optional(),
          remove: z.boolean().optional(),
        })
        .strict()
    )
    .min(1)
    .max(100)
    .optional()
    .describe(
      'Changes by zero-based shape index. Use hex or "none" for paint. dx and dy move a shape in SVG units.'
    ),
  max_colors: z
    .number()
    .int()
    .min(1)
    .max(256)
    .optional()
    .describe('Reduce the palette after recoloring.'),
  width: dimension()
    .optional()
    .describe('Output width in pixels. Omit height to preserve the aspect ratio.'),
  height: dimension()
    .optional()
    .describe('Output height in pixels. Omit width to preserve the aspect ratio.'),
};

export const productCode = z.enum([
  'pro_monthly',
  'credits_100',
  'credits_250',
  'credits_500',
  'credits_1000',
]);
export type ProductCode = z.infer<typeof productCode>;

export const componentName = z
  .string()
  .regex(/^[A-Z][A-Za-z0-9]{0,59}$/)
  .describe('A PascalCase component or icon name, for example ArrowLeft. No path or extension.');
const assetSize = z
  .number()
  .int()
  .min(8)
  .max(2048)
  .optional()
  .describe(
    'Longer side in pixels. Preserves the aspect ratio. Defaults to the original size, up to 2048 for PNG.'
  );
const colorMode = z
  .enum(['preserve', 'currentColor'])
  .optional()
  .describe(
    'Retain the original colors by default. Choose currentColor only for a monochrome icon that should inherit text color.'
  );
export const exportFields = {
  id: designId,
  format: z.enum(['react_tsx', 'optimized_svg', 'png']),
  component_name: componentName.optional(),
  size: assetSize,
  color_mode: colorMode,
  preview: z.boolean().optional().describe('Include a small transparent PNG preview.'),
  inline: z.boolean().optional().describe('Also include source for a text file up to 64 KiB.'),
};
export const setFields = {
  icons: z
    .array(z.object({ id: designId, name: componentName }).strict())
    .min(1)
    .max(10)
    .describe('Saved revisions with distinct names. The names become filenames and symbol IDs.'),
  format: z
    .enum(['zip', 'sprite'])
    .describe('ZIP includes SVGs, React TSX, an index, a sprite and a brand kit. The first design sets the palette for matching copies.'),
  size: assetSize,
  color_mode: colorMode,
};
export const checkFields = {
  id: designId,
  preview: z
    .boolean()
    .optional()
    .describe('Show a PNG sheet at 16, 24 and 32 pixels, on light and dark backgrounds.'),
};
