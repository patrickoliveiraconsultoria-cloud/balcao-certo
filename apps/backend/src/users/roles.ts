/** Cargo com acesso de gestão (painel, aba "Hoje" do caixa): Admin, Dono, Gerente, Sócio... Atendente não. */
export function isManagerRole(roleName: string | null | undefined): boolean {
  const r = (roleName ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  return /admin|gerente|dono|propriet|socio|gestor/.test(r);
}
