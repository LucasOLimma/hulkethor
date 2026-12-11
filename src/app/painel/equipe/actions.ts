"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSiteUrl } from "@/lib/supabase/env";
import { isRole, isUuid, requireOwner } from "./team";

export type TeamState = { error?: string; success?: string } | undefined;

const MSG_SEM_PERMISSAO = "Você não tem permissão para fazer isso.";
const MSG_ERRO = "Não foi possível concluir agora. Tente novamente.";
const MSG_ULTIMO_DONO = "O motel precisa ter pelo menos um dono ativo.";
const MSG_PROPRIO = "Você não pode alterar o seu próprio acesso por aqui.";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(formData: FormData, field: string, max = 200): string {
  const v = formData.get(field);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

// O gatilho protect_last_owner do banco devolve este texto quando
// alguem tenta tirar o ultimo dono ativo.
function friendlyDbError(message: string | undefined): string {
  return message?.includes("pelo menos um dono ativo") ? MSG_ULTIMO_DONO : MSG_ERRO;
}

// ---------- CONVIDAR ----------
export async function inviteMember(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const motelId = text(formData, "motelId");
  const email = text(formData, "email").toLowerCase();
  const role = text(formData, "role");

  if (!EMAIL_RE.test(email)) return { error: "Digite um e-mail válido." };
  if (!isRole(role)) return { error: "Escolha um perfil." };

  // 1) So o dono ativo deste motel pode convidar (conferido no banco).
  const owner = await requireOwner(motelId);
  if (!owner) return { error: MSG_SEM_PERMISSAO };

  // 2) Cria a conta e envia o e-mail de convite (precisa da chave secreta).
  const admin = createAdminClient();
  // O link do e-mail (modelo padrao do Supabase) leva para /auth/convite.
  const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${getSiteUrl()}/auth/convite`,
  });
  if (inviteError || !invited?.user) {
    if (
      inviteError?.code === "email_exists" ||
      /already been registered/i.test(inviteError?.message ?? "")
    ) {
      return {
        error:
          "Este e-mail já tem uma conta no sistema. Por enquanto, só é possível convidar e-mails novos.",
      };
    }
    if (inviteError?.status === 429) {
      return { error: "Limite de e-mails atingido. Aguarde um pouco e tente de novo." };
    }
    return { error: MSG_ERRO };
  }

  // 3) Liga a pessoa ao motel usando a sessao do DONO (chave publica):
  //    o banco (RLS members_insert) confere de novo se ele e dono.
  const { error: insertError } = await owner.supabase
    .from("motel_members")
    .insert({ motel_id: motelId, user_id: invited.user.id, role });

  if (insertError) {
    // Desfaz a conta recem-criada para nao deixar convite "solto".
    await admin.auth.admin.deleteUser(invited.user.id);
    return { error: MSG_ERRO };
  }

  await owner.supabase.rpc("log_audit", {
    p_motel: motelId,
    p_action: "membro_convidado",
    p_details: { user_id: invited.user.id, role },
  });

  revalidatePath(`/painel/${motelId}`, "layout");
  return { success: `Convite enviado para ${email}.` };
}

// ---------- TROCAR PERFIL ----------
export async function changeRole(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const motelId = text(formData, "motelId");
  const userId = text(formData, "userId");
  const role = text(formData, "role");
  if (!isUuid(userId) || !isRole(role)) return { error: MSG_ERRO };

  const owner = await requireOwner(motelId);
  if (!owner) return { error: MSG_SEM_PERMISSAO };
  if (owner.userId === userId) return { error: MSG_PROPRIO };

  const { data, error } = await owner.supabase
    .from("motel_members")
    .update({ role })
    .eq("motel_id", motelId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return { error: friendlyDbError(error.message) };
  if (!data?.length) return { error: MSG_ERRO };

  await owner.supabase.rpc("log_audit", {
    p_motel: motelId,
    p_action: "perfil_alterado",
    p_details: { user_id: userId, role },
  });

  revalidatePath(`/painel/${motelId}`, "layout");
  return { success: "Perfil atualizado." };
}

// ---------- DESATIVAR / REATIVAR ----------
export async function setActive(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const motelId = text(formData, "motelId");
  const userId = text(formData, "userId");
  const active = text(formData, "active") === "true";
  if (!isUuid(userId)) return { error: MSG_ERRO };

  const owner = await requireOwner(motelId);
  if (!owner) return { error: MSG_SEM_PERMISSAO };
  if (owner.userId === userId) return { error: MSG_PROPRIO };

  const { data, error } = await owner.supabase
    .from("motel_members")
    .update({ active })
    .eq("motel_id", motelId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return { error: friendlyDbError(error.message) };
  if (!data?.length) return { error: MSG_ERRO };

  await owner.supabase.rpc("log_audit", {
    p_motel: motelId,
    p_action: active ? "membro_reativado" : "membro_desativado",
    p_details: { user_id: userId },
  });

  revalidatePath(`/painel/${motelId}`, "layout");
  return { success: active ? "Acesso reativado." : "Acesso desativado." };
}

// =====================================================================
// CRIAR ACESSO COM SENHA (sem e-mail): o dono cria a conta na hora e passa
// o e-mail e a senha para a pessoa. Util para comecar a usar e para
// simulacoes, e nao depende do limite de e-mails do Supabase.
// =====================================================================
function checkPassword(pw: string): string | null {
  if (pw.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (pw.length > 72) return "A senha pode ter no máximo 72 caracteres.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use letras e números na senha.";
  return null;
}

export async function createMemberWithPassword(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const motelId = text(formData, "motelId");
  const email = text(formData, "email").toLowerCase();
  const role = text(formData, "role");
  const password = typeof formData.get("password") === "string" ? String(formData.get("password")) : "";
  const mustChange = formData.get("mustChange") === "on";

  if (!EMAIL_RE.test(email)) return { error: "Digite um e-mail válido." };
  if (!isRole(role)) return { error: "Escolha um perfil." };
  const pwError = checkPassword(password);
  if (pwError) return { error: pwError };

  // 1) So o dono ativo deste motel (conferido no banco).
  const owner = await requireOwner(motelId);
  if (!owner) return { error: MSG_SEM_PERMISSAO };

  // 2) Cria a conta ja confirmada (nenhum e-mail e enviado).
  const admin = createAdminClient();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { must_change_password: mustChange },
  });
  if (createError || !created?.user) {
    if (createError?.code === "email_exists" || /already been registered/i.test(createError?.message ?? "")) {
      return { error: "Este e-mail já tem uma conta no sistema. Use outro e-mail." };
    }
    if (createError?.code === "weak_password") return { error: "Senha fraca. Use uma senha mais longa, com letras e números." };
    return { error: MSG_ERRO };
  }

  // 3) Liga a pessoa ao motel com a sessao do DONO (o RLS confere de novo).
  const { error: insertError } = await owner.supabase
    .from("motel_members")
    .insert({ motel_id: motelId, user_id: created.user.id, role });
  if (insertError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: MSG_ERRO };
  }

  await owner.supabase.rpc("log_audit", {
    p_motel: motelId,
    p_action: "membro_criado_com_senha",
    p_details: { user_id: created.user.id, role, trocar_senha: mustChange },
  });
  revalidatePath(`/painel/${motelId}`, "layout");
  return {
    success: mustChange
      ? `Acesso criado para ${email}. No primeiro login, a pessoa vai criar a própria senha.`
      : `Acesso criado para ${email}.`,
  };
}

// ---------- DEFINIR NOVA SENHA (para quem esqueceu) ----------
// Por seguranca, o dono so troca a senha de quem trabalha APENAS neste
// motel e nao e dono (assim ninguem toma a conta de alguem de outro motel).
export async function resetMemberPassword(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const motelId = text(formData, "motelId");
  const userId = text(formData, "userId");
  const password = typeof formData.get("password") === "string" ? String(formData.get("password")) : "";
  if (!isUuid(userId)) return { error: MSG_ERRO };
  const pwError = checkPassword(password);
  if (pwError) return { error: pwError };

  const owner = await requireOwner(motelId);
  if (!owner) return { error: MSG_SEM_PERMISSAO };
  if (owner.userId === userId) return { error: "Para trocar a sua própria senha, use “Esqueci minha senha” na tela de login." };

  // a pessoa precisa ser deste motel (conferido com a sessao do dono)
  const { data: member } = await owner.supabase
    .from("motel_members")
    .select("role")
    .eq("motel_id", motelId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!member) return { error: MSG_ERRO };
  if (member.role === "dono") return { error: "A senha de outro proprietário não pode ser trocada por aqui. Ele deve usar “Esqueci minha senha”." };

  const admin = createAdminClient();
  const { data: others, error: othersError } = await admin
    .from("motel_members")
    .select("motel_id")
    .eq("user_id", userId)
    .neq("motel_id", motelId)
    .limit(1);
  if (othersError) return { error: MSG_ERRO };
  if (others?.length) {
    return { error: "Esta pessoa também tem acesso a outro estabelecimento. Ela mesma deve trocar a senha em “Esqueci minha senha”." };
  }

  const { error } = await admin.auth.admin.updateUserById(userId, {
    password,
    user_metadata: { must_change_password: true },
  });
  if (error) return { error: error.code === "weak_password" ? "Senha fraca. Use uma senha mais longa, com letras e números." : MSG_ERRO };

  await owner.supabase.rpc("log_audit", { p_motel: motelId, p_action: "senha_redefinida_pelo_dono", p_details: { user_id: userId } });
  return { success: "Senha definida. No próximo login, a pessoa vai criar uma senha nova." };
}
