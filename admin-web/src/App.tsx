import { useCallback, useEffect, useState } from 'react';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8787').replace(/\/+$/, '');

type Payment = {
  id: string;
  userId: string;
  userEmail?: string | null;
  planMonths: number;
  amountPen: number;
  method: string;
  operationNumber: string;
  referenceCode: string;
  receiptUrl: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectReason: string | null;
  createdAt: string;
};

type AdminUser = {
  id: string;
  email: string | null;
  role: 'FREE' | 'PREMIUM' | 'ADMIN';
  premiumUntil: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
};

type AuditEntry = {
  id: string;
  actorId: string | null;
  action: string;
  target: string;
  meta: unknown;
  createdAt: string;
};

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [tab, setTab] = useState<'payments' | 'users' | 'audit'>('payments');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [payments, setPayments] = useState<Payment[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  const api = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const res = await fetch(`${API_URL}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers ?? {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      return data;
    },
    [token],
  );

  const loadTab = useCallback(async () => {
    if (!token) return;
    try {
      if (tab === 'payments') {
        const data = await api('/v1/admin/payments?status=PENDING');
        setPayments(data.payments ?? []);
      } else if (tab === 'users') {
        const data = await api(`/v1/admin/users?q=${encodeURIComponent(userQuery)}`);
        setUsers(data.users ?? []);
      } else {
        const data = await api('/v1/admin/audit-log');
        setLogs(data.logs ?? []);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando datos');
    }
  }, [token, tab, userQuery, api]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const data = await api('/v1/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      setToken(data.accessToken);
      setPassword('');
      setTotpCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    }
  };

  if (!token) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
        <form onSubmit={login} className="w-full space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h1 className="text-xl font-bold">SaveClip Admin</h1>
          <input
            type="email"
            placeholder="Correo admin"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            type="password"
            placeholder="Contraseña"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Código 2FA TOTP (6 dígitos)"
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          {error ? <p className="text-sm text-rose-400">{error}</p> : null}
          <button
            type="submit"
            className="w-full rounded-lg bg-rose-600 py-2 text-sm font-semibold text-white hover:bg-rose-500"
          >
            Ingresar
          </button>
        </form>
      </main>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <h1 className="text-2xl font-bold">Panel Admin · SaveClip</h1>
        <div className="flex gap-2">
          {(['payments', 'users', 'audit'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                tab === t ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {t === 'payments' ? 'Pagos pendientes' : t === 'users' ? 'Usuarios' : 'Audit Log'}
            </button>
          ))}
          <button
            onClick={() => setToken(null)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300"
          >
            Salir
          </button>
        </div>
      </header>

      {error ? <p className="text-sm text-rose-400">{error}</p> : null}

      {tab === 'payments' ? (
        <section className="grid gap-4 md:grid-cols-2">
          {payments.length === 0 ? (
            <p className="text-slate-400">No hay solicitudes pendientes.</p>
          ) : (
            payments.map((p) => (
              <div key={p.id} className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4">
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{p.userEmail ?? p.userId}</span>
                  <span className="text-amber-400">S/ {p.amountPen} · {p.planMonths}m</span>
                </div>
                <p className="text-xs text-slate-400">
                  {p.method} · Op: <strong>{p.operationNumber}</strong> · Ref: <strong>{p.referenceCode}</strong>
                </p>
                <a href={p.receiptUrl} target="_blank" rel="noreferrer" className="block">
                  <img
                    src={p.receiptUrl}
                    alt={`Comprobante ${p.operationNumber}`}
                    className="max-h-64 w-full rounded-lg border border-slate-800 object-contain"
                  />
                </a>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      void api(`/v1/admin/payments/${p.id}/approve`, { method: 'POST', body: '{}' }).then(loadTab)
                    }
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white"
                  >
                    Aprobar
                  </button>
                  <input
                    placeholder="Motivo de rechazo"
                    value={rejectReasons[p.id] ?? ''}
                    onChange={(e) => setRejectReasons((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm"
                  />
                  <button
                    onClick={() =>
                      void api(`/v1/admin/payments/${p.id}/reject`, {
                        method: 'POST',
                        body: JSON.stringify({ reason: rejectReasons[p.id] || 'Comprobante inválido' }),
                      }).then(loadTab)
                    }
                    className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-medium text-white"
                  >
                    Rechazar
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      ) : null}

      {tab === 'users' ? (
        <section className="space-y-4">
          <div className="flex gap-2">
            <input
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Buscar por correo o UUID"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
            />
            <button onClick={() => void loadTab()} className="rounded-lg bg-slate-800 px-4 py-2 text-sm">
              Buscar
            </button>
          </div>
          <div className="space-y-2">
            {users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm">
                <div>
                  <p className="font-medium">{u.email ?? u.id}</p>
                  <p className="text-xs text-slate-400">
                    Plan: {u.role} · Estado: {u.status}
                    {u.premiumUntil ? ` · Hasta: ${new Date(u.premiumUntil).toLocaleDateString('es-PE')}` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      void api(`/v1/admin/users/${u.id}/plan`, {
                        method: 'PATCH',
                        body: JSON.stringify({ role: u.role === 'PREMIUM' ? 'FREE' : 'PREMIUM', days: 30 }),
                      }).then(loadTab)
                    }
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs text-white"
                  >
                    {u.role === 'PREMIUM' ? 'Pasar a FREE' : 'Dar 30d PREMIUM'}
                  </button>
                  <button
                    onClick={() =>
                      void api(`/v1/admin/users/${u.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }),
                      }).then(loadTab)
                    }
                    className="rounded-lg bg-amber-700 px-2.5 py-1 text-xs text-white"
                  >
                    {u.status === 'ACTIVE' ? 'Bloquear' : 'Activar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {tab === 'audit' ? (
        <section className="space-y-2">
          {logs.map((l) => (
            <div key={l.id} className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs">
              <span className="font-semibold text-rose-400">{l.action}</span> · target: {l.target} ·{' '}
              {new Date(l.createdAt).toLocaleString('es-PE')}
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
