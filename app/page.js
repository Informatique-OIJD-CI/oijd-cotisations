"use client";
import { useEffect, useState } from "react";
import { GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, setPersistence, browserSessionPersistence } from "firebase/auth";
import { collection, doc, getDoc, onSnapshot, query, where, setDoc, addDoc, writeBatch, runTransaction, serverTimestamp, deleteDoc } from "firebase/firestore";
import { LuLogOut, LuDownload, LuShieldCheck, LuCircleCheck, LuClock } from "react-icons/lu";
import { FcGoogle } from "react-icons/fc";
import { auth, db } from "../lib/firebase";

const fcfa = (n) => n.toLocaleString("fr-FR") + " FCFA";
const today = () => new Date().toISOString().slice(0, 10);
const day = (s) => s.split("-").reverse().join("/");
const late = (d) => d.paid < d.amount && d.deadline < today();
const PRICE = 2000, CONTACT = "2250566714803";
const wa = (text) => `https://wa.me/${CONTACT}?text=${encodeURIComponent(text)}`;
const addMonths = (ym, n) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const monthly = (email, month, amount, dd) => ({ email, month, amount, paid: 0, deadline: `${month}-${dd}`,
  label: "Cotisation " + new Date(month + "-01").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }) });
const soon = () => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
const isDue = (d) => d.paid < d.amount && (d.deadline || "") <= soon();
const calendar = (d) => {
  const next = new Date(Date.parse(d.deadline) + 864e5).toISOString().slice(0, 10);
  return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent("Date limite OIJD : " + d.label)
    + `&dates=${d.deadline.replace(/-/g, "")}/${next.replace(/-/g, "")}`;
};
const DEPARTMENTS = ["Communication", "Administration", "Ressources humaines", "Finances", "Relations extérieures",
  "Projets et programmes", "Formation et renforcement des capacités", "Juridique", "Protocole", "Suivi-évaluation",
  "Partenariat et coopération", "Logistique", "Mobilisation et vie associative", "Relations institutionnelles", "Pas encore affecté"];
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);

function Amount({ value }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let id; const start = performance.now();
    const step = (t) => {
      const p = Math.max(0, Math.min((t - start) / 900, 1));
      setN(Math.round(value * (1 - (1 - p) ** 4)));
      if (p < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return <strong>{fcfa(n)}</strong>;
}

function useList(name, email) {
  const [list, setList] = useState([]);
  useEffect(() => {
    const ref = collection(db, name);
    return onSnapshot(email ? query(ref, where("email", "==", email)) : ref,
      (s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => setList([]));
  }, [name, email]);
  return list;
}

function Dues({ list, names, phones, onPay }) {
  if (!list.length) return <p className="empty">Aucune cotisation enregistrée.</p>;
  return <ul>{list.map((d) => {
    const rest = d.amount - d.paid;
    return <li key={d.id}>
      {rest ? <LuClock className="orange" /> : <LuCircleCheck className="green" />}
      <div>
        <b>{names ? names[d.email] || d.email : d.label}</b>
        <small>{names && d.label + ". "}Payé {fcfa(d.paid)} sur {fcfa(d.amount)}</small>
        {d.deadline && rest > 0 && <small className={late(d) ? "orange" : ""}>{late(d) ? "En retard depuis le " : "À payer avant le "}{day(d.deadline)}</small>}
        <i><span style={{ width: `${(d.paid / d.amount) * 100}%` }} /></i>
      </div>
      <em className={rest ? "orange" : "green"}>{rest ? fcfa(rest) + " à payer" : "Soldée"}</em>
      {phones?.[d.email] && rest > 0 && <a target="_blank" rel="noopener noreferrer" href={`https://wa.me/${phones[d.email]}?text=${encodeURIComponent(
        `Bonjour ${names[d.email] || ""}, il vous reste ${fcfa(rest)} à payer pour la cotisation « ${d.label} »${d.deadline ? `, date limite : ${day(d.deadline)}` : ""}. Merci. OIJD`)}`}>Rappeler</a>}
      {onPay && rest > 0 && <button onClick={() => onPay(d)}>Encaisser</button>}
    </li>;
  })}</ul>;
}

function Member({ user }) {
  const dues = useList("dues", user.email).sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""));
  const urgent = dues.filter(isDue);
  const next = dues.find((d) => d.paid < d.amount && d.deadline >= today());
  return <>
    <section className="remind" role="status">
      <h2>{!dues.length ? "Aucune cotisation attribuée pour le moment"
        : urgent.length ? `Vous devez ${fcfa(sum(urgent, (d) => d.amount - d.paid))}` : "Vous êtes à jour"}</h2>
      <p>{!dues.length ? "La trésorerie ne vous a pas encore attribué de cotisation. La mensualité est de " + fcfa(PRICE) + "."
        : urgent.some(late) ? "Vous avez une cotisation en retard." : urgent.length ? "La date limite approche." : "Rien à payer dans les 7 prochains jours."}</p>
    </section>
    <section className="stats">
      <div>Déjà payé<Amount value={sum(dues, (d) => d.paid)} /></div>
      <div>À régler maintenant<Amount value={sum(urgent, (d) => d.amount - d.paid)} /></div>
    </section>
    <section><h2>Payer mes cotisations</h2>
      <p>{fcfa(PRICE)} par mois. Choisissez une durée pour prévenir la trésorerie.</p>
      <div className="choices">{[1, 3, 6, 12].map((n) => <a key={n} target="_blank" rel="noopener noreferrer"
        href={wa(`Bonjour, je souhaite payer ${n} mois de cotisation (${fcfa(n * PRICE)}). Mon adresse : ${user.email}`)}>{n} mois<b>{fcfa(n * PRICE)}</b></a>)}</div>
      {next && <p><a target="_blank" rel="noopener noreferrer" href={calendar(next)}>Ajouter la prochaine date limite à mon agenda Google</a></p>}
    </section>
    <section><h2>Mes cotisations</h2><Dues list={dues} /></section>
  </>;
}

function Signup({ user, done }) {
  const [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget));
    const phone = v.phone.replace(/\D/g, "").replace(/^(?=\d{10}$)/, "225");
    try { await setDoc(doc(db, "members", user.email), { name: v.name.trim(), phone, department: v.department.trim() }); done(); }
    catch { setError("Inscription impossible. Vérifiez votre numéro."); }
  }
  return <form onSubmit={save}><h2>Terminez votre inscription</h2>
    <input name="name" defaultValue={user.displayName?.slice(0, 79)} maxLength="79" placeholder="Nom et prénoms" required />
    <input name="phone" type="tel" placeholder="Numéro WhatsApp" required />
    <select name="department" required defaultValue=""><option value="" disabled>Choisir le département</option>
      {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select>
    <button>M’inscrire</button><p role="alert">{error}</p></form>;
}

function Leader({ user }) {
  const members = useList("members"), dues = useList("dues"), tx = useList("transactions");
  const [msg, setMsg] = useState("");
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const phones = Object.fromEntries(members.map((m) => [m.id, m.phone]));
  const cancelled = new Set(tx.map((t) => t.cancels).filter(Boolean));
  const total = (type) => sum(tx.filter((t) => t.type === type && !t.cancels && !cancelled.has(t.id)), (t) => t.amount);
  const log = (type, amount, label) => ({ type, amount, label, by: user.email, at: serverTimestamp() });

  async function run(action) {
    try { await action(); setMsg("Enregistré."); return true; }
    catch { setMsg("Échec : vérifiez la saisie, la connexion et vos droits."); return false; }
  }
  const submit = (fn) => async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (await run(() => fn(values))) form.reset();
  };
  const addMember = submit((v) => setDoc(doc(db, "members", v.email.trim().toLowerCase()), {
    name: v.name.trim(),
    department: v.department.trim(),
    phone: v.phone.replace(/\D/g, "").replace(/^(?=\d{10}$)/, "225"),
  }));
  const addDue = submit(async (v) => {
    const have = new Set(dues.map((d) => d.id));
    const rows = (v.email ? [v.email] : members.map((m) => m.id)).flatMap((email) =>
      Array.from({ length: Number(v.count) }, (_, i) => monthly(email, addMonths(v.first.slice(0, 7), i), Number(v.amount),
        String(Math.min(Number(v.first.slice(8)), 28)).padStart(2, "0"))))
      .filter((d) => !have.has(`${d.email}_${d.month}`));
    for (let i = 0; i < rows.length; i += 15) {
      const batch = writeBatch(db);
      rows.slice(i, i + 15).forEach((d) => batch.set(doc(db, "dues", `${d.email}_${d.month}`), d));
      await batch.commit();
    }
  });
  const addExpense = submit((v) => addDoc(collection(db, "transactions"), log("sortie", Number(v.amount), v.label)));
  const addIncome = submit((v) => addDoc(collection(db, "transactions"), log("entree", Number(v.amount), v.label)));

  const payDue = (due, amount) => runTransaction(db, async (t) => {
    const ref = doc(db, "dues", due.id), entry = doc(collection(db, "transactions"));
    const d = (await t.get(ref)).data();
    t.set(entry, { ...log("entree", amount, `${d.label}, ${names[d.email] || d.email}`), dueId: due.id });
    t.update(ref, { paid: d.paid + amount, lastTx: entry.id });
  });
  function pay(due) {
    const amount = Number(window.prompt("Montant reçu en FCFA", due.amount - due.paid));
    if (Number.isInteger(amount) && amount > 0) run(() => payDue(due, amount));
  }
  const payMonths = submit(async ({ email, count }) => {
    const mine = dues.filter((d) => d.email === email);
    const plan = mine.filter((d) => d.paid < d.amount).sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""));
    const have = new Set(mine.map((d) => d.month));
    for (let month = today().slice(0, 7); plan.length < Number(count); month = addMonths(month, 1))
      if (!have.has(month)) plan.push({ ...monthly(email, month, PRICE, "05"), id: `${email}_${month}`, isNew: true });
    const chosen = plan.slice(0, Number(count));
    if (!window.confirm(`Confirmer la réception de ${fcfa(sum(chosen, (d) => d.amount - d.paid))} de ${names[email]} ?`)) throw new Error();
    for (const { id, isNew, ...d } of chosen) {
      if (isNew) await setDoc(doc(db, "dues", id), d);
      await payDue({ id }, d.amount - d.paid);
    }
  });
  function cancel(o) {
    if (!window.confirm(`Annuler « ${o.label} » (${fcfa(o.amount)}) ?`)) return;
    run(() => runTransaction(db, async (t) => {
      const entry = doc(db, "transactions", "annul_" + o.id);
      const ref = o.dueId && doc(db, "dues", o.dueId);
      const d = ref && (await t.get(ref)).data();
      t.set(entry, { ...log(o.type, o.amount, "Annulation : " + o.label), cancels: o.id, ...(ref && { dueId: o.dueId }) });
      if (ref) t.update(ref, { paid: d.paid - o.amount, lastTx: entry.id });
    }));
  }

  const journal = [...tx].sort((a, b) => (a.at?.seconds || 0) - (b.at?.seconds || 0));
  function exportCsv() {
    const cell = (s) => `"${String(s).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const date = (t) => t.at?.toDate().toLocaleDateString("fr-FR") || "";
    const rows = journal.filter((t) => !t.cancels && !cancelled.has(t.id))
      .map((t) => [date(t), t.label, t.type === "entree" ? t.amount : "", t.type === "sortie" ? t.amount : ""]);
    rows.push(["", "TOTAL", total("entree"), total("sortie")], ["", "SOLDE", total("entree") - total("sortie"), ""]);
    const csv = [["DATES", "OPERATIONS", "RECETTES", "DEPENSES"], ...rows].map((r) => r.map(cell).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
    a.download = "journal-oijd.csv"; a.click(); URL.revokeObjectURL(a.href);
  }
  const amountInput = <input name="amount" type="number" min="1" step="1" placeholder="Montant (FCFA)" required />;

  return <>
    <section className="stats">
      <div className="main">Solde de la caisse<Amount value={total("entree") - total("sortie")} /></div>
      <div>Entrées<Amount value={total("entree")} /></div>
      <div>Sorties<Amount value={total("sortie")} /></div>
      <div>À recouvrer<Amount value={sum(dues.filter(isDue), (d) => d.amount - d.paid)} /></div>
    </section>
    <p role="status">{msg}</p>
    <section className="forms">
      <form onSubmit={addMember}><h2>Nouveau membre</h2>
        <input name="name" placeholder="Nom et prénoms" maxLength="79" required />
        <input name="email" type="email" placeholder="Adresse Gmail" required />
        <input name="phone" type="tel" placeholder="Numéro WhatsApp" required />
        <select name="department" required defaultValue=""><option value="" disabled>Choisir le département</option>
      {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select>
        <button>Ajouter le membre</button></form>
      <form onSubmit={addDue}><h2>Cotisation mensuelle</h2>
        <select name="email"><option value="">Tous les membres</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <label>Première date limite<input name="first" type="date" required /></label>
        <label>Nombre de mois<select name="count">{[1, 3, 6, 12].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>Montant par mois<input name="amount" type="number" min="1" defaultValue={PRICE} required /></label>
        <button disabled={!members.length}>Créer</button></form>
      <form onSubmit={payMonths}><h2>Encaisser des mois</h2>
        <select name="email" required><option value="">Choisir le membre</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <select name="count">{[1, 3, 6, 12].map((n) => <option key={n} value={n}>{n} mois</option>)}</select>
        <button>Encaisser</button></form>
      <form onSubmit={addExpense}><h2>Sortie de fonds</h2>
        <input name="label" placeholder="Motif" required />{amountInput}<button>Enregistrer la sortie</button></form>
      <form onSubmit={addIncome}><h2>Autre entrée</h2>
        <input name="label" placeholder="Don, subvention…" required />{amountInput}<button>Enregistrer l’entrée</button></form>
    </section>
    <section><h2>Cotisations</h2><Dues list={dues} names={names} phones={phones} onPay={pay} /></section>
    <section className="journal"><h2 className="title">JOURNAL DE CAISSE</h2>
      <div className="scroll"><table>
        <thead><tr><th>DATES</th><th>OPERATIONS</th><th>RECETTES</th><th>DEPENSES</th><th /></tr></thead>
        <tbody>{journal.map((t) => { const off = t.cancels || cancelled.has(t.id); return <tr key={t.id} className={off ? "off" : ""}>
          <td>{t.at?.toDate().toLocaleDateString("fr-FR")}</td><td>{t.label}<small>{t.by}</small></td>
          <td>{t.type === "entree" && fcfa(t.amount)}</td><td>{t.type === "sortie" && fcfa(t.amount)}</td>
          <td>{!off && <button onClick={() => cancel(t)}>Annuler</button>}</td></tr>; })}</tbody>
        <tfoot><tr><th /><th>TOTAL</th><th>{fcfa(total("entree"))}</th><th>{fcfa(total("sortie"))}</th><th /></tr>
          <tr><th /><th>SOLDE</th><th colSpan="2">{fcfa(total("entree") - total("sortie"))}</th><th /></tr></tfoot>
      </table></div>
      <button onClick={exportCsv}><LuDownload /> Exporter le journal</button>
    </section>
    <section><h2>Membres inscrits ({members.length})</h2>
      <ul>{members.map((m) => <li key={m.id}><div><b>{m.name}</b><small>{m.department || "Département non renseigné"} · {m.id}</small></div>
        <button onClick={() => window.confirm(`Retirer ${m.name} ?`) && run(() => deleteDoc(doc(db, "members", m.id)))}>Retirer</button></li>)}</ul>
    </section>
  </>;
}

export default function Home() {
  const [session, setSession] = useState(undefined);
  const [intro, setIntro] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { const t = setTimeout(() => setIntro(false), 2600); return () => clearTimeout(t); }, []);
  useEffect(() => onAuthStateChanged(auth, async (user) => {
    if (!user) return setSession(null);
    let leader = user.email === "inforoijd@gmail.com";
    if (!leader) leader = await getDoc(doc(db, "admins", user.email)).then((s) => s.exists(), () => false);
    const registered = leader || await getDoc(doc(db, "members", user.email)).then((x) => x.exists(), () => true);
    setSession({ user, leader, registered });
  }), []);
  // Déconnexion après 10 minutes sans activité
  useEffect(() => {
    if (!session) return;
    let t;
    const reset = () => { clearTimeout(t); t = setTimeout(() => signOut(auth), 600000); };
    const events = ["pointerdown", "keydown", "scroll"];
    events.forEach((e) => addEventListener(e, reset)); reset();
    return () => { clearTimeout(t); events.forEach((e) => removeEventListener(e, reset)); };
  }, [session]);

  async function login() {
    setError("");
    try {
      await setPersistence(auth, browserSessionPersistence);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await signInWithPopup(auth, provider);
    } catch { setError("Connexion impossible. Autorisez la fenêtre Google puis réessayez."); }
  }

  return <>
    {intro && <div className="splash" aria-hidden="true"><s /><s /><s /><img src="/logo.png" alt="" /></div>}
    {!session ? <main className="login">
      <div className="card">
        <img src="/logo.png" alt="Organisation Internationale de la Jeunesse Diplomatique" />
        <h1>Vos cotisations, en toute transparence</h1>
        <button onClick={login} disabled={session === undefined}><FcGoogle /> Continuer avec Google</button>
        <p className="secure"><LuShieldCheck /> Espace des membres de l’OIJD</p>
        <p role="alert">{error}</p>
      </div>
    </main> : <main className="app">
      <header><img src="/logo.png" alt="OIJD" /><div><b>{session.user.displayName}</b><small>{session.leader ? "Dirigeant" : "Membre"}</small></div>
        <button onClick={() => signOut(auth)}><LuLogOut /> Se déconnecter</button></header>
      <details className="guide"><summary>Regarder le guide en vidéo</summary>
        <video controls playsInline preload="none" src={session.leader ? "/guide-dirigeant.mp4" : "/guide-membre.mp4"} />
      </details>
      {session.leader ? <Leader user={session.user} />
        : session.registered ? <Member user={session.user} />
        : <Signup user={session.user} done={() => setSession({ ...session, registered: true })} />}
    </main>}
    <a className="contact" target="_blank" rel="noopener noreferrer" href={wa("Bonjour, j’ai besoin d’aide sur le site des cotisations OIJD.")}>Nous contacter</a>
  </>;
}