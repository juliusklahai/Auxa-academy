// Account UI: sign in, plan status, upgrade (Stripe subscriptions or Monime passes), and the admin page.
import { AdminMarket } from './AdminMarket';
import { AdminPrices } from './AdminPrices';
import { humanError } from './copy';
import { isNativeApp, native, storeBilling } from '../native/bridge';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Select } from './Select';
import { useOffers } from '../account/available';
import { ACCOUNTS_ENABLED, MONIME_ENABLED, PLANS, TRIAL_DAYS, type PlanOption } from '../account/config';
import { deleteNews, fetchNews, postNews, type News } from '../notify';
import { TIER_NAME } from '../account/gate';
import { toggleTheme, useTheme } from './theme';
import {
  adminGrant, adminPayments, adminSearch, adminSetRole, verifyMonime, authMessage, closeUpgrade, endRecovery, openBillingPortal, openUpgrade, refreshProfile, setDisplayName,
  deleteAccount, sendPasswordReset, signInWithEmail, signInWithGoogle, signInWithPassword, signOut, signUp, startCheckout, updatePassword, useAccount, useUpgrade, type Profile,
} from '../account/store';
import { FREE_LINE, PLAN_ITEMS } from '../account/planCopy';
import { Icon } from './Icon';

/** a plan date only while it is still in the future (removed or expired access shows as "-") */
const activeDate = (s: string | null) => (s && new Date(s).getTime() > Date.now() ? fmtDate(s) : '-');
const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

type AuthMode = 'signin' | 'signup' | 'forgot' | 'link';

/** Full sign-in: email + password, create account, forgotten password, Google, or a one-time email link. */
export function SignInForm({ compact, start = 'signin' }: { compact?: boolean; start?: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(start);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const go = (m: AuthMode) => { setMode(m); setErr(''); setDone(''); };
  const run = async (f: () => Promise<string | void>) => {
    setBusy(true); setErr('');
    try { const msg = await f(); if (msg) setDone(msg); } catch (x) { setErr(authMessage(x)); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const em = email.trim();
    if (mode === 'signin') void run(() => signInWithPassword(em, pw));
    if (mode === 'signup') {
      if (pw.length < 8) { setErr('Your password needs at least 8 characters.'); return; }
      void run(async () => (await signUp(em, pw, name.trim())) ? undefined : `Almost done: we sent a confirmation link to ${em}. Open it to activate your account.`);
    }
    if (mode === 'forgot') void run(async () => { await sendPasswordReset(em); return `If ${em} has an account, a link to set a new password is on its way.`; });
    if (mode === 'link') void run(async () => { await signInWithEmail(em); return `Check ${em} for your sign-in link.`; });
  };
  const title = { signin: 'Sign in', signup: 'Create your account', forgot: 'Reset your password', link: 'Sign in with an email link' }[mode];
  if (done) return (
    <div className="auth done">
      <span className="auth-ok"><Icon name="check" size={18} /></span>
      <p>{done}</p>
      <button className="btn ghost sm" onClick={() => go('signin')}>Back to sign in</button>
    </div>
  );
  return (
    <form className="auth" onSubmit={submit}>
      {!compact && <b className="auth-title">{title}</b>}
      {(mode === 'signin' || mode === 'signup') && (
        <>
          <button type="button" className="btn auth-google" onClick={() => signInWithGoogle().catch((x) => setErr(authMessage(x)))}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.1 5.3-4.6 7l7.1 5.5c4.2-3.9 7.2-9.6 7.2-17z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.4-4.6 2.2-8.8 2.2-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
            Continue with Google
          </button>
          <div className="auth-or"><span>or with email</span></div>
        </>
      )}
      {mode === 'signup' && <label>Your name<input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ama Kamara" /></label>}
      <label>Email<input type="email" required autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
      {(mode === 'signin' || mode === 'signup') && (
        <label>
          <span className="auth-pw-head">Password{mode === 'signin' && <button type="button" className="link" onClick={() => go('forgot')}>Forgot password?</button>}</span>
          <span className="auth-pw">
            <input type={show ? 'text' : 'password'} required minLength={mode === 'signup' ? 8 : 1} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={pw} onChange={(e) => setPw(e.target.value)} placeholder={mode === 'signup' ? 'At least 8 characters' : ''} />
            <button type="button" className="link" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
          </span>
          {mode === 'signup' && pw && <span className={`auth-strength s${strength(pw)}`}><i /><i /><i /><em>{['Too short', 'Weak', 'Good', 'Strong'][strength(pw)]}</em></span>}
        </label>
      )}
      {err && <p className="err small">{err}</p>}
      <button className="btn dark auth-main" disabled={busy}>
        {busy ? 'Please wait…' : { signin: 'Sign in', signup: 'Create account', forgot: 'Send reset link', link: 'Email me a link' }[mode]}
      </button>
      <div className="auth-foot">
        {mode === 'signin' && <><span>New here? <button type="button" className="link" onClick={() => go('signup')}>Create an account</button></span><button type="button" className="link muted" onClick={() => go('link')}>Email me a sign-in link instead</button></>}
        {mode === 'signup' && <span>Already have an account? <button type="button" className="link" onClick={() => go('signin')}>Sign in</button></span>}
        {(mode === 'forgot' || mode === 'link') && <button type="button" className="link" onClick={() => go('signin')}>Back to sign in</button>}
      </div>
    </form>
  );
}
function strength(pw: string) {
  if (pw.length < 8) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(pw)).length;
  return pw.length >= 12 && kinds >= 3 ? 3 : kinds >= 2 ? 2 : 1;
}

const alertSaved = () => { const t = document.createElement('div'); t.className = 'toast-ok'; t.textContent = 'New password saved'; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };

/** After opening a password-reset email: choose a new password. */
export function ResetPasswordSheet() {
  const a = useAccount();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!a.recovery) return null;
  return (
    <div className="sheet-back">
      <form className="sheet auth" onSubmit={async (e) => {
        e.preventDefault();
        if (pw.length < 8) { setErr('Your password needs at least 8 characters.'); return; }
        setBusy(true); setErr('');
        try { await updatePassword(pw); setPw(''); alertSaved(); } catch (x) { setErr(authMessage(x)); } finally { setBusy(false); }
      }}>
        <b className="auth-title">Choose a new password</b>
        <small className="muted">You opened a password reset link. Pick a new password for your account.</small>
        <label>New password<input type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></label>
        {err && <p className="err small">{err}</p>}
        <button className="btn dark auth-main" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
        <button type="button" className="link muted" onClick={endRecovery}>Not now</button>
      </form>
    </div>
  );
}

/** Account card for the Setup page. */
export function AccountCard({ bare }: { bare?: boolean }) {
  const a = useAccount();
  if (!ACCOUNTS_ENABLED) return null;
  const p = a.profile;
  return (
    <div className={bare ? 'acct-card bare' : 'card acct-card'}>
      {!bare && <div className="card-head"><b>Account</b>{a.syncing && <span className="muted small">Syncing progress…</span>}</div>}
      {!a.ready ? <p className="muted small">Loading…</p> : !a.user ? <SignInForm compact={bare} /> : (
        <>
          <div className="acct-who">
            <span className="avatar">{(p?.email ?? '?')[0].toUpperCase()}</span>
            <div><b>{p?.email}</b><small className="muted">{a.ent.admin ? 'Admin: every course unlocked' : a.ent.plus && p?.plus_until && new Date(p.plus_until).getFullYear() >= 2900 ? 'Plus for life' : a.ent.pro ? `${TIER_NAME[a.ent.tier]} until ${fmtDate((a.ent.plus ? p?.plus_until : p?.pro_until) ?? null)}${p?.pro_source === 'stripe' && p?.stripe_status && p.stripe_status !== 'canceled' ? ' (renews automatically)' : ''}` : 'Free plan'}</small></div>
          </div>
          <div className="acct-actions">
            {!a.ent.pro && <button className="btn lime" onClick={() => openUpgrade('Choose your plan')}>Upgrade</button>}
            {a.ent.pro && !a.ent.plus && !a.ent.admin && <button className="btn lime" onClick={() => openUpgrade('Go further with Plus')}>Upgrade to Plus</button>}
            {p?.pro_source === 'monime' && a.ent.pro && !a.ent.admin && <button className="btn ghost" onClick={() => openUpgrade('Add more time')}>Add more time</button>}
            {p?.stripe_status && !storeBilling && <button className="btn ghost" onClick={() => openBillingPortal().catch((e) => alert(e.message))}>Manage card subscription</button>}
            <button className="btn ghost" onClick={() => void refreshProfile()}>Refresh</button>
            <button className="btn ghost" onClick={() => void signOut()}>Sign out</button>
          </div>
          <DeleteAccount />
          <p className="acct-legal muted small"><a href="#/privacy">Privacy</a> · <a href="#/terms">Terms</a> · <a href="#/subscriptions">Subscriptions and refunds</a></p>
        </>
      )}
    </div>
  );
}

/** Delete the account, with a clear second step so it cannot happen by accident. */
function DeleteAccount() {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!ask) return <button className="acct-delete" onClick={() => setAsk(true)}>Delete my account</button>;
  return (
    <div className="acct-delete-box">
      <b>Delete your account for good?</b>
      <p className="small">Your sign-in, plan and saved progress are removed and cannot be brought back. A card subscription is cancelled. Mobile money passes are not refunded.</p>
      <div className="acct-actions">
        <button className="btn danger" disabled={busy} onClick={() => { setBusy(true); setErr(''); deleteAccount().catch((e) => { setErr(humanError(e, 'Deleting your account')); setBusy(false); }); }}>{busy ? 'Deleting…' : 'Yes, delete everything'}</button>
        <button className="btn ghost" onClick={() => setAsk(false)}>Keep my account</button>
      </div>
      {err && <p className="err small">{err}</p>}
    </div>
  );
}

/** Account in its own sheet (from the account button): who you are, your plan, sign in or out. */
export function AccountSheet({ onClose }: { onClose: () => void }) {
  const a = useAccount();
  // signing in or out closes the sheet (signing out also returns to the home page)
  const was = useRef(a.user?.id ?? null);
  useEffect(() => { const now = a.user?.id ?? null; if (now !== was.current) onClose(); was.current = now; }, [a.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet acct-sheet" role="dialog" aria-label="Account" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><div><small className="muted">Auxa</small><b>{a.user ? 'Your account' : 'Sign in'}</b></div><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={16} /></button></div>
        {a.user && <NameField />}
        <AccountCard bare />
      </div>
    </div>
  );
}

/** The account's name: shown on certificates and profile cards. */
function NameField() {
  const a = useAccount();
  const [v, setV] = useState(a.profile?.display_name ?? '');
  const [state, setState] = useState<'' | 'confirm' | 'saving' | 'saved' | 'error'>('');
  const [err, setErr] = useState('');
  useEffect(() => { setV(a.profile?.display_name ?? ''); }, [a.profile?.display_name]);
  const current = (a.profile?.display_name ?? '').trim();
  // one change allowed after the first name is set, then locked (checked again by the database)
  const locked = !!current && (a.profile?.name_changes ?? 0) >= 1;
  const dirty = v.trim().replace(/\s+/g, ' ') !== current;
  const save = async () => {
    // changing an existing name uses the one change: ask first
    if (current && state !== 'confirm') { setState('confirm'); return; }
    setState('saving'); setErr('');
    try { await setDisplayName(v.trim()); setState('saved'); }
    catch (e) { setErr((e as Error).message); setState('error'); }
  };
  return (
    <form className="acct-name" onSubmit={(e) => { e.preventDefault(); if (dirty && v.trim() && !locked) void save(); }}>
      <label>Your name<small>{locked ? 'Shown on your certificates and profile card. You have used your one name change, so it is now locked.'
        : current ? 'Shown on your certificates and profile card. You can change it once, so check the spelling.'
        : 'Shown on your certificates and profile card. Use your real full name: you can change it only once later.'}</small>
        <span className="acct-name-row"><input value={v} maxLength={40} autoComplete="name" disabled={locked} onChange={(e) => { setV(e.target.value); setState(''); }} placeholder="Ama Kamara" />
          {!locked && <button className="btn" disabled={!dirty || !v.trim() || state === 'saving'}>{state === 'saving' ? 'Saving…' : state === 'confirm' ? 'Yes, change it' : state === 'saved' && !dirty ? 'Saved' : 'Save'}</button>}</span>
      </label>
      {state === 'confirm' && <small className="tip">This is your only name change. After it, your name is locked as “{v.trim().replace(/\s+/g, ' ')}”. <button type="button" className="link-btn" onClick={() => { setV(current); setState(''); }}>Cancel</button></small>}
      {state === 'error' && <small className="tip">{err || "That didn't save. Check your connection and try again."}</small>}
      {locked && <small className="muted">Spelled wrong? Contact Auxa support to correct it.</small>}
    </form>
  );
}

export const PERKS: Record<'pro' | 'plus', readonly string[]> = { pro: PLAN_ITEMS.pro, plus: PLAN_ITEMS.plus };

/** The paywall: Pro and Plus, each by card (Stripe, renews monthly) or mobile money (Monime, 1-month pass). */
export function UpgradeSheet() {
  const reason = useUpgrade();
  const a = useAccount();
  const offers = useOffers();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  if (!reason || !ACCOUNTS_ENABLED) return null;
  const buy = async (p: PlanOption) => {
    setBusy(p.id); setErr('');
    try { await startCheckout(p.id, p.provider); } catch (x) { setErr((x as Error).message); setBusy(''); }
  };
  const tiers = (['pro', 'plus'] as const).filter((t) => !(t === 'pro' && a.ent.pro && !a.ent.plus && a.profile?.pro_source === 'stripe'));
  return (
    <div className="sheet-back" onClick={closeUpgrade}>
      <div className="sheet" role="dialog" aria-label="Upgrade" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><div><small className="muted">Auxa Academy</small><b>{reason}</b></div><button className="icon-btn" onClick={closeUpgrade} aria-label="Close"><Icon name="close" size={16} /></button></div>
        {!a.user && <SignInForm compact />}
        <div className="tier-grid">
          {tiers.map((t) => {
            // installed from an app store: that store's own billing only (outside payment links are not allowed)
            const opts = storeBilling ? [] : offers(t, { monime: MONIME_ENABLED });
            return (
              <div key={t} className={`tier ${t}`}>
                <div className="tier-head"><b>{TIER_NAME[t]}</b>{t === 'plus' && <span className="tag">Everything</span>}</div>
                <ul className="pro-list">{PERKS[t].map((x) => <li key={x}><Icon name="check" size={14} /> {x}</li>)}</ul>
                <div className="tier-buy">
                  {opts.map((p) => (
                    <button key={p.id} className={`btn tier-opt ${p.provider === 'stripe' && p.best ? (t === 'plus' ? 'lime' : 'dark') : 'ghost'}`} disabled={!a.user || !!busy} onClick={() => void buy(p)}
                      title={p.note}>
                      {busy === p.id ? 'Opening…' : <><span>{p.provider === 'stripe' ? 'Card' : 'Mobile money'} · {p.title}{p.save ? ` · ${p.save}` : ''}{p.trial ? ` · ${TRIAL_DAYS} days free` : ''}</span><b>{p.price}</b></>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {storeBilling && <p className="small tip">Buying {storeBilling === 'play' ? 'through Google Play' : 'through the App Store'} is coming to this version soon. A plan you already have on your account works here too.</p>}
        {err && <p className="err small">{err}</p>}
        <p className="muted small">{a.user ? 'Card plans renew monthly or yearly until you cancel, any time. Yearly plans start with a free week. Mobile money passes never renew.' : 'Sign in first, then pick a plan.'} {FREE_LINE}</p>
      </div>
    </div>
  );
}

/** Small round button in the top bar. */
export function AccountButton({ onOpen }: { onOpen: () => void }) {
  const a = useAccount();
  if (!ACCOUNTS_ENABLED) return null;
  const label = a.user ? (a.profile?.email ?? 'Account') : 'Sign in';
  return (
    <button className={`pill io acct-btn ${a.ent.pro ? 'pro' : ''}`} onClick={onOpen} aria-label={label} title={label}>
      {a.user ? <span className="avatar sm">{(a.profile?.email ?? '?')[0].toUpperCase()}</span> : <Icon name="lock" size={16} />}
    </button>
  );
}

/** The account menu in the top bar: you and your plan, Setup, Admin, light/dark, home page, sign in/out. */
export function UserMenu({ onAccount, onSetup, onAdmin, onHome, current }: { onAccount: () => void; onSetup: () => void; onAdmin: () => void; onHome: () => void; current: string }) {
  const a = useAccount();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const pick = (f: () => void) => () => { setOpen(false); f(); };
  const email = a.profile?.email ?? a.user?.email ?? '';
  const plan = a.ent.admin ? 'Admin' : a.ent.pro ? TIER_NAME[a.ent.tier] : 'Free';
  return (
    <div className="umenu" ref={box}>
      <button className={`umenu-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label="Menu">
        {a.user ? <span className="avatar sm">{(email || '?')[0].toUpperCase()}</span> : <Icon name="settings" size={17} />}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="umenu-pop" role="menu">
          {ACCOUNTS_ENABLED && (a.user ? (
            <button className="umenu-who" role="menuitem" onClick={pick(onAccount)}>
              <span className="avatar">{(email || '?')[0].toUpperCase()}</span>
              <span><b>{email}</b><small>{plan} plan · Account and billing</small></span>
            </button>
          ) : (
            <button className="umenu-who" role="menuitem" onClick={pick(onAccount)}>
              <span className="avatar"><Icon name="lock" size={16} /></span>
              <span><b>Sign in</b><small>Save progress on every device</small></span>
            </button>
          ))}
          {ACCOUNTS_ENABLED && a.user && !a.ent.plus && !a.ent.admin && (
            <button className="umenu-item upgrade" role="menuitem" onClick={pick(() => openUpgrade(a.ent.pro ? 'Go further with Plus' : 'Choose your plan'))}><Icon name="flame" size={16} />{a.ent.pro ? 'Upgrade to Plus' : 'Upgrade'}</button>
          )}
          <div className="umenu-sep" />
          <button className={`umenu-item ${current === 'settings' ? 'on' : ''}`} role="menuitem" onClick={pick(onSetup)}><Icon name="settings" size={16} />Setup<small>Input, sound, learning</small></button>
          {a.ent.admin && <button className={`umenu-item ${current === 'admin' ? 'on' : ''}`} role="menuitem" onClick={pick(onAdmin)}><Icon name="lock" size={16} />Admin<small>People and payments</small></button>}
          <button className="umenu-item" role="menuitem" onClick={() => toggleTheme()}>
            <Icon name={theme === 'dark' ? 'eye' : 'eye'} size={16} />{theme === 'dark' ? 'Light mode' : 'Dark mode'}
            <span className={`lp-toggle ${theme === 'dark' ? 'on' : ''}`}><i /></span>
          </button>
          {ACCOUNTS_ENABLED && !isNativeApp && <button className="umenu-item" role="menuitem" onClick={pick(onHome)}><Icon name="home" size={16} />Auxa home page</button>}
          <a className="umenu-item quiet" role="menuitem" href="#/privacy" onClick={() => setOpen(false)}><Icon name="doc" size={16} />Privacy and terms</a>
          {ACCOUNTS_ENABLED && a.user && (<><div className="umenu-sep" /><button className="umenu-item quiet" role="menuitem" onClick={pick(() => void signOut())}><Icon name="back" size={16} />Sign out</button></>)}
        </div>
      )}
    </div>
  );
}

/** Admin: post news. It appears in everyone's news panel, and the Android app shows it as a
 *  notification within a few hours (when the learner has news notifications on). */
function NewsAdmin() {
  const [items, setItems] = useState<News[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => fetchNews(true).then(setItems).catch((e) => setMsg(e.message));
  useEffect(() => { void load(); }, []);
  const post = async () => {
    if (!title.trim()) return;
    try { await postNews(title.trim(), body.trim()); setTitle(''); setBody(''); setMsg('Posted. Android phones show it within a few hours; everyone sees it in News.'); await load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="card">
      <div className="card-head"><b>News and notifications</b><span className="muted small">{items.length} posted</span></div>
      <form className="news-form" onSubmit={(e) => { e.preventDefault(); void post(); }}>
        <input placeholder="Title (up to 80 letters)" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea placeholder="Message (optional, up to 400 letters)" maxLength={400} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
        <div className="row wrap"><button className="btn dark" disabled={!title.trim()}>Post to everyone</button>{native?.notifyTest && <button type="button" className="btn" onClick={() => native!.notifyTest!(title || 'Auxa', body || 'This is how a notification looks.')}>Preview on this phone</button>}</div>
      </form>
      {msg && <p className="small">{msg}</p>}
      <ul className="news-admin">{items.map((n) => <li key={n.id}><span><b>{n.title}</b> <small className="muted">{new Date(n.created_at).toLocaleDateString()}</small>{n.body && <small className="muted"> · {n.body}</small>}</span><button className="btn ghost sm" onClick={() => deleteNews(n.id).then(load).catch((e) => setMsg(e.message))}>Delete</button></li>)}</ul>
    </div>
  );
}

/** Admin: open each real payment link (the admin's own unlimited plan does not hide them here), and
 *  re-check a Monime session the way the webhook does. A completed test payment shows up below under
 *  Recent payments, credited to the admin's own account. */
function PaymentTest({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState('');
  const [out, setOut] = useState('');
  const [sid, setSid] = useState(() => localStorage.getItem('maestro.monime.pending') ?? '');
  const open = async (id: string, provider: 'stripe' | 'monime') => {
    setBusy(id); setOut('');
    try { await startCheckout(id, provider); } catch (e) { setOut(`${id}: ${(e as Error).message}`); }
    setBusy('');
  };
  const check = async () => {
    if (!sid.trim()) return;
    setBusy('check'); setOut('');
    try { const r = await verifyMonime(sid.trim()); setOut(`Monime session ${sid.trim()}: ${r.status ?? (r.ok ? 'ok' : 'not completed')}`); onDone(); }
    catch (e) { setOut((e as Error).message); }
    setBusy('');
  };
  return (
    <div className="card">
      <div className="card-head"><b>Payment test</b><span className="muted small">Real links, your account</span></div>
      <p className="muted small">Each button starts the real checkout, exactly as a learner would. You can stop on the payment page to check the link and the price, or pay a small amount to test the whole path: when it completes, the payment appears under Recent payments and your account is credited (harmless for an admin). Stripe in test mode accepts the card 4242 4242 4242 4242.</p>
      <div className="pay-test-btns">{PLANS.map((p) => <button key={p.id} className="btn" disabled={!!busy} onClick={() => void open(p.id, p.provider)}>{busy === p.id ? 'Opening…' : `${TIER_NAME[p.tier]} ${p.title.toLowerCase()} (${p.provider === 'stripe' ? 'card' : 'Monime'})`}</button>)}</div>
      <form className="acct-row pay-test-check" onSubmit={(e) => { e.preventDefault(); void check(); }}>
        <input placeholder="Monime checkout session id (cs_…)" value={sid} onChange={(e) => setSid(e.target.value)} />
        <button className="btn dark" disabled={busy === 'check'}>{busy === 'check' ? 'Checking…' : 'Check session'}</button>
      </form>
      {out && <p className="small">{out}</p>}
    </div>
  );
}

/** Recent payments and grants: folds away, 20 rows a page. */
function Payments({ pays, people }: { pays: Awaited<ReturnType<typeof adminPayments>>; people: { id: string; email: string }[] }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const per = 20, pages = Math.max(1, Math.ceil(pays.length / per));
  const shown = pays.slice(page * per, page * per + per);
  const who = (id: string) => people.find((p) => p.id === id)?.email ?? `${id.slice(0, 8)}…`;
  return (
    <div className="card">
      <button className="card-head fold-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <b>Recent payments and grants</b><span className="muted small">{pays.length} · {open ? 'Hide' : 'Show'} <Icon name={open ? 'up' : 'down'} size={12} /></span>
      </button>
      {open && (
        <>
          <div className="table-scroll">
            <table className="admin-table">
              <thead><tr><th>Date</th><th>Person</th><th>Provider</th><th>Plan</th><th>Amount</th><th>Days</th></tr></thead>
              <tbody>{shown.map((p) => <tr key={p.id}><td>{fmtDate(p.created_at)}</td><td>{who(p.user_id)}</td><td>{p.provider}</td><td>{p.plan}</td><td>{p.amount_minor != null ? `${(p.amount_minor / 100).toFixed(2)} ${p.currency?.toUpperCase() ?? ''}` : '-'}</td><td>{p.days_added ?? '-'}</td></tr>)}</tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="pager">
              <button className="btn ghost sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="muted small">Page {page + 1} of {pages}</span>
              <button className="btn ghost sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Admin: find people, grant or remove Pro days, set roles, see recent payments. */
export function AdminView() {
  const a = useAccount();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<(Profile & { created_at: string })[]>([]);
  const [pays, setPays] = useState<Awaited<ReturnType<typeof adminPayments>>>([]);
  const [msg, setMsg] = useState('');
  const load = () => adminSearch(q).then(setRows).catch((e) => setMsg(e.message));
  useEffect(() => { if (a.ent.admin) { void load(); adminPayments().then(setPays).catch(() => undefined); } }, [a.ent.admin]); // eslint-disable-line
  if (!a.ent.admin) return <div className="card"><b>Admins only.</b></div>;
  const act = async (f: () => Promise<unknown>, ok: string) => { try { await f(); setMsg(ok); await load(); adminPayments().then(setPays).catch(() => undefined); } catch (e) { setMsg((e as Error).message); } };
  // giving or removing paid access needs a second tap, so nobody grants a year by accident
  const [arm, setArm] = useState('');
  const confirmAct = (key: string, f: () => Promise<unknown>, ok: string) => { if (arm !== key) { setArm(key); window.setTimeout(() => setArm((k) => (k === key ? '' : k)), 4000); return; } setArm(''); void act(f, ok); };
  const gbtn = (key: string, label: string, f: () => Promise<unknown>, ok: string) => <button className={`btn ghost sm ${arm === key ? 'armed' : ''}`} onClick={() => confirmAct(key, f, ok)}>{arm === key ? `Confirm ${label}?` : label}</button>;
  return (
    <div className="admin">
      <div className="card">
        <div className="card-head"><b>People</b><span className="muted small">{rows.length} shown</span></div>
        <form className="acct-row" onSubmit={(e) => { e.preventDefault(); void load(); }}>
          <input placeholder="Search by email" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn dark">Search</button>
        </form>
        {msg && <p className="small">{msg}</p>}
        <table className="admin-table">
          <thead><tr><th>Email</th><th>Role</th><th>Pro until</th><th>Plus until</th><th>Source</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.email}</td>
                <td><Select value={r.role} onChange={(e) => act(() => adminSetRole(r.email, e.target.value), `Role updated for ${r.email}`)}><option>user</option><option>teacher</option><option>admin</option></Select></td>
                <td>{activeDate(r.pro_until)}</td>
                <td>{activeDate(r.plus_until)}</td>
                <td>{activeDate(r.pro_until) !== '-' || activeDate(r.plus_until) !== '-' ? (r.pro_source ?? '-') : 'free'}{r.stripe_status ? ` (${r.stripe_status})` : ''}</td>
                <td className="admin-acts">
                  {gbtn(`${r.id}:pro31`, 'Pro +1 mo', () => adminGrant(r.email, 31, 'pro'), `+1 month Pro for ${r.email}`)}
                  {gbtn(`${r.id}:plus31`, 'Plus +1 mo', () => adminGrant(r.email, 31, 'plus'), `+1 month Plus for ${r.email}`)}
                  {gbtn(`${r.id}:plus366`, 'Plus +1 yr', () => adminGrant(r.email, 366, 'plus'), `+1 year Plus for ${r.email}`)}
                  {gbtn(`${r.id}:remove`, 'Remove', () => adminGrant(r.email, 0), `Paid access removed for ${r.email}`)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <NewsAdmin />
      <AdminPrices />
      <AdminMarket />
      <PaymentTest onDone={() => adminPayments().then(setPays).catch(() => undefined)} />
      <Payments pays={pays} people={rows} />
    </div>
  );
}
