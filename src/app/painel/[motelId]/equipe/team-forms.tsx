"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import {
  changeRole,
  createMemberWithPassword,
  inviteMember,
  resetMemberPassword,
  setActive,
  type TeamState,
} from "@/app/painel/equipe/actions";

type RoleOption = { value: string; label: string };

function Message({ state }: { state: TeamState }) {
  if (state?.error)
    return (
      <p className="alert error" role="alert">
        {state.error}
      </p>
    );
  if (state?.success)
    return (
      <p className="alert ok" role="status">
        {state.success}
      </p>
    );
  return null;
}

// Envia sem o React limpar o formulario automaticamente.
function submitWith(action: (fd: FormData) => void) {
  return (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => action(formData));
  };
}

// Senha facil de ditar: 4 letras + 4 numeros (sem letras/numeros parecidos).
function generatePassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length];
  return Array.from({ length: 4 }, () => pick(letters)).join("") + Array.from({ length: 4 }, () => pick(digits)).join("");
}

function PasswordInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="pw-row">
      <input
        name="password"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Senha (mín. 8, letras e números)"
        aria-label={label}
        required
        minLength={8}
        maxLength={72}
        autoComplete="off"
        className="text-input"
      />
      <button type="button" className="secondary" onClick={() => onChange(generatePassword())}>
        Gerar
      </button>
    </div>
  );
}

// ---------- Criar acesso com senha (sem e-mail) ----------
export function CreateAccessForm({ motelId, roleOptions }: { motelId: string; roleOptions: RoleOption[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string; role: string } | null>(null);
  const [state, action, pending] = useActionState(async (prev: TeamState, fd: FormData) => {
    const result = await createMemberWithPassword(prev, fd);
    if (result?.success) {
      const role = String(fd.get("role"));
      setCreated({
        email: String(fd.get("email")),
        password: String(fd.get("password")),
        role: roleOptions.find((o) => o.value === role)?.label ?? role,
      });
      formRef.current?.reset();
      setPassword("");
    }
    return result;
  }, undefined);

  return (
    <form ref={formRef} onSubmit={submitWith(action)} className="invite-form">
      <Message state={state} />
      {created && state?.success && (
        <div className="access-card" role="status">
          <strong>Passe estes dados para a pessoa ({created.role}):</strong>
          <span>
            E-mail: <code>{created.email}</code>
          </span>
          <span>
            Senha: <code>{created.password}</code>
          </span>
          <small>Esta senha não aparece de novo. Endereço para entrar: {typeof window !== "undefined" ? window.location.origin : ""}/login</small>
        </div>
      )}
      <input type="hidden" name="motelId" value={motelId} />
      <div className="invite-row">
        <input
          name="email"
          type="email"
          placeholder="email@exemplo.com"
          aria-label="E-mail de acesso"
          required
          maxLength={200}
          className="text-input"
        />
        <select name="role" defaultValue="recepcao" aria-label="Perfil" className="select">
          {roleOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <PasswordInput value={password} onChange={setPassword} label="Senha inicial" />
      <label className="check-row">
        <input type="checkbox" name="mustChange" defaultChecked />
        Pedir para a pessoa criar a própria senha no primeiro login (recomendado; desmarque só em simulações)
      </label>
      <div className="form-actions">
        <button type="submit" className="btn-primary compact" disabled={pending}>
          {pending ? "Criando..." : "Criar acesso"}
        </button>
      </div>
    </form>
  );
}

// ---------- Definir nova senha de alguem da equipe ----------
function ResetPassword({ motelId, userId, email }: { motelId: string; userId: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [state, action, pending] = useActionState(resetMemberPassword, undefined);
  if (!open)
    return (
      <button type="button" className="secondary" onClick={() => setOpen(true)}>
        Nova senha
      </button>
    );
  return (
    <form onSubmit={submitWith(action)} className="reset-form">
      <input type="hidden" name="motelId" value={motelId} />
      <input type="hidden" name="userId" value={userId} />
      <PasswordInput value={password} onChange={setPassword} label={`Nova senha de ${email}`} />
      <div className="form-actions">
        <button type="button" className="secondary" onClick={() => setOpen(false)}>
          Cancelar
        </button>
        <button type="submit" className="btn-primary compact" disabled={pending}>
          {pending ? "Salvando..." : "Definir senha"}
        </button>
      </div>
      <Message state={state} />
    </form>
  );
}

// ---------- Formulario de convite ----------
export function InviteForm({ motelId, roleOptions }: { motelId: string; roleOptions: RoleOption[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(async (prev: TeamState, fd: FormData) => {
    const result = await inviteMember(prev, fd);
    // limpa o e-mail so quando o convite deu certo
    if (result?.success) formRef.current?.reset();
    return result;
  }, undefined);

  return (
    <form ref={formRef} onSubmit={submitWith(action)} className="invite-form">
      <Message state={state} />
      <input type="hidden" name="motelId" value={motelId} />
      <div className="invite-row">
        <input
          name="email"
          type="email"
          placeholder="email@exemplo.com"
          aria-label="E-mail da pessoa"
          required
          maxLength={200}
          className="text-input"
        />
        <select name="role" defaultValue="recepcao" aria-label="Perfil" className="select">
          {roleOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn-primary compact" disabled={pending}>
          {pending ? "Enviando..." : "Convidar"}
        </button>
      </div>
    </form>
  );
}

// ---------- Linha de cada pessoa ----------
export function MemberRow({
  motelId,
  member,
  roleOptions,
  roleLabel,
}: {
  motelId: string;
  member: { userId: string; email: string; role: string; active: boolean; isMe: boolean };
  roleOptions: RoleOption[];
  roleLabel: string;
}) {
  const [roleState, roleAction, rolePending] = useActionState(changeRole, undefined);
  const [activeState, activeAction, activePending] = useActionState(setActive, undefined);

  return (
    <li className={member.active ? "member" : "member inactive"}>
      <div className="member-info">
        <span className="member-email">{member.email}</span>
        <span className="member-tags">
          {member.isMe && <span className="badge">Você</span>}
          {!member.active && <span className="badge muted">Desativado</span>}
        </span>
      </div>

      {member.isMe ? (
        <span className="badge">{roleLabel}</span>
      ) : (
        <div className="member-actions">
          <form onSubmit={submitWith(roleAction)} className="inline-form">
            <input type="hidden" name="motelId" value={motelId} />
            <input type="hidden" name="userId" value={member.userId} />
            <select
              name="role"
              defaultValue={member.role}
              aria-label={`Perfil de ${member.email}`}
              className="select"
            >
              {roleOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button type="submit" className="secondary" disabled={rolePending}>
              {rolePending ? "..." : "Salvar"}
            </button>
          </form>
          <form onSubmit={submitWith(activeAction)} className="inline-form">
            <input type="hidden" name="motelId" value={motelId} />
            <input type="hidden" name="userId" value={member.userId} />
            <input type="hidden" name="active" value={member.active ? "false" : "true"} />
            <button
              type="submit"
              className={member.active ? "secondary danger" : "secondary"}
              disabled={activePending}
            >
              {activePending ? "..." : member.active ? "Desativar" : "Reativar"}
            </button>
          </form>
          {member.role !== "dono" && <ResetPassword motelId={motelId} userId={member.userId} email={member.email} />}
        </div>
      )}

      <div className="member-msg">
        <Message state={roleState} />
        <Message state={activeState} />
      </div>
    </li>
  );
}
