"use server";

import { readFile } from "node:fs/promises";
import path from "node:path";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { getSessionUser, requireMotel } from "@/lib/motel-access";
import { PHOTO_BUCKET } from "@/lib/suite-photos";
import { MSG_SEM_PERMISSAO, friendlyDbError } from "@/lib/action-errors";
import { DEMO_PHOTOS, DEMO_PHOTOS_BY_SUITE } from "./photos";

// =====================================================================
// MOTEL DE DEMONSTRACAO (10_motel_demonstracao.sql)
//
// Criar: o banco cria um motel NOVO, separado e marcado como demonstracao,
// ja preenchido (suites, estoque, kits, reservas, limpezas). Depois, aqui,
// enviamos as fotos das suites com a sessao do proprio dono (a regra do
// Storage so deixa o dono gravar na pasta do proprio motel).
//
// Apagar: so funciona em motel marcado como demonstracao (conferido no
// banco). Apaga as fotos do Storage e depois o motel inteiro.
// Nenhum motel real e tocado.
// =====================================================================

export type DemoState = { error?: string; success?: string; motelId?: string } | undefined;

const MSG_SEM_SQL = "O motel de demonstração ainda não foi ativado no banco. Rode o arquivo supabase/10_motel_demonstracao.sql.";

/** Le a foto do disco (vai junto no servidor; ver next.config.ts) ou, se nao der, pelo proprio site. */
async function loadPhoto(file: string): Promise<Blob | null> {
  try {
    const buf = await readFile(path.join(process.cwd(), "public", "demo", "fotos", file));
    return new Blob([new Uint8Array(buf)], { type: "image/webp" });
  } catch {
    try {
      const h = await headers();
      const host = h.get("x-forwarded-host") ?? h.get("host");
      const proto = h.get("x-forwarded-proto") ?? "https";
      if (!host) return null;
      const res = await fetch(`${proto}://${host}/demo/fotos/${file}`, { cache: "no-store" });
      return res.ok ? await res.blob() : null;
    } catch {
      return null;
    }
  }
}

export async function createDemoMotel(): Promise<DemoState> {
  const { supabase, user } = await getSessionUser();
  if (!user) return { error: MSG_SEM_PERMISSAO };

  const { data: motelId, error } = await supabase.rpc("demo_motel_create");
  if (error || typeof motelId !== "string") return { error: friendlyDbError(error, MSG_SEM_SQL) };

  // Fotos: so envia para as suites que ainda nao tem foto (clicar de novo
  // completa o que faltou, sem duplicar).
  const [{ data: suites }, { data: existing }] = await Promise.all([
    supabase.from("suites").select("id, number").eq("motel_id", motelId),
    supabase.from("suite_photos").select("suite_id").eq("motel_id", motelId),
  ]);
  const withPhoto = new Set((existing ?? []).map((r) => r.suite_id as string));
  const blobs = new Map<string, Blob | null>();
  for (const file of DEMO_PHOTOS) blobs.set(file, await loadPhoto(file));

  let failed = 0;
  for (const s of suites ?? []) {
    if (withPhoto.has(s.id as string)) continue;
    const files = DEMO_PHOTOS_BY_SUITE[s.number as string] ?? DEMO_PHOTOS.slice(0, 2);
    for (let i = 0; i < files.length; i++) {
      const blob = blobs.get(files[i]);
      if (!blob) {
        failed++;
        continue;
      }
      const filePath = `${motelId}/${s.id}/${crypto.randomUUID()}.webp`;
      const up = await supabase.storage.from(PHOTO_BUCKET).upload(filePath, blob, { contentType: "image/webp", upsert: false });
      if (up.error) {
        failed++;
        continue;
      }
      const ins = await supabase.from("suite_photos").insert({ motel_id: motelId, suite_id: s.id, path: filePath, position: i });
      if (ins.error) {
        await supabase.storage.from(PHOTO_BUCKET).remove([filePath]);
        failed++;
      }
    }
  }

  revalidatePath("/painel", "layout");
  return {
    motelId,
    success: failed
      ? "Motel de demonstração criado, mas algumas fotos não foram enviadas. Clique em criar de novo para completar."
      : "Motel de demonstração criado.",
  };
}

export async function deleteDemoMotel(_p: DemoState, fd: FormData): Promise<DemoState> {
  const motelId = fd.get("motelId");
  const ctx = typeof motelId === "string" ? await requireMotel(motelId) : null;
  if (!ctx?.isOwner) return { error: MSG_SEM_PERMISSAO };
  if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "APAGAR") {
    return { error: 'Digite APAGAR para confirmar.' };
  }

  // confere a marca antes de mexer em qualquer coisa (o banco confere de novo)
  const { data: m, error: mErr } = await ctx.supabase.from("motels").select("is_demo").eq("id", ctx.motel.id).maybeSingle();
  if (mErr) return { error: friendlyDbError(mErr, MSG_SEM_SQL) };
  if (!m?.is_demo) return { error: "Este motel não é de demonstração: ele não pode ser apagado por aqui." };

  // fotos do Storage primeiro (o banco nao apaga arquivos)
  const { data: photos } = await ctx.supabase.from("suite_photos").select("path").eq("motel_id", ctx.motel.id);
  const paths = (photos ?? []).map((p) => p.path as string);
  for (let i = 0; i < paths.length; i += 100) {
    await ctx.supabase.storage.from(PHOTO_BUCKET).remove(paths.slice(i, i + 100));
  }

  const { error } = await ctx.supabase.rpc("demo_motel_delete", { p_motel: ctx.motel.id });
  if (error) return { error: friendlyDbError(error, MSG_SEM_SQL) };
  revalidatePath("/painel", "layout");
  return { success: "Motel de demonstração apagado." };
}
