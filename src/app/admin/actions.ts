"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/supabase/env";
import { requirePlatformAdmin } from "@/lib/platform";
import { EMAIL_RE, checkMotelName, checkPassword, checkSlug, normalizeCnpj } from "@/lib/platform-rules";

export type CreateMotelState =
  | {
      error?: string;
      success?: string;
      created?: {
        motelId: string;
        name: string;
        slug: string;
        email: string;
        // so quando a conta foi criada agora com senha
        password?: string;
        how: "senha" | "convite" | "existente";
      };
    }
  | undefined;

const MSG_SEM_PERMISSAO = "Você não tem permissão para fazer isso.";
const MSG_ERRO = "Não foi possível concluir agora. Tente novamente.";

function text(formData: FormData, field: string, max = 200): string {
  const v = formData.get(field);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function emailExists(e: { code?: string; message?: string } | null | undefined): boolean {
  return e?.code === "email_exists" || /already been registered/i.test(e?.message ?? "");
}

// =====================================================================
// CADASTRAR MOTEL + PROPRIETARIO
// 1) confere no banco se quem pede e dono da plataforma;
// 2) cria a conta do proprietario (com senha ou convite por e-mail) com a
//    chave secreta; se o e-mail ja tem conta, usa a conta existente;
// 3) cria o motel e liga o proprietario como "dono" com a sessao do dono
//    da plataforma (platform_create_motel confere de novo no banco).
// Se o passo 3 falhar, a conta recem-criada no passo 2 e apagada.
// =====================================================================
export async function createMotelWithOwner(
  _prev: CreateMotelState,
  formData: FormData,
): Promise<CreateMotelState> {
  const name = text(formData, "name", 120);
  const slug = text(formData, "slug", 40).toLowerCase();
  const address = text(formData, "address", 300);
  const cnpj = normalizeCnpj(text(formData, "cnpj", 30));
  const email = text(formData, "ownerEmail").toLowerCase();
  const how = text(formData, "how") === "convite" ? "convite" : "senha";
  const password = typeof formData.get("password") === "string" ? String(formData.get("password")) : "";
  const mustChange = formData.get("mustChange") === "on";

  const nameError = checkMotelName(name);
  if (nameError) return { error: nameError };
  const slugError = checkSlug(slug);
  if (slugError) return { error: slugError };
  if (cnpj.error) return { error: cnpj.error };
  if (!EMAIL_RE.test(email)) return { error: "Digite um e-mail válido para o proprietário." };
  if (how === "senha") {
    const pwError = checkPassword(password);
    if (pwError) return { error: pwError };
  }

  // 1) So o dono da plataforma (conferido no banco).
  const platform = await requirePlatformAdmin();
  if (!platform) return { error: MSG_SEM_PERMISSAO };

  // 2) Conta do proprietario.
  const admin = createAdminClient();
  let newUserId: string | null = null;
  let finalHow: "senha" | "convite" | "existente" = how;

  if (how === "senha") {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { must_change_password: mustChange },
    });
    if (data?.user) newUserId = data.user.id;
    else if (emailExists(error)) finalHow = "existente";
    else if (error?.code === "weak_password")
      return { error: "Senha fraca. Use uma senha mais longa, com letras e números." };
    else return { error: MSG_ERRO };
  } else {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${getSiteUrl()}/auth/convite`,
    });
    if (data?.user) newUserId = data.user.id;
    else if (emailExists(error)) finalHow = "existente";
    else if (error?.status === 429)
      return { error: "Limite de e-mails atingido. Aguarde um pouco ou escolha “Criar com senha”." };
    else return { error: MSG_ERRO };
  }

  // 3) Motel + vinculo "dono" (o banco confere de novo se e dono da plataforma).
  const { data: motelId, error: rpcError } = await platform.supabase.rpc("platform_create_motel", {
    p_name: name,
    p_slug: slug,
    p_owner_email: email,
    p_address: address || null,
    p_cnpj: cnpj.value,
  });

  if (rpcError || typeof motelId !== "string") {
    // Nao deixa conta "solta" sem motel.
    if (newUserId) await admin.auth.admin.deleteUser(newUserId);
    if (rpcError?.hint === "plataforma" && rpcError.message) return { error: rpcError.message };
    if (rpcError?.code === "42501" || rpcError?.message?.includes("Sem permissao")) return { error: MSG_SEM_PERMISSAO };
    return { error: MSG_ERRO };
  }

  revalidatePath("/admin");
  revalidatePath("/painel");

  const success =
    finalHow === "existente"
      ? `Motel “${name}” cadastrado. O e-mail ${email} já tinha conta: ela agora é proprietária deste motel (a senha dela não mudou).`
      : finalHow === "convite"
        ? `Motel “${name}” cadastrado. O convite foi enviado para ${email}.`
        : `Motel “${name}” cadastrado e acesso do proprietário criado.`;

  return {
    success,
    created: {
      motelId,
      name,
      slug,
      email,
      password: finalHow === "senha" ? password : undefined,
      how: finalHow,
    },
  };
}
