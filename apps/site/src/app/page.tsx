import { ArrowRight, Check, Smartphone } from "lucide-react";
import { LeadForm, WHATSAPP } from "@/components/LeadForm";
import { CashClosingMock, DashboardMock, InvoicePhotoMock, OfflineMock, OwnerMoneyMock, PromoMock } from "@/components/Mockups";

const NAV = [
  ["#recursos", "Recursos"],
  ["#como-comecar", "Como começar"],
  ["#planos", "Planos"],
  ["#duvidas", "Dúvidas"],
];

function CheckList({ items }: { items: string[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {items.map((t) => (
        <li key={t} className="flex gap-3 text-ink-2">
          <Check size={20} className="mt-0.5 shrink-0 text-bottle" strokeWidth={2.25} aria-hidden />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

function Feature({
  id,
  eyebrow,
  title,
  text,
  items,
  visual,
  flip = false,
}: {
  id?: string;
  eyebrow: string;
  title: string;
  text: string;
  items: string[];
  visual: React.ReactNode;
  flip?: boolean;
}) {
  return (
    <div id={id} className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className={flip ? "lg:order-2" : ""}>
        <p className="eyebrow">{eyebrow}</p>
        <h3 className="h2 mt-3">{title}</h3>
        <p className="lead mt-4 max-w-xl">{text}</p>
        <CheckList items={items} />
      </div>
      <div className={`space-y-4 ${flip ? "lg:order-1" : ""}`}>{visual}</div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-card focus:px-4 focus:py-2">
        Pular para o conteúdo
      </a>

      {/* Topo */}
      <header className="sticky top-0 z-40 border-b bg-paper/90 backdrop-blur">
        <div className="wrap flex h-16 items-center justify-between gap-4">
          <a href="#" className="flex items-center gap-2.5" aria-label="Balcão Certo — início">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-amber" aria-hidden>
              <Check size={18} strokeWidth={3} />
            </span>
            <span className="font-display text-xl font-semibold">Balcão Certo</span>
          </a>
          <nav aria-label="Seções" className="hidden items-center gap-7 text-sm font-medium text-ink-2 md:flex">
            {NAV.map(([href, label]) => (
              <a key={href} href={href} className="hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <a href="#contato" className="btn btn-primary !min-h-10 !px-4 text-sm">
            Quero conhecer
          </a>
        </div>
      </header>

      <main id="conteudo">
        {/* Abertura */}
        <section className="wrap grid items-center gap-12 pb-20 pt-12 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:pb-28 lg:pt-20">
          <div>
            <p className="eyebrow">Para adegas, mercearias e empórios</p>
            <h1 className="mt-4 font-display text-[2.5rem] font-semibold leading-[1.05] tracking-[-0.015em] sm:text-5xl lg:text-[3.75rem]">
              O caixa bate. O estoque confere. E você sabe para onde foi cada real.
            </h1>
            <p className="lead mt-6 max-w-xl text-lg sm:text-xl">
              Sistema de caixa e gestão feito por quem tem adega há 8 anos. Ele resolve as dores que só quem vive o balcão
              conhece.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#contato" className="btn btn-primary">
                Quero ver funcionando <ArrowRight size={18} aria-hidden />
              </a>
              <a href="#recursos" className="btn btn-secondary">
                Ver recursos
              </a>
            </div>
            <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
              <span className="flex items-center gap-1.5">
                <Check size={16} className="text-bottle" aria-hidden /> Vende mesmo sem internet
              </span>
              <span className="flex items-center gap-1.5">
                <Check size={16} className="text-bottle" aria-hidden /> Painel no computador e no celular
              </span>
            </p>
          </div>
          <DashboardMock />
        </section>

        {/* Feito por dono de loja */}
        <section className="border-y bg-paper-2">
          <div className="wrap grid items-center gap-8 py-14 md:grid-cols-[auto_1fr] md:gap-12">
            {/* [FOTO] Trocar pela foto do Patrick na Pata Beer (quadrada, 400×400). */}
            <div
              className="flex h-28 w-28 items-center justify-center rounded-2xl border-2 border-dashed border-line text-center text-xs text-muted"
              aria-hidden
            >
              [foto do Patrick]
            </div>
            <blockquote className="max-w-3xl">
              <p className="font-display text-2xl font-medium leading-snug sm:text-[1.75rem]">
                “Em 8 anos de adega, o que mais me tirava o sono era não saber se o caixa batia, onde estava o estoque e
                para onde ia o dinheiro que eu mesmo tirava. Fiz o Balcão Certo para resolver isso na minha loja.”
              </p>
              <footer className="mt-4 text-sm text-ink-2">
                <b>Patrick</b>, dono da Pata Beer, onde o sistema nasceu e roda todos os dias
              </footer>
            </blockquote>
          </div>
        </section>

        {/* Recursos */}
        <section id="recursos" className="section">
          <div className="wrap">
            <div className="max-w-2xl">
              <p className="eyebrow">Recursos</p>
              <h2 className="h2 mt-3">Três coisas que todo dono de loja quer ter na mão</h2>
              <p className="lead mt-4">Dinheiro, estoque e lucro. Cada um com alertas que avisam antes de virar prejuízo.</p>
            </div>

            <div className="mt-16 space-y-24 lg:space-y-32">
              <Feature
                eyebrow="Dinheiro"
                title="O caixa bate, ou você fica sabendo na hora"
                text="Fechamento às cegas: quem fecha o caixa não vê quanto deveria ter, só conta. Se não bate, o sistema exige justificativa e te avisa."
                items={[
                  "Abertura e fechamento de caixa com contagem às cegas",
                  "Alerta de quebra de caixa: quanto, em qual forma de pagamento e quem fechou",
                  "Resumo do fechamento no seu e-mail, todo turno",
                  "Retiradas do dono registradas: quanto saiu, para onde foi e o que falta prestar contas",
                  "Gaveta, cofre e banco com saldo sempre conferido",
                  "Comandas, fiado de cliente e de funcionário, contas a pagar e receber",
                ]}
                visual={
                  <>
                    <CashClosingMock />
                    <OwnerMoneyMock />
                  </>
                }
              />

              <Feature
                eyebrow="Estoque"
                title="Estoque que confere com a prateleira"
                text="Lançar compra deixou de ser trabalho: tire uma foto da nota e a inteligência artificial lê os itens. Você só confere."
                items={[
                  "Compras lançadas pela foto ou PDF da nota: entra no estoque, atualiza o custo e cria a conta a pagar",
                  "Contagem de estoque com a loja funcionando, sem fechar as portas",
                  "Alerta de produto vendido com estoque negativo, para achar o furo",
                  "Aviso de cadastro incompleto: produto sem preço, sem custo ou sem código de barras",
                  "Sugestão de pedido de compra pelo seu ciclo de compra",
                  "Leitor de código de barras que já busca o nome do produto",
                ]}
                visual={<InvoicePhotoMock />}
                flip
              />

              <Feature
                eyebrow="Lucro"
                title="Saiba o que dá lucro, e não só o que vende"
                text="Vender muito não é o mesmo que ganhar dinheiro. O Balcão Certo mostra a margem, o giro e se a promoção valeu a pena."
                items={[
                  "Margem e giro por produto e por categoria",
                  "Produtos mais e menos vendidos",
                  "Resultado de cada promoção: antes × durante, com lucro por dia",
                  "DRE do mês, vendas por horário, dia da semana, funcionário e forma de pagamento",
                  "Taxas das maquininhas conferidas com o que caiu no banco",
                ]}
                visual={<PromoMock />}
              />
            </div>
          </div>
        </section>

        {/* Funciona sempre */}
        <section className="bg-ink text-white">
          <div className="wrap section grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <p className="eyebrow !text-amber">Funciona sempre</p>
              <h2 className="h2 mt-3">A internet caiu? O caixa continua vendendo.</h2>
              <p className="mt-4 text-lg text-white/75">
                O caixa roda no computador da loja e não depende da internet para vender. Você acompanha tudo pelo painel, do
                computador ou do celular, de onde estiver.
              </p>
              <p className="mt-6 flex items-center gap-2 text-white/85">
                <Smartphone size={18} className="text-amber" aria-hidden /> Painel no celular: vendas, alertas e saldos na palma da
                mão.
              </p>
            </div>
            <OfflineMock />
          </div>
        </section>

        {/* Como começar */}
        <section id="como-comecar" className="section">
          <div className="wrap">
            <div className="max-w-2xl">
              <p className="eyebrow">Como começar</p>
              <h2 className="h2 mt-3">Do caderno ao sistema em poucos dias</h2>
            </div>
            <ol className="mt-12 grid gap-8 md:grid-cols-3 md:gap-6">
              {[
                ["Você manda sua lista de produtos", "Pode ser a planilha que você já tem. Importamos nomes, preços, custos e códigos de barras."],
                ["A gente configura e treina", "Caixas, formas de pagamento, taxas das maquininhas e funcionários. Treinamos quem vai operar o caixa."],
                ["Sua loja começa a usar", "Primeiro fechamento de caixa conferido e você acompanhando pelo painel."],
              ].map(([t, d], i) => (
                <li key={t} className="border-t-2 border-ink pt-5">
                  <p className="font-display text-3xl font-semibold text-amber-ink">{i + 1}</p>
                  <h3 className="mt-2 text-lg font-semibold">{t}</h3>
                  <p className="mt-2 text-ink-2">{d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Planos */}
        <section id="planos" className="section border-t bg-paper-2">
          <div className="wrap">
            <div className="max-w-2xl">
              <p className="eyebrow">Planos</p>
              <h2 className="h2 mt-3">Um preço por loja, sem surpresa</h2>
            </div>
            <div className="mt-12 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
              <div className="rounded-2xl border-2 border-ink bg-card p-7 sm:p-9">
                <p className="text-sm font-semibold uppercase tracking-wider text-amber-ink">Essencial</p>
                <p className="mt-3 flex items-baseline gap-2">
                  <span className="text-ink-2">a partir de</span>
                  {/* [PREÇO] Trocar pelo valor mensal definido. */}
                  <span className="font-display text-5xl font-semibold">R$ [__]</span>
                  <span className="text-ink-2">/mês</span>
                </p>
                <p className="mt-2 text-sm text-muted">por loja, com 1 caixa · caixa extra à parte · implantação à parte</p>
                <CheckList
                  items={[
                    "Caixa (PDV) que funciona sem internet",
                    "Painel web e no celular",
                    "Controle de dinheiro, estoque e lucro, com todos os alertas",
                    "Compras pela foto da nota",
                    "Implantação com importação dos seus produtos e treinamento",
                  ]}
                />
                <a href="#contato" className="btn btn-primary mt-8 w-full sm:w-auto">
                  Quero conhecer <ArrowRight size={18} aria-hidden />
                </a>
              </div>
              <div className="rounded-2xl border bg-card p-7 sm:p-9">
                <p className="text-sm font-semibold uppercase tracking-wider text-muted">Módulo fiscal · em breve</p>
                <h3 className="mt-3 font-display text-2xl font-semibold">Para quem emite nota</h3>
                <p className="mt-3 text-ink-2">
                  Nota fiscal no caixa (NFC-e), nota fiscal eletrônica (NF-e) e os arquivos prontos para o seu contador. Será
                  um adicional do plano Essencial.
                </p>
                <a href="#contato" className="btn btn-secondary mt-8">
                  Entrar na lista
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Dúvidas */}
        <section id="duvidas" className="section">
          <div className="wrap grid gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
            <div>
              <p className="eyebrow">Dúvidas</p>
              <h2 className="h2 mt-3">Perguntas frequentes</h2>
              <p className="mt-4 text-ink-2">
                Ficou alguma?{" "}
                <a className="font-semibold underline" href={`https://wa.me/${WHATSAPP}`} target="_blank" rel="noopener">
                  Chama no WhatsApp
                </a>
                .
              </p>
            </div>
            <div className="divide-y border-y">
              {[
                ["Preciso de internet para vender?", "Não. O caixa vende, abre comanda e fecha o turno sem internet. Quando a conexão volta, tudo sobe sozinho para o painel."],
                ["Que computador preciso no caixa?", "Um computador com Windows. Leitor de código de barras USB e impressora de cupom são opcionais e funcionam com o sistema. [confirmar requisitos mínimos]"],
                ["Consigo trazer meus produtos?", "Sim. Importamos sua planilha (Excel ou CSV) com nomes, preços, custos e códigos de barras, inclusive categorias."],
                ["Emite nota fiscal?", "Ainda não: o módulo fiscal (NFC-e e NF-e) está em desenvolvimento e será um adicional. Hoje o caixa imprime cupom não fiscal."],
                ["Tem fidelidade ou multa?", "[Definir: ex. sem fidelidade, cancela quando quiser]"],
                ["Posso acompanhar de casa?", "Sim. O painel abre no navegador do computador ou do celular, com vendas, alertas e saldos atualizados."],
              ].map(([q, a]) => (
                <details key={q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                    {q}
                    <span className="text-2xl leading-none text-muted transition-transform group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="mt-3 max-w-2xl text-ink-2">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Contato */}
        <section id="contato" className="section border-t bg-paper-2">
          <div className="wrap grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <div>
              <p className="eyebrow">Fale com a gente</p>
              <h2 className="h2 mt-3">Veja o Balcão Certo funcionando na sua loja</h2>
              <p className="lead mt-4">
                Conte um pouco da sua loja. A gente responde pelo WhatsApp e mostra o sistema com os seus produtos.
              </p>
            </div>
            <LeadForm />
          </div>
        </section>
      </main>

      <footer className="bg-ink text-white/70">
        <div className="wrap flex flex-col gap-4 py-10 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-display text-base font-semibold text-white">Balcão Certo</span> · feito na Pata Beer
          </p>
          {/* [RODAPÉ] CNPJ, e-mail e link da política de privacidade (necessária para anúncios). */}
          <p>[CNPJ] · [e-mail] · [Política de privacidade]</p>
        </div>
      </footer>
    </>
  );
}
