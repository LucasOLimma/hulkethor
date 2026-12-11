// Testes das contas dos Relatorios. Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, parseRange, reportCsv, centsCsv, localDate } from "../src/lib/reports-calc.ts";

const suites = [
  { id: "s1", number: "1", type: "Luxo" },
  { id: "s2", number: "2", type: "Master" },
  { id: "s3", number: "10", type: "Simples" },
];
const res = (id, suite_id, stay_date, period, total_cents, status = "concluida") => ({ id, suite_id, stay_date, period, total_cents, status });

const base = {
  from: "2026-12-01",
  to: "2026-12-07",
  timezone: "America/Sao_Paulo",
  suites,
  reservations: [
    res("r1", "s1", "2026-12-01", "3h", 9000),
    res("r2", "s1", "2026-12-02", "pernoite", 20000, "chegou"),
    res("r3", "s2", "2026-12-02", "6h", 12000, "confirmada"),
    res("r4", "s2", "2026-12-03", "3h", 9000, "cancelada"),
    res("r5", "s1", "2026-12-04", "3h", 9000, "nao_compareceu"),
    res("r6", "s2", "2026-11-30", "3h", 9999), // fora do periodo
  ],
  payments: [
    { method: "pix", amount_cents: 9000, created_at: "2026-12-01T15:00:00Z" },
    { method: "dinheiro", amount_cents: 5000, created_at: "2026-12-02T15:00:00Z" },
    { method: "dinheiro", amount_cents: -5000, created_at: "2026-12-02T16:00:00Z" }, // estorno
    { method: "credito", amount_cents: 7000, created_at: "2026-12-08T02:30:00Z" }, // 07/12 23:30 em SP: entra
    { method: "debito", amount_cents: 1000, created_at: "2026-12-01T02:00:00Z" }, // 30/11 23h em SP: fora
  ],
  charges: [
    { reservation_id: "r1", product_id: "p1", description: "Cerveja", qty: 2, total_cents: 2000, source: "recepcao", created_at: "2026-12-01T15:00:00Z" },
    { reservation_id: "r2", product_id: "p1", description: "Cerveja", qty: "3.000", total_cents: 3000, source: "camareira", created_at: "2026-12-02T15:00:00Z" },
    { reservation_id: "r2", product_id: "p1", description: "Cerveja", qty: 1, total_cents: -1000, source: "estorno", created_at: "2026-12-02T16:00:00Z" },
    { reservation_id: "r3", product_id: null, description: "Toalha extra", qty: 1, total_cents: 1500, source: "recepcao", created_at: "2026-12-02T15:00:00Z" },
    { reservation_id: "r4", product_id: "p1", description: "Cerveja", qty: 1, total_cents: 1000, source: "recepcao", created_at: "2026-12-03T15:00:00Z" }, // reserva cancelada: fora
  ],
  shifts: [
    { id: "t1", opened_at: "2026-12-01T10:00:00Z", closed_at: "2026-12-01T22:00:00Z", expected_cash_cents: 10000, counted_cash_cents: 9500, difference_cents: -500 },
    { id: "t2", opened_at: "2026-12-02T10:00:00Z", closed_at: "2026-12-02T22:00:00Z", expected_cash_cents: 10000, counted_cash_cents: 10000, difference_cents: 0 },
    { id: "t3", opened_at: "2026-11-20T10:00:00Z", closed_at: "2026-11-20T22:00:00Z", expected_cash_cents: 1, counted_cash_cents: 0, difference_cents: -1 },
  ],
};

test("resumo: faturamento = hospedagem valida + consumo das reservas validas", () => {
  const r = buildReport(base);
  assert.equal(r.summary.stayCents, 9000 + 20000 + 12000);
  assert.equal(r.summary.consumptionCents, 2000 + 3000 - 1000 + 1500);
  assert.equal(r.summary.revenueCents, 41000 + 5500);
  assert.equal(r.summary.reservations, 3);
  assert.equal(r.summary.averageTicketCents, Math.round(46500 / 3));
  assert.equal(r.summary.cancelled, 1);
  assert.equal(r.summary.noShow, 1);
  assert.equal(r.summary.lossRate, 2 / 5);
});

test("pagamentos contam pelo dia no fuso do motel e estorno desconta", () => {
  const r = buildReport(base);
  assert.equal(r.summary.receivedCents, 9000 + 5000 - 5000 + 7000);
  const by = Object.fromEntries(r.byMethod.map((m) => [m.method, m]));
  assert.deepEqual([by.pix.totalCents, by.dinheiro.totalCents, by.credito.totalCents, by.debito.totalCents], [9000, 0, 7000, 0]);
  assert.equal(by.dinheiro.count, 1, "o estorno nao conta como pagamento");
});

test("serie diaria cobre todos os dias, inclusive os vazios", () => {
  const r = buildReport(base);
  assert.equal(r.daily.length, 7);
  assert.deepEqual(r.daily[1], { date: "2026-12-02", reservations: 2, stayCents: 32000, consumptionCents: 3500 });
  assert.equal(r.daily[6].reservations, 0);
});

test("por suite ordena pelo total e inclui suite sem reserva", () => {
  const r = buildReport(base);
  assert.deepEqual(r.bySuite.map((s) => s.number), ["1", "2", "10"]);
  assert.equal(r.bySuite[0].stayCents + r.bySuite[0].consumptionCents, 29000 + 4000);
  assert.equal(r.bySuite[2].reservations, 0);
});

test("por periodo e dia da semana", () => {
  const r = buildReport(base);
  const p = Object.fromEntries(r.byPeriod.map((x) => [x.period, x.reservations]));
  assert.deepEqual(p, { "3h": 1, "6h": 1, "12h": 0, pernoite: 1 });
  // 02/12/2026 e quarta-feira
  assert.equal(r.weekday[3].reservations, 2);
  assert.equal(r.weekday.reduce((t, w) => t + w.days, 0), 7);
});

test("consumo agrupa por produto e desconta estorno", () => {
  const r = buildReport(base);
  assert.deepEqual(r.topProducts, [
    { name: "Cerveja", qty: 4, totalCents: 4000 },
    { name: "Toalha extra", qty: 1, totalCents: 1500 },
  ]);
});

test("caixa: so turnos fechados no periodo, lista os com diferenca", () => {
  const r = buildReport(base);
  assert.equal(r.cash.closedShifts, 2);
  assert.equal(r.cash.totalDifferenceCents, -500);
  assert.deepEqual(r.cash.withDifference.map((s) => s.id), ["t1"]);
});

test("periodo: padrao e o mes atual, corrige datas ruins e limita a 366 dias", () => {
  assert.deepEqual(parseRange("2026-12-11"), { from: "2026-12-01", to: "2026-12-11", days: 11 });
  assert.deepEqual(parseRange("2026-12-11", "2026-12-20", "2026-12-30"), { from: "2026-12-11", to: "2026-12-11", days: 1 });
  assert.deepEqual(parseRange("2026-12-11", "lixo", "2026-02-30"), { from: "2026-12-01", to: "2026-12-11", days: 11 });
  assert.equal(parseRange("2026-12-11", "2020-01-01", "2026-12-11").days, 366);
});

test("localDate usa o fuso do motel", () => {
  assert.equal(localDate("2026-12-08T02:30:00Z", "America/Sao_Paulo"), "2026-12-07");
  assert.equal(localDate("2026-12-08T02:30:00Z", "Fuso/Invalido"), "2026-12-07");
});

test("planilha: formato brasileiro, acentos e protecao contra formulas", () => {
  assert.equal(centsCsv(123456), "1234,56");
  assert.equal(centsCsv(-5), "-0,05");
  const r = buildReport({ ...base, suites: [{ id: "s1", number: "1", type: "=HYPERLINK(\"x\")" }] });
  const csv = reportCsv("Motel; Teste", r);
  assert.ok(csv.startsWith("﻿Relatório;\"Motel; Teste\""));
  assert.ok(csv.includes("'=HYPERLINK"), "texto que parece formula vira texto");
  assert.ok(csv.includes("Faturamento total (R$);465,00"));
});
