"use client";

import { startTransition, useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createDemoMotel, deleteDemoMotel, type DemoState } from "./actions";

/** Botao da tela "Meus estabelecimentos" (so aparece para o proprietario). */
export function CreateDemoButton({ exists }: { exists: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<DemoState, FormData>(createDemoMotel, undefined);
  useEffect(() => {
    if (state?.motelId && state.success && !state.success.includes("algumas fotos")) router.push(`/painel/${state.motelId}`);
  }, [state, router]);

  return (
    <form
      className="demo-create"
      onSubmit={(e) => {
        e.preventDefault();
        if (
          !exists &&
          !window.confirm(
            "Criar um motel de DEMONSTRAÇÃO separado, com suítes, fotos, estoque e reservas fictícias?\n\nSeus motéis reais não serão alterados. Você pode apagar a demonstração depois em Configurações.",
          )
        )
          return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <div>
        <h2>Motel de demonstração</h2>
        <p>
          {exists
            ? "Você já tem um motel de demonstração. Para apagá-lo, abra o painel dele e vá em Configurações. Se faltou alguma foto na criação, use o botão ao lado para completar (nada é duplicado)."
            : "Cria um motel separado, cheio de dados fictícios (suítes com fotos, estoque, kits e reservas), para apresentar o sistema. Seus motéis reais não mudam."}
        </p>
      </div>
      <button type="submit" className={exists ? "btn-ghost" : "btn-gold"} disabled={pending}>
        {pending ? "Criando… (leva alguns segundos)" : exists ? "Completar fotos da demonstração" : "Criar motel de demonstração"}
      </button>
      {state?.error && <p className="alert error" role="alert">{state.error}</p>}
      {state?.success && <p className="alert ok" role="status">{state.success}</p>}
    </form>
  );
}

/** Em Configuracoes do motel de demonstracao (so o dono). */
export function DeleteDemoForm({ motelId }: { motelId: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<DemoState, FormData>(deleteDemoMotel, undefined);
  useEffect(() => {
    if (state?.success) router.push("/painel?lista=1");
  }, [state, router]);

  return (
    <form
      className="stock-inline demo-delete"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="motelId" value={motelId} />
      <label className="field">
        <span>Para confirmar, digite APAGAR</span>
        <input name="confirm" className="text-input" autoComplete="off" required maxLength={10} />
      </label>
      <button type="submit" className="secondary danger" disabled={pending}>
        {pending ? "Apagando…" : "Apagar motel de demonstração"}
      </button>
      {state?.error && <p className="alert error" role="alert">{state.error}</p>}
      {state?.success && <p className="alert ok" role="status">{state.success}</p>}
    </form>
  );
}
