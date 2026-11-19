"use client";

import type { Product, Promotion } from "@pata-beer/shared-types";
import { motion } from "framer-motion";
import { BarChart3 } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { PromotionAnalysisPanel } from "@/components/PromotionAnalysisPanel";
import { createPromotion, deactivatePromotion, listProducts, listPromotions } from "@/lib/api";

type DiscountType = "percent" | "fixed_amount" | "final_price";

function discountedPriceFor(priceSale: number, discountType: DiscountType, discountValue: number): number {
  if (discountType === "percent") return priceSale * (1 - discountValue / 100);
  if (discountType === "final_price") return discountValue;
  return Math.max(priceSale - discountValue, 0);
}

function computePreview(product: Product | undefined, discountType: DiscountType, valueRaw: string) {
  if (!product) return null;
  const value = Number(valueRaw.replace(",", "."));
  if (!value || value <= 0) return null;

  const discountedPrice = discountedPriceFor(product.priceSale, discountType, value);
  if (discountedPrice <= 0) return null;

  const percentOff = ((product.priceSale - discountedPrice) / product.priceSale) * 100;
  const normalMargin = ((product.priceSale - product.costAvg) / product.priceSale) * 100;
  const promoMargin = ((discountedPrice - product.costAvg) / discountedPrice) * 100;

  return { discountedPrice, percentOff, normalMargin, promoMargin };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function PromotionsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [productId, setProductId] = useState("");
  const [discountType, setDiscountType] = useState<DiscountType>("final_price");
  const [discountValue, setDiscountValue] = useState("");
  const [startsAt, setStartsAt] = useState(today());
  const [indefinite, setIndefinite] = useState(true);
  const [endsAt, setEndsAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  async function refresh() {
    try {
      // Encerradas também: são as que mais importa analisar o resultado.
      setPromotions(await listPromotions(true));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar promoções");
    }
  }

  useEffect(() => {
    refresh();
    listProducts().then(setProducts).catch(() => {});
  }, []);

  const selectedProduct = products.find((p) => p.id === productId);
  const preview = useMemo(() => computePreview(selectedProduct, discountType, discountValue), [selectedProduct, discountType, discountValue]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!productId || !preview) return;
    setSaving(true);
    setError(null);
    try {
      await createPromotion({
        productId,
        discountType,
        discountValue: Number(discountValue.replace(",", ".")),
        startsAt: new Date(`${startsAt}T00:00:00`).toISOString(),
        endsAt: indefinite ? null : new Date(`${endsAt}T23:59:59`).toISOString(),
      });
      setProductId("");
      setDiscountValue("");
      setStartsAt(today());
      setIndefinite(true);
      setEndsAt("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar promoção");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(id: string) {
    if (!confirm("Encerrar essa promoção agora? O preço volta ao normal na próxima sincronização do PDV.")) return;
    try {
      await deactivatePromotion(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao encerrar promoção");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6 md:p-8">
      <h1 className="font-display text-2xl">Promoções</h1>
      <p className="text-sm text-zinc-500">
        O preço já sai aplicado no PDV na hora da venda, dentro do prazo cadastrado — sem precisar mudar o cadastro do produto.
      </p>

      <motion.form onSubmit={handleCreate} className="card space-y-3 p-5" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <select value={productId} onChange={(e) => setProductId(e.target.value)} className="rounded border px-3 py-2 text-sm" required>
            <option value="">Selecione o produto...</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (R$ {p.priceSale.toFixed(2)})
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as DiscountType)}
              className="rounded border px-3 py-2 text-sm"
            >
              <option value="final_price">Preço de venda (R$)</option>
              <option value="percent">% de desconto</option>
              <option value="fixed_amount">R$ de desconto</option>
            </select>
            <input
              type="number"
              step="0.01"
              placeholder={discountType === "percent" ? "Ex: 10" : discountType === "final_price" ? "Ex: 9.00" : "Ex: 2.50"}
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="w-28 rounded border px-3 py-2 text-sm"
              required
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            De
            <input type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="rounded border px-2 py-1.5 text-sm" required />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={indefinite} onChange={(e) => setIndefinite(e.target.checked)} />
            Por tempo indeterminado (até eu encerrar)
          </label>
          {!indefinite && (
            <label className="flex items-center gap-2 text-sm">
              Até
              <input type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="rounded border px-2 py-1.5 text-sm" required />
            </label>
          )}
        </div>

        {preview && (
          <div className="rounded-lg border bg-zinc-50 p-3 text-sm">
            <p>
              Preço promocional: <strong>R$ {preview.discountedPrice.toFixed(2)}</strong> — {preview.percentOff.toFixed(1)}% de desconto (R${" "}
              {(selectedProduct!.priceSale - preview.discountedPrice).toFixed(2)} a menos)
            </p>
            <p className="mt-1">
              Margem cai de <strong>{preview.normalMargin.toFixed(1)}%</strong> para{" "}
              <strong style={{ color: preview.promoMargin < 0 ? "#dc2626" : undefined }}>{preview.promoMargin.toFixed(1)}%</strong>
              {preview.promoMargin < 0 && " — vendendo abaixo do custo!"}
            </p>
          </div>
        )}

        <button type="submit" disabled={saving || !preview} className="btn-brand">
          {saving ? "Salvando..." : "Criar promoção"}
        </button>
      </motion.form>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Produto</th>
              <th className="px-3 py-2">Preço promocional</th>
              <th className="px-3 py-2">Prazo</th>
              <th className="px-3 py-2">Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {promotions.map((promo) => {
              const product = products.find((p) => p.id === promo.productId);
              const discountedPrice = product ? discountedPriceFor(product.priceSale, promo.discountType as DiscountType, promo.discountValue) : null;
              return (
                <Fragment key={promo.id}>
                <tr className={`border-b last:border-0 ${promo.active ? "" : "text-zinc-500"}`}>
                  <td className="px-3 py-2">{promo.productName ?? product?.name ?? "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">{discountedPrice !== null ? `R$ ${discountedPrice.toFixed(2)}` : "—"}</td>
                  <td className="px-3 py-2 text-zinc-500">
                    de {new Date(promo.startsAt).toLocaleDateString("pt-BR")}
                    {promo.endsAt ? ` até ${new Date(promo.endsAt).toLocaleDateString("pt-BR")}` : " (indeterminado)"}
                  </td>
                  <td className="px-3 py-2 text-zinc-500">{promo.active ? "Ativa" : "Encerrada"}</td>
                  <td className="px-3 py-2 text-right">
                    <span className="flex items-center justify-end gap-3">
                      <button
                        onClick={() => setAnalyzingId(analyzingId === promo.id ? null : promo.id)}
                        className="flex items-center gap-1 text-xs text-zinc-700 hover:underline"
                      >
                        <BarChart3 size={13} /> {analyzingId === promo.id ? "Fechar resultado" : "Ver resultado"}
                      </button>
                      {promo.active && (
                        <button onClick={() => handleDeactivate(promo.id)} className="text-xs text-red-600 hover:underline">
                          Encerrar
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
                {analyzingId === promo.id && (
                  <tr className="border-b bg-zinc-50/60">
                    <td colSpan={5}>
                      <PromotionAnalysisPanel promotionId={promo.id} />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
            {promotions.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-400">
                  Nenhuma promoção cadastrada ainda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
