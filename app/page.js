"use client";
import { useEffect, useState } from "react";
import { GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, setPersistence, browserSessionPersistence } from "firebase/auth";
import { collection, doc, getDoc, onSnapshot, query, where, setDoc, addDoc, writeBatch, runTransaction, serverTimestamp } from "firebase/firestore";
import { LuLogOut, LuDownload, LuShieldCheck, LuCircleCheck, LuClock } from "react-icons/lu";
import { FcGoogle } from "react-icons/fc";
import { auth, db } from "../lib/firebase";

const fcfa = (n) => n.toLocaleString("fr-FR") + " FCFA";
const today = () => new Date().toISOString().slice(0, 10);
const day = (s) => s.split("-").reverse().join("/");
const late = (d) => d.paid < d.amount && d.deadline < today();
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
  const dues = useList("dues", user.email);
  const rest = sum(dues, (d) => d.amount - d.paid);
  const overdue = sum(dues.filter(late), (d) => d.amount - d.paid);
  return <>
    {rest > 0 && <section className="remind" role="status">
      <h2>{overdue ? `${fcfa(overdue)} en retard` : `${fcfa(rest)} à payer`}</h2>
      <p>Réglez votre cotisation auprès d’un responsable. Votre solde sera mis à jour après enregistrement.</p>
    </section>}
    <section className="stats">
      <div>Déjà payé<Amount value={sum(dues, (d) => d.paid)} /></div>
      <div>Reste à payer<Amount value={sum(dues, (d) => d.amount - d.paid)} /></div>
    </section>
    <section><h2>Mes cotisations</h2><Dues list={dues} /></section>
  </>;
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
    phone: v.phone.replace(/\D/g, "").replace(/^(?=\d{10}$)/, "225"),
  }));
  const addDue = submit((v) => {
    const batch = writeBatch(db);
    (v.email ? [v.email] : members.map((m) => m.id)).forEach((email) =>
      batch.set(doc(collection(db, "dues")), { email, label: v.label, amount: Number(v.amount), paid: 0, deadline: v.deadline }));
    return batch.commit();
  });
  const addExpense = submit((v) => addDoc(collection(db, "transactions"), log("sortie", Number(v.amount), v.label)));
  const addIncome = submit((v) => addDoc(collection(db, "transactions"), log("entree", Number(v.amount), v.label)));

  function pay(due) {
    const amount = Number(window.prompt("Montant reçu en FCFA", due.amount - due.paid));
    if (!Number.isInteger(amount) || amount <= 0) return;
    run(() => runTransaction(db, async (t) => {
      const ref = doc(db, "dues", due.id), entry = doc(collection(db, "transactions"));
      const d = (await t.get(ref)).data();
      t.set(entry, { ...log("entree", amount, `${d.label}, ${names[d.email] || d.email}`), dueId: due.id });
      t.update(ref, { paid: d.paid + amount, lastTx: entry.id });
    }));
  }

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

  const journal = [...tx].sort((a, b) => (b.at?.seconds || 0) - (a.at?.seconds || 0));
  function exportCsv() {
    const cell = (s) => `"${String(s).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = journal.map((t) => [t.at?.toDate().toLocaleDateString("fr-FR") || "", t.cancels ? "annulation" : cancelled.has(t.id) ? t.type + " annulée" : t.type, t.label, t.amount, t.by].map(cell).join(";"));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeffDate;Type;Motif;Montant;Saisi par\n" + rows.join("\n")], { type: "text/csv" }));
    a.download = "journal-oijd.csv"; a.click(); URL.revokeObjectURL(a.href);
  }
  const amountInput = <input name="amount" type="number" min="1" step="1" placeholder="Montant (FCFA)" required />;

  return <>
    <section className="stats">
      <div className="main">Solde de la caisse<Amount value={total("entree") - total("sortie")} /></div>
      <div>Entrées<Amount value={total("entree")} /></div>
      <div>Sorties<Amount value={total("sortie")} /></div>
      <div>À recouvrer<Amount value={sum(dues, (d) => d.amount - d.paid)} /></div>
    </section>
    <p role="status">{msg}</p>
    <section className="forms">
      <form onSubmit={addMember}><h2>Nouveau membre</h2>
        <input name="name" placeholder="Nom et prénoms" maxLength="79" required />
        <input name="email" type="email" placeholder="Adresse Gmail" required />
        <input name="phone" type="tel" placeholder="Numéro WhatsApp" required />
        <button>Ajouter le membre</button></form>
      <form onSubmit={addDue}><h2>Nouvelle cotisation</h2>
        <select name="email"><option value="">Tous les membres</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <input name="label" placeholder="Motif, ex. Janvier 2027" required />{amountInput}
        <label>Date limite<input name="deadline" type="date" required /></label>
        <button disabled={!members.length}>Créer la cotisation</button></form>
      <form onSubmit={addExpense}><h2>Sortie de fonds</h2>
        <input name="label" placeholder="Motif" required />{amountInput}<button>Enregistrer la sortie</button></form>
      <form onSubmit={addIncome}><h2>Autre entrée</h2>
        <input name="label" placeholder="Don, subvention…" required />{amountInput}<button>Enregistrer l’entrée</button></form>
    </section>
    <section><h2>Cotisations</h2><Dues list={dues} names={names} phones={phones} onPay={pay} /></section>
    <section><h2>Journal de caisse</h2>
      <button onClick={exportCsv}><LuDownload /> Exporter le journal</button>
      <ul>{journal.map((t) => <li key={t.id}><div><b>{t.label}</b><small>{t.at?.toDate().toLocaleString("fr-FR")} par {t.by}</small></div>
        <em className={t.type === "entree" ? "green" : "orange"}>{t.cancels ? "Annulation de " : t.type === "entree" ? "+ " : "− "}{fcfa(t.amount)}</em>
        {!t.cancels && (cancelled.has(t.id) ? <small>Annulée</small> : <button onClick={() => cancel(t)}>Annuler</button>)}</li>)}</ul>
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
    setSession({ user, leader });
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
        <p className="secure"><LuShieldCheck /> Accès réservé aux membres de l’OIJD</p>
        <p role="alert">{error}</p>
      </div>
    </main> : <main className="app">
      <header><img src="/logo.png" alt="OIJD" /><div><b>{session.user.displayName}</b><small>{session.leader ? "Dirigeant" : "Membre"}</small></div>
        <button onClick={() => signOut(auth)}><LuLogOut /> Se déconnecter</button></header>
      {session.leader ? <Leader user={session.user} /> : <Member user={session.user} />}
    </main>}
  </>;
}