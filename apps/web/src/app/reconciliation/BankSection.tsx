"use client";
import { ErrorState } from "@/components/ui/States";
import { brl } from "@/lib/format";
import type { BankClassificationRule, BankImportResult, BankStatementLine, ChartOfAccount } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { AlertCircle, CheckCircle2, HelpCircle, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  classifyBankLine,
  createChartOfAccount,
  deleteBankImport,
  deleteBankRule,
  formatDateOnly,
  getBankImport,
  getBankLineCandidates,
  linkBankLine,
  rematchBankImport,
  type BankLineCandidates,
  importBankStatement,
  listBankImports,
  listBankRules,
  listChartOfAccounts,
  unclassifyBankLine,
  type BankImportHistoryItem,
} from "@/lib/api";

const TRANSFER = "__transfer";
const NEW_CHART = "__new";
const OUT_GROUPS: [string, string][] = [
  ["cogs", "Mercadoria / fornecedor"],
  ["fixed_expense", "Despesa fixa (aluguel, luz, salários...)"],
  ["variable_expense", "Despesa variável (freelancer, limpeza, descartáveis...)"],
  ["sales_tax", "Impostos sobre vendas"],
  ["nonrecurring_expense", "Não recorrente (advogado, multa...)"],
  ["acquirer_fee", "Taxas de cartão"],
  ["owner_draw", "Pró-labore / gasto pessoal do dono"],
  ["loan_payment", "Empréstimo"],
];
const IN_GROUPS: [string, string][] = [
  ["revenue", "Receita"],
  ["owner_contribution", "Aporte do dono"],
  ["loan_received", "Empréstimo"],
];
const methodLabel = (m: string) => ({ debit: "Débito", credit: "Crédito", pix: "Pix" })[m] ?? m;

/** Trecho que identifica a linha nas próximas importações: o nome antes de " · ". */
function defaultPattern(description: string | null) {
  return (description ?? "").split(" · ")[0].trim().slice(0, 60);
}

/** Entrada que tem cara de venda (Pix de cliente, depósito da maquininha): espera o relatório da maquininha. */
function looksLikeSale(line: BankStatementLine) {
  const d = (line.description ?? "").toLowerCase();
  return line.amount > 0 && (d.includes("recebido") || d.includes("depósito") || d.includes("deposito") || d.startsWith("vendas"));
}

/** Sugestão de categoria pelo texto do extrato. */
function suggestChart(line: BankStatementLine, charts: ChartOfAccount[]) {
  const d = (line.description ?? "").toLowerCase();
  const byGroup = (g: string) => charts.find((c) => c.dreGroup === g)?.id;
  if (line.amount < 0 && d.includes("empr")) return byGroup("loan_payment") ?? "";
  return "";
}

export function BankReconciliationSection() {
  const [result, setResult] = useState<BankImportResult | null>(null);
  const [history, setHistory] = useState<BankImportHistoryItem[]>([]);
  const [charts, setCharts] = useState<ChartOfAccount[]>([]);
  const [rules, setRules] = useState<BankClassificationRule[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSales, setShowSales] = useState(false);
  const [rematchInfo, setRematchInfo] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listBankImports()
      .then(setHistory)
      .catch(() => {});
    listChartOfAccounts()
      .then((list) => setCharts(list.filter((c) => c.active)))
      .catch(() => {});
    listBankRules()
      .then(setRules)
      .catch(() => {});
  }, []);

  async function refresh(importId?: string) {
    const id = importId ?? result?.importId;
    if (id) {
      const fresh = await getBankImport(id);
      setResult((prev) => ({ ...fresh, skippedCount: prev?.importId === id ? prev.skippedCount : undefined }));
    }
    setHistory(await listBankImports());
    setRules(await listBankRules());
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setError(null);
    try {
      setResult(await importBankStatement(file));
      setHistory(await listBankImports());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar extrato");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleOpenHistory(id: string) {
    try {
      setRematchInfo(null);
      // Compra/conta lançada depois da importação: confere de novo antes de mostrar.
      const { matched } = await rematchBankImport(id).catch(() => ({ matched: 0 }));
      if (matched > 0) setRematchInfo(`${matched} linha(s) pendente(s) encontraram par agora (compra ou conta lançada depois).`);
      setResult(await getBankImport(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao abrir importação");
    }
  }

  async function handleDeleteImport(h: BankImportHistoryItem) {
    const ok = window.confirm(
      `Excluir a importação "${h.fileName ?? "sem nome"}"?\n\nTudo o que ela lançou é desfeito: despesas lançadas por ela são apagadas, baixas de contas estornadas e as vendas que ela conferiu voltam a ficar sem recebimento. As outras importações procuram par de novo.\n\nUse para arquivo repetido ou errado. Depois você pode importar de novo: o que já estiver em outra importação é pulado.`,
    );
    if (!ok) return;
    try {
      setError(null);
      const { matched } = await deleteBankImport(h.id);
      if (result?.importId === h.id) setResult(null);
      setRematchInfo(`Importação excluída.${matched > 0 ? ` ${matched} linha(s) de outras importações encontraram par agora.` : ""}`);
      setHistory(await listBankImports());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir importação");
    }
  }

  async function handleRematch() {
    if (!result) return;
    try {
      const { matched } = await rematchBankImport(result.importId);
      setRematchInfo(matched > 0 ? `${matched} linha(s) encontraram par agora.` : "Nenhuma linha nova encontrou par.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao procurar de novo");
    }
  }

  async function handleUndo(line: BankStatementLine) {
    const msg =
      line.matchKind === "payment"
        ? "Desfazer a conferência? Se a baixa foi feita pela conciliação ela é estornada (a conta volta a ficar em aberto) e a linha volta para pendente."
        : "Desfazer este lançamento? A conta criada a partir da linha é apagada e a linha volta para pendente.";
    if (!confirm(msg)) return;
    try {
      await unclassifyBankLine(line.id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao desfazer");
    }
  }

  async function handleDeleteRule(rule: BankClassificationRule) {
    if (!confirm(`Apagar a regra "${rule.pattern}"? O que já foi lançado continua.`)) return;
    try {
      await deleteBankRule(rule.id);
      setRules(await listBankRules());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao apagar regra");
    }
  }

  const lines = result?.lines ?? [];
  const pending = lines.filter((l) => l.status === "unmatched");
  const pendingSales = pending.filter(looksLikeSale);
  const toLaunch = pending.filter((l) => !looksLikeSale(l));
  const launched = lines.filter((l) => l.matchKind === "created" || l.matchKind === "transfer");
  const pixSales = lines.filter((l) => l.matchKind === "pix_sale");
  const settled = lines.filter((l) => l.matchKind === "payment" || l.matchKind === "pix_sale");

  return (
    <div className="space-y-6">
      <div className="card space-y-3 p-5">
        <h2 className="font-medium">Importar extrato</h2>
        <p className="text-sm text-zinc-500">
          Envie o extrato da conta onde o dinheiro cai e de onde saem os pagamentos (de preferência o <strong>OFX</strong> do app da
          InfinitePay — reimportar não duplica). O sistema confere sozinho: entradas com as vendas da maquininha, saídas com
          contas já pagas e <strong>dá baixa nas contas a pagar em aberto</strong> do mesmo valor. O que sobrar você lança com um
          clique — e pode pedir para o sistema lembrar.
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
              <CheckCircle2 size={15} /> {lines.length - pending.length} de {lines.length} linhas conferidas.
            </p>
            {result.acquirerReceipts.bankLines > 0 && (
              <p className="flex items-center gap-1.5 text-sm text-green-700">
                <CheckCircle2 size={15} /> Recebimentos da maquininha: {brl(result.acquirerReceipts.amount)} em{" "}
                {result.acquirerReceipts.bankLines} entrada(s), cobrindo {result.acquirerReceipts.sales} venda(s).
              </p>
            )}
            {settled.length > 0 && (
              <p className="flex items-center gap-1.5 text-sm text-green-700">
                <CheckCircle2 size={15} />{" "}
                {settled.length - pixSales.length > 0 && <>{settled.length - pixSales.length} conta(s) do financeiro conferidas/baixadas pelo extrato. </>}
                {pixSales.length > 0 && (
                  <>
                    {pixSales.length} Pix pago(s) direto na chave da conta conferido(s) com a venda Pix do caixa (
                    {brl(pixSales.reduce((t, l) => t + l.amount, 0))}).
                  </>
                )}
              </p>
            )}
            {launched.length > 0 && (
              <p className="flex items-center gap-1.5 text-sm text-green-700">
                <CheckCircle2 size={15} /> {launched.length} lançada(s) a partir do extrato (à mão ou por regra).
              </p>
            )}
            {rematchInfo && <p className="text-sm text-green-700">{rematchInfo}</p>}
            {pending.length > 0 && (
              <button onClick={handleRematch} className="text-xs text-blue-700 hover:underline">
                Lançou compras/contas depois de importar? Procurar de novo
              </button>
            )}
            {(result.skippedCount ?? 0) > 0 && (
              <p className="text-sm text-zinc-500">{result.skippedCount} linha(s) já tinham sido importadas antes e foram puladas.</p>
            )}
            {pending.length > 0 ? (
              <p className="text-sm text-amber-700">
                {toLaunch.length > 0 && <>Faltam {toLaunch.length} linha(s) para lançar (abaixo). </>}
                {pendingSales.length > 0 && (
                  <>
                    {pendingSales.length} entrada(s) de venda esperando o relatório da maquininha ({brl(pendingSales.reduce((t, l) => t + l.amount, 0))}).
                  </>
                )}
              </p>
            ) : (
              <p className="text-sm font-medium text-green-700">Extrato 100% conciliado.</p>
            )}
          </motion.div>

          {toLaunch.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
                <AlertCircle size={15} /> No extrato, sem nada no sistema — lance cada uma
              </h3>
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-zinc-500">
                <li>
                  <strong>Saída</strong>: fornecedor, conta (luz, aluguel), empréstimo, gasto pessoal (vira <em>pró-labore</em>, fora do
                  lucro no DRE) ou transferência para outra conta sua.
                </li>
                <li>
                  <strong>Entrada</strong> que não é venda: aporte seu, empréstimo recebido, outra receita ou transferência.
                </li>
                <li>
                  Marque <strong>Lembrar</strong> para o que se repete (ex.: Empréstimo Inteligente, TotalPass): da próxima vez entra
                  sozinho.
                </li>
              </ul>
              <div className="space-y-2">
                {toLaunch.map((l) => (
                  <PendingLine key={l.id} line={l} charts={charts} onDone={() => refresh()} onChartCreated={(c) => setCharts((prev) => [...prev, c])} />
                ))}
              </div>
            </motion.div>
          )}

          {pendingSales.length > 0 && (
            <div className="card space-y-3 p-5">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-600">
                <HelpCircle size={15} /> Entradas de venda esperando o relatório da maquininha ({pendingSales.length})
              </h3>
              <p className="text-sm text-zinc-500">
                Pix de clientes e &quot;Depósito de vendas&quot; sem venda correspondente: nem no relatório da maquininha nem uma venda
                Pix do mesmo valor no caixa naquele dia. Pode ser: relatório da maquininha desses dias ainda não importado; venda
                lançada no caixa com outro valor ou como dinheiro/cartão; Pix que não é venda (você mesmo mandou de outra conta,
                aporte, reembolso) — esse lance aqui.
              </p>
              <button onClick={() => setShowSales((v) => !v)} className="text-xs text-blue-700 hover:underline">
                {showSales ? "esconder" : "mostrar as entradas"}
              </button>
              {showSales && (
                <div className="space-y-2">
                  {pendingSales.map((l) => (
                    <PendingLine key={l.id} line={l} charts={charts} onDone={() => refresh()} onChartCreated={(c) => setCharts((prev) => [...prev, c])} />
                  ))}
                </div>
              )}
            </div>
          )}

          {result.acquirerPending.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-700">
                <AlertCircle size={15} /> Vendas da maquininha que já deviam ter caído e não aparecem no extrato
              </h3>
              <p className="text-sm text-zinc-500">
                Total pendente: <strong>{brl(result.acquirerPending.reduce((t, p) => t + p.netAmount, 0))}</strong> (líquido). Confira
                no app da InfinitePay se o repasse está agendado ou bloqueado; se a previsão for de outro dia, importe o extrato desse
                dia também.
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
            </motion.div>
          )}

          {settled.length > 0 && (
            <div className="card space-y-3 p-5">
              <h3 className="text-sm font-semibold">Conferidas com vendas Pix do caixa, compras e contas já lançadas ({settled.length})</h3>
              {pixSales.length > 0 && (
                <p className="text-xs text-zinc-500">
                  &quot;Venda Pix no caixa&quot; = Pix pago direto na chave/QR da conta (não passa pela maquininha, por isso não vem no
                  relatório dela): conferido com a venda Pix do mesmo valor no caixa, no mesmo dia. Se estiver errado, desfaça.
                </p>
              )}
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <tbody>
                    {settled.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateOnly(l.postedAt)}</td>
                        <td className="px-3 py-2 text-zinc-500">{l.description ?? "—"}</td>
                        <td className={`px-3 py-2 whitespace-nowrap font-medium ${l.amount < 0 ? "text-red-700" : "text-green-800"}`}>{brl(l.amount)}</td>
                        <td className="px-3 py-2">{l.classificationLabel ?? "—"}</td>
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

          {launched.length > 0 && (
            <div className="card space-y-3 p-5">
              <h3 className="text-sm font-semibold">Lançadas a partir do extrato</h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <tbody>
                    {launched.map((l) => (
                      <tr key={l.id} className="border-b last:border-0">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateOnly(l.postedAt)}</td>
                        <td className="px-3 py-2 text-zinc-500">{l.description ?? "—"}</td>
                        <td className={`px-3 py-2 whitespace-nowrap font-medium ${l.amount < 0 ? "text-red-700" : "text-green-800"}`}>{brl(l.amount)}</td>
                        <td className="px-3 py-2">{l.matchKind === "transfer" ? "Transferência entre contas" : (l.classificationLabel ?? "—")}</td>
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

          {result.unmatchedSystemPayments.length > 0 && (
            <motion.div className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-600">
                <HelpCircle size={15} /> Pagos no sistema, mas não aparecem no extrato
              </h3>
              <p className="text-sm text-zinc-500">
                Pagos em dinheiro do caixa/cofre (normal, não passam pelo banco) ou por outra conta. Se deviam ter saído desta conta,
                confira a data e o valor.
              </p>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-zinc-50 text-left">
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Contraparte</th>
                      <th className="px-3 py-2">Valor</th>
                      <th className="px-3 py-2">Método</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.unmatchedSystemPayments.map((p) => (
                      <tr key={p.transactionId} className="border-b last:border-0">
                        <td className="px-3 py-2">{new Date(p.paidAt).toLocaleDateString("pt-BR")}</td>
                        <td className="px-3 py-2">{p.counterpartyName ?? "—"}</td>
                        <td className="px-3 py-2 font-medium">{brl(p.amount)}</td>
                        <td className="px-3 py-2 text-zinc-500">{p.method ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}
        </>
      )}

      {rules.length > 0 && (
        <div className="card space-y-3 p-5">
          <h3 className="text-sm font-semibold">Regras lembradas (lançam sozinhas nas próximas importações)</h3>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-3 py-2">
                      {r.direction === "out" ? "Saída" : "Entrada"} com &quot;<strong>{r.pattern}</strong>&quot;
                    </td>
                    <td className="px-3 py-2 text-zinc-600">→ {r.chartOfAccountName ?? "Transferência entre contas"}</td>
                    <td className="px-3 py-2 text-right">
                      <button onClick={() => handleDeleteRule(r)} className="text-zinc-400 hover:text-red-700" title="Apagar regra">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!result && rematchInfo && <p className="text-sm text-green-700">{rematchInfo}</p>}
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Arquivo</th>
              <th className="px-3 py-2">Importado em</th>
              <th className="px-3 py-2">Conferidas</th>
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
                  <button onClick={() => handleDeleteImport(h)} className="ml-3 text-xs text-red-600 hover:underline">
                    excluir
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

function PendingLine({
  line,
  charts,
  onDone,
  onChartCreated,
}: {
  line: BankStatementLine;
  charts: ChartOfAccount[];
  onDone: () => Promise<void>;
  onChartCreated: (c: ChartOfAccount) => void;
}) {
  const [newName, setNewName] = useState("");
  const [newGroup, setNewGroup] = useState(line.amount < 0 ? "variable_expense" : "revenue");
  const isOut = line.amount < 0;
  const [choice, setChoice] = useState(() => suggestChart(line, charts));
  const [description, setDescription] = useState(line.description ?? "");
  const [remember, setRemember] = useState(isOut && !(line.description ?? "").toLowerCase().startsWith("pix "));
  const [pattern, setPattern] = useState(defaultPattern(line.description));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const groups = isOut ? OUT_GROUPS : IN_GROUPS;
  const current = choice || suggestChart(line, charts);
  const [linking, setLinking] = useState(false);
  const [cands, setCands] = useState<BankLineCandidates | null>(null);

  async function openLinking() {
    setLinking((v) => !v);
    if (!cands) {
      try {
        setCands(await getBankLineCandidates(line.id));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao buscar contas");
      }
    }
  }

  async function link(body: { accountId?: string; transactionId?: string }, label: string) {
    if (!confirm(`Ligar esta linha de ${brl(line.amount)} a "${label}"?`)) return;
    setBusy(true);
    setError(null);
    try {
      await linkBankLine(line.id, body);
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao ligar");
      setBusy(false);
    }
  }

  async function createChart() {
    if (newName.trim().length < 2) {
      setError("Dê um nome para a categoria (ex.: Gás, Segurança).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const c = await createChartOfAccount({ name: newName.trim(), dreGroup: newGroup as ChartOfAccount["dreGroup"] });
      onChartCreated(c);
      setChoice(c.id);
      setNewName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível criar a categoria");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!current || current === NEW_CHART) {
      setError("Escolha o que é esta linha.");
      return;
    }
    if (remember && pattern.trim().length < 3) {
      setError("Para lembrar, informe um trecho da descrição com pelo menos 3 letras.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await classifyBankLine(line.id, {
        chartOfAccountId: current === TRANSFER ? undefined : current,
        transfer: current === TRANSFER,
        description: description.trim() || undefined,
        rememberPattern: remember ? pattern.trim() : undefined,
      });
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao lançar");
      setBusy(false);
    }
  }

  return (
    <div className={`space-y-2 rounded-lg border p-3 text-sm ${isOut ? "bg-red-50/40" : "bg-green-50/40"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="whitespace-nowrap font-medium">{formatDateOnly(line.postedAt)}</span>
        <span className="flex-1 text-zinc-600">{line.description ?? "Sem descrição"}</span>
        <span className={`font-semibold ${isOut ? "text-red-700" : "text-green-800"}`}>{brl(line.amount)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={current} onChange={(e) => setChoice(e.target.value)} className="rounded border px-2 py-1.5 text-sm">
          <option value="">{isOut ? "O que foi esta saída?" : "O que foi esta entrada?"}</option>
          {groups.map(([g, label]) => {
            const opts = charts.filter((c) => c.dreGroup === g);
            if (opts.length === 0) return null;
            return (
              <optgroup key={g} label={label}>
                {opts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
          <option value={TRANSFER}>Transferência entre minhas contas (não lança)</option>
          <option value={NEW_CHART}>+ Criar categoria nova...</option>
        </select>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Descrição"
          className="min-w-[200px] flex-1 rounded border px-2 py-1.5 text-sm"
        />
        <button disabled={busy} onClick={submit} className="btn-brand text-xs">
          {busy ? "Lançando..." : "Lançar"}
        </button>
      </div>
      <button type="button" onClick={openLinking} className="text-xs text-blue-700 hover:underline">
        {linking ? "fechar" : isOut ? "É uma compra ou conta já lançada no sistema? Ligar a ela" : "É uma conta a receber já lançada? Ligar a ela"}
      </button>
      {linking && (
        <div className="space-y-2 rounded border bg-white p-2 text-xs">
          {!cands && <p className="text-zinc-500">Buscando...</p>}
          {cands && cands.payments.length === 0 && cands.openAccounts.length === 0 && (
            <p className="text-zinc-500">
              Nenhuma conta em aberto {isOut ? "a pagar" : "a receber"}. Se é compra, lance a nota em Compras (a prazo) e depois clique em
              &quot;Procurar de novo&quot;.
            </p>
          )}
          {cands && cands.payments.length > 0 && (
            <div>
              <p className="mb-1 font-semibold text-zinc-600">Pagamentos já lançados com o mesmo valor (só conferir)</p>
              {cands.payments.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={busy}
                  onClick={() => link({ transactionId: p.id }, p.name ?? p.description ?? "pagamento")}
                  className="flex w-full justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-zinc-50"
                >
                  <span>
                    {p.name ?? p.description ?? "—"} <span className="text-zinc-400">· pago em {formatDateOnly(p.paidAt)}</span>
                  </span>
                  <span className="font-medium">{brl(p.amount)}</span>
                </button>
              ))}
            </div>
          )}
          {cands && cands.openAccounts.length > 0 && (
            <div>
              <p className="mb-1 font-semibold text-zinc-600">Contas em aberto (dá baixa com o valor desta linha)</p>
              {cands.openAccounts.map((a) => {
                const exact = Math.abs(a.remaining - Math.abs(line.amount)) < 0.01;
                return (
                  <button
                    key={a.id}
                    type="button"
                    disabled={busy}
                    onClick={() => link({ accountId: a.id }, a.name ?? a.description ?? "conta")}
                    className={`flex w-full justify-between gap-2 rounded px-2 py-1.5 text-left hover:bg-zinc-50 ${exact ? "bg-green-50" : ""}`}
                  >
                    <span>
                      {a.name ?? a.description ?? "—"}
                      {a.invoice && <span className="text-zinc-400"> · nota {a.invoice}</span>}
                      <span className="text-zinc-400"> · vence {formatDateOnly(a.dueDate)}</span>
                      {exact && <span className="ml-1 font-semibold text-green-700">valor igual</span>}
                    </span>
                    <span className="whitespace-nowrap">
                      falta <strong>{brl(a.remaining)}</strong>
                      {a.remaining !== a.amount && <span className="text-zinc-400"> de {brl(a.amount)}</span>}
                    </span>
                  </button>
                );
              })}
              <p className="mt-1 text-zinc-400">
                Valor diferente? Se a linha for menor, vira pagamento parcial (parcela); se for maior (juros), a conta fica paga.
              </p>
            </div>
          )}
        </div>
      )}
      {current === NEW_CHART && (
        <div className="flex flex-wrap items-center gap-2 rounded border bg-white p-2 text-xs">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nome da categoria (ex.: Gás, Segurança)"
            className="min-w-[200px] flex-1 rounded border px-2 py-1.5 text-sm"
          />
          <select value={newGroup} onChange={(e) => setNewGroup(e.target.value)} className="rounded border px-2 py-1.5 text-sm">
            {groups.map(([g, label]) => (
              <option key={g} value={g}>
                {label}
              </option>
            ))}
          </select>
          <button type="button" disabled={busy} onClick={createChart} className="btn-secondary text-xs">
            Criar
          </button>
        </div>
      )}
      <label className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Lembrar: sempre que {isOut ? "sair" : "entrar"} algo com
        <input
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          disabled={!remember}
          className="w-56 rounded border px-2 py-1 text-xs disabled:bg-zinc-100"
        />
        lançar igual.
      </label>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
