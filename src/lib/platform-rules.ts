// Regras da Administracao da plataforma que nao dependem do servidor
// (usadas no formulario e conferidas de novo na acao do servidor e no banco).

export const SLUG_RE = /^[a-z0-9-]{3,40}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Motel Lua Azul — Centro" -> "motel-lua-azul-centro" (o mesmo formato que o banco aceita). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function checkMotelName(name: string): string | null {
  const n = name.trim();
  if (n.length < 2 || n.length > 120) return "O nome do motel precisa ter entre 2 e 120 caracteres.";
  return null;
}

export function checkSlug(slug: string): string | null {
  if (!SLUG_RE.test(slug)) return "O endereço da página precisa ter de 3 a 40 letras minúsculas, números ou hífens.";
  return null;
}

/** Mesma regra da tela de Equipe: 8 a 72 caracteres, com letras e números. */
export function checkPassword(pw: string): string | null {
  if (pw.length < 8) return "A senha precisa ter pelo menos 8 caracteres.";
  if (pw.length > 72) return "A senha pode ter no máximo 72 caracteres.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use letras e números na senha.";
  return null;
}

/** CNPJ e opcional; se vier, guarda so os 14 numeros. */
export function normalizeCnpj(raw: string): { value: string | null; error?: string } {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return { value: null };
  if (digits.length !== 14) return { value: null, error: "O CNPJ precisa ter 14 números (ou deixe em branco)." };
  return { value: digits };
}
