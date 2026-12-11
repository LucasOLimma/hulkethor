"use server";

import { revalidatePath } from "next/cache";
import { requireMotel } from "@/lib/motel-access";
import { MSG_ERRO, MSG_SEM_PERMISSAO } from "@/lib/action-errors";

export type EraseState = { error?: string; success?: string } | undefined;

const PHONE_RE = /^\d{10,11}$/;

/**
 * LGPD: apaga nome e celular do cliente em TODAS as reservas dele neste
 * motel. Os valores das reservas continuam (o faturamento nao muda), mas
 * nao da mais para saber quem era. So o proprietario pode fazer isso.
 */
export async function eraseCustomer(_prev: EraseState, fd: FormData): Promise<EraseState> {
  const motelId = String(fd.get("motelId") ?? "");
  const phone = String(fd.get("phone") ?? "");
  const ctx = await requireMotel(motelId);
  if (!ctx || !ctx.isOwner) return { error: MSG_SEM_PERMISSAO };
  if (!PHONE_RE.test(phone)) return { error: "Cliente inválido." };
  if (fd.get("confirm") !== "on") return { error: "Marque a confirmação para apagar." };

  const { data, error } = await ctx.supabase
    .from("reservations")
    .update({ guest_name: null, guest_phone: null })
    .eq("motel_id", ctx.motel.id)
    .eq("guest_phone", phone)
    .select("id");
  if (error) return { error: MSG_ERRO };
  // o registro de auditoria NAO guarda o celular, so quantas reservas mudaram
  await ctx.supabase.rpc("log_audit", {
    p_motel: ctx.motel.id,
    p_action: "cliente_dados_apagados",
    p_details: { reservas: data?.length ?? 0 },
  });
  revalidatePath(`/painel/${ctx.motel.id}/clientes`);
  return { success: `Dados apagados de ${data?.length ?? 0} reserva(s).` };
}
