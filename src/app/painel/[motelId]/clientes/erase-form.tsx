"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import { eraseCustomer, type EraseState } from "./actions";

export function EraseCustomerForm({ motelId, phone, backHref }: { motelId: string; phone: string; backHref: string }) {
  const [state, action, pending] = useActionState<EraseState, FormData>(eraseCustomer, undefined);
  if (state?.success) {
    return (
      <div>
        <p className="alert ok" role="status">{state.success}</p>
        <Link href={backHref} className="btn-outline">Voltar para Clientes</Link>
      </div>
    );
  }
  return (
    <form
      className="erase-form"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="motelId" value={motelId} />
      <input type="hidden" name="phone" value={phone} />
      <label className="check">
        <input type="checkbox" name="confirm" required /> Entendo que o nome e o celular deste cliente somem de todas as reservas e
        isso não pode ser desfeito.
      </label>
      <button type="submit" className="btn-danger" disabled={pending}>
        {pending ? "Apagando..." : "Apagar dados do cliente"}
      </button>
      {state?.error && <p className="alert error" role="alert">{state.error}</p>}
    </form>
  );
}
