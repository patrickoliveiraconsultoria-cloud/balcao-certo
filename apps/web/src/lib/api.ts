const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export async function login(loginValue: string, password: string): Promise<{ accessToken: string }> {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login: loginValue, password }),
  });

  if (!res.ok) {
    throw new Error("Login ou senha inválidos");
  }

  return res.json();
}
