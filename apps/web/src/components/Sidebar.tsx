"use client";

import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  BadgePercent,
  ClipboardList,
  History,
  KeyRound,
  Landmark,
  LayoutDashboard,
  PiggyBank,
  Monitor,
  Package,
  PackageOpen,
  PackageX,
  CupSoda,
  PieChart,
  ReceiptText,
  ShoppingCart,
  Settings,
  Tag,
  TrendingUp,
  Truck,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useBranding } from "./BrandingProvider";

const SECTIONS: { label: string; items: { href: string; label: string; icon: typeof LayoutDashboard }[] }[] = [
  {
    label: "",
    items: [{ href: "/", label: "Início", icon: LayoutDashboard }],
  },
  {
    label: "Operação",
    items: [
      { href: "/products", label: "Produtos", icon: Package },
      { href: "/promotions", label: "Promoções", icon: Tag },
      { href: "/customers", label: "Clientes", icon: UserRound },
      { href: "/inventory", label: "Estoque", icon: ClipboardList },
      { href: "/inventory/avarias", label: "Avarias e perdas", icon: PackageX },
      { href: "/stock-value", label: "Estoque em R$", icon: CircleDollarSign },
      { href: "/costs", label: "Custos e margens", icon: TrendingUp },
      { href: "/packs", label: "Abrir e doses", icon: PackageOpen },
      { href: "/combos", label: "Copões e combos", icon: CupSoda },
    ],
  },
  {
    label: "Compras",
    items: [
      { href: "/suppliers", label: "Fornecedores", icon: Truck },
      { href: "/purchases", label: "Compras", icon: ReceiptText },
      { href: "/purchase-suggestions", label: "Sugestão de pedido", icon: ShoppingCart },
    ],
  },
  {
    label: "Financeiro",
    items: [
      { href: "/money-accounts", label: "Contas e saldos", icon: PiggyBank },
      { href: "/accounts", label: "Contas a pagar e receber", icon: Wallet },
      { href: "/reconciliation", label: "Conciliação", icon: Landmark },
      { href: "/dre", label: "DRE", icon: PieChart },
      { href: "/reports", label: "Relatórios", icon: BarChart3 },
      { href: "/reports/vendas", label: "Vendas do dia", icon: ReceiptText },
      { href: "/reports/acrescimo", label: "Acréscimo cartão/Pix", icon: BadgePercent },
    ],
  },
  {
    label: "Sistema",
    items: [
      { href: "/terminals", label: "Terminais", icon: Monitor },
      { href: "/employees", label: "Funcionários", icon: Users },
      { href: "/audit", label: "Auditoria", icon: History },
      { href: "/financial-settings", label: "Configurações", icon: Settings },
      { href: "/my-password", label: "Minha senha", icon: KeyRound },
    ],
  },
];

export function Sidebar({
  onNavigate,
  collapsed = false,
  onToggleCollapse,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const { branding, logoSrc } = useBranding();
  const pathname = usePathname();

  return (
    <div className="relative h-full">
    <div
      className={`sidebar-scroll flex h-full flex-col gap-1 overflow-x-hidden overflow-y-auto py-5 transition-[width] duration-200 ${collapsed ? "w-16 px-2" : "w-64 px-3"}`}
      style={{ background: "var(--color-brand-primary)" }}
    >
      <Link
        href="/"
        onClick={onNavigate}
        className={`mb-4 flex items-center gap-3 ${collapsed ? "justify-center px-0" : "px-3"}`}
      >
        {logoSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- external, store-configurable URL
          <img src={logoSrc} alt={branding?.name ?? "Logo"} width={32} height={32} className="rounded-md object-contain" />
        ) : (
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-sm font-semibold"
            style={{ background: "var(--color-brand-accent)", color: "var(--color-brand-primary)" }}
          >
            {(branding?.name ?? "P")[0]}
          </span>
        )}
        {!collapsed && (
          <span className="font-display text-lg text-white" style={{ letterSpacing: "0.01em" }}>
            {branding?.name ?? "Painel"}
          </span>
        )}
      </Link>

      <nav className="flex flex-col gap-4">
        {SECTIONS.map((section, i) => (
          <div key={i} className="flex flex-col gap-0.5">
            {section.label && !collapsed && (
              <p className="px-3 pb-1 text-xs font-semibold text-white/55">
                {section.label}
              </p>
            )}
            {section.items.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex items-center gap-2.5 rounded-lg py-2 text-sm font-medium transition-colors ${
                    collapsed ? "justify-center px-0" : "px-3"
                  } ${active ? "" : "hover:bg-white/5 hover:!text-white"}`}
                  style={
                    active
                      ? { background: "color-mix(in srgb, white 10%, transparent)", color: "var(--color-brand-accent)" }
                      : { color: "rgba(255,255,255,0.72)" }
                  }
                >
                  {active && (
                    <span
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full"
                      style={{ background: "var(--color-brand-accent)" }}
                    />
                  )}
                  <Icon size={16} className="shrink-0" />
                  {!collapsed && item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </div>

      {onToggleCollapse && (
        <button
          onClick={onToggleCollapse}
          className="absolute top-7 -right-3 hidden h-6 w-6 items-center justify-center rounded-full border text-zinc-500 hover:text-zinc-900 md:flex"
          style={{ background: "var(--surface-card)", borderColor: "color-mix(in srgb, var(--foreground) 12%, transparent)" }}
          aria-label={collapsed ? "Expandir menu" : "Encolher menu"}
        >
          {collapsed ? <ChevronRight size={13} /> : <ChevronLeft size={13} />}
        </button>
      )}
    </div>
  );
}
