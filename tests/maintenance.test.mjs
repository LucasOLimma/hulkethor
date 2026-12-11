// Testes da Manutencao (lado do app). O banco tem o teste dele em tests/sql/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sortOpen, summarizeClosed, ago } from "../src/lib/maintenance.ts";

const t = (id, priority, status, opened_at, extra = {}) => ({ id, suite_id: null, place: "Garagem", title: "x", details: null, priority, status, opened_by: null, opened_at, started_at: null, resolved_at: null, resolution: null, cost_cents: null, ...extra });

test("abertos: urgente primeiro, depois o mais antigo", () => {
  const rows = [
    t("a", "normal", "aberto", "2026-12-01T10:00:00Z"),
    t("b", "urgente", "em_andamento", "2026-12-05T10:00:00Z"),
    t("c", "normal", "aberto", "2026-11-30T10:00:00Z"),
    t("d", "urgente", "resolvido", "2026-11-01T10:00:00Z"),
    t("e", "baixa", "aberto", "2026-11-01T10:00:00Z"),
  ];
  assert.deepEqual(sortOpen(rows).map((x) => x.id), ["b", "c", "a", "e"]);
});

test("resumo dos resolvidos: custo e tempo medio", () => {
  const s = summarizeClosed([
    t("a", "normal", "resolvido", "2026-12-01T10:00:00Z", { resolved_at: "2026-12-01T12:00:00Z", cost_cents: 5000 }),
    t("b", "normal", "resolvido", "2026-12-01T10:00:00Z", { resolved_at: "2026-12-01T14:00:00Z" }),
    t("c", "normal", "cancelado", "2026-12-01T10:00:00Z", { resolved_at: "2026-12-02T10:00:00Z", cost_cents: 999 }),
  ]);
  assert.deepEqual(s, { resolved: 2, costCents: 5000, averageHours: 3 });
  assert.equal(summarizeClosed([]).averageHours, null);
});

test("tempo desde a abertura", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(ago("2026-12-10T11:55:00Z", now), "há 5 min");
  assert.equal(ago("2026-12-10T09:00:00Z", now), "há 3 h");
  assert.equal(ago("2026-12-07T12:00:00Z", now), "há 3 dias");
});
