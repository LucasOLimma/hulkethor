import "server-only";
import { createClient } from "@/lib/supabase/server";

// =====================================================================
// DONO DA PLATAFORMA (supabase/10_admin_plataforma.sql)
// Conferido NO BANCO, com a sessao da propria pessoa, a cada requisicao.
// Sem o SQL 10 rodado, ninguem e admin (a funcao nao existe -> false).
// =====================================================================
export async function requirePlatformAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.rpc("is_platform_admin");
  if (error || data !== true) return null;
  return { supabase, user };
}
