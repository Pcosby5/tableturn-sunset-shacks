import { useEffect, useState } from "react";

type Session = { token: string; role: string };
type Floor = { places: { id: string; label: string }[]; items: { id: string; name: string; unitPricePaise: number }[] };
type Ticket = { id: string; item: string; quantity: number; place: string; at: string };

async function api<T>(path: string, token = "", body?: object): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json()).error);
  return res.json();
}

function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [code, setCode] = useState("TEST-CAPTAIN");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const submit = () =>
    api<Session>("/auth/login", "", { company: "sunset", code, pin })
      .then(onLogin).catch((e) => setError(e.message));
  return (
    <>
      <h1>Sign in</h1>
      <input value={code} onChange={(e) => setCode(e.target.value)} aria-label="Staff code" />
      <input value={pin} onChange={(e) => setPin(e.target.value)} type="password" placeholder="PIN" />
      <button onClick={submit}>Sign in</button>
      <p>{error}</p>
    </>
  );
}

// Three taps: place, drink, send
function Captain({ token }: { token: string }) {
  const [floor, setFloor] = useState<Floor>();
  const [placeId, setPlaceId] = useState("");
  const [itemId, setItemId] = useState("");
  const [requestId, setRequestId] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { api<Floor>("/floor", token).then(setFloor).catch((e) => setMessage(e.message)); }, [token]);

  const pick = (place: string, item: string) => {
    setPlaceId(place);
    setItemId(item);
    // A retry of the same choice reuses this ID, so it is not added twice
    setRequestId(`${Date.now()}-${Math.random().toString(36).slice(2)}`);
    setMessage("");
  };
  const send = () =>
    api("/orders", token, { placeId, requestId, items: [{ menuItemId: itemId, quantity: 1 }] })
      .then(() => { setItemId(""); setMessage("Sent to the bar"); })
      .catch((e) => setMessage(`NOT SENT: ${e.message}`));

  return (
    <>
      <h1>Order</h1>
      <div>{floor?.places.map((p) => (
        <button key={p.id} aria-pressed={p.id === placeId} onClick={() => pick(p.id, itemId)}>
          {p.id === placeId ? "✓ " : ""}{p.label}
        </button>
      ))}</div>
      <div>{floor?.items.map((i) => (
        <button key={i.id} aria-pressed={i.id === itemId} onClick={() => pick(placeId, i.id)}>
          {i.id === itemId ? "✓ " : ""}{i.name} Rs {i.unitPricePaise / 100}
        </button>
      ))}</div>
      <button disabled={!placeId || !itemId} onClick={send}>Send</button>
      <p>{message}</p>
    </>
  );
}

function Bar({ token }: { token: string }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    // Reloads the full list each time, so nothing is lost after a dropped network
    const load = () =>
      api<Ticket[]>("/kitchen/tickets?station=BAR", token)
        .then((t) => { setTickets(t); setOffline(false); })
        .catch(() => setOffline(true));
    load();
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, [token]);
  return (
    <>
      <h1>Bar</h1>
      {offline && <p>Connection lost. Retrying…</p>}
      <ul>{tickets.map((t) => (
        <li key={t.id}>{t.quantity} × {t.item}, {t.place}, {new Date(t.at).toLocaleTimeString()}</li>
      ))}</ul>
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session>();
  if (!session) return <Login onLogin={setSession} />;
  if (session.role === "STATION") return <Bar token={session.token} />;
  return <Captain token={session.token} />;
}
