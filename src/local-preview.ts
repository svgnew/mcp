// Loaded only by the local CLI. Do not read local files, resolve fonts, call
// the API or load an image from a URL. The validated paths are the whole input.
export async function localPreview(svg: string, width: number, height: number) {
  if (Buffer.byteLength(svg) > 65536) throw new Error('Keep a local preview under 64 KiB.');
  if (Math.max(width, height) > 256 * Math.min(width, height))
    throw new Error('Choose a less extreme aspect ratio.');
  const { Resvg } = await import('@resvg/resvg-js');
  const image = new Resvg(svg, {
    fitTo: {
      mode: width >= height ? 'width' : 'height',
      value: Math.min(256, Math.max(width, height)),
    },
    font: { loadSystemFonts: false },
  }).render();
  if (!image.pixels.some((v, i) => i % 4 === 3 && v > 0))
    throw new Error('The preview is blank. Check the path coordinates, opacity and fill.');
  return Buffer.from(image.asPng());
}
