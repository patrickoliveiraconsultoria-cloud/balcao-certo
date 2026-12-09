"use client";
import { ErrorState } from "@/components/ui/States";
import { brl } from "@/lib/format";

import type { BankImportResult } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertCircle, CheckCircle2, HelpCircle, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AcquirerReconciliationSection } from "./AcquirerSection";
import {
  createExpenseFromBankLine,
  formatDateOnly,
  getBankImport,
  importBankStatement,
  listBankImports,
  type BankImportHistoryItem,
} from "@/lib/api";

export default function ReconciliationPage() {
  const [tab, setTab] = useState<"banco" | "adquirente">("banco");

  return (
    <div className="page">
      <h1 className="page-title">Conciliação</h1>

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

function BankReconciliationSection() {
  const [result, setResult] = useState<BankImportResult | null>(null);
  const [history, setHistory] = useState<BankImportHistoryItem[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creatingLineId, setCreatingLineId] = useState<string | null>(null);
  const [categoryByLine, setCategoryByLine] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshHistory() {
    try {
      setHistory(await listBankImports());
    } catch {
      /* histórico é só conveniência — não bloqueia a tela se falhar */
    }
  }

  useEffect(() => {
    refreshHistory();
  }, []);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setError(null);
    try {
      setResult(await importBankStatement(file));
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar extrato");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleOpenHistory(id: string) {
    try {
      setResult(await getBankImport(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao abrir importação");
    }
  }

  async function handleCreateExpense(lineId: string) {
    setCreatingLineId(lineId);
    setError(null);
    try {
      await createExpenseFromBankLine(lineId, {
        dreCategory: categoryByLine[lineId] || "fixed_expense",
        counterpartyType: "other",
      });
      if (result) setResult(await getBankImport(result.importId));
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar despesa a partir da linha");
    } finally {
      setCreatingLineId(null);
    }
  }

  const unmatchedPaymentLines = result?.lines.filter((l) => l.status === "unmatched" && l.amount < 0) ?? [];
  const unmatchedIncomeLines = result?.lines.filter((l) => l.status === "unmatched" && l.amount > 0) ?? [];
  const methodLabel = (m: string) => ({ debit: "Débito", credit: "Crédito", pix: "Pix" })[m] ?? m;

  return (
    <div className="space-y-6">
      <div className="card space-y-3 p-5">
        <h2 className="font-medium">Importar extrato</h2>
        <p className="text-sm text-zinc-500">
          Envie o extrato da conta onde o dinheiro cai (OFX ou CSV do banco/InfinitePay). O sistema confere as{" "}
          <strong>saídas</strong> com as contas pagas no financeiro e as <strong>entradas</strong> com o líquido das vendas da
          maquininha (depósito por venda ou o total do dia/fim de semana). Importe antes o relatório da maquininha em Cartão/Pix,
          para as vendas estarem no sistema.
        </p>
        <input ref={fileInputRef} type="file" accept=".ofx,.csv,.xlsx,.xls" onChange={handleFileSelected} disabled={importing} />
        {importing && <p className="text-sm text-zinc-500">Processando extrato...</p>}
      </div>

      {error && <ErrorState message={error} compact />}

      {result && (
        <>
          <motion.div className="card space-y-2 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <h2 className="font-medium">Resultado — {result.fileName ?? "extrato"}</h2>
            <p className="flex items-center gap-1.5 text-sm text-green-700">
              <CheckCircle2 size={15} /> {result.matchedCount} de {result.lines.length} transações conciliadas automaticamente.
            </p>
            {result.acquirerReceipts.bankLines > 0 && (
              <p className="flex items-center gap-1.5 text-sm text-green-700">
                <CheckCircle2 size={15} /> Recebimentos da maquininha conferidos: {brl(result.acquirerReceipts.amount)} em{" "}
                {result.acquirerReceipts.bankLines} entrada(s), cobrindo {result.acquirerReceipts.sales} venda(s).
              </p>
            )}
            {(result.skippedCount ?? 0) > 0 && (
              <p className="text-sm text-zinc-500">{result.skippedCount} linha(s) já tinham sido importadas antes e foram puladas.</p>
            )}
          </motion.div>

          <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
              <AlertCircle size={15} /> Vendas da maquininha que já deviam ter caído e não aparecem no extrato
            </h3>
            {result.acquirerPending.length === 0 ? (
              <p className="py-4 text-center text-sm text-zinc-500">
                Nenhuma — tudo que a maquininha vendeu com previsão dentro deste extrato foi recebido.
              </p>
            ) : (
              <>
                <p className="text-sm text-zinc-500">
                  Total pendente: <strong>{brl(result.acquirerPending.reduce((t, p) => t + p.netAmount, 0))}</strong> (líquido).
                  Confira no app da InfinitePay se o repasse está agendado ou bloqueado; se a previsão for de outro dia, importe o
                  extrato desse dia também.
                </p>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-zinc-50 text-left">
                        <th className="px-3 py-2">Venda</th>
                        <th className="px-3 py-2">Forma</th>
                        <th className="px-3 py-2">Bruto</th>
                        <th className="px-3 py-2">Líquido</th>
                        <th className="px-3 py-2">Previsto para</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.acquirerPending.map((p) => (
                        <tr key={p.lineId} className="border-b last:border-0 bg-amber-50">
                          <td className="px-3 py-2 whitespace-nowrap">
                            {formatDateOnly(p.saleDate)} {p.saleTime}
                          </td>
                          <td className="px-3 py-2 text-zinc-500">
                            {methodLabel(p.paymentType)}
                            {p.cardBrand ? ` · ${p.cardBrand}` : ""}
                          </td>
                          <td className="px-3 py-2">{brl(p.grossAmount)}</td>
                          <td className="px-3 py-2 font-medium">{brl(p.netAmount)}</td>
                          <td className="px-3 py-2 text-zinc-500">{formatDateOnly(p.expectedDate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </motion.div>

          {unmatchedIncomeLines.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-600">
                <HelpCircle size={15} /> Entradas no extrato sem origem identificada
              </h3>
              <p className="text-sm text-zinc-500">
                Não batem com vendas da maquininha importadas. Podem ser Pix direto na conta (fora da maquininha), aporte do dono,
                transferência entre contas ou repasse de vendas cujo relatório ainda não foi importado em Cartão/Pix.
              </p>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <tbody>
                    {unmatchedIncomeLines.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateOnly(l.postedAt)}</td>
                        <td className="px-3 py-2 text-zinc-500">{l.description ?? "Sem descrição"}</td>
                        <td className="px-3 py-2 font-medium text-green-800">{brl(l.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}

          <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
              <AlertCircle size={15} /> Saídas no extrato, mas não encontradas no sistema
            </h3>
            {unmatchedPaymentLines.length === 0 ? (
              <p className="py-4 text-center text-sm text-zinc-500">Nenhuma pendência — tudo que saiu do banco já estava cadastrado.</p>
            ) : (
              <div className="space-y-2">
                {unmatchedPaymentLines.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded border bg-amber-50 p-3 text-sm">
                    <div>
                      <p className="font-medium">{l.description ?? "Sem descrição"}</p>
                      <p className="text-zinc-500">
                        {formatDateOnly(l.postedAt)} · {brl(Math.abs(l.amount))}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={categoryByLine[l.id] ?? "fixed_expense"}
                        onChange={(e) => setCategoryByLine((prev) => ({ ...prev, [l.id]: e.target.value }))}
                        className="rounded border px-2 py-1 text-xs"
                      >
                        <option value="fixed_expense">Custo fixo</option>
                        <option value="variable_expense">Custo variável</option>
                        <option value="cogs">CMV</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleCreateExpense(l.id)}
                        disabled={creatingLineId === l.id}
                        className="btn-brand text-xs"
                      >
                        {creatingLineId === l.id ? "Cadastrando..." : "Cadastrar despesa"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>

          <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-600">
              <HelpCircle size={15} /> Pagos no sistema, mas não aparecem no extrato
            </h3>
            {result.unmatchedSystemPayments.length === 0 ? (
              <p className="py-4 text-center text-sm text-zinc-500">Nenhuma pendência.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-zinc-50 text-left">
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Contraparte</th>
                      <th className="px-3 py-2">Categoria</th>
                      <th className="px-3 py-2">Valor</th>
                      <th className="px-3 py-2">Método</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.unmatchedSystemPayments.map((p) => (
                      <tr key={p.transactionId} className="border-b last:border-0">
                        <td className="px-3 py-2">{new Date(p.paidAt).toLocaleDateString("pt-BR")}</td>
                        <td className="px-3 py-2">{p.counterpartyName ?? "—"}</td>
                        <td className="px-3 py-2 text-zinc-500">{p.dreCategory}</td>
                        <td className="px-3 py-2 font-medium">{brl(p.amount)}</td>
                        <td className="px-3 py-2 text-zinc-500">{p.method ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        </>
      )}

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Arquivo</th>
              <th className="px-3 py-2">Importado em</th>
              <th className="px-3 py-2">Conciliados</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id} className="border-b last:border-0">
                <td className="px-3 py-2 flex items-center gap-1.5">
                  <Upload size={13} className="text-zinc-400" /> {h.fileName ?? "—"}
                </td>
                <td className="px-3 py-2 text-zinc-500">{new Date(h.importedAt).toLocaleString("pt-BR")}</td>
                <td className="px-3 py-2 text-zinc-500">
                  {h.matchedCount} / {h.lineCount}
                </td>
                <td className="px-3 py-2">
                  <button onClick={() => handleOpenHistory(h.id)} className="text-xs text-blue-700 hover:underline">
                    ver
                  </button>
                </td>
              </tr>
            ))}
            {history.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-zinc-400">
                  Nenhuma importação ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
