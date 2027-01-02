import { useEffect, useState } from "react";
import "./App.css";

type StationType = "BAR" | "KITCHEN" | "TANDOOR" | "PIZZA" | "BEACH";
type Session = { token: string; role: string; station: StationType | null };
type OutletOption = { id: string; name: string };
type FloorItem = { id: string; name: string; station: StationType; unitPricePaise: number };
type Floor = { places: { id: string; label: string }[]; items: FloorItem[] };
type Ticket = {
  id: string;
  item: string;
  quantity: number;
  station: StationType;
  place: string;
  at: string;
};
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
  tabId: string | null;
  lines: TabLine[];
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
};
type CartLine = {
  menuItemId: string;
  name: string;
  station: StationType;
  unitPricePaise: number;
  quantity: number;
};
type PlacedOrder = {
  lines: { station: StationType; quantity: number; menuItem: { name: string } }[];
};
type MenuItemNow = {
  id: string;
  code: string;
  name: string;
  section: string;
  station: StationType;
  taxPercent: number;
  unitPricePaise: number;
  happyPricePaise: number | null;
  happyHour: boolean;
};
type OutletMenu = { outlet: OutletOption; happyHour: boolean; items: MenuItemNow[] };

const STATION_NAMES: Record<StationType, string> = {
  BAR: "Bar",
  KITCHEN: "Kitchen",
  TANDOOR: "Tandoor",
  PIZZA: "Pizza",
  BEACH: "Beach",
};

const rs = (paise: number) => `Rs ${(paise / 100).toFixed(2)}`;

// All times are shown in India time, whatever the device time zone
const istTime = (value: string | Date) =>
  `${new Date(value).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`;

const newRequestId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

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
      <p className="brand">TableTurn</p>
      <h1>Sign in</h1>
      <input value={code} onChange={(e) => setCode(e.target.value)} aria-label="Staff code" />
      <input value={pin} onChange={(e) => setPin(e.target.value)} type="password" placeholder="PIN" />
      <button onClick={submit}>Sign in</button>
      <p>{error}</p>
    </>
  );
}

function AdminMenu({ token }: { token: string }) {
  const [outlets, setOutlets] = useState<OutletOption[]>([]);
  const [outletId, setOutletId] = useState("");
  const [menu, setMenu] = useState<OutletMenu>();
  const [error, setError] = useState("");

  useEffect(() => {
    api<OutletOption[]>("/outlets", token)
      .then((list) => {
        setOutlets(list);
        if (list.length > 0) setOutletId(list[0].id);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  useEffect(() => {
    if (!outletId) {
      setMenu(undefined);
      return;
    }
    setMenu(undefined);
    api<OutletMenu>(`/outlets/${encodeURIComponent(outletId)}/menu`, token)
      .then((m) => { setMenu(m); setError(""); })
      .catch((e) => { setMenu(undefined); setError(e.message); });
  }, [outletId, token]);

  const sections = menu ? [...new Set(menu.items.map((i) => i.section))] : [];

  return (
    <>
      <header className="topbar">
        <p className="brand">TableTurn</p>
        <h1>Menu</h1>
      </header>
      <h2 className="label">Outlet</h2>
      {outlets.length > 0 && (
        <select
          className="outlet-select"
          aria-label="Outlet"
          value={outletId}
          onChange={(e) => setOutletId(e.target.value)}
        >
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      )}
      {error && <p className="message error">Menu not loaded: {error}</p>}
      {menu && menu.happyHour && (
        <p className="hh-banner">Happy hour now: bar prices are lower until 6.59 pm IST.</p>
      )}
      {menu && menu.items.length === 0 && <p className="empty">Nothing on sale at this outlet now.</p>}
      {menu && sections.map((section) => (
        <section key={section} className="menu-section">
          <h2 className="label">{section}</h2>
          <ul className="menu-list">
            {menu.items.filter((i) => i.section === section).map((i) => (
              <li key={i.id} className="menu-row">
                <div>
                  <p className="line-name">
                    {i.name}
                    {i.happyHour && <span className="hh">Happy hour</span>}
                  </p>
                  <p className="line-meta">{STATION_NAMES[i.station]} · {i.taxPercent}% GST</p>
                </div>
                <div className="menu-price">
                  <span className="line-total">{rs(i.unitPricePaise)}</span>
                  {!i.happyHour && i.happyPricePaise !== null && (
                    <span className="menu-hh">HH {rs(i.happyPricePaise)}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Captain({ token, role }: { token: string; role: string }) {
  const [floor, setFloor] = useState<Floor>();
  const [placeId, setPlaceId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [requestId, setRequestId] = useState(() => newRequestId());
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<OpenTab>();
  const [tabError, setTabError] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [moving, setMoving] = useState(false);
  const [confirmJoin, setConfirmJoin] = useState<{ id: string; label: string } | null>(null);
  const [source, setSource] = useState<"COUNTER" | "ORDER_DESK">("COUNTER");

  const loadTab = (place: string) =>
    api<OpenTab>(`/tabs/open?placeId=${encodeURIComponent(place)}`, token)
      .then((t) => { setTab(t); setTabError(""); })
      .catch((e) => { setTab(undefined); setTabError(e.message); });

  useEffect(() => { api<Floor>("/floor", token).then(setFloor).catch((e) => setMessage(e.message)); }, [token]);
  useEffect(() => {
    if (placeId) loadTab(placeId);
    else { setTab(undefined); setTabError(""); }
  }, [placeId, token]);
  useEffect(() => {
    if (!confirmJoin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !moving) setConfirmJoin(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmJoin, moving]);

  const pickPlace = (place: string) => {
    setPlaceId(place);
    // A retry of the same request reuses this ID, so it is not added twice
    setRequestId(newRequestId());
    setMessage("");
  };
  const addItem = (item: FloorItem) => {
    setCart((prev) =>
      prev.some((c) => c.menuItemId === item.id)
        ? prev.map((c) => (c.menuItemId === item.id ? { ...c, quantity: Math.min(50, c.quantity + 1) } : c))
        : [...prev, {
            menuItemId: item.id, name: item.name, station: item.station,
            unitPricePaise: item.unitPricePaise, quantity: 1,
          }],
    );
    setRequestId(newRequestId());
    setMessage("");
  };
  const changeQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: Math.min(50, c.quantity + delta) } : c))
        .filter((c) => c.quantity > 0),
    );
    setRequestId(newRequestId());
    setMessage("");
  };

  const send = () =>
    api<PlacedOrder>("/orders", token, {
      placeId,
      requestId,
      ...(role === "CASHIER" ? { source } : {}),
      items: cart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity })),
    })
      .then((order) => {
        const groups = new Map<StationType, string[]>();
        for (const line of order.lines) {
          const list = groups.get(line.station) ?? [];
          list.push(`${line.menuItem.name} ×${line.quantity}`);
          groups.set(line.station, list);
        }
        const where = [...groups.entries()]
          .map(([station, list]) => `${STATION_NAMES[station].toLowerCase()}: ${list.join(", ")}`)
          .join("; ");
        setCart([]);
        setRequestId(newRequestId());
        setMessage(`Sent to ${where}`);
        loadTab(placeId);
      })
      .catch((e) => setMessage(`NOT SENT: ${e.message}`));

  const runMoveOrJoin = (mode: "move" | "join", dest: { id: string; label: string }) => {
    setMoving(true);
    api(`/tabs/${mode}`, token, { fromPlaceId: placeId, toPlaceId: dest.id })
      .then(() => {
        setPlaceId(dest.id);
        setDestinationId("");
        setCart([]);
        setRequestId(newRequestId());
        setConfirmJoin(null);
        setMessage(mode === "join" ? `Joined with the tab at ${dest.label}` : `Moved tab to ${dest.label}`);
      })
      .catch((e) => {
        setConfirmJoin(null);
        setMessage(`NOT DONE: ${e.message}`);
      })
      .finally(() => setMoving(false));
  };

  const chooseAction = (mode: "move" | "join") => {
    const dest = floor?.places.find((p) => p.id === destinationId);
    if (!dest) return;
    if (mode === "join") {
      setConfirmJoin(dest);
      return;
    }
    runMoveOrJoin("move", dest);
  };

  return (
    <>
      <header className="topbar">
        <p className="brand">TableTurn</p>
        <h1>Order</h1>
      </header>
      <section>
        <h2 className="label">Table or sunbed</h2>
        <div className="grid places">{floor?.places.map((p) => (
          <button key={p.id} aria-pressed={p.id === placeId} onClick={() => pickPlace(p.id)}>
            {p.id === placeId ? "✓ " : ""}{p.label}
          </button>
        ))}</div>
        <h2 className="label">Item</h2>
        <div className="list items">{floor?.items.map((i) => {
          const inCart = cart.find((c) => c.menuItemId === i.id)?.quantity ?? 0;
          return (
            <button key={i.id} className="menu-item" onClick={() => addItem(i)}>
              <span>
                {i.name}
                {inCart > 0 && <span className="count-badge">{inCart}</span>}
              </span>
              <span className="item-price">Rs {i.unitPricePaise / 100}</span>
            </button>
          );
        })}</div>

        <h2 className="label">Order items</h2>
        {cart.length === 0 ? (
          <p className="empty">Tap an item to add it.</p>
        ) : (
          <ul className="cart-items">
            {cart.map((c) => (
              <li key={c.menuItemId} className="cart-line">
                <div>
                  <p className="line-name">{c.name}</p>
                  <p className="line-meta">
                    {STATION_NAMES[c.station]} · {rs(c.unitPricePaise)} each
                  </p>
                </div>
                <div className="qty">
                  <button type="button" aria-label={`Less ${c.name}`} onClick={() => changeQty(c.menuItemId, -1)}>−</button>
                  <span>{c.quantity}</span>
                  <button type="button" aria-label={`More ${c.name}`} onClick={() => changeQty(c.menuItemId, 1)}>+</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {role === "CASHIER" && (
        <>
          <h2 className="label">Order source</h2>
          <select
            className="outlet-select"
            aria-label="Order source"
            value={source}
            onChange={(e) => setSource(e.target.value as "COUNTER" | "ORDER_DESK")}
          >
            <option value="COUNTER">Counter</option>
            <option value="ORDER_DESK">Order desk</option>
          </select>
        </>
      )}
      <button className="primary" disabled={!placeId || cart.length === 0} onClick={send}>Send order</button>
      {message && <p className={`message${message.startsWith("NOT ") ? " error" : ""}`}>{message}</p>}
      {placeId && (
        <section className="tab-card">
          <header className="tab-head">
            <div>
              <p className="tab-kicker">Open tab</p>
              <h2>{tab ? tab.place.label : "Loading…"}</h2>
            </div>
            {tab && (
              <span className="tab-count">
                {tab.lines.length} {tab.lines.length === 1 ? "item" : "items"}
              </span>
            )}
          </header>
          <div className="tab-body">
            {tabError && <p className="error">Tab not loaded: {tabError}</p>}
            {tab && tab.lines.length === 0 && <p className="empty">No items yet.</p>}
            {tab && tab.lines.length > 0 && (
              <ul className="tab-items">
                {tab.lines.map((l) => (
                  <li key={l.id} className="tab-line">
                    <div>
                      <p className="line-name">
                        {l.name}
                        {l.happyHour && <span className="hh">Happy hour</span>}
                      </p>
                      <p className="line-meta">
                        {l.quantity} × {rs(l.unitPricePaise)} · {istTime(l.orderTime)}
                      </p>
                    </div>
                    <span className="line-total">{rs(l.totalPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
            {tab && (
              <dl className="totals">
                <dt>Subtotal</dt><dd>{rs(tab.subtotalPaise)}</dd>
                <dt>GST</dt><dd>{rs(tab.gstPaise)}</dd>
                <dt className="grand">Total</dt><dd className="grand">{rs(tab.totalPaise)}</dd>
              </dl>
            )}
          </div>
          {tab?.tabId && role === "CAPTAIN" && (
            <div className="tab-actions">
              <h2 className="label">Move or join tab</h2>
              <select
                aria-label="Move tab to"
                value={destinationId}
                onChange={(e) => setDestinationId(e.target.value)}
              >
                <option value="">Choose a table or sunbed</option>
                {floor?.places.filter((p) => p.id !== placeId).map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <div className="action-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={!destinationId || moving}
                  onClick={() => chooseAction("move")}
                >
                  Move tab
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={!destinationId || moving}
                  onClick={() => chooseAction("join")}
                >
                  Join open tab
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      {confirmJoin && tab && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !moving) setConfirmJoin(null);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="join-title">
            <h2 className="modal-title" id="join-title">Join tabs?</h2>
            <p>
              All items from <strong>{tab.place.label}</strong> will move to the open tab at{" "}
              <strong>{confirmJoin.label}</strong>. Order times, prices and tax stay the same.
            </p>
            <p className="modal-note">The tab at {tab.place.label} will close and keep its history.</p>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                disabled={moving}
                onClick={() => setConfirmJoin(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={moving}
                onClick={() => runMoveOrJoin("join", confirmJoin)}
              >
                {moving ? "Joining…" : "Join tabs"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function Station({ token, station }: { token: string; station: StationType | null }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!station) return;
    // Reloads the full list each time, so nothing is lost after a dropped network
    const load = () =>
      api<Ticket[]>("/kitchen/tickets", token)
        .then((t) => { setTickets(t); setOffline(false); })
        .catch(() => setOffline(true));
    load();
    const timer = setInterval(load, 1500);
    return () => clearInterval(timer);
  }, [token, station]);
  return (
    <>
      <header className="topbar">
        <p className="brand">TableTurn</p>
        <h1>{station ? STATION_NAMES[station] : "Station"}</h1>
      </header>
      {!station && <p className="error">This account has no station. Ask a manager to set it.</p>}
      {offline && <p className="message error">Connection lost. Retrying…</p>}
      {station && tickets.length === 0 && <p className="empty">No open tickets.</p>}
      {station && (
        <ul className="tickets">{tickets.map((t) => (
          <li key={t.id} className="ticket">
            <div className="ticket-top">
              <span className="ticket-qty">{t.quantity} ×</span>
              <span className="line-name">{t.item}</span>
            </div>
            <p className="line-meta">{t.place} · {istTime(t.at)}</p>
          </li>
        ))}</ul>
      )}
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session>();
  if (!session) return <Login onLogin={setSession} />;
  if (session.role === "ADMIN") return <AdminMenu token={session.token} />;
  if (session.role === "STATION") return <Station token={session.token} station={session.station} />;
  return <Captain token={session.token} role={session.role} />;
}
