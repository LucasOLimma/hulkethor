// Testes da lista de Clientes. Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupCustomers, filterCustomers, segmentOf } from "../src/lib/customers-calc.ts";

const TODAY = "2026-12-10";
let n = 0;
const r = (phone, stay_date, status = "concluida", extra = {}) => ({
  id: `r${++n}`, code: `C${n}`, suite_id: "s1", guest_name: "Ana", guest_phone: phone, stay_date, period: "3h",
  total_cents: 10000, status, created_at: `${stay_date}T20:00:00Z`, ...extra,
});

test("agrupa pelo celular e ignora reserva sem celular", () => {
  const list = groupCustomers([r("11999990000", "2026-12-01"), r("11999990000", "2026-12-05"), r(null, "2026-12-05"), r("21988887777", "2026-12-02")], [], TODAY);
  assert.equal(list.length, 2);
  assert.equal(list[0].phone, "11999990000", "ordem: visita mais recente primeiro");
  assert.equal(list[0].visits, 2);
});

test("gasto soma hospedagem + consumo so de reservas validas", () => {
  const a = r("11999990000", "2026-12-01");
  const b = r("11999990000", "2026-12-03", "cancelada");
  const c = r("11999990000", "2026-12-20", "confirmada");
  const [x] = groupCustomers([a, b, c], [{ reservation_id: a.id, total_cents: 2500 }, { reservation_id: b.id, total_cents: 999 }], TODAY);
  assert.equal(x.spentCents, 10000 + 2500 + 10000);
  assert.equal(x.visits, 1, "so conta visita quem chegou");
  assert.equal(x.cancelled, 1);
  assert.equal(x.nextReservation, "2026-12-20");
  assert.equal(x.averageCents, Math.round(22500 / 2));
});

test("usa o nome mais recente informado", () => {
  const [x] = groupCustomers([
    r("11999990000", "2026-11-01", "concluida", { guest_name: "Ana" }),
    r("11999990000", "2026-12-01", "concluida", { guest_name: "Ana Paula" }),
    r("11999990000", "2026-12-02", "concluida", { guest_name: "  " }),
  ], [], TODAY);
  assert.equal(x.name, "Ana Paula");
});

test("grupos: frequente, novo, sumido, ocasional", () => {
  assert.equal(segmentOf({ visits: 3, visits90: 3, firstVisit: "2026-01-01", lastVisit: "2026-12-01" }, TODAY), "frequente");
  assert.equal(segmentOf({ visits: 1, visits90: 1, firstVisit: "2026-11-20", lastVisit: "2026-11-20" }, TODAY), "novo");
  assert.equal(segmentOf({ visits: 2, visits90: 0, firstVisit: "2026-01-01", lastVisit: "2026-09-01" }, TODAY), "sumido");
  assert.equal(segmentOf({ visits: 2, visits90: 2, firstVisit: "2026-05-01", lastVisit: "2026-11-01" }, TODAY), "ocasional");
  assert.equal(segmentOf({ visits: 0, visits90: 0, firstVisit: null, lastVisit: null }, TODAY), "ocasional");
});

test("busca por nome sem acento e por pedaco do celular", () => {
  const list = groupCustomers([
    r("11999990000", "2026-12-01", "concluida", { guest_name: "João Silva" }),
    r("21988887777", "2026-12-01", "concluida", { guest_name: "Maria" }),
  ], [], TODAY);
  assert.deepEqual(filterCustomers(list, "joao").map((c) => c.phone), ["11999990000"]);
  assert.deepEqual(filterCustomers(list, "(21) 98888").map((c) => c.phone), ["21988887777"]);
  assert.equal(filterCustomers(list, "").length, 2);
  assert.equal(filterCustomers(list, "", "frequente").length, 0);
});
