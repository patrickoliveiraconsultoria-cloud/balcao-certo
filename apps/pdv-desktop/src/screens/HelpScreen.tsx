import { useMemo, useState } from "react";

/**
 * Aba Ajuda: manual do caixa para as atendentes. Tudo aqui é texto fixo
 * (funciona sem internet). Ao mudar o caixa, atualize o tópico correspondente.
 */
type Topic = { id: string; title: string; steps?: string[]; tips?: string[]; keys?: [string, string][] };

const TOPICS: Topic[] = [
  {
    id: "entrar",
    title: "Entrar no caixa e primeiro acesso",
    steps: [
      "Digite o seu usuário e a sua senha e clique em Entrar.",
      "No primeiro acesso você recebe uma senha provisória (ex.: mudar123). O caixa pede para criar a sua senha: digite a provisória, depois a nova duas vezes (mínimo 6 caracteres) e clique em Salvar minha senha.",
      "A senha nova vale no caixa e no painel. Para trocar precisa de internet; sem internet aparece Continuar sem trocar agora, e o caixa pede de novo no próximo acesso.",
      "Para sair, clique em Sair no canto de cima. Saia sempre que for deixar o caixa: as vendas ficam no nome de quem está logado.",
    ],
    tips: ["Esqueceu a senha? Peça ao gerente: ele define uma senha provisória nova no painel, em Funcionários."],
  },
  {
    id: "abrir",
    title: "Abrir o caixa (troco inicial)",
    steps: [
      "Ao entrar em Venda ou Comandas com o caixa fechado, aparece a tela Abrir caixa.",
      "Conte o dinheiro que está na gaveta e digite o valor (o caixa sugere o que ficou no último fechamento).",
      "Clique para abrir. A partir daí dá para vender.",
    ],
  },
  {
    id: "vender",
    title: "Fazer uma venda",
    steps: [
      "Na aba Venda, bipe o código de barras com o leitor ou digite parte do nome do produto.",
      "Com o nome: use as setas ↑ ↓ para escolher na lista e aperte Enter (ou clique no produto).",
      "Aparece a quantidade (já vem 1). Digite outro número se precisar e aperte Enter para adicionar. Esc cancela.",
      "Repita para todos os itens. Para tirar um item da venda, clique no X da linha.",
      "Escolha a forma de pagamento (veja o tópico Pagamento). Quando o valor fecha, a venda finaliza sozinha e mostra o troco.",
      "Para finalizar na mão: aperte F10, ou Enter com a busca vazia, ou clique em Finalizar venda.",
      "Depois de finalizar, dá para clicar em Gerar recibo se o cliente pedir.",
    ],
    tips: [
      "Produto não encontrado? Confira o código ou busque pelo nome. Se não existir, avise o gerente para cadastrar no painel.",
      "O caixa funciona sem internet: as vendas ficam guardadas e vão para a nuvem quando a internet voltar.",
    ],
  },
  {
    id: "pagamento",
    title: "Pagamento (dinheiro, Pix, cartão, fiado)",
    keys: [
      ["F1", "Dinheiro"],
      ["F2", "Pix"],
      ["F3", "Débito"],
      ["F4", "Crédito"],
      ["F5", "Fiado"],
      ["Enter ou F10", "Confirmar o valor"],
      ["1 a 6", "Escolher a bandeira do cartão"],
      ["Esc", "Voltar"],
    ],
    steps: [
      "Aperte a tecla da forma de pagamento (ou clique nela). O valor que falta já vem preenchido e selecionado.",
      "Se o cliente paga o valor certo, só aperte Enter. Se for diferente (ex.: deu uma nota de 50), já digite por cima: não precisa apagar.",
      "Dinheiro a mais vira troco, que aparece grande na tela.",
      "Cartão: depois do valor, escolha a bandeira com as teclas 1 a 6 (ou clique).",
      "Pagou com duas formas? Lance a primeira com o valor parcial; depois a segunda com o que falta.",
      "Fiado: escolha o cliente. Só use se o gerente autorizou.",
    ],
  },
  {
    id: "comandas",
    title: "Comandas (mesa ou cliente que paga depois)",
    steps: [
      "Abrir: na aba Venda, marque Comanda, lance os itens, escreva o nome do cliente ou mesa e clique em Abrir / lançar na comanda (F10).",
      "Lançar mais itens: aba Comandas, clique na comanda e bipe ou digite o produto no campo Lançar mais um item.",
      "Corrigir quantidade: use os botões − e + da linha, ou digite a quantidade certa. O X tira o item da comanda.",
      "Receber: na comanda, lance o pagamento como numa venda. Quando o valor fecha, a comanda fecha sozinha (ou clique em Fechar comanda).",
      "Lançou a comanda errada? Clique em Excluir comanda: ela some e os itens voltam para o estoque.",
    ],
    tips: [
      "Não deixe comanda aberta de um dia para o outro sem motivo. Se ficar aberta no fechamento, o caixa pede uma justificativa e o gerente é avisado.",
    ],
  },
  {
    id: "copao",
    title: "Copão e combo (escolher sabor do gelo, energético...)",
    steps: [
      "Lance o copão ou combo como qualquer produto (busca ou grade).",
      "Abre uma janela com as escolhas: por exemplo, Sabor do gelo e Energético. O quadro destacado é o que falta escolher.",
      "Clique na opção ou aperte o número dela (1, 2, 3...). Quando pede mais de uma (ex.: 3 gelos), clique 3 vezes. Pode repetir o mesmo sabor. O botão − tira um.",
      "Errou? Backspace desfaz a última escolha. Esc cancela.",
      "Com tudo escolhido, aperte Enter. Depois vem a quantidade, como nos outros produtos.",
      "No carrinho e na comanda aparece o que foi escolhido, ex.: Copão de Gin (Gelo Coco). Sabores diferentes ficam em linhas separadas.",
    ],
    tips: ["Opção marcada como sem estoque no sistema pode ser lançada mesmo assim: avise o gerente para conferir o estoque."],
  },
  {
    id: "abrir-maco",
    title: "Abrir maço, pacote ou garrafa (itens vendidos soltos ou em dose)",
    steps: [
      "Cigarro solto, seda solta e dose saem de um maço, pacote ou garrafa aberto.",
      "Quando o aberto ACABAR e você abrir um novo, clique em Abrir maço/garrafa (na aba Venda), escolha o que abriu e confirme. Sai 1 fechado do estoque e entram as unidades ou ml no solto.",
      "Se você vender um solto e o sistema achar que acabou, ele pergunta: Acabou e você abriu um novo agora?",
      "• Sim, abri: registra a abertura e lança a venda.",
      "• Ainda tenho aberto: digite quantos ainda tem (sem contar esta venda). O gerente recebe um aviso para conferir.",
      "• Não, só lançar (Esc): lança a venda sem mexer no estoque. O caixa não pergunta de novo para esse item até sair do caixa.",
    ],
    tips: [
      "Seda e garrafa aberta não precisam ser contadas: só avise o sistema (Abrir maço/garrafa) na hora em que abrir uma nova. Assim o estoque se acerta sozinho.",
    ],
  },
  {
    id: "estoque",
    title: "Consultar estoque",
    steps: [
      "Aba Estoque: bipe o código ou digite o nome para ver quanto o sistema tem.",
      "Viu que o número não bate com a prateleira? Avise o gerente: só ele ajusta o estoque no painel.",
    ],
  },
  {
    id: "vendas",
    title: "Vendas efetuadas",
    steps: [
      "Aba Vendas efetuadas: lista as vendas do Turno atual (desde o último fechamento) ou de Hoje (todos os turnos).",
      "Clique numa venda para ver os itens e as formas de pagamento.",
      "Excluir venda (venda de treino, lançada errada): só gerente ou dono, entrando com o próprio usuário. Em Turno atual, clique na venda e em Excluir venda. Os itens voltam para o estoque e ela sai do caixa e do painel.",
    ],
  },
  {
    id: "dinheiro",
    title: "Aporte e retirada de dinheiro",
    steps: [
      "Na aba Fechar Caixa, em Aportes e retiradas do turno.",
      "Aporte: entrou dinheiro na gaveta que não é venda (ex.: troco que o gerente trouxe). Informe o valor e de onde veio.",
      "Retirada: saiu dinheiro da gaveta (ex.: pagou um fornecedor ou entregou ao gerente). Informe o valor e para quê.",
      "Registre sempre na hora: senão o fechamento vai dar diferença.",
    ],
  },
  {
    id: "fechar",
    title: "Fechar o caixa",
    steps: [
      "Aba Fechar Caixa. Conte o dinheiro da gaveta e digite o valor. Faça o mesmo com o total de cada forma (Pix, cartões) conforme a maquininha.",
      "Conte antes de ver o esperado: é a conferência às cegas.",
      "Se der diferença, ou se ficou comanda aberta, escreva a justificativa (o que aconteceu). Ela vai para o gerente.",
      "Clique em Fechar caixa. O próximo turno abre com o troco que ficou.",
    ],
  },
  {
    id: "avisos",
    title: "Faixas de aviso no topo da tela",
    steps: [
      "Faixa amarela (atualização): saiu uma versão nova do caixa. Clique para atualizar quando não houver cliente esperando; o caixa reinicia sozinho.",
      "Faixa vermelha (vendas não enviadas): o caixa está sem conseguir mandar as vendas para a nuvem. Confira a internet. As vendas NÃO se perdem: vão assim que a conexão voltar. Se continuar por muito tempo, avise o gerente.",
    ],
  },
  {
    id: "problemas",
    title: "Problemas comuns",
    steps: [
      "Não consigo entrar: confira usuário e senha (letras maiúsculas fazem diferença). Usuário novo só aparece no caixa depois que ele recebe os dados da nuvem; espere 1 minuto com internet.",
      "O leitor não lê: clique no campo de busca e bipe de novo; ou digite o código.",
      "Lancei o item errado: clique no X da linha (venda) ou ajuste a quantidade (comanda).",
      "Finalizei uma venda errada: avise o gerente.",
      "A tela travou: feche e abra o programa. Nada do que foi finalizado se perde.",
    ],
  },
];

export function HelpScreen() {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>("vender");

  const shown = useMemo(() => {
    const q = norm(query.trim());
    if (!q) return TOPICS;
    return TOPICS.filter((t) => norm([t.title, ...(t.steps ?? []), ...(t.tips ?? []), ...(t.keys ?? []).flat()].join(" ")).includes(q));
  }, [query]);

  return (
    <div className="stack" style={{ padding: 20, maxWidth: 860, margin: "0 auto" }}>
      <h2 style={{ margin: 0 }}>Ajuda do caixa</h2>
      <p style={{ margin: 0, color: "var(--text-muted)" }}>
        Passo a passo de tudo o que dá para fazer aqui. Clique num assunto para abrir, ou procure uma palavra (ex.: troco, comanda, senha).
      </p>
      <input placeholder="Procurar na ajuda..." value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: "100%" }} />

      {shown.length === 0 && <p style={{ color: "var(--text-muted)" }}>Nada encontrado. Tente outra palavra ou pergunte ao gerente.</p>}

      {shown.map((t) => {
        const open = query.trim() !== "" || openId === t.id;
        return (
          <div key={t.id} className="card" style={{ padding: 0 }}>
            <button
              className="btn-ghost"
              onClick={() => setOpenId(open && !query ? null : t.id)}
              aria-expanded={open}
              style={{ width: "100%", textAlign: "left", fontWeight: 700, fontSize: "1.05rem", padding: "14px 16px", border: "none", display: "flex", justifyContent: "space-between" }}
            >
              {t.title}
              <span aria-hidden>{open ? "−" : "+"}</span>
            </button>
            {open && (
              <div style={{ padding: "0 16px 16px" }}>
                {t.keys && (
                  <table style={{ marginBottom: 10, width: "auto" }}>
                    <tbody>
                      {t.keys.map(([k, v]) => (
                        <tr key={k}>
                          <td style={{ paddingRight: 14 }}>
                            <kbd
                              style={{
                                display: "inline-block",
                                padding: "2px 8px",
                                borderRadius: 6,
                                border: "1px solid var(--border, #ccc)",
                                background: "var(--surface-muted)",
                                fontWeight: 700,
                                fontFamily: "inherit",
                              }}
                            >
                              {k}
                            </kbd>
                          </td>
                          <td>{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {t.steps && (
                  <ol style={{ margin: 0, paddingLeft: 22, lineHeight: 1.55 }}>
                    {t.steps.map((s, i) =>
                      s.startsWith("• ") ? (
                        <li key={i} style={{ listStyle: "none", marginLeft: 6 }}>
                          {s}
                        </li>
                      ) : (
                        <li key={i}>{s}</li>
                      ),
                    )}
                  </ol>
                )}
                {t.tips?.map((tip, i) => (
                  <p key={i} style={{ margin: "10px 0 0", padding: "8px 12px", borderRadius: 8, background: "var(--surface-muted)" }}>
                    <strong>Dica:</strong> {tip}
                  </p>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
