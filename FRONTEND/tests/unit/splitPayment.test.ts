import assert from "node:assert/strict";
import test from "node:test";
import { getSplitError, getSplitRemaining, sumSplitMethod } from "../../src/utils/splitPayment.ts";

test("divisão que fecha o valor é aceita, inclusive com dois cartões", () => {
  assert.equal(getSplitError([{ method: "dinheiro", amount: 30 }, { method: "pix", amount: 50 }], 80), null);
  assert.equal(getSplitError([{ method: "credito", amount: 40 }, { method: "credito", amount: 40 }], 80), null);
});

test("soma em centavos não sofre com arredondamento", () => {
  const parts = [{ method: "dinheiro", amount: 0.1 }, { method: "debito", amount: 0.2 }] as const;
  assert.equal(getSplitRemaining([...parts], 0.3), 0);
  assert.equal(getSplitError([...parts], 0.3), null);
});

test("aponta falta, sobra, parte vazia e formas repetidas", () => {
  assert.match(getSplitError([{ method: "dinheiro", amount: 30 }, { method: "pix", amount: 40 }], 80) ?? "", /falta/i);
  assert.match(getSplitError([{ method: "dinheiro", amount: 50 }, { method: "pix", amount: 40 }], 80) ?? "", /passou/i);
  assert.match(getSplitError([{ method: "dinheiro", amount: 80 }, { method: "pix", amount: 0 }], 80) ?? "", /cada parte/i);
  assert.match(getSplitError([{ method: "pix", amount: 40 }, { method: "pix", amount: 40 }], 80) ?? "", /uma parte em PIX/i);
  assert.match(getSplitError([{ method: "pix", amount: 80 }], 80) ?? "", /duas formas/i);
});

test("soma só a forma pedida", () => {
  assert.equal(sumSplitMethod([{ method: "dinheiro", amount: 30 }, { method: "pix", amount: 50 }], "dinheiro"), 30);
});
