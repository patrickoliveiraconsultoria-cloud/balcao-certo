"use client";
import { PAYMENT_LABEL, SaleDetailView } from "@/components/sales/SaleDetailView";
import { ErrorState } from "@/components/ui/States";
import { getReconErrorReport, getSaleDetail, type ReconErrorReport, type ReconIssue, type ReconIssueKind, type SaleDetail } from "@/lib/api";
import { localISODate } from "@/lib/dates";
import { brl } from "@/lib/format";
import { ChevronDown, ChevronRight, Printer } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";

const KIND: Record<ReconIssueKind, { title: string; what: string; stock: string }> = {
  wrong_method: {
    title: "Forma de pagamento errada",
    what: "Passou na máquina numa forma e no caixa foi lançado em outra (ex.: cartão lançado como dinheiro ou Pix).",
    stock: "Não mexe no estoque.",
  },
  wrong_amount: {
    title: "Valor diferente",
    what: "A venda está na máquina e no caixa, mas com valores diferentes.",
    stock: "Não mexe no estoque (a não ser que falte item na venda).",
  },
  wrong_brand: {
    title: "Bandeira errada",
    what: "Mesma forma e valor, mas a bandeira do cartão (Visa, Master, Elo...) foi marcada errada. Muda só a taxa esperada.",
    stock: "Não mexe no estoque.",
  },
  system_only: {
    title: "Só no caixa (lançado cartão/Pix e não está na máquina)",
    what: "O caixa marcou cartão ou Pix, mas a máquina não tem essa venda. Ou foi pago em dinheiro (aí sobra dinheiro no fechamento), ou foi um Pix direto na conta, ou não foi recebido.",
    stock: "O estoque está certo (a venda foi lançada); o problema é só o dinheiro.",
  },
  machine_only: {
    title: "Só na máquina (passou e não lançou no caixa)",
    what: "Passou na máquina e não existe venda no caixa. Os produtos saíram sem registro.",
    stock: "Mexe no estoque: os produtos saíram e o sistema acha que ainda estão na prateleira.",
  },
  machine_pending: {
    title: "Na máquina, ainda sem conferir",
    what: "Linha da máquina que ainda não foi ligada a uma venda nem marcada como conferida na Conciliação.",
    stock: "Se for venda não lançada, mexe no estoque.",
  },
};
const ORDER: ReconIssueKind[] = ["wrong_method", "system_only", "machine_only", "machine_pending", "wrong_amount", "wrong_brand"];
const method = (m: string | null, b?: string | null) => (m ? `${PAYMENT_LABEL[m] ?? m}${b ? ` ${b}` : ""}` : "—");

/** Relatório da conciliação da maquininha para conversar com a equipe. */
export default function ReconReportPage() {
  const [from, setFrom] = useState(() => localISODate(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)));
  const [to, setTo] = useState(() => localISODate());
  const [data, setData] = useState<ReconErrorReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getReconErrorReport(from, to)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Erro ao carregar"));
    return () => {
      alive = false;
    };
  }, [from, to]);

  const t = data?.totals;
  const errors = t ? t.wrongMethod + t.wrongAmount + t.wrongBrand + t.machineOnly + t.systemOnly : 0;

  return (
    <div className="page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title">Relatório da conciliação da maquininha</h1>
        <div className="flex gap-2 print:hidden">
          <Link href="/reconciliation" className="btn-secondary text-sm">
            Voltar à Conciliação
          </Link>
          <button type="button" onClick={() => window.print()} className="btn-secondary flex items-center gap-1.5 text-sm">
            <Printer size={15} /> Imprimir
          </button>
        </div>
      </div>
      <p className="text-sm text-zinc-600">
        Depois de conciliar o extrato da maquininha com as vendas, este relatório mostra <strong>quantos erros</strong> houve,{" "}
        <strong>de que tipo</strong> e <strong>com quem</strong> — para conversar com a equipe. Conta só os dias que têm extrato
        da maquininha importado.
      </p>

      {error && <ErrorState message={error} compact />}

      <div className="card flex flex-wrap items-end gap-3 p-4 text-sm print:hidden">
        <label className="space-y-1">
          <span className="block text-xs text-zinc-500">De</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border px-2 py-1.5" />
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-zinc-500">Até</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border px-2 py-1.5" />
        </label>
        {data && <span className="text-xs text-zinc-500">{data.days.length} dia(s) com extrato da maquininha nesse período</span>}
      </div>

      {data && t && t.machineLines === 0 && (
        <p className="card p-4 text-sm text-zinc-600">Nenhum extrato da maquininha importado nesse período.</p>
      )}

      {data && t && t.machineLines > 0 && (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Tile label="Vendas na máquina" value={String(t.machineLines)} />
            <Tile label="Bateram certinho" value={String(t.ok)} hint={`${Math.round((t.ok / t.machineLines) * 100)}% das vendas`} good />
            <Tile label="Forma errada" value={String(t.wrongMethod)} danger={t.wrongMethod > 0} hint="cartão/Pix/dinheiro trocados" />
            <Tile
              label="Só no caixa"
              value={String(t.systemOnly)}
              danger={t.systemOnly > 0}
              hint={`${brl(t.systemOnlyAmount)}${t.systemOnlyLikelyCash ? ` · ${t.systemOnlyLikelyCash} parece dinheiro` : ""}`}
            />
            <Tile label="Só na máquina" value={String(t.machineOnly)} danger={t.machineOnly > 0} hint={`${brl(t.machineOnlyAmount)} sem venda no caixa`} />
            <Tile label="Valor ou bandeira" value={String(t.wrongAmount + t.wrongBrand)} hint={`${t.wrongAmount} valor · ${t.wrongBrand} bandeira`} />
          </div>

          {errors > 0 && data.byEmployee.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="section-title">Por funcionário</h2>
              <p className="text-xs text-zinc-500">
                &quot;Só na máquina&quot; não tem venda, então aparece no nome de quem fechou o turno daquele horário.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-zinc-500">
                      <th className="py-1.5 pr-3 font-medium">Funcionário</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Forma errada</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Só no caixa</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Só na máquina</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Valor</th>
                      <th className="py-1.5 text-right font-medium">Bandeira</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byEmployee.map((e) => (
                      <tr key={e.employeeName} className="border-t">
                        <td className="py-1.5 pr-3">{e.employeeName}</td>
                        <Num n={e.wrong_method} />
                        <Num n={e.system_only} />
                        <Num n={e.machine_only + e.machine_pending} />
                        <Num n={e.wrong_amount} />
                        <Num n={e.wrong_brand} last />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {data.shifts.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="section-title">Os erros batem com a sobra/falta do caixa?</h2>
              <p className="text-xs text-zinc-500">
                Se uma venda foi lançada como cartão/Pix mas paga em <strong>dinheiro</strong>, sobra dinheiro na gaveta no
                fechamento. Se passou cartão e foi lançado como dinheiro, falta. Aqui cada fechamento mostra a sobra/falta contada
                e quanto ela deveria ser só por causa desses erros.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-zinc-500">
                      <th className="py-1.5 pr-3 font-medium">Fechamento</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Sobra/falta de dinheiro</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Lançado cartão/Pix sem máquina</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Cartão lançado como dinheiro</th>
                      <th className="py-1.5 font-medium">Conclusão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.shifts.map((s) => (
                      <tr key={s.closingId} className="border-t align-top">
                        <td className="py-1.5 pr-3">
                          {new Date(s.closedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                          <span className="block text-xs text-zinc-500">
                            {s.terminalLabel} · {s.employeeName}
                          </span>
                        </td>
                        <td className={`py-1.5 pr-3 text-right tabular-nums ${diffColor(s.cashDifference)}`}>
                          {s.cashDifference == null ? "—" : signed(s.cashDifference)}
                        </td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{s.systemOnlyAmount ? `+${brl(s.systemOnlyAmount)}` : "—"}</td>
                        <td className="py-1.5 pr-3 text-right tabular-nums">{s.cardMarkedCash ? `−${brl(s.cardMarkedCash)}` : "—"}</td>
                        <td className="py-1.5 text-sm">{conclusion(s)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {ORDER.map((k) => {
            const rows = data.issues.filter((i) => i.kind === k);
            return rows.length ? <IssueList key={k} kind={k} rows={rows} /> : null;
          })}

          <section className="card space-y-1 p-4 text-sm text-zinc-600">
            <h2 className="section-title">E o estoque?</h2>
            <p>
              A conciliação mexe com <strong>dinheiro</strong>, não com produto. Forma de pagamento, valor ou bandeira errados{" "}
              <strong>não mudam o estoque</strong> — a venda foi lançada com os produtos certos.
            </p>
            <p>
              O que afeta o estoque é <strong>&quot;Só na máquina&quot;</strong>: passou no cartão e a venda não foi lançada, então os
              produtos saíram e o sistema acha que ainda estão na prateleira. Isso aparece depois como falta na contagem de
              estoque. Pergunte ao funcionário o que foi vendido e lance a venda (ou ajuste o estoque).
            </p>
          </section>
        </>
      )}
      {!data && !error && <p className="text-sm text-zinc-500">Carregando...</p>}
    </div>
  );
}

function conclusion(s: ReconErrorReport["shifts"][number]) {
  if (s.cashDifference == null) return <span className="text-zinc-500">fechamento sem contagem de dinheiro</span>;
  const u = s.unexplained ?? 0;
  if (s.expectedFromErrors === 0 && Math.abs(s.cashDifference) < 0.01) return <span className="text-green-700">ok</span>;
  if (Math.abs(u) < 1)
    return <span className="text-green-700">A sobra/falta é explicada pelos erros de forma de pagamento — o dinheiro foi recebido.</span>;
  if (s.systemOnlyAmount > 0 && s.cashDifference < s.systemOnlyAmount - 0.01)
    return (
      <span className="text-red-700">
        Faltam {brl(-u)} para explicar: parte do &quot;só no caixa&quot; não apareceu como sobra de dinheiro — confira Pix direto na conta ou
        se foi recebido.
      </span>
    );
  return (
    <span className="text-amber-700">
      {u > 0 ? "Sobra" : "Falta"} de {brl(Math.abs(u))} sem explicação pelos erros de pagamento.
    </span>
  );
}

const signed = (n: number) => (n > 0 ? `+${brl(n)}` : n < 0 ? `−${brl(-n)}` : brl(0));
const diffColor = (n: number | null) => (n == null || Math.abs(n) < 0.01 ? "" : n > 0 ? "text-green-700" : "text-red-700");

function Num({ n, last }: { n: number; last?: boolean }) {
  return <td className={`py-1.5 ${last ? "" : "pr-3"} text-right tabular-nums ${n > 0 ? "font-medium text-red-700" : "text-zinc-400"}`}>{n}</td>;
}

function Tile({ label, value, hint, danger, good }: { label: string; value: string; hint?: string; danger?: boolean; good?: boolean }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${danger ? "text-red-700" : good ? "text-green-700" : ""}`}>{value}</div>
      {hint && <div className="text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

function IssueList({ kind, rows }: { kind: ReconIssueKind; rows: ReconIssue[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<string, SaleDetail | string>>({});
  const total = rows.reduce((t, r) => t + r.amount, 0);
  function toggle(idx: number, saleId: string | null) {
    if (open === idx) return setOpen(null);
    setOpen(idx);
    if (saleId && !details[saleId])
      getSaleDetail(saleId)
        .then((d) => setDetails((p) => ({ ...p, [saleId]: d })))
        .catch((e) => setDetails((p) => ({ ...p, [saleId]: e instanceof Error ? e.message : "Erro ao abrir a venda" })));
  }
  return (
    <section className="card space-y-2 p-4">
      <h2 className="section-title">
        {KIND[kind].title} ({rows.length}) · {brl(total)}
      </h2>
      <p className="text-xs text-zinc-500">
        {KIND[kind].what} <strong>Estoque:</strong> {KIND[kind].stock}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500">
              <th className="w-5 py-1.5"></th>
              <th className="py-1.5 pr-3 font-medium">Quando</th>
              <th className="py-1.5 pr-3 font-medium">Funcionário</th>
              <th className="py-1.5 pr-3 font-medium">Na máquina</th>
              <th className="py-1.5 pr-3 font-medium">No caixa</th>
              <th className="py-1.5 pr-3 font-medium">Fechamento do turno</th>
              <th className="py-1.5 text-right font-medium">Valor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => (
              <Fragment key={idx}>
                <tr
                  onClick={() => r.saleId && toggle(idx, r.saleId)}
                  className={`border-t align-top ${r.saleId ? "cursor-pointer hover:bg-zinc-50" : ""}`}
                >
                  <td className="py-1.5 text-zinc-400">
                    {r.saleId ? open === idx ? <ChevronDown size={15} /> : <ChevronRight size={15} /> : null}
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-3">
                    {r.date.split("-").reverse().join("/")} {r.time ?? ""}
                  </td>
                  <td className="py-1.5 pr-3">{r.employeeName}</td>
                  <td className="py-1.5 pr-3">{r.machineMethod ? method(r.machineMethod, r.machineBrand) : <span className="text-zinc-400">não está</span>}</td>
                  <td className="py-1.5 pr-3">
                    {r.systemMethod ? (
                      <>
                        {method(r.systemMethod, r.systemBrand)}
                        {r.systemAmount != null && Math.abs(r.systemAmount - r.amount) >= 0.01 && ` · ${brl(r.systemAmount)}`}
                      </>
                    ) : (
                      <span className="text-zinc-400">sem venda</span>
                    )}
                    {r.itemsLabel && <span className="block text-xs text-zinc-500">{r.itemsLabel}</span>}
                    {r.note && <span className="block text-xs text-zinc-500">Obs.: {r.note}</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-xs">
                    {r.shift ? (
                      <>
                        {r.shift.employeeName}:{" "}
                        <span className={diffColor(r.shift.cashDifference)}>
                          {r.shift.cashDifference == null ? "sem contagem" : `${r.shift.cashDifference >= 0 ? "sobra" : "falta"} ${brl(Math.abs(r.shift.cashDifference))}`}
                        </span>
                        {r.likelyCash && <span className="block font-medium text-green-700">provavelmente pago em dinheiro</span>}
                      </>
                    ) : (
                      <span className="text-zinc-400">sem fechamento</span>
                    )}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{brl(r.amount)}</td>
                </tr>
                {open === idx && r.saleId && (
                  <tr>
                    <td colSpan={7} className="pb-3">
                      {typeof details[r.saleId] === "object" ? (
                        <SaleDetailView sale={details[r.saleId] as SaleDetail} />
                      ) : (
                        <p className="py-2 text-sm text-zinc-500">{(details[r.saleId] as string | undefined) ?? "Abrindo a venda..."}</p>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
