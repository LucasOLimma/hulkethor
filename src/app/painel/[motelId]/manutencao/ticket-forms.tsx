"use client";

import { useState } from "react";
import { Hidden, Msg, useKeyedForm } from "@/components/app/keyed-form";
import { PRIORITIES, PRIORITY_NAME, STATUS_NAME, type Priority, type TicketStatus } from "@/lib/maintenance";
import { cancelTicket, openTicket, resolveTicket, startTicket } from "./actions";

export type TicketView = {
  id: string;
  where: string; // "Suíte 101" ou "Garagem"
  title: string;
  details: string | null;
  priority: Priority;
  status: TicketStatus;
  openedAgo: string;
  mine: boolean;
};

export function NewTicketForm({ motelId, suites }: { motelId: string; suites: { id: string; number: string }[] }) {
  const [where, setWhere] = useState("");
  const { state, onSubmit, pending, formRef } = useKeyedForm(openTicket, { reset: true, onSuccess: () => setWhere("") });
  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-form">
      <Hidden motelId={motelId} />
      <label className="field">
        <span>Onde</span>
        <select name="where" className="select" required value={where} onChange={(e) => setWhere(e.target.value)}>
          <option value="">Escolha…</option>
          {suites.map((s) => (
            <option key={s.id} value={s.id}>
              Suíte {s.number}
            </option>
          ))}
          <option value="outro">Outro lugar (garagem, recepção…)</option>
        </select>
      </label>
      {where === "outro" && (
        <label className="field">
          <span>Qual lugar</span>
          <input name="place" className="text-input" maxLength={60} required placeholder="Ex.: Garagem" />
        </label>
      )}
      <label className="field mt-wide">
        <span>O que aconteceu</span>
        <input name="title" className="text-input" maxLength={120} required placeholder="Ex.: Ar-condicionado pingando" />
      </label>
      <label className="field mt-wide">
        <span>Detalhes (opcional)</span>
        <textarea name="details" className="text-input" maxLength={1000} rows={2} />
      </label>
      <fieldset className="field mt-prio">
        <legend>Prioridade</legend>
        {PRIORITIES.map((p) => (
          <label key={p} className={`mt-chip c-${p}`}>
            <input type="radio" name="priority" value={p} defaultChecked={p === "normal"} /> {PRIORITY_NAME[p]}
          </label>
        ))}
      </fieldset>
      <button type="submit" className="btn-gold" disabled={pending}>
        {pending ? "Abrindo…" : "Abrir chamado"}
      </button>
      <Msg state={state} />
    </form>
  );
}

export function TicketCard({ motelId, ticket, isDesk, isOwner }: { motelId: string; ticket: TicketView; isDesk: boolean; isOwner: boolean }) {
  const [resolving, setResolving] = useState(false);
  const start = useKeyedForm(startTicket);
  const cancel = useKeyedForm(cancelTicket, { confirm: `Cancelar o chamado "${ticket.title}"?` });
  const resolve = useKeyedForm(resolveTicket);
  const canCancel = isOwner || (ticket.mine && ticket.status === "aberto");
  const msg = start.state ?? cancel.state ?? resolve.state;

  return (
    <li className={`mt-card pr-${ticket.priority}`}>
      <div className="hk-head">
        <div>
          <h3>{ticket.title}</h3>
          <p className="res-meta">
            {ticket.where} · aberto {ticket.openedAgo}
          </p>
        </div>
        <span className={`mt-pill c-${ticket.priority}`}>{PRIORITY_NAME[ticket.priority]}</span>
      </div>
      {ticket.details && <p className="hk-notes">“{ticket.details}”</p>}
      <p className="mt-status">{STATUS_NAME[ticket.status]}</p>

      {resolving ? (
        <form onSubmit={resolve.onSubmit} className="mt-resolve">
          <Hidden motelId={motelId} extra={{ ticketId: ticket.id }} />
          <input name="resolution" className="text-input" maxLength={1000} required placeholder="O que foi feito" aria-label="O que foi feito" />
          <input name="cost" className="text-input" inputMode="decimal" maxLength={20} placeholder="Custo R$ (opcional)" aria-label="Custo em reais" />
          <div className="mt-actions">
            <button type="submit" className="btn-gold" disabled={resolve.pending}>
              Marcar resolvido
            </button>
            <button type="button" className="btn-ghost" onClick={() => setResolving(false)}>
              Voltar
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-actions">
          {isDesk && ticket.status === "aberto" && (
            <form onSubmit={start.onSubmit}>
              <Hidden motelId={motelId} extra={{ ticketId: ticket.id }} />
              <button type="submit" className="btn-ghost" disabled={start.pending}>
                Assumir
              </button>
            </form>
          )}
          {isDesk && (
            <button type="button" className="btn-gold" onClick={() => setResolving(true)}>
              Resolver
            </button>
          )}
          {canCancel && (
            <form onSubmit={cancel.onSubmit}>
              <Hidden motelId={motelId} extra={{ ticketId: ticket.id }} />
              <button type="submit" className="btn-ghost" disabled={cancel.pending}>
                Cancelar
              </button>
            </form>
          )}
        </div>
      )}
      <Msg state={msg} />
    </li>
  );
}
