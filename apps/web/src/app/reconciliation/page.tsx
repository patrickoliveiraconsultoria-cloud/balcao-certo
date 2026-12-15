"use client";
import Link from "next/link";
import { useState } from "react";
import { AcquirerReconciliationSection } from "./AcquirerSection";
import { BankReconciliationSection } from "./BankSection";

export default function ReconciliationPage() {
  const [tab, setTab] = useState<"banco" | "adquirente">("banco");

  return (
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">Conciliação</h1>
        <Link href="/reconciliation/relatorio" className="btn-secondary text-sm">
          Relatório de erros para a equipe
        </Link>
      </div>

      <div className="flex gap-2">
        <button onClick={() => setTab("banco")} className={`rounded px-3 py-1.5 text-sm ${tab === "banco" ? "btn-brand" : "border hover:bg-zinc-50"}`}>
          Extrato bancário
        </button>
        <button
          onClick={() => setTab("adquirente")}
          className={`rounded px-3 py-1.5 text-sm ${tab === "adquirente" ? "btn-brand" : "border hover:bg-zinc-50"}`}
        >
          Cartão/Pix (adquirente)
        </button>
      </div>

      {tab === "banco" ? <BankReconciliationSection /> : <AcquirerReconciliationSection />}
    </div>
  );
}
