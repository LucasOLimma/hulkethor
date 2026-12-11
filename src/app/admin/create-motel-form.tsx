"use client";

import Link from "next/link";
import { startTransition, useActionState, useRef, useState, useSyncExternalStore } from "react";
import { slugify } from "@/lib/platform-rules";
import { createMotelWithOwner, type CreateMotelState } from "./actions";

// Senha facil de ditar: 4 letras + 4 numeros (sem letras/numeros parecidos).
function generatePassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  return Array.from({ length: 4 }, () => pick(letters)).join("") + Array.from({ length: 4 }, () => pick(digits)).join("");
}

export function CreateMotelForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [how, setHow] = useState<"senha" | "convite">("senha");
  const [password, setPassword] = useState("");

  const [state, action, pending] = useActionState(async (prev: CreateMotelState, fd: FormData) => {
    const result = await createMotelWithOwner(prev, fd);
    if (result?.success) {
      formRef.current?.reset();
      setName("");
      setSlug("");
      setSlugTouched(false);
      setPassword("");
      setHow("senha");
    }
    return result;
  }, undefined);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    startTransition(() => action(fd));
  };

  // Endereco do site (so no navegador; no servidor fica vazio, sem erro de hidratacao).
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const created = state?.created;

  return (
    <form ref={formRef} onSubmit={onSubmit} className="invite-form admin-form">
      {state?.error && (
        <p className="alert error" role="alert">
          {state.error}
        </p>
      )}
      {state?.success && (
        <div className="access-card" role="status">
          <strong>{state.success}</strong>
          {created?.how === "senha" && created.password && (
            <>
              <span>Passe estes dados para o proprietário:</span>
              <span>
                E-mail: <code>{created.email}</code>
              </span>
              <span>
                Senha: <code>{created.password}</code>
              </span>
              <small>Esta senha não aparece de novo. Endereço para entrar: {origin}/login</small>
            </>
          )}
          {created && (
            <small>
              Página pública: <Link href={`/m/${created.slug}`}>{origin}/m/{created.slug}</Link>
            </small>
          )}
        </div>
      )}

      <fieldset className="admin-fieldset">
        <legend>Motel</legend>
        <label className="admin-label">
          Nome do motel
          <input
            name="name"
            className="text-input"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
            placeholder="Ex.: Motel Lua Azul"
          />
        </label>
        <label className="admin-label">
          Endereço da página do motel
          <input
            name="slug"
            className="text-input"
            required
            pattern="[a-z0-9\-]{3,40}"
            title="De 3 a 40 letras minúsculas, números ou hífens"
            maxLength={40}
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value.toLowerCase());
            }}
            placeholder="motel-lua-azul"
          />
          <small className="admin-hint">
            Fica assim: {origin}/m/<strong>{slug || "..."}</strong>
          </small>
        </label>
        <label className="admin-label">
          <span>
            Endereço (rua, número, cidade) <span className="admin-optional">· opcional</span>
          </span>
          <input name="address" className="text-input" maxLength={300} />
        </label>
        <label className="admin-label">
          <span>
            CNPJ <span className="admin-optional">· opcional</span>
          </span>
          <input name="cnpj" className="text-input" maxLength={30} inputMode="numeric" placeholder="00.000.000/0000-00" />
        </label>
      </fieldset>

      <fieldset className="admin-fieldset">
        <legend>Proprietário</legend>
        <label className="admin-label">
          E-mail do proprietário
          <input
            name="ownerEmail"
            type="email"
            className="text-input"
            required
            maxLength={200}
            placeholder="email@exemplo.com"
          />
          <small className="admin-hint">
            Se este e-mail já tiver conta (por exemplo, dono de outro motel), a mesma conta vira proprietária deste
            motel também.
          </small>
        </label>

        <div className="admin-radios" role="radiogroup" aria-label="Como o proprietário vai entrar">
          <label className="check-row">
            <input type="radio" name="how" value="senha" checked={how === "senha"} onChange={() => setHow("senha")} />
            Criar o acesso agora, com senha (sem e-mail)
          </label>
          <label className="check-row">
            <input
              type="radio"
              name="how"
              value="convite"
              checked={how === "convite"}
              onChange={() => setHow("convite")}
            />
            Enviar convite por e-mail (a pessoa cria a própria senha)
          </label>
        </div>

        {how === "senha" && (
          <>
            <div className="pw-row">
              <input
                name="password"
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Senha inicial (mín. 8, letras e números)"
                aria-label="Senha inicial"
                required
                minLength={8}
                maxLength={72}
                autoComplete="off"
                className="text-input"
              />
              <button type="button" className="secondary" onClick={() => setPassword(generatePassword())}>
                Gerar
              </button>
            </div>
            <label className="check-row">
              <input type="checkbox" name="mustChange" defaultChecked />
              Pedir para o proprietário criar a própria senha no primeiro login (recomendado)
            </label>
          </>
        )}
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="btn-primary compact" disabled={pending}>
          {pending ? "Cadastrando..." : "Cadastrar motel"}
        </button>
      </div>
    </form>
  );
}
