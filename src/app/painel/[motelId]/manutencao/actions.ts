"use server";

import { revalidatePath } from "next/cache";
import { requireMotel } from "@/lib/motel-access";
import { parseReais } from "@/lib/periods";
import { MSG_ERRO, MSG_SEM_PERMISSAO, friendlyDbError } from "@/lib/action-errors";

// =====================================================================
// MANUTENCAO: acoes do servidor. Conferem o acesso ao motel e chamam as
// funcoes do banco (12_manutencao.sql), que conferem o perfil de novo.
// =====================================================================

export type TicketState = { error?: string; success?: string; savedAt?: number } | undefined;

const MSG_SEM_SQL = "A manutenção ainda não foi ativada no banco. Rode o arquivo supabase/12_manutencao.sql no Supabase.";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (fd: FormData, f: string, max = 200) => {
  const v = fd.get(f);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
};

async function ctxFor(fd: FormData, desk = false) {
  const ctx = await requireMotel(text(fd, "motelId", 40));
  if (!ctx) return null;
  if (desk && ctx.role === "camareira") return null;
  return ctx;
}
function ok(motelId: string, success: string): TicketState {
  revalidatePath(`/painel/${motelId}`, "layout");
  return { success, savedAt: Date.now() };
}
const fail = (e: Parameters<typeof friendlyDbError>[0]): TicketState => ({ error: friendlyDbError(e, MSG_SEM_SQL) });

export async function openTicket(_p: TicketState, fd: FormData): Promise<TicketState> {
  const ctx = await ctxFor(fd);
  if (!ctx) return { error: MSG_SEM_PERMISSAO };
  const key = text(fd, "key", 40);
  const where = text(fd, "where", 40); // id da suite ou "outro"
  const place = text(fd, "place", 60);
  const title = text(fd, "title", 120);
  const details = text(fd, "details", 1000);
  const priority = text(fd, "priority", 10);
  if (!UUID_RE.test(key)) return { error: MSG_ERRO };
  if (where !== "outro" && !UUID_RE.test(where)) return { error: "Escolha a suíte ou “Outro lugar”." };
  if (where === "outro" && place.length < 2) return { error: "Escreva o lugar (ex.: garagem, recepção)." };
  if (title.length < 3) return { error: "Descreva o problema." };
  if (!["baixa", "normal", "urgente"].includes(priority)) return { error: "Escolha a prioridade." };

  const { error } = await ctx.supabase.rpc("maintenance_open", {
    p_motel: ctx.motel.id,
    p_key: key,
    p_suite: where === "outro" ? null : where,
    p_place: where === "outro" ? place : null,
    p_title: title,
    p_details: details || null,
    p_priority: priority,
  });
  if (error) return fail(error);
  return ok(ctx.motel.id, "Chamado aberto. A recepção já consegue ver.");
}

export async function startTicket(_p: TicketState, fd: FormData): Promise<TicketState> {
  const ctx = await ctxFor(fd, true);
  if (!ctx) return { error: MSG_SEM_PERMISSAO };
  const id = text(fd, "ticketId", 40);
  if (!UUID_RE.test(id)) return { error: MSG_ERRO };
  const { error } = await ctx.supabase.rpc("maintenance_start", { p_motel: ctx.motel.id, p_ticket: id });
  if (error) return fail(error);
  return ok(ctx.motel.id, "Chamado assumido.");
}

export async function resolveTicket(_p: TicketState, fd: FormData): Promise<TicketState> {
  const ctx = await ctxFor(fd, true);
  if (!ctx) return { error: MSG_SEM_PERMISSAO };
  const id = text(fd, "ticketId", 40);
  const resolution = text(fd, "resolution", 1000);
  const cost = parseReais(text(fd, "cost", 20));
  if (!UUID_RE.test(id)) return { error: MSG_ERRO };
  if (resolution.length < 3) return { error: "Conte o que foi feito." };
  if (cost === null) return { error: "Custo inválido. Ex.: 150,00" };
  const { error } = await ctx.supabase.rpc("maintenance_resolve", {
    p_motel: ctx.motel.id,
    p_ticket: id,
    p_resolution: resolution,
    p_cost_cents: cost ?? null,
  });
  if (error) return fail(error);
  return ok(ctx.motel.id, "Chamado resolvido.");
}

export async function cancelTicket(_p: TicketState, fd: FormData): Promise<TicketState> {
  const ctx = await ctxFor(fd);
  if (!ctx) return { error: MSG_SEM_PERMISSAO };
  const id = text(fd, "ticketId", 40);
  if (!UUID_RE.test(id)) return { error: MSG_ERRO };
  const { error } = await ctx.supabase.rpc("maintenance_cancel", { p_motel: ctx.motel.id, p_ticket: id });
  if (error) return fail(error);
  return ok(ctx.motel.id, "Chamado cancelado.");
}
