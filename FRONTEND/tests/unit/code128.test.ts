import assert from "node:assert/strict";
import test from "node:test";
import { code128Modules, code128Svg, encodeCode128 } from "../../src/utils/code128.ts";

test("gera início, dígito verificador e fim do Code 128 B", () => {
  // "PJJ123C" é o exemplo clássico da norma: verificador 55 no subconjunto B.
  const widths = encodeCode128("PJJ123C")!.join("");
  assert.ok(widths.startsWith("211214"));
  assert.ok(widths.endsWith("311321" + "2331112"));
});

test("cada símbolo ocupa 11 módulos e o fim ocupa 13", () => {
  assert.equal(code128Modules("CAM-AZ-2"), (1 + 8 + 1) * 11 + 13 + 20);
});

test("recusa acento, que o leitor não entenderia", () => {
  assert.equal(encodeCode128("CALÇA"), null);
  assert.equal(code128Svg(""), "");
});
