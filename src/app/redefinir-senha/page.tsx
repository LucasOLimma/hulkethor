import { getSessionUser } from "@/lib/motel-access";
import { ResetPasswordForm } from "./reset-form";

export const dynamic = "force-dynamic";

// So chega aqui quem esta logado (o proxy.ts garante): pelo link de
// recuperacao do e-mail, ou no primeiro acesso de uma conta criada pelo
// dono com "criar a propria senha no primeiro login".
export default async function ResetPasswordPage() {
  const { user } = await getSessionUser();
  return <ResetPasswordForm first={user?.user_metadata?.must_change_password === true} />;
}
