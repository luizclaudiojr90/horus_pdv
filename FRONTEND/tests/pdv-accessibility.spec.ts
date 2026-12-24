import { expect, test, type Page } from "@playwright/test";

const MOCK_USER = {
  id: "user-1",
  companyId: "comp-1",
  cpf: "12345678901",
  name: "Operador Balcão",
  email: "operador@horus.local",
  phone: "11999999999",
  role: "administrador",
  status: "ativo",
  createdAt: "2026-01-01T00:00:00Z",
  lastLoginAt: "2026-11-15T10:00:00Z",
  mustChangePassword: false,
};

const MOCK_PRODUCTS = [
  {
    id: "prod-1",
    productImageUrl: "",
    productImageName: "",
    productName: "Café Torrado Especial 500g",
    productCode: "7891234567890",
    productSupplier: "Fornecedor A",
    productDescription: "Café especial",
    productQnt: "50",
    productUnitPrice: "10,00",
    productSalePrice: "18,50",
    totalPriceOnProduct: "925,00",
  },
  {
    id: "prod-2",
    productImageUrl: "",
    productImageName: "",
    productName: "Refrigerante Cola 2L",
    productCode: "7890001112223",
    productSupplier: "Fornecedor B",
    productDescription: "Bebida 2L",
    productQnt: "30",
    productUnitPrice: "5,00",
    productSalePrice: "9,90",
    totalPriceOnProduct: "297,00",
  },
];

const MOCK_COMPANY = {
  fantasyName: "Mercado Hórus Central",
  corporateName: "Mercado Hórus Ltda",
  cnpj: "12.345.678/0001-90",
  stateRegistration: "",
  website: "",
  email: "contato@horus.local",
  sacPhone: "",
  phone: "(11) 3333-4444",
  mobile: "",
  cep: "01000-000",
  address: "Av. Paulista",
  number: "100",
  neighborhood: "Centro",
  city: "São Paulo",
  uf: "SP",
  complement: "",
  emailSmtpEnabled: false,
  emailSmtpHost: "",
  emailSmtpPort: 587,
  emailSmtpEnableSsl: true,
  emailSmtpUser: "",
  emailSmtpPassword: "",
  emailSmtpHasPassword: false,
  emailSmtpFromEmail: "",
  emailSmtpFromName: "",
  emailSmtpReplyTo: "",
};

const MOCK_CASH_STATUS = {
  state: "aberto",
  canSell: true,
  blockReason: "",
  serverNow: "2026-11-15T14:00:00Z",
  currentSession: {
    id: "caixa-1",
    status: "aberto",
    openedAt: "2026-11-15T08:00:00Z",
    openingAmount: "100,00",
    closingAmount: "",
    operatorName: "Operador Balcão",
    closedByName: "",
    note: "",
    elapsedMinutes: 45,
  },
  lastSession: null,
  history: [],
};

async function installApiMocks(
  page: Page,
  user: typeof MOCK_USER = MOCK_USER,
  products: Array<Record<string, unknown>> = MOCK_PRODUCTS,
) {
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const origin = request.headers()["origin"] ?? "http://127.0.0.1:4173";
    const corsHeaders = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": "Content-Type, Authorization",
    };

    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    const url = new URL(request.url());
    const pathname = url.pathname;
    let data: unknown = {};

    if (pathname.endsWith("/Auth/me")) {
      data = user;
    } else if (pathname.endsWith("/Produto")) {
      data = products;
    } else if (pathname.endsWith("/Empresa")) {
      data = MOCK_COMPANY;
    } else if (pathname.endsWith("/Caixa/status")) {
      data = MOCK_CASH_STATUS;
    } else if (pathname.endsWith("/HistoricoVendas") && request.method() === "POST") {
      data = { saleNumber: "PDV-2026-001" };
    } else if (pathname.endsWith("/Sessao") || pathname.endsWith("/ContagemEstoque")) {
      data = [];
    } else if (pathname.endsWith("/Home")) {
      data = { cards: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: corsHeaders,
      body: JSON.stringify({ success: true, message: "OK", data }),
    });
  });
}

async function seedAuthenticatedSession(
  page: Page,
  options?: { activePage?: string; theme?: "light" | "dark"; highVisibility?: boolean; role?: string },
) {
  await page.addInitScript(
    ({ user, activePage, theme, highVisibility }) => {
      if (window.sessionStorage.getItem("__pdv_a11y_test_seeded") === "1") {
        return;
      }
      window.sessionStorage.setItem("__pdv_a11y_test_seeded", "1");
      window.localStorage.setItem("horuspdv.auth.user", JSON.stringify(user));
      window.localStorage.setItem("horuspdv.auth.remember", "1");
      window.localStorage.setItem("horuspdv.activePage", activePage);
      window.localStorage.setItem("horuspdv.theme", theme);
      if (typeof highVisibility === "boolean") {
        window.localStorage.setItem(
          "horus-pdv-high-visibility-enabled",
          String(highVisibility),
        );
      }
    },
    {
      user: { ...MOCK_USER, role: options?.role ?? MOCK_USER.role },
      activePage: options?.activePage ?? "vendas",
      theme: options?.theme ?? "light",
      highVisibility: options?.highVisibility,
    },
  );
}

async function measureContrastRatio(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    function parseRgba(input: string): [number, number, number, number] {
      const match = input.match(/rgba?\(([^)]+)\)/i);
      if (!match) return [0, 0, 0, 0];
      const parts = match[1].split(",").map((p) => Number(p.trim()));
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
    }

    function compositeOver(
      fg: [number, number, number, number],
      bg: [number, number, number, number],
    ): [number, number, number, number] {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    }

    function resolveBackground(el: Element): [number, number, number, number] {
      const layers: Array<[number, number, number, number]> = [];
      let cur: Element | null = el;
      while (cur) {
        const bg = parseRgba(window.getComputedStyle(cur).backgroundColor);
        if (bg[3] > 0) {
          layers.push(bg);
          if (bg[3] >= 0.999) break;
        }
        cur = cur.parentElement;
      }
      let result: [number, number, number, number] = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        result = compositeOver(layers[i], result);
      }
      return result;
    }

    function relativeLuminance([r, g, b]: [number, number, number, number]): number {
      const toLinear = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    }

    const element = document.querySelector(sel);
    if (!element) throw new Error(`Selector not found for contrast check: ${sel}`);
    const style = window.getComputedStyle(element);
    const bg = resolveBackground(element);
    const fgRaw = parseRgba(style.color);
    const fg = fgRaw[3] < 1 ? compositeOver(fgRaw, bg) : fgRaw;
    const l1 = relativeLuminance(fg);
    const l2 = relativeLuminance(bg);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  }, selector);
}

test.describe("Acessibilidade e Redesenho da Frente de Caixa", () => {
  test("preserva seletores legados e conclui venda completa no PDV", async ({ page }) => {
    await installApiMocks(page);
    await seedAuthenticatedSession(page, { activePage: "vendas" });
    await page.goto("/");

    await expect(page.getByRole("heading", { name: /Hórus PDV/i })).toBeVisible();
    await expect(page.getByText("AGUARDANDO PRODUTO")).toBeVisible();

    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByText("Café Torrado Especial 500g", { exact: true }).click();
    await page.getByLabel(/quantidade/i).fill("2");
    await page.getByRole("button", { name: /adicionar item/i }).click();

    await expect(page.getByText("Café Torrado Especial 500g").first()).toBeVisible();
    await expect(page.getByText(/2 x R\$ 18,50 =/i)).toBeVisible();
    await expect(page.locator(".pdv-total-amount")).toHaveText("R$ 37,00");

    await page.getByRole("button", { name: /pagamento/i }).click();
    await expect(page.getByRole("heading", { name: "Pagamento", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();

    await expect(page.getByText(/cupom nao fiscal/i)).toBeVisible();
    await page.getByRole("button", { name: "Fechar", exact: true }).click();
    await expect(page.getByText(/cupom nao fiscal/i)).toBeHidden();
  });

  test("pagamento dividido fecha o valor, calcula troco e envia as partes", async ({ page }) => {
    await installApiMocks(page);
    await seedAuthenticatedSession(page, { activePage: "vendas" });
    await page.goto("/");
    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByLabel(/^Produto:/i).press("Enter");
    await page.getByRole("button", { name: /pagamento/i }).click();
    await page.getByRole("button", { name: "Dividir em mais de uma forma" }).click();

    const first = page.getByLabel("Valor da parte 1");
    const second = page.getByLabel("Valor da parte 2");
    await expect(first).toBeFocused();
    await first.pressSequentially("1000");
    await expect(second).toHaveValue("8,50");
    await expect(page.getByText("Valor completo")).toBeVisible();

    // Soma errada não registra a venda.
    await page.getByRole("button", { name: "Adicionar forma" }).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Pagamento", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Remover parte 3" }).click();

    await page.getByLabel(/dinheiro recebido/i).pressSequentially("2000");
    const request = page.waitForRequest(
      (item) => item.url().endsWith("/HistoricoVendas") && item.method() === "POST",
    );
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    const body = (await request).postDataJSON() as { paymentType: string; payments: unknown };
    expect(body.paymentType).toBe("misto");
    expect(body.payments).toEqual([
      { method: "dinheiro", amount: 10 },
      { method: "credito", amount: 8.5 },
    ]);
    await expect(page.getByText(/cupom nao fiscal/i)).toBeVisible();
    await expect(page.getByText("- Cartão Crédito")).toBeVisible();
    await expect(page.getByText("Troco", { exact: true })).toBeVisible();
  });

  test("vale-troca que cobre só parte da compra exige receber o restante", async ({ page }) => {
    await installApiMocks(page);
    await page.route(/\/api\/Vale\//, (route) =>
      route.fulfill({
        headers: {
          "access-control-allow-origin": route.request().headers()["origin"] ?? "http://127.0.0.1:4173",
          "access-control-allow-credentials": "true",
        },
        json: {
          success: true,
          message: "",
          data: { code: "VT-7K4M9", customerName: "Família Teste", balance: 10, status: "ABERTO", validUntil: "2099-01-01" },
        },
      }),
    );
    const sales: Array<{ paymentType: string; voucherAmount?: number }> = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/HistoricoVendas") && request.method() === "POST") {
        sales.push(request.postDataJSON());
      }
    });
    await seedAuthenticatedSession(page, { activePage: "vendas" });
    await page.goto("/");
    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByLabel(/^Produto:/i).press("Enter");
    await page.getByRole("button", { name: /pagamento/i }).click();
    await page.getByLabel(/vale-troca/i).fill("VT-7K4M9");
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(page.getByText("Como o cliente vai pagar os R$ 8,50 que faltam?")).toBeVisible();

    // Sem escolher a forma, e depois sem informar o dinheiro, a venda não fecha.
    const confirm = page.getByRole("button", { name: "Confirmar", exact: true });
    await confirm.click();
    await expect(page.getByText(/escolha como o cliente vai pagar/i)).toBeVisible();
    await page.getByRole("button", { name: /^Dinheiro/ }).click();
    await expect(page.getByLabel("Valor recebido")).toHaveValue("");
    await confirm.click();
    await expect(page.getByText(/informe o dinheiro recebido/i)).toBeVisible();
    expect(sales).toHaveLength(0);

    await page.getByLabel("Valor recebido").pressSequentially("1000");
    await confirm.click();
    await expect(page.getByText(/cupom nao fiscal/i)).toBeVisible();
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ paymentType: "dinheiro", voucherAmount: 10 });
  });

  test("vale-troca na devolução usa o CPF e aproveita ou cria o cadastro do cliente", async ({ page }) => {
    await installApiMocks(page);
    const registered: Array<{ voucher: Record<string, string> }> = [];
    await page.route(/\/api\/(HistoricoVendas|Devolucao|Vale|Cliente)/, async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const headers = {
        "access-control-allow-origin": request.headers()["origin"] ?? "http://127.0.0.1:4173",
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "Content-Type, Authorization",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const sale = { saleNumber: "15047", customerName: "Consumidor", customerCpf: "-", saleDate: "24/12/2026 06:51:51" };
      let data: unknown = [];
      if (path.endsWith("/HistoricoVendas")) {
        data = [{ ...sale, productName: "Camisa Azul 2", totalAmount: "50,00" }];
      } else if (path.includes("/Devolucao/venda/")) {
        data = {
          ...sale,
          items: [
            {
              itemId: "i1", productCode: "CAM", productName: "Camisa Azul 2", quantity: 1, itemTotal: 50,
              availableQuantity: 1, availableTotal: 50, fromExchange: false,
            },
          ],
        };
      } else if (path.endsWith("/Cliente")) {
        data = [{ id: "cl-1", customerName: "Maria Teste", document: "529.982.247-25", cellphone: "(81) 99999-0000" }];
      } else if (path.endsWith("/Devolucao") && request.method() === "POST") {
        registered.push(request.postDataJSON());
        data = { id: "dev-1", voucher: null };
      }
      return route.fulfill({ json: { success: true, message: "", data }, headers });
    });
    await seedAuthenticatedSession(page, { activePage: "devolucoes" });
    await page.goto("/");

    const openVoucherForm = async () => {
      await page.getByRole("button", { name: /nova troca/i }).click();
      await page.getByRole("button", { name: /Venda 15047/ }).click();
      await page.getByRole("checkbox", { name: /Camisa Azul 2/ }).check();
      await page.getByLabel("Como você devolveu?").selectOption("vale");
    };
    const confirm = page.getByRole("button", { name: "Confirmar devolução" });

    // CPF inválido não registra; CPF cadastrado traz o cliente sem pedir o nome.
    await openVoucherForm();
    await page.getByLabel(/CPF do cliente/).fill("52998224724");
    await confirm.click();
    await expect(page.getByRole("alert")).toHaveText(/CPF válido/);
    await page.getByLabel(/CPF do cliente/).fill("52998224725");
    await expect(page.getByText("Maria Teste")).toBeVisible();
    await expect(page.getByLabel(/Nome do cliente/)).toBeHidden();
    await confirm.click();
    await expect.poll(() => registered.length).toBe(1);
    expect(registered[0].voucher).toMatchObject({ customerDocument: "529.982.247-25", customerName: "Maria Teste" });

    // CPF novo pede o nome para criar o cadastro.
    await openVoucherForm();
    await page.getByLabel(/CPF do cliente/).fill("11144477735");
    await confirm.click();
    await expect(page.getByRole("alert")).toHaveText(/ainda não está cadastrado/);
    await page.getByLabel(/Nome do cliente/).fill("João Teste");
    await confirm.click();
    await expect.poll(() => registered.length).toBe(2);
    expect(registered[1].voucher).toMatchObject({ customerDocument: "111.444.777-35", customerName: "João Teste" });
  });

  test("cancelar venda pede gerente e leva as peças para refazer no caixa", async ({ page }) => {
    await installApiMocks(page);
    let cancelled = false;
    const attempts: Array<Record<string, string>> = [];
    await page.route(/\/api\/HistoricoVendas/, async (route) => {
      const request = route.request();
      const headers = {
        "access-control-allow-origin": request.headers()["origin"] ?? "http://127.0.0.1:4173",
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "Content-Type, Authorization",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.url().endsWith("/15047/cancelar")) {
        const body = request.postDataJSON() as Record<string, string>;
        attempts.push(body);
        if (body.managerPassword !== "certa") {
          return route.fulfill({
            status: 400, headers, json: { success: false, message: "E-mail ou senha do gerente inválidos." },
          });
        }
        cancelled = true;
        return route.fulfill({
          headers,
          json: { success: true, message: "", data: { voucherCodes: ["VT-7K4M9"], missingProducts: [], needsRefund: true } },
        });
      }
      const row = {
        saleNumber: "15047", customerName: "Consumidor", customerCpf: "-", paymentType: "pix", totalAmount: "37,00",
        operatorName: "Teste", productCode: "7891234567890", productName: "Café", quantity: 2, unitPrice: "18,50",
        itemTotal: "37,00", saleDate: "24/12/2026 06:51:51", canCancel: !cancelled,
        cancelledAt: cancelled ? "24/12/2026 07:30:00" : "",
      };
      return route.fulfill({ headers, json: { success: true, message: "", data: [row] } });
    });
    await page.addInitScript(() => {
      window.open = () => null;
    });
    await seedAuthenticatedSession(page, { activePage: "historico-vendas" });
    await page.goto("/");
    await page.getByRole("button", { name: "Abrir ações" }).click();
    await page.getByRole("button", { name: "Cancelar venda" }).click();
    const redo = page.getByRole("button", { name: "Cancelar e refazer" });
    await redo.click();
    await expect(page.getByRole("alert")).toHaveText(/motivo/);
    await page.getByLabel(/Motivo/).fill("tamanho errado");
    await expect(page.getByLabel(/E-mail do gerente/)).toHaveValue("operador@horus.local");
    await page.getByLabel(/Senha do gerente/).fill("errada");
    await redo.click();
    await expect(page.getByRole("alert")).toHaveText(/inválidos/);
    await expect(page.getByLabel(/Senha do gerente/)).toHaveValue("");
    await page.getByLabel(/Senha do gerente/).fill("certa");
    await redo.click();
    await expect(page.getByText("Cancelada", { exact: true })).toBeVisible();
    await expect(page.getByText(/saldo voltou para o vale VT-7K4M9/i)).toBeVisible();
    expect(attempts).toHaveLength(2);

    await page.goto("/?pdv=1");
    await expect(page.getByText(/Peças da venda 15047 no carrinho/)).toBeVisible();
    await expect(page.locator(".pdv-total-amount")).toHaveText("R$ 37,00");
    expect(await page.evaluate(() => window.localStorage.getItem("horus-pdv-redo-sale"))).toBeNull();
  });

  test("contagem de estoque grava cada peça, mostra a diferença e só o gerente aprova", async ({ page, browser }) => {
    type Item = { productId: string; counted: number; systemStock: number; difference: number } & Record<string, unknown>;
    const count = { id: "c1", title: "Contagem", status: "", createdBy: "Ana", createdAt: "hoje", finishedBy: "", finishedAt: "", items: [] as Item[] };
    const mockCount = (target: Page) =>
      target.route(/\/api\/ContagemEstoque/, async (route) => {
        const request = route.request();
        const headers = {
          "access-control-allow-origin": request.headers()["origin"] ?? "http://127.0.0.1:4173",
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
          "access-control-allow-headers": "Content-Type, Authorization",
        };
        if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        if (request.method() === "PUT") {
          const { counted } = request.postDataJSON() as { counted: number };
          const productId = request.url().split("/").pop() ?? "";
          count.items = [
            ...count.items.filter((item) => item.productId !== productId),
            { productId, productCode: "x", productName: "Café", counted, systemStock: 50, difference: counted - 50 },
          ];
        } else if (request.method() === "POST") {
          count.status = request.url().endsWith("/aprovar") ? "APROVADA" : "ABERTA";
        }
        return route.fulfill({ headers, json: { success: true, message: "Feito", data: count.status ? [count] : [] } });
      });
    await installApiMocks(page);
    await mockCount(page);
    await seedAuthenticatedSession(page, { activePage: "estoque" });
    await page.goto("/");
    await page.getByRole("button", { name: "Começar contagem" }).click();
    const input = page.getByLabel("Quantidade contada de Café Torrado Especial 500g");
    await input.fill("47");
    await input.press("Enter");
    await expect(page.getByText("Faltam 3")).toBeVisible();
    await expect(page.getByText(/1 de 2 contados/)).toBeVisible();

    const attendant = await browser.newPage();
    await installApiMocks(attendant, { ...MOCK_USER, role: "atendente" });
    await mockCount(attendant);
    await seedAuthenticatedSession(attendant, { activePage: "estoque", role: "atendente" });
    await attendant.goto("/");
    await expect(attendant.getByText(/gerente ou administrador precisa aprovar/)).toBeVisible();
    await expect(attendant.getByRole("button", { name: "Aprovar e ajustar" })).toHaveCount(0);
    await attendant.close();

    await page.getByRole("button", { name: "Aprovar e ajustar" }).click();
    await page.getByRole("button", { name: "Aprovar", exact: true }).click();
    await expect(page.getByText("Contagens anteriores")).toBeVisible();
  });

  test("etiquetas saem na quantidade pedida, com nome e código de barras e sem preço", async ({ page }) => {
    await installApiMocks(page, MOCK_USER, [
      { ...MOCK_PRODUCTS[0], id: "u1", productName: "Camisa Azul 2", productCode: "CAM-AZ-2", productQnt: "4", productSalePrice: "50,00" },
      { ...MOCK_PRODUCTS[1], id: "u2", productName: "Calça 10", productCode: "CALÇA-10" },
    ]);
    await seedAuthenticatedSession(page, { activePage: "estoque" });
    await page.goto("/");
    await page.getByRole("button", { name: "Etiquetas com código de barras" }).click();
    await expect(page.getByText(/acento ou símbolo/)).toBeVisible();
    await page.getByRole("button", { name: "Uma por peça em estoque" }).click();
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Imprimir 4 etiquetas" }).click();
    const popup = await popupPromise;
    await expect(popup.locator(".label")).toHaveCount(4);
    await expect(popup.locator(".label").first()).toContainText("Camisa Azul 2");
    await expect(popup.locator("main")).not.toContainText("R$");
    await expect(popup.locator(".bars svg rect")).toHaveCount(4 * ((1 + 8 + 1) * 3 + 4));
  });

  test("PIX de um pagamento dividido cobra só a parte dele e espera o operador confirmar", async ({ page }) => {
    await installApiMocks(page);
    let chargedCents = 0;
    let saleBody: { payments?: unknown; paymentChargeId?: string } | null = null;
    await page.route(/\/api\/CobrancaPagamento/, async (route) => {
      const request = route.request();
      const headers = {
        "access-control-allow-origin": request.headers()["origin"] ?? "http://127.0.0.1:4173",
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "Content-Type, Authorization",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const charge = {
        id: "pix-1",
        status: request.method() === "POST" ? "PENDING" : "PAID",
        gatewayName: "Teste",
        pixCopyPaste: "000201",
        pixQrCodeImage: "",
        expiresAt: null,
      };
      if (request.method() === "POST") {
        chargedCents = (request.postDataJSON() as { amountCents: number }).amountCents;
      }
      return route.fulfill({ json: { success: true, message: "", data: charge }, headers });
    });
    page.on("request", (request) => {
      if (request.url().endsWith("/HistoricoVendas") && request.method() === "POST") {
        saleBody = request.postDataJSON();
      }
    });
    await seedAuthenticatedSession(page, { activePage: "vendas" });
    await page.goto("/");
    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByLabel(/^Produto:/i).press("Enter");
    await page.getByRole("button", { name: /pagamento/i }).click();
    await page.getByRole("button", { name: "Dividir em mais de uma forma" }).click();
    await page.getByLabel("Forma da parte 2").selectOption("pix");
    await page.getByLabel("Valor da parte 1").pressSequentially("1000");
    await page.getByRole("button", { name: "Gerar QR Code PIX" }).click();

    await expect(page.getByText(/PIX recebido via/i)).toBeVisible();
    expect(chargedCents).toBe(850);
    await expect(page.getByLabel("Valor da parte 2")).toHaveAttribute("readonly", "");
    expect(saleBody).toBeNull();

    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(page.getByText(/cupom nao fiscal/i)).toBeVisible();
    expect(saleBody).toMatchObject({
      paymentChargeId: "pix-1",
      payments: [
        { method: "dinheiro", amount: 10 },
        { method: "pix", amount: 8.5 },
      ],
    });
  });

  test("preço avulso em produto com preço cadastrado fica restrito a administrador e gerente", async ({
    browser,
  }) => {
    const operatorPage = await browser.newPage();
    await installApiMocks(operatorPage, { ...MOCK_USER, role: "atendente" });
    await seedAuthenticatedSession(operatorPage, { activePage: "vendas", role: "atendente" });
    await operatorPage.goto("/");
    await operatorPage.getByLabel(/^Produto:/i).fill("7891234567890");
    await operatorPage.getByText("Café Torrado Especial 500g", { exact: true }).click();
    const operatorPrice = operatorPage.getByLabel(/preço unitário/i);
    await expect(operatorPrice).toHaveAttribute("readonly", "");
    await expect(operatorPage.getByText("Preço cadastrado", { exact: true })).toBeVisible();
    await operatorPrice.pressSequentially("100");
    await expect(operatorPrice).toHaveValue("");
    await operatorPage.close();

    const managerPage = await browser.newPage();
    await installApiMocks(managerPage, { ...MOCK_USER, role: "gerente" });
    await seedAuthenticatedSession(managerPage, { activePage: "vendas", role: "gerente" });
    await managerPage.goto("/");
    await managerPage.getByLabel(/^Produto:/i).fill("7891234567890");
    await managerPage.getByText("Café Torrado Especial 500g", { exact: true }).click();
    const managerPrice = managerPage.getByLabel(/preço unitário/i);
    await expect(managerPrice).not.toHaveAttribute("readonly", "");
    await managerPrice.fill("");
    await managerPrice.pressSequentially("1500");
    await expect(managerPrice).toHaveValue("15,00");
    await managerPage.getByRole("button", { name: /adicionar item/i }).click();
    await expect(managerPage.locator(".pdv-total-amount")).toHaveText("R$ 15,00");
    await managerPage.close();
  });

  test("cadastro de produtos bloqueia preço, importação e preço de custo para atendente", async ({
    browser,
  }) => {
    const attendantPage = await browser.newPage();
    await installApiMocks(attendantPage, { ...MOCK_USER, role: "atendente" });
    await seedAuthenticatedSession(attendantPage, { activePage: "cadastro-produto", role: "atendente" });
    await attendantPage.goto("/");
    await expect(attendantPage.getByText("Café Torrado Especial 500g").first()).toBeVisible();
    await expect(attendantPage.getByRole("button", { name: /importar planilha/i })).toHaveCount(0);
    await attendantPage.getByTitle("Ações").first().click();
    await attendantPage.getByRole("button", { name: "Editar", exact: true }).click();
    await expect(attendantPage.getByLabel(/preço de venda/i)).toHaveAttribute("readonly", "");
    await expect(attendantPage.getByLabel(/preço de custo/i)).toHaveAttribute("readonly", "");
    await expect(attendantPage.getByText(/preços bloqueados/i)).toBeVisible();
    await attendantPage.close();

    const managerPage = await browser.newPage();
    await installApiMocks(managerPage, { ...MOCK_USER, role: "gerente" });
    await seedAuthenticatedSession(managerPage, { activePage: "cadastro-produto", role: "gerente" });
    await managerPage.goto("/");
    await expect(managerPage.getByRole("button", { name: /importar planilha/i })).toBeVisible();
    await managerPage.getByTitle("Ações").first().click();
    await managerPage.getByRole("button", { name: "Editar", exact: true }).click();
    await expect(managerPage.getByLabel(/preço de venda/i)).not.toHaveAttribute("readonly", "");
    await managerPage.close();
  });

  test("atendente vende pelo preço de custo apenas produto vencido ou prestes a vencer", async ({
    page,
  }) => {
    const inTwoDays = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const expiringProduct = {
      id: "prod-3",
      productImageUrl: "",
      productImageName: "",
      productName: "Iogurte Natural 170g",
      productCode: "7894445556667",
      productSupplier: "Fornecedor C",
      productDescription: "Iogurte",
      productQnt: "12",
      productUnitPrice: "3,20",
      productSalePrice: "6,90",
      totalPriceOnProduct: "38,40",
      expirationMode: "FIXED_DATE",
      expirationDate: inTwoDays.toISOString().slice(0, 10),
    };
    await installApiMocks(page, { ...MOCK_USER, role: "atendente" }, [
      ...MOCK_PRODUCTS,
      expiringProduct,
    ]);
    await seedAuthenticatedSession(page, { activePage: "vendas", role: "atendente" });
    await page.goto("/");

    await page.getByLabel(/^Produto:/i).fill("7894445556667");
    await page.getByText("Iogurte Natural 170g", { exact: true }).click();
    await page.getByRole("button", { name: /usar preço de custo/i }).click();
    await expect(page.getByLabel(/preço unitário/i)).toHaveValue("3,20");
    await page.getByRole("button", { name: /adicionar item/i }).click();
    await expect(page.locator(".pdv-total-amount")).toHaveText("R$ 3,20");
  });

  test("alterna Alta Visibilidade (F7), persiste no localStorage, amplia +50% e atinge WCAG AAA (>=7:1) em temas claro e escuro", async ({
    page,
  }) => {
    await installApiMocks(page);
    await seedAuthenticatedSession(page, { activePage: "vendas", theme: "light" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    // Adiciona um item para medir também a tabela de itens e o card gigante.
    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByLabel(/^Produto:/i).press("Enter");
    await expect(page.locator(".pdv-table tbody tr")).toHaveCount(1);

    const wrapper = page.locator("[data-pdv-high-visibility]");
    await expect(wrapper).toHaveAttribute("data-pdv-high-visibility", "false");

    const baseSizes = await page.evaluate(() => {
      const sizeOf = (sel: string) =>
        parseFloat(window.getComputedStyle(document.querySelector(sel)!).fontSize);
      return {
        label: sizeOf(".pdv-field-label"),
        search: sizeOf(".pdv-search-input"),
        tableCell: sizeOf(".pdv-table td"),
        lastName: sizeOf(".pdv-last-scanned-name"),
        lastMath: sizeOf(".pdv-last-scanned-math"),
        footer: sizeOf(".pdv-footer"),
      };
    });

    // Ativa via F7
    await page.keyboard.press("F7");
    await expect(wrapper).toHaveAttribute("data-pdv-high-visibility", "true");
    await expect(wrapper).toHaveClass(/pdv-high-visibility/);
    expect(
      await page.evaluate(() => window.localStorage.getItem("horus-pdv-high-visibility-enabled")),
    ).toBe("true");

    const highVisSizes = await page.evaluate(() => {
      const sizeOf = (sel: string) =>
        parseFloat(window.getComputedStyle(document.querySelector(sel)!).fontSize);
      return {
        label: sizeOf(".pdv-field-label"),
        search: sizeOf(".pdv-search-input"),
        tableCell: sizeOf(".pdv-table td"),
        lastName: sizeOf(".pdv-last-scanned-name"),
        lastMath: sizeOf(".pdv-last-scanned-math"),
        footer: sizeOf(".pdv-footer"),
      };
    });

    expect(highVisSizes.label).toBeGreaterThanOrEqual(baseSizes.label * 1.5);
    expect(highVisSizes.search).toBeGreaterThanOrEqual(baseSizes.search * 1.5);
    expect(highVisSizes.tableCell).toBeGreaterThanOrEqual(baseSizes.tableCell * 1.5);
    expect(highVisSizes.lastName).toBeGreaterThanOrEqual(baseSizes.lastName * 1.45);
    expect(highVisSizes.lastMath).toBeGreaterThanOrEqual(baseSizes.lastMath * 1.5);
    expect(highVisSizes.footer).toBeGreaterThanOrEqual(baseSizes.footer * 1.5);

    // Contraste WCAG AAA >= 7:1 no tema claro
    expect(await measureContrastRatio(page, ".pdv-last-scanned-name")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-table td")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-total-amount")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-cash-banner")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-price-input")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, "header h1")).toBeGreaterThanOrEqual(7);

    // Persiste após reload
    await page.reload();
    await expect(page.locator("[data-pdv-high-visibility]")).toHaveAttribute(
      "data-pdv-high-visibility",
      "true",
    );

    // Verifica WCAG AAA >= 7:1 também no tema escuro (armadilha Tailwind v4 .bg-accent)
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
      window.localStorage.setItem("horuspdv.theme", "dark");
    });

    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByLabel(/^Produto:/i).press("Enter");
    await expect(page.locator(".pdv-table tbody tr")).toHaveCount(1);

    expect(await measureContrastRatio(page, ".pdv-last-scanned-name")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-table td")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-total-amount")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-cash-banner")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, ".pdv-price-input")).toBeGreaterThanOrEqual(7);
    expect(await measureContrastRatio(page, "header h1")).toBeGreaterThanOrEqual(7);
  });

  test("corrige Enter no leitor de código de barras e captura rajada HID global mesmo fora do input", async ({
    page,
  }) => {
    await installApiMocks(page);
    await seedAuthenticatedSession(page, { activePage: "vendas" });
    await page.goto("/");

    const productInput = page.getByLabel(/^Produto:/i);

    // 1) Código exato com autocomplete aberto + Enter deve adicionar direto sem parar na quantidade
    await productInput.fill("7891234567890");
    await expect(page.getByText("Café Torrado Especial 500g", { exact: true })).toBeVisible();
    await productInput.press("Enter");

    await expect(page.locator(".pdv-table tbody tr")).toHaveCount(1);
    await expect(page.locator(".pdv-last-scanned-name")).toHaveText("Café Torrado Especial 500g");
    await expect(productInput).toHaveValue("");
    await expect(productInput).toBeFocused();

    // 2) Código desconhecido mostra erro e mantém foco selecionado no campo Produto
    await productInput.fill("9999999999999");
    await productInput.press("Enter");
    await expect(page.getByText(/Produto não encontrado/i)).toBeVisible();
    await expect(productInput).toBeFocused();

    // 3) Rajada HID global com foco em document.body (fora do input)
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    // A rajada é disparada dentro da página: com page.keyboard.press tecla a tecla, a ida e volta
    // do Playwright às vezes passa de HID_INTER_KEY_MAX_MS (60 ms) e o teste ficava instável.
    // Um leitor real envia as teclas com poucos milissegundos de intervalo.
    await page.evaluate((code) => {
      for (const key of [...code.split(""), "Enter"]) {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      }
    }, "7890001112223");

    await expect(page.locator(".pdv-table tbody tr")).toHaveCount(2);
    await expect(page.locator(".pdv-last-scanned-name")).toHaveText("Refrigerante Cola 2L");
    await expect(page.locator(".pdv-total-amount")).toHaveText("R$ 28,40");
  });

  test("configurações persistem Alta Visibilidade e Foco Contínuo para o PDV", async ({ page }) => {
    await installApiMocks(page);
    await seedAuthenticatedSession(page, { activePage: "configuracoes", highVisibility: false });
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Configurações" })).toBeVisible();

    const highVisGroup = page.getByRole("group", {
      name: "Ativar modo alta visibilidade no PDV",
    });
    await highVisGroup.getByRole("button", { name: "Sim" }).click();
    await expect(page.getByText(/Modo Alta Visibilidade \(F7\) ativado/i)).toBeVisible();

    const scannerGroup = page.getByRole("group", {
      name: "Ativar foco contínuo no leitor de código de barras",
    });
    await scannerGroup.getByRole("button", { name: "Não" }).click();
    await expect(page.getByText(/Foco contínuo no leitor de código de barras desativado/i)).toBeVisible();

    await page.goto("/?pdv=1");
    await expect(page.locator("[data-pdv-high-visibility]")).toHaveAttribute(
      "data-pdv-high-visibility",
      "true",
    );
    await expect(
      page.getByRole("button", { name: /Manter foco no leitor: OFF/i }),
    ).toBeVisible();
  });

  test("visor do cliente (?pdv-display=1) sincroniza via BroadcastChannel e REQUEST_SYNC", async ({
    context,
    page,
  }) => {
    await installApiMocks(page);
    await seedAuthenticatedSession(page, { activePage: "vendas" });
    await page.goto("/");

    // Bipa primeiro item antes mesmo de abrir o visor do cliente
    await page.getByLabel(/^Produto:/i).fill("7891234567890");
    await page.getByLabel(/^Produto:/i).press("Enter");
    await expect(page.locator(".pdv-total-amount")).toHaveText("R$ 18,50");

    // Abre segunda aba do visor do cliente
    const displayPage = await context.newPage();
    await installApiMocks(displayPage);
    await seedAuthenticatedSession(displayPage, { activePage: "vendas" });
    await displayPage.goto("/?pdv-display=1");

    await expect(displayPage.getByText("Visor do Cliente")).toBeVisible();
    await expect(displayPage.locator(".pdv-last-scanned-name")).toHaveText(
      "Café Torrado Especial 500g",
    );
    await expect(displayPage.locator(".pdv-total-amount")).toHaveText("R$ 18,50");

    // Bipa segundo item no PDV e verifica atualização em tempo real no visor do cliente
    await page.getByLabel(/^Produto:/i).fill("7890001112223");
    await page.getByLabel(/^Produto:/i).press("Enter");

    await expect(displayPage.locator(".pdv-last-scanned-name")).toHaveText("Refrigerante Cola 2L");
    await expect(displayPage.locator(".pdv-total-amount")).toHaveText("R$ 28,40");

    // Finaliza venda no PDV e verifica confirmação no visor do cliente
    await page.getByRole("button", { name: /pagamento/i }).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(displayPage.getByText(/Venda #PDV-2026-001 concluída/i)).toBeVisible();

    await displayPage.close();
  });
});
