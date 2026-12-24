/**
 * Arquivo: src/utils/code128.ts
 * Objetivo: converte o código do produto em barras Code 128 (subconjunto B), que aceita letras, números e traço.
 * Entradas esperadas: recebe texto ASCII e devolve as larguras das barras, sem depender da tela.
 */
const PATTERNS =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112".split(
    " ",
  );
const START_B = 104;
const STOP = 106;
/** Área em branco exigida de cada lado, em módulos. */
export const CODE128_QUIET_ZONE = 10;

export function canEncodeCode128(value: string) {
  return /^[\x20-\x7e]+$/.test(value);
}

/** Larguras alternadas (barra, espaço, barra...) em módulos; null quando o texto tem caractere não aceito. */
export function encodeCode128(value: string): number[] | null {
  if (!canEncodeCode128(value)) return null;
  const codes = [START_B, ...[...value].map((char) => char.charCodeAt(0) - 32)];
  const checksum = codes.reduce((sum, code, index) => sum + code * Math.max(index, 1), 0) % 103;
  return [...codes, checksum, STOP].flatMap((code) => [...PATTERNS[code]].map(Number));
}

export function code128Modules(value: string) {
  return (encodeCode128(value) ?? []).reduce((sum, width) => sum + width, 0) + CODE128_QUIET_ZONE * 2;
}

/** SVG que ocupa toda a largura do recipiente. */
export function code128Svg(value: string) {
  const widths = encodeCode128(value);
  if (!widths) return "";
  let x = CODE128_QUIET_ZONE;
  let bars = "";
  widths.forEach((width, index) => {
    if (index % 2 === 0) bars += `<rect x="${x}" y="0" width="${width}" height="1"/>`;
    x += width;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + CODE128_QUIET_ZONE} 1" preserveAspectRatio="none" shape-rendering="crispEdges">${bars}</svg>`;
}
