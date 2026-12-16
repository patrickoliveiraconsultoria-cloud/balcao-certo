"use client";

import { useCallback, useEffect, useState } from "react";
import { ErrorState } from "@/components/ui/States";
import { createEmployee, listEmployees, listRoles, updateEmployee, type Employee } from "@/lib/api";

const ROLE_HELP: Record<string, string> = {
  Admin: "Dono: vê tudo, no painel e no caixa",
  Gerente: "Vê tudo, no painel e no caixa",
  Atendente: "Só o caixa: sem painel e sem a aba Hoje",
};

/** Cargo padrão de quem é cadastrado: atendente (menos acesso). */
const DEFAULT_ROLE = "Atendente";

function roleLabel(name: string) {
  return name === "Admin" ? "Admin (dono)" : name;
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [form, setForm] = useState({ name: "", login: "", password: "mudar123", pin: "", roleName: DEFAULT_ROLE });
  const [editing, setEditing] = useState<Employee | null>(null);
  const [edit, setEdit] = useState({ name: "", login: "", roleName: "", password: "", pin: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [list, r] = await Promise.all([listEmployees(), listRoles()]);
      setEmployees(list);
      setRoles(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar funcionários");
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function run(action: () => Promise<unknown>, ok: string) {
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(ok);
      await refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível salvar");
      return false;
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(
      () =>
        createEmployee({
          name: form.name.trim(),
          login: form.login.trim(),
          password: form.password,
          pin: form.pin || undefined,
          roleName: form.roleName,
        }),
      `${form.name} cadastrado(a). No primeiro acesso, vai precisar trocar a senha provisória.`,
    );
    if (ok) setForm({ name: "", login: "", password: "mudar123", pin: "", roleName: DEFAULT_ROLE });
  }

  function startEdit(emp: Employee) {
    setEditing(emp);
    setEdit({ name: emp.name, login: emp.login, roleName: emp.roleName, password: "", pin: "" });
    setError(null);
    setNotice(null);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const input: Parameters<typeof updateEmployee>[1] = {};
    if (edit.name.trim() !== editing.name) input.name = edit.name.trim();
    if (edit.login.trim() !== editing.login) input.login = edit.login.trim();
    if (edit.roleName !== editing.roleName) input.roleName = edit.roleName;
    if (edit.password) input.password = edit.password;
    if (edit.pin) input.pin = edit.pin;
    const ok = await run(
      () => updateEmployee(editing.id, input),
      edit.password ? `${edit.name}: salvo. Senha provisória definida — vai pedir para trocar no próximo acesso.` : `${edit.name}: salvo.`,
    );
    if (ok) setEditing(null);
  }

  function setActive(emp: Employee, active: boolean) {
    if (!active && !window.confirm(`Desativar ${emp.name}? Ele(a) não consegue mais entrar no caixa nem no painel. As vendas antigas continuam registradas.`))
      return;
    run(() => updateEmployee(emp.id, { active }), active ? `${emp.name} reativado(a).` : `${emp.name} desativado(a).`);
  }

  function removePin(emp: Employee) {
    run(() => updateEmployee(emp.id, { pin: null }), `${emp.name}: PIN removido.`);
  }

  const shown = employees.filter((e) => showInactive || e.active !== false);
  const inactiveCount = employees.filter((e) => e.active === false).length;
  const roleOptions = roles.length > 0 ? roles : ["Admin", "Gerente", "Atendente"];

  return (
    <div className="page">
      <h1 className="page-title">Funcionários</h1>

      <form onSubmit={handleCreate} className="card grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
        <h2 className="section-title sm:col-span-2">Cadastrar funcionário</h2>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Nome
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded border px-3 py-2 font-normal" required />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Login (usuário para entrar)
          <input value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} className="rounded border px-3 py-2 font-normal" required />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Senha provisória
          <input
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="rounded border px-3 py-2 font-normal"
            minLength={6}
            required
          />
          <span className="text-xs font-normal text-muted">No primeiro acesso ele(a) é obrigado(a) a criar a própria senha.</span>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          PIN do caixa (opcional, 4 a 6 números)
          <input
            value={form.pin}
            inputMode="numeric"
            pattern="\d{4,6}"
            onChange={(e) => setForm({ ...form, pin: e.target.value })}
            className="rounded border px-3 py-2 font-normal"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
          Cargo
          <select value={form.roleName} onChange={(e) => setForm({ ...form, roleName: e.target.value })} className="rounded border px-3 py-2 font-normal">
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
                {ROLE_HELP[r] ? ` — ${ROLE_HELP[r]}` : ""}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-brand sm:col-span-2">
          Cadastrar funcionário
        </button>
      </form>

      {error && <ErrorState message={error} compact />}
      {notice && (
        <p className="card px-4 py-3 text-sm" role="status" style={{ borderColor: "var(--success)" }}>
          {notice}
        </p>
      )}

      {editing && (
        <form onSubmit={saveEdit} className="card grid gap-3 p-5 sm:grid-cols-2" style={{ borderColor: "var(--brand-accent, #f5b400)" }}>
          <h2 className="section-title sm:col-span-2">Editar {editing.name}</h2>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Nome
            <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className="rounded border px-3 py-2 font-normal" required />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Login
            <input value={edit.login} onChange={(e) => setEdit({ ...edit, login: e.target.value })} className="rounded border px-3 py-2 font-normal" required />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Cargo
            <select value={edit.roleName} onChange={(e) => setEdit({ ...edit, roleName: e.target.value })} className="rounded border px-3 py-2 font-normal">
              {roleOptions.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Nova senha provisória (deixe vazio para manter)
            <input
              value={edit.password}
              minLength={6}
              placeholder="ex.: mudar123"
              onChange={(e) => setEdit({ ...edit, password: e.target.value })}
              className="rounded border px-3 py-2 font-normal"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Novo PIN do caixa (deixe vazio para manter)
            <input
              value={edit.pin}
              inputMode="numeric"
              pattern="\d{4,6}"
              onChange={(e) => setEdit({ ...edit, pin: e.target.value })}
              className="rounded border px-3 py-2 font-normal"
            />
          </label>
          <div className="flex items-end gap-2">
            <button type="submit" className="btn-brand">
              Salvar
            </button>
            <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-zinc-50 text-left">
              <th className="px-3 py-2">Nome</th>
              <th className="px-3 py-2">Login</th>
              <th className="px-3 py-2">Cargo</th>
              <th className="px-3 py-2">Situação</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id} className="border-b last:border-0" style={{ opacity: e.active === false ? 0.55 : 1 }}>
                <td className="px-3 py-2 font-medium">{e.name}</td>
                <td className="px-3 py-2">{e.login}</td>
                <td className="px-3 py-2">
                  {roleLabel(e.roleName)}
                  {ROLE_HELP[e.roleName] && <div className="text-xs text-muted">{ROLE_HELP[e.roleName]}</div>}
                </td>
                <td className="px-3 py-2 text-xs">
                  {e.active === false ? "Desativado" : e.mustChangePassword ? "Ainda com senha provisória" : "Ativo"}
                  {e.hasPin ? " · tem PIN" : ""}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <div className="flex justify-end gap-2">
                    {e.active !== false && (
                      <button type="button" className="btn-secondary" onClick={() => startEdit(e)}>
                        Editar
                      </button>
                    )}
                    {e.active !== false && e.hasPin && (
                      <button type="button" className="btn-secondary" onClick={() => removePin(e)}>
                        Tirar PIN
                      </button>
                    )}
                    <button type="button" className="btn-secondary" onClick={() => setActive(e, e.active === false)}>
                      {e.active === false ? "Reativar" : "Desativar"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {inactiveCount > 0 && (
        <button type="button" className="text-sm underline" onClick={() => setShowInactive((v) => !v)}>
          {showInactive ? "Esconder desativados" : `Mostrar ${inactiveCount} desativado(s)`}
        </button>
      )}
    </div>
  );
}
