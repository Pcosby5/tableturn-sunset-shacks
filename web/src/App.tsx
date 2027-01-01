import { useEffect, useState } from "react";

type Session = { token: string; role: string };
type Floor = { places: { id: string; label: string }[]; items: { id: string; name: string; unitPricePaise: number }[] };
type Ticket = { id: string; item: string; quantity: number; place: string; at: string };
type TabLine = {
  id: string;
  name: string;
  quantity: number;
  orderTime: string;
  unitPricePaise: number;
  happyHour: boolean;
  totalPaise: number;
};
type OpenTab = {
  place: { id: string; label: string };
  lines: TabLine[];
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
};

const rs = (paise: number) => `Rs ${(paise / 100).toFixed(2)}`;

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
  const [tab, setTab] = useState<OpenTab>();
  const [tabError, setTabError] = useState("");

  const loadTab = (place: string) =>
    api<OpenTab>(`/tabs/open?placeId=${encodeURIComponent(place)}`, token)
      .then((t) => { setTab(t); setTabError(""); })
      .catch((e) => { setTab(undefined); setTabError(e.message); });

  useEffect(() => { api<Floor>("/floor", token).then(setFloor).catch((e) => setMessage(e.message)); }, [token]);
  useEffect(() => {
    if (placeId) loadTab(placeId);
    else { setTab(undefined); setTabError(""); }
  }, [placeId, token]);

  const pick = (place: string, item: string) => {
    setPlaceId(place);
    setItemId(item);
    // A retry of the same choice reuses this ID, so it is not added twice
    setRequestId(`${Date.now()}-${Math.random().toString(36).slice(2)}`);
    setMessage("");
  };
  const send = () =>
    api("/orders", token, { placeId, requestId, items: [{ menuItemId: itemId, quantity: 1 }] })
      .then(() => { setItemId(""); setMessage("Sent to the bar"); loadTab(placeId); })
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
      {placeId && (
        <section>
          <h2>Tab{tab ? ` for ${tab.place.label}` : ""}</h2>
          {tabError && <p>Tab not loaded: {tabError}</p>}
          {tab && tab.lines.length === 0 && <p>No items yet.</p>}
          {tab && tab.lines.length > 0 && (
            <table>
              <thead>
                <tr><th>Item</th><th>Qty</th><th>Time</th><th>Unit price</th><th>Line total</th></tr>
              </thead>
              <tbody>
                {tab.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.name}{l.happyHour && <span className="hh">Happy hour</span>}</td>
                    <td>{l.quantity}</td>
                    <td>{new Date(l.orderTime).toLocaleTimeString()}</td>
                    <td>{rs(l.unitPricePaise)}</td>
                    <td>{rs(l.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tab && (
            <dl className="totals">
              <dt>Subtotal</dt><dd>{rs(tab.subtotalPaise)}</dd>
              <dt>GST</dt><dd>{rs(tab.gstPaise)}</dd>
              <dt>Total</dt><dd>{rs(tab.totalPaise)}</dd>
            </dl>
          )}
        </section>
      )}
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
