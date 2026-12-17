"use client";
import { ErrorState } from "@/components/ui/States";
import { brl } from "@/lib/format";
import type { AcquirerMatchCandidate, AcquirerSettlementImportResult, AcquirerSettlementLine } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertCircle, CheckCircle2, HelpCircle, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  fixAcquirerSaleFees,
  formatDateOnly,
  getAcquirerImport,
  getAcquirerLineCandidates,
  importAcquirerSettlement,
  listAcquirerImports,
  resolveAcquirerLine,
  undoAcquirerLine,
  type AcquirerImportHistoryItem,
} from "@/lib/api";

const SETTLEMENT_DAYS_LABEL: Record<number, string> = { 0: "D+0", 1: "D+1", 2: "D+2" };
const METHOD_LABEL: Record<string, string> = { debit: "Débito", credit: "Crédito", pix: "Pix", cash: "Dinheiro", on_account: "Fiado" };
const methodLabel = (m: string | null | undefined) => (m ? (METHOD_LABEL[m] ?? m) : "—");
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateTimeOf = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(2).replace(".", ",")}%` : "—");

/** Diferença de taxa (R$) a partir da qual a linha é destacada — abaixo disso é arredondamento. */
const FEE_TOLERANCE = 0.02;

export function AcquirerReconciliationSection() {
  const [result, setResult] = useState<AcquirerSettlementImportResult | null>(null);
  const [history, setHistory] = useState<AcquirerImportHistoryItem[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openLineId, setOpenLineId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshHistory() {
    try {
      setHistory(await listAcquirerImports());
    } catch {
      /* histórico é só conveniência — não bloqueia a tela se falhar */
    }
  }

  useEffect(() => {
    listAcquirerImports()
      .then(setHistory)
      .catch(() => {});
  }, []);

  async function reload() {
    if (!result) return;
    const fresh = await getAcquirerImport(result.importId);
    setResult({ ...fresh, skippedCount: result.skippedCount });
    await refreshHistory();
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setError(null);
    setOpenLineId(null);
    try {
      setResult(await importAcquirerSettlement(file));
      await refreshHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar extrato da maquininha");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleOpenHistory(id: string) {
    try {
      setOpenLineId(null);
      setResult(await getAcquirerImport(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao abrir importação");
    }
  }

  async function handleUndo(line: AcquirerSettlementLine) {
    if (!confirm("Desfazer a conferência desta linha? Ela volta para 'não encontrada'.")) return;
    try {
      await undoAcquirerLine(line.id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao desfazer");
    }
  }

  const lines = result?.lines ?? [];
  const unmatchedLines = lines.filter((l) => l.status === "unmatched");
  const manualLines = lines.filter((l) => l.status !== "unmatched" && (l.resolutionNote || l.status === "resolved"));
  const typicalDays = (() => {
    const counts = new Map<number, number>();
    for (const l of lines) if (l.settlementDays != null) counts.set(l.settlementDays, (counts.get(l.settlementDays) ?? 0) + 1);
    let best: number | null = null;
    let bestCount = 0;
    for (const [days, count] of counts)
      if (count > bestCount) {
        best = days;
        bestCount = count;
      }
    return best;
  })();
  const deviatingLines = typicalDays !== null ? lines.filter((l) => l.settlementDays !== null && l.settlementDays !== typicalDays) : [];

  return (
    <div className="space-y-6">
      <div className="card space-y-3 p-5">
        <h2 className="font-medium">Importar extrato da maquininha</h2>
        <p className="text-sm text-zinc-500">
          Envie o relatório de vendas da maquininha em <strong>CSV</strong> (InfinitePay: Pix, débito e crédito) — o sistema casa
          cada linha com a venda já registrada no caixa (por valor, data, forma e bandeira), compara a taxa cobrada com a
          cadastrada e mostra o que não bateu. Pode reimportar o mesmo período: o que já foi conferido não duplica. O arquivo
          OFX da maquininha não serve aqui (não traz bandeira nem forma).
        </p>
        <input ref={fileInputRef} type="file" accept=".csv" onChange={handleFileSelected} disabled={importing} />
        {importing && <p className="text-sm text-zinc-500">Processando extrato...</p>}
      </div>

      {error && <ErrorState message={error} compact />}

      {result && (
        <>
          <motion.div className="card space-y-2 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <h2 className="font-medium">Resultado — {result.fileName ?? "extrato"}</h2>
            <p className="flex items-center gap-1.5 text-sm text-green-700">
              <CheckCircle2 size={15} /> {result.matchedCount} de {lines.length} vendas da maquininha conferidas com o caixa.
            </p>
            {result.skippedCount > 0 && (
              <p className="text-sm text-zinc-500">
                {result.skippedCount} venda(s) do arquivo já tinham sido conferidas numa importação anterior e foram puladas.
              </p>
            )}
            {unmatchedLines.length === 0 && result.unmatchedSalePayments.length === 0 ? (
              <p className="text-sm font-medium text-green-700">Tudo bateu: maquininha e caixa conferem nesse período.</p>
            ) : (
              <p className="text-sm text-amber-700">
                Pendências: {unmatchedLines.length} na maquininha sem venda no caixa · {result.unmatchedSalePayments.length} no
                caixa sem a maquininha.
              </p>
            )}
            {typicalDays !== null && (
              <p className="text-sm text-zinc-500">
                Prazo mais comum neste lote: <strong>{SETTLEMENT_DAYS_LABEL[typicalDays] ?? `D+${typicalDays}`}</strong>
                {deviatingLines.length > 0 && ` — ${deviatingLines.length} venda(s) fugiram desse prazo (veja abaixo).`}
              </p>
            )}
          </motion.div>

          <FeeComparison
            lines={lines}
            onFix={async () => {
              const r = await fixAcquirerSaleFees(result.importId);
              await reload();
              return r.fixed;
            }}
          />

          {unmatchedLines.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
                <AlertCircle size={15} /> Na maquininha, mas não encontrado no caixa
              </h3>
              <p className="text-sm text-zinc-500">
                Clique em <strong>Procurar a venda</strong>: o sistema lista as vendas do caixa daquele dia ainda sem par, com o mesmo
                valor primeiro (inclusive as lançadas em dinheiro ou outra forma por engano). Achou? Clique em{" "}
                <strong>É esta venda</strong>. Não existe venda no caixa? Escreva o motivo e marque como conferida — e confira o
                estoque do que foi vendido, porque saiu sem baixa.
              </p>
              <div className="space-y-2">
                {unmatchedLines.map((l) => (
                  <UnmatchedLine
                    key={l.id}
                    line={l}
                    open={openLineId === l.id}
                    onToggle={() => setOpenLineId(openLineId === l.id ? null : l.id)}
                    onResolved={async () => {
                      setOpenLineId(null);
                      await reload();
                    }}
                  />
                ))}
              </div>
            </motion.div>
          )}

          {result.unmatchedSalePayments.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
                <AlertCircle size={15} /> No caixa como cartão/Pix, mas não aparece na maquininha
              </h3>
              <p className="text-sm text-zinc-500">
                Causas comuns: o cliente pagou em dinheiro e a atendente marcou cartão/Pix; a venda foi cancelada na maquininha; o
                Pix caiu direto na conta (fora da maquininha); ou foi passada em outra maquininha. Se a linha correspondente aparecer
                acima, ligue as duas por lá.
              </p>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-zinc-50 text-left">
                      <th className="px-3 py-2">Quando</th>
                      <th className="px-3 py-2">Forma</th>
                      <th className="px-3 py-2">Valor</th>
                      <th className="px-3 py-2">Atendente</th>
                      <th className="px-3 py-2">Itens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.unmatchedSalePayments.map((p) => (
                      <tr key={p.salePaymentId} className="border-b last:border-0 bg-amber-50">
                        <td className="px-3 py-2 whitespace-nowrap">{dateTimeOf(p.closedAt)}</td>
                        <td className="px-3 py-2 text-zinc-500">
                          {methodLabel(p.method)}
                          {p.cardBrand ? ` · ${p.cardBrand}` : ""}
                        </td>
                        <td className="px-3 py-2 font-medium">{brl(p.amount)}</td>
                        <td className="px-3 py-2 text-zinc-500">{p.employeeName ?? "—"}</td>
                        <td className="px-3 py-2 text-xs text-zinc-500">{p.itemsLabel ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}

          {manualLines.length > 0 && (
            <div className="card space-y-3 p-5">
              <h3 className="text-sm font-semibold">Conferidas à mão</h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <tbody>
                    {manualLines.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="px-3 py-2 whitespace-nowrap">
                          {formatDateOnly(l.saleDate)} {l.saleTime}
                        </td>
                        <td className="px-3 py-2 text-zinc-500">
                          {methodLabel(l.paymentType)} {brl(l.grossAmount)}
                        </td>
                        <td className="px-3 py-2 text-zinc-500">
                          {l.status === "matched" ? `Ligada à venda (${methodLabel(l.systemMethod)} no caixa)` : "Sem venda no caixa"}
                          {l.resolutionNote ? ` — ${l.resolutionNote}` : ""}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button onClick={() => handleUndo(l)} className="text-xs text-blue-700 hover:underline">
                            desfazer
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {deviatingLines.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
                <AlertCircle size={15} /> Fora do prazo de depósito esperado
              </h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-zinc-50 text-left">
                      <th className="px-3 py-2">Data da venda</th>
                      <th className="px-3 py-2">Depósito</th>
                      <th className="px-3 py-2">Prazo</th>
                      <th className="px-3 py-2">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deviatingLines.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="px-3 py-2">{formatDateOnly(l.saleDate)}</td>
                        <td className="px-3 py-2 text-zinc-500">{l.depositDate ? formatDateOnly(l.depositDate) : "pendente"}</td>
                        <td className="px-3 py-2 font-medium text-amber-700">
                          {l.settlementDays !== null ? (SETTLEMENT_DAYS_LABEL[l.settlementDays] ?? `D+${l.settlementDays}`) : "—"}
                        </td>
                        <td className="px-3 py-2">{brl(l.grossAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}

          <div className="card overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-zinc-50 text-left">
                  <th className="px-3 py-2">Data da venda</th>
                  <th className="px-3 py-2">Forma</th>
                  <th className="px-3 py-2">Bruto</th>
                  <th className="px-3 py-2">Líquido</th>
                  <th className="px-3 py-2">Taxa cobrada</th>
                  <th className="px-3 py-2">Taxa cadastrada</th>
                  <th className="px-3 py-2">Recebido no banco</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const feeOff = l.feeExpected !== null && Math.abs(l.feeCharged - l.feeExpected) > FEE_TOLERANCE;
                  return (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="px-3 py-2 whitespace-nowrap">
                        {formatDateOnly(l.saleDate)} {l.saleTime}
                      </td>
                      <td className="px-3 py-2 text-zinc-500">
                        {methodWithInstallments(l)}
                        {l.cardBrand ? ` · ${l.cardBrand}` : ""}
                      </td>
                      <td className="px-3 py-2">{brl(l.grossAmount)}</td>
                      <td className="px-3 py-2 text-zinc-500">{brl(l.netAmount)}</td>
                      <td className={`px-3 py-2 ${feeOff ? "font-medium text-red-700" : "text-zinc-500"}`}>{brl(l.feeCharged)}</td>
                      <td className="px-3 py-2 text-zinc-500">{l.feeExpected !== null ? brl(l.feeExpected) : "—"}</td>
                      <td className={`px-3 py-2 ${l.receivedOn ? "text-green-700" : "text-zinc-400"}`}>
                        {l.receivedOn ? formatDateOnly(l.receivedOn) : "aguardando extrato"}
                      </td>
                      <td className="px-3 py-2">
                        {l.status === "matched" ? (
                          <span className="flex items-center gap-1 text-xs text-green-700">
                            <CheckCircle2 size={13} /> {l.resolutionNote ? "ligada à mão" : "conciliado"}
                          </span>
                        ) : l.status === "resolved" ? (
                          <span className="flex items-center gap-1 text-xs text-zinc-600">
                            <CheckCircle2 size={13} /> conferida sem venda
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-xs text-amber-700">
                            <HelpCircle size={13} /> não encontrado
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Arquivo</th>
              <th className="px-3 py-2">Importado em</th>
              <th className="px-3 py-2">Conferidos</th>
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
                <td className={`px-3 py-2 ${h.matchedCount < h.lineCount ? "text-amber-700" : "text-zinc-500"}`}>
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

/** Rótulo da forma com parcelas: "Crédito parcelado (3x)". */
function methodWithInstallments(l: AcquirerSettlementLine) {
  if (l.paymentType === "credit" && (l.installments ?? 1) > 1) return `Crédito parcelado (${l.installments}x)`;
  return methodLabel(l.paymentType);
}

/**
 * Taxa que a maquininha cobrou x taxa cadastrada HOJE no painel (pela forma,
 * bandeira e parcelas do relatório). E, à parte, as vendas em que o caixa
 * guardou outra taxa (feitas antes de cadastrar, bandeira trocada...).
 */
function FeeComparison({ lines, onFix }: { lines: AcquirerSettlementLine[]; onFix: () => Promise<number> }) {
  const [fixing, setFixing] = useState(false);
  const [fixedMsg, setFixedMsg] = useState<string | null>(null);
  const groups = new Map<string, { label: string; count: number; gross: number; charged: number; expected: number }>();
  const noRule = new Map<string, number>();
  for (const l of lines) {
    const label = `${methodWithInstallments(l)}${l.cardBrand ? ` · ${l.cardBrand}` : ""}`;
    if (l.feeExpected === null) {
      if (l.feeCharged > 0.005) noRule.set(label, (noRule.get(label) ?? 0) + 1);
      continue;
    }
    const key = label;
    const g = groups.get(key) ?? { label, count: 0, gross: 0, charged: 0, expected: 0 };
    g.count++;
    g.gross += l.grossAmount;
    g.charged += l.feeCharged;
    g.expected += l.feeExpected;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => b.gross - a.gross);
  if (rows.length === 0) return null;
  const total = rows.reduce((t, r) => ({ gross: t.gross + r.gross, charged: t.charged + r.charged, expected: t.expected + r.expected }), {
    gross: 0,
    charged: 0,
    expected: 0,
  });
  const diff = total.charged - total.expected;
  const noRules = total.expected < 0.005 && total.charged > 0.005;
  // Vendas conferidas em que o caixa guardou taxa diferente da cobrada.
  const staleSales = lines.filter(
    (l) =>
      l.matchedSalePaymentId &&
      l.feeSystem != null &&
      (!l.systemMethod || l.systemMethod === l.paymentType) &&
      Math.abs(l.feeSystem - l.feeCharged) > FEE_TOLERANCE,
  );
  const staleDiff = staleSales.reduce((t, l) => t + (l.feeCharged - (l.feeSystem ?? 0)), 0);

  async function fix() {
    setFixing(true);
    try {
      const n = await onFix();
      setFixedMsg(`${n} venda(s) corrigidas com a taxa real da maquininha. O DRE já mostra o desconto certo.`);
    } catch (err) {
      setFixedMsg(err instanceof Error ? err.message : "Não foi possível corrigir");
    } finally {
      setFixing(false);
    }
  }

  return (
    <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
      <h3 className="text-sm font-semibold">Taxas: cobrado pela maquininha x cadastrado no painel hoje</h3>
      <p className="text-xs text-zinc-500">
        Compara com as taxas de <strong>Configurações → Adquirentes</strong> como estão agora, pela forma, bandeira e parcelas que
        a própria maquininha informa.
      </p>
      {noRule.size > 0 && (
        <p className="flex items-start gap-1.5 text-sm text-amber-700">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <span>
            Sem taxa cadastrada para:{" "}
            {[...noRule.entries()].map(([k, n]) => `${k} (${n})`).join(", ")}. Cadastre em Configurações → Adquirentes (crédito
            parcelado e cada bandeira têm taxa própria).
          </span>
        </p>
      )}
      {noRules ? (
        <p className="flex items-center gap-1.5 text-sm text-red-700">
          <AlertCircle size={15} /> Nenhuma taxa cadastrada bate com essas vendas. Cadastre em Configurações → Adquirentes.
        </p>
      ) : Math.abs(diff) > FEE_TOLERANCE ? (
        <p className={`flex items-center gap-1.5 text-sm ${diff > 0 ? "text-red-700" : "text-amber-700"}`}>
          <AlertCircle size={15} /> A maquininha cobrou {brl(Math.abs(diff))} {diff > 0 ? "a mais" : "a menos"} do que o cadastrado.
          {diff > 0 ? " Confira o plano/taxa com a InfinitePay ou ajuste a taxa em Configurações financeiras." : " Ajuste a taxa em Configurações financeiras."}
        </p>
      ) : (
        <p className="flex items-center gap-1.5 text-sm text-green-700">
          <CheckCircle2 size={15} /> As taxas cobradas batem com as cadastradas.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Forma</th>
              <th className="px-3 py-2">Vendas</th>
              <th className="px-3 py-2">Bruto</th>
              <th className="px-3 py-2">Taxa cobrada</th>
              <th className="px-3 py-2">Taxa cadastrada</th>
              <th className="px-3 py-2">Diferença</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const d = r.charged - r.expected;
              return (
                <tr key={r.label} className="border-b last:border-0">
                  <td className="px-3 py-2">{r.label}</td>
                  <td className="px-3 py-2 text-zinc-500">{r.count}</td>
                  <td className="px-3 py-2">{brl(r.gross)}</td>
                  <td className="px-3 py-2">
                    {brl(r.charged)} <span className="text-xs text-zinc-400">({pct(r.charged, r.gross)})</span>
                  </td>
                  <td className="px-3 py-2">
                    {brl(r.expected)} <span className="text-xs text-zinc-400">({pct(r.expected, r.gross)})</span>
                  </td>
                  <td className={`px-3 py-2 font-medium ${Math.abs(d) > FEE_TOLERANCE ? (d > 0 ? "text-red-700" : "text-amber-700") : "text-zinc-400"}`}>
                    {Math.abs(d) > FEE_TOLERANCE ? `${d > 0 ? "+" : "−"}${brl(Math.abs(d))}` : "ok"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {staleSales.length > 0 && (
        <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>
            Em <strong>{staleSales.length} venda(s)</strong> o caixa guardou uma taxa diferente da que a maquininha cobrou (
            {staleDiff >= 0 ? "a maquininha cobrou " : "o caixa guardou "}
            {brl(Math.abs(staleDiff))} a mais). Acontece com venda feita antes de cadastrar/mudar a taxa, crédito parcelado lançado
            como à vista ou bandeira errada no caixa. Por isso o DRE pode estar com o desconto da maquininha errado.
          </p>
          <button type="button" className="btn-secondary" disabled={fixing} onClick={fix}>
            {fixing ? "Corrigindo..." : "Corrigir essas vendas com a taxa real da maquininha"}
          </button>
          {fixedMsg && <p className="text-green-700">{fixedMsg}</p>}
        </div>
      )}
    </motion.div>
  );
}

function UnmatchedLine({
  line,
  open,
  onToggle,
  onResolved,
}: {
  line: AcquirerSettlementLine;
  open: boolean;
  onToggle: () => void;
  onResolved: () => Promise<void>;
}) {
  const [candidates, setCandidates] = useState<AcquirerMatchCandidate[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || candidates) return;
    getAcquirerLineCandidates(line.id)
      .then(setCandidates)
      .catch((err) => setError(err instanceof Error ? err.message : "Erro ao procurar vendas"));
  }, [open, candidates, line.id]);

  async function resolve(salePaymentId?: string) {
    if (!salePaymentId && !note.trim()) {
      setError("Escreva o motivo antes de marcar como conferida sem venda.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await resolveAcquirerLine(line.id, { salePaymentId, note: note.trim() || undefined });
      await onResolved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao conferir");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border bg-amber-50">
      <div className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
        <span className="font-medium">
          {formatDateOnly(line.saleDate)} {line.saleTime}
        </span>
        <span className="text-zinc-600">
          {methodLabel(line.paymentType)}
          {line.cardBrand ? ` · ${line.cardBrand}` : ""}
        </span>
        <span className="font-semibold">{brl(line.grossAmount)}</span>
        <button onClick={onToggle} className="ml-auto rounded border bg-white px-3 py-1 text-xs hover:bg-zinc-50">
          {open ? "Fechar" : "Procurar a venda"}
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t bg-white px-3 py-3">
          {error && <p className="text-sm text-red-700">{error}</p>}
          {!candidates && !error && <p className="text-sm text-zinc-500">Procurando vendas do caixa...</p>}
          {candidates && candidates.length === 0 && (
            <p className="text-sm text-zinc-500">Nenhuma venda do caixa sem par nesse dia (±1).</p>
          )}
          {candidates && candidates.length > 0 && (
            <div className="overflow-x-auto rounded border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-zinc-50 text-left">
                    <th className="px-2 py-1.5">Quando</th>
                    <th className="px-2 py-1.5">Forma no caixa</th>
                    <th className="px-2 py-1.5">Valor</th>
                    <th className="px-2 py-1.5">Atendente</th>
                    <th className="px-2 py-1.5">Itens</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((c) => (
                    <tr key={c.salePaymentId} className={`border-b last:border-0 ${c.sameAmount ? "bg-green-50" : ""}`}>
                      <td className="px-2 py-1.5 whitespace-nowrap">{dateTimeOf(c.closedAt)}</td>
                      <td className="px-2 py-1.5">
                        {methodLabel(c.method)}
                        {c.cardBrand ? ` · ${c.cardBrand}` : ""}
                        {c.method !== line.paymentType && <span className="ml-1 text-xs text-amber-700">(forma diferente)</span>}
                      </td>
                      <td className={`px-2 py-1.5 ${c.sameAmount ? "font-semibold text-green-800" : ""}`}>{brl(c.amount)}</td>
                      <td className="px-2 py-1.5 text-zinc-500">{c.employeeName ?? "—"}</td>
                      <td className="px-2 py-1.5 text-xs text-zinc-500">{c.itemsLabel ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          disabled={busy}
                          onClick={() => resolve(c.salePaymentId)}
                          className="whitespace-nowrap rounded border px-2 py-1 text-xs hover:bg-zinc-50"
                          title={`Venda às ${timeOf(c.closedAt)}`}
                        >
                          É esta venda
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Motivo / observação (ex.: passou na maquininha sem lançar no caixa)"
              className="min-w-[260px] flex-1 rounded border px-2 py-1.5 text-sm"
            />
            <button disabled={busy} onClick={() => resolve()} className="rounded border px-3 py-1.5 text-sm hover:bg-zinc-50">
              Conferida sem venda no caixa
            </button>
          </div>
          <p className="text-xs text-zinc-500">
            A observação também fica registrada quando você escolhe &quot;É esta venda&quot; (ex.: &quot;atendente marcou dinheiro&quot;).
          </p>
        </div>
      )}
    </div>
  );
}
