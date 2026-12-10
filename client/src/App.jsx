import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, AtSign, Bell, Check, ChevronDown, ChevronRight,
  CircleHelp, Clock3, Download, FileText, Forward, Inbox, LayoutDashboard, LogOut, Mail,
  MailPlus, Menu, MoreHorizontal, Paperclip, Plus, Reply, Search, Send, Settings2, Shield,
  Star, Trash2, Users, X, RotateCcw, Eye, EyeOff, Building2, UserRound, Pencil, LoaderCircle
} from 'lucide-react';

// Production serves the API beside the client; local development uses the API port.
// Keep localhost out of production bundles, even if a VITE_API_URL variable is misconfigured.
const API = import.meta.env.PROD ? '/api' : (import.meta.env.VITE_API_URL || 'http://localhost:4000/api');
const folders = [
  { id: 'inbox', label: 'Inbox', Icon: Inbox },
  { id: 'starred', label: 'Starred', Icon: Star },
  { id: 'sent', label: 'Sent', Icon: Send },
  { id: 'drafts', label: 'Drafts', Icon: FileText },
  { id: 'trash', label: 'Trash', Icon: Trash2 }
];

// Centralize bearer-token and response handling so each screen uses the same API behavior.
async function request(path, options = {}) {
  const token = localStorage.getItem('staff-mail-token');
  const headers = { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API}${path}`, { ...options, headers });
  if (response.status === 401) {
    localStorage.removeItem('staff-mail-token');
    window.dispatchEvent(new Event('staff-mail-session-expired'));
  }
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.blob();
  if (!response.ok) throw new Error(data?.error || 'Something went wrong.');
  return data;
}

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'U';
const prettyDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const longDate = (value) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

function App() {
  const [token, setToken] = useState(() => localStorage.getItem('staff-mail-token'));
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(Boolean(localStorage.getItem('staff-mail-token')));
  const [authError, setAuthError] = useState('');
  const [toast, setToast] = useState('');
  const [folder, setFolder] = useState('inbox');
  const [emails, setEmails] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedEmail, setSelectedEmail] = useState(null);
  const [query, setQuery] = useState('');
  const [searchText, setSearchText] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [compose, setCompose] = useState(null);
  const [panel, setPanel] = useState('mail');
  const [contacts, setContacts] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [showContacts, setShowContacts] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [adminStats, setAdminStats] = useState(null);
  const [adminUsers, setAdminUsers] = useState([]);
  const [mobileNav, setMobileNav] = useState(false);

  const notify = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2800);
  }, []);

  useEffect(() => {
    const clearSession = () => { setToken(null); setUser(null); setBooting(false); };
    window.addEventListener('staff-mail-session-expired', clearSession);
    return () => window.removeEventListener('staff-mail-session-expired', clearSession);
  }, []);

  useEffect(() => {
    if (!token) { setBooting(false); return; }
    request('/auth/me').then(({ user: current }) => setUser(current)).catch(() => {
      localStorage.removeItem('staff-mail-token'); setToken(null);
    }).finally(() => setBooting(false));
  }, [token]);

  const loadList = useCallback(async (nextFolder = folder, search = query) => {
    if (!user) return;
    setLoadingList(true);
    try {
      const params = new URLSearchParams({ folder: nextFolder });
      if (search.trim()) params.set('q', search.trim());
      const result = await request(`/emails?${params}`);
      setEmails(result.emails);
      setUnreadCount(result.unreadCount);
      if (selectedId && !result.emails.some((email) => Number(email.id) === Number(selectedId))) {
        setSelectedId(null); setSelectedEmail(null);
      }
    } catch (error) { notify(error.message); }
    finally { setLoadingList(false); }
  }, [user, folder, query, selectedId, notify]);

  useEffect(() => { if (user && panel === 'mail') loadList(); }, [user, folder, query, panel, loadList]);

  const openEmail = useCallback(async (id) => {
    setSelectedId(id); setLoadingDetail(true);
    try {
      const { email } = await request(`/emails/${id}`);
      setSelectedEmail(email);
      if (email.folder === 'inbox' && !email.is_read) {
        await request(`/emails/${id}/flags`, { method: 'PATCH', body: JSON.stringify({ isRead: true }) });
        setEmails((old) => old.map((item) => Number(item.id) === Number(id) ? { ...item, is_read: 1 } : item));
        setSelectedEmail((current) => current && Number(current.id) === Number(id) ? { ...current, is_read: 1 } : current);
        setUnreadCount((count) => Math.max(0, count - 1));
      }
    } catch (error) { notify(error.message); setSelectedId(null); }
    finally { setLoadingDetail(false); }
  }, [notify]);

  const loadContacts = useCallback(async () => {
    try {
      const [{ contacts: people }, { departments: teams }] = await Promise.all([request('/contacts'), request('/departments')]);
      setContacts(people); setDepartments(teams);
    } catch (error) { notify(error.message); }
  }, [notify]);

  useEffect(() => { if (user) loadContacts(); }, [user, loadContacts]);

  const loadAdmin = useCallback(async () => {
    try {
      const [stats, people] = await Promise.all([request('/admin/stats'), request('/admin/users')]);
      setAdminStats(stats); setAdminUsers(people.users);
      const { departments: teams } = await request('/departments'); setDepartments(teams);
    } catch (error) { notify(error.message); }
  }, [notify]);

  const logout = () => {
    localStorage.removeItem('staff-mail-token'); setToken(null); setUser(null); setSelectedEmail(null); setCompose(null);
  };

  const chooseFolder = (id) => {
    setFolder(id); setPanel('mail'); setSelectedId(null); setSelectedEmail(null); setMobileNav(false);
  };

  const toggleStar = async (event, email) => {
    event?.stopPropagation();
    try {
      await request(`/emails/${email.id}/flags`, { method: 'PATCH', body: JSON.stringify({ isStarred: !Boolean(email.is_starred) }) });
      setEmails((old) => old.map((item) => Number(item.id) === Number(email.id) ? { ...item, is_starred: !Boolean(email.is_starred) } : item));
      if (selectedEmail && Number(selectedEmail.id) === Number(email.id)) setSelectedEmail((item) => ({ ...item, is_starred: !Boolean(item.is_starred) }));
    } catch (error) { notify(error.message); }
  };

  const toggleRead = async (email) => {
    const isRead = !Boolean(email.is_read);
    try {
      await request(`/emails/${email.id}/flags`, { method: 'PATCH', body: JSON.stringify({ isRead }) });
      setSelectedEmail((current) => current && Number(current.id) === Number(email.id) ? { ...current, is_read: isRead ? 1 : 0 } : current);
      setEmails((old) => old.map((item) => Number(item.id) === Number(email.id) ? { ...item, is_read: isRead ? 1 : 0 } : item));
      if (email.folder === 'inbox') setUnreadCount((count) => Math.max(0, count + (isRead ? -1 : 1)));
      notify(isRead ? 'Marked read' : 'Marked unread');
    } catch (error) { notify(error.message); }
  };

  const moveToTrash = async (id) => {
    try {
      await request(`/emails/${id}`, { method: 'DELETE' });
      setSelectedId(null); setSelectedEmail(null); await loadList(); notify('Moved to trash');
    } catch (error) { notify(error.message); }
  };

  const restoreEmail = async (id) => {
    try {
      await request(`/emails/${id}/restore`, { method: 'POST' });
      setSelectedId(null); setSelectedEmail(null); await loadList(); notify('Email restored');
    } catch (error) { notify(error.message); }
  };

  const emptyTrash = async (id) => {
    try {
      await request(`/emails/${id}/permanent`, { method: 'DELETE' });
      setSelectedId(null); setSelectedEmail(null); await loadList(); notify('Removed from your trash');
    } catch (error) { notify(error.message); }
  };

  const beginReplyOrForward = async (kind) => {
    try {
      const { id } = await request(`/emails/${selectedEmail.id}/${kind}`, { method: 'POST' });
      const { email } = await request(`/emails/${id}`);
      let departmentIds = [];
      try { departmentIds = Array.isArray(email.draft_department_ids) ? email.draft_department_ids : JSON.parse(email.draft_department_ids || '[]'); } catch { departmentIds = []; }
      setCompose({ draftId: id, to: email.draft_to || '', cc: email.draft_cc || '', subject: email.subject, body: email.body, departmentIds, companyWide: Boolean(email.draft_company_wide), files: [] });
      setSelectedId(null); setSelectedEmail(null);
      await loadList('drafts');
    } catch (error) { notify(error.message); }
  };

  const editSelectedDraft = () => {
    if (!selectedEmail) return;
    let departmentIds = [];
    try { departmentIds = Array.isArray(selectedEmail.draft_department_ids) ? selectedEmail.draft_department_ids : JSON.parse(selectedEmail.draft_department_ids || '[]'); } catch { departmentIds = []; }
    setCompose({ draftId: selectedEmail.id, to: selectedEmail.draft_to || '', cc: selectedEmail.draft_cc || '', subject: selectedEmail.subject, body: selectedEmail.body, departmentIds, companyWide: Boolean(selectedEmail.draft_company_wide), files: [] });
  };

  const setActivePanel = async (next) => {
    setPanel(next); setSelectedId(null); setSelectedEmail(null); setMobileNav(false);
    if (next === 'contacts') { await loadContacts(); setShowContacts(true); setPanel('mail'); }
    if (next === 'admin') await loadAdmin();
  };

  if (booting) return <div className="boot-screen"><div className="brand-mark"><Mail size={22} /></div><LoaderCircle className="spin" size={20} /></div>;
  if (!user) return <Login onLogin={(payload) => { localStorage.setItem('staff-mail-token', payload.token); setToken(payload.token); setUser(payload.user); }} error={authError} setError={setAuthError} />;

  const activeFolder = folders.find((item) => item.id === folder) || folders[0];
  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="brand-row"><div className="brand-mark"><Mail size={19} strokeWidth={2.5} /></div><span>staff mail</span><span className="brand-dot">.</span><button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button></div>
      <button className="compose-button" onClick={() => setCompose({ to: '', cc: '', subject: '', body: '', departmentIds: [], companyWide: false, files: [] })}><MailPlus size={17} /> Compose</button>
      <div className="side-label">MAILBOX</div>
      <nav className="folder-nav" aria-label="Mail folders">
        {folders.map(({ id, label, Icon }) => <button key={id} className={`nav-item ${panel === 'mail' && folder === id ? 'active' : ''}`} onClick={() => chooseFolder(id)}>
          <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
          {id === 'inbox' && unreadCount > 0 && <b className="nav-count">{unreadCount}</b>}
        </button>)}
      </nav>
      <div className="side-label side-label-spaced">ORGANIZATION</div>
      <nav className="folder-nav">
        <button className="nav-item" onClick={() => setActivePanel('contacts')}><Users size={18} /><span>People</span><ChevronRight className="nav-chevron" size={15} /></button>
        {user.role === 'admin' && <button className={`nav-item ${panel === 'admin' ? 'active' : ''}`} onClick={() => setActivePanel('admin')}><LayoutDashboard size={18} /><span>Admin dashboard</span></button>}
      </nav>
      <div className="sidebar-bottom"><div className="team-card"><div className="team-symbol"><Building2 size={16} /></div><div><strong>{user.department_name || 'Your workspace'}</strong><small>Organization mail</small></div><MoreHorizontal size={17} /></div>
        <button className="help-link" onClick={() => notify('Need help? Contact your organization administrator.')}><CircleHelp size={16} /> Help & support</button>
      </div>
    </aside>

    <main className="main-shell">
      <header className="topbar"><button className="icon-button menu-toggle" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={20} /></button>
        <div className="search-wrap"><Search size={17} /><input aria-label="Search mail" placeholder="Search by sender, subject, or keyword..." value={searchText} onChange={(e) => setSearchText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setQuery(searchText)} /><kbd>↵</kbd>{query && <button className="clear-search" onClick={() => { setSearchText(''); setQuery(''); }}><X size={15} /></button>}</div>
        <div className="topbar-actions"><button className="icon-button notification-button" aria-label="Notifications" onClick={() => notify('You’re all caught up.')}><Bell size={18} /><i /></button><div className="top-divider" /><button className="profile-chip" onClick={() => setShowProfile(true)}><Avatar name={user.name} small /><span>{user.name.split(' ')[0]}</span><ChevronDown size={14} /></button></div>
      </header>

      {panel === 'admin' ? <AdminDashboard stats={adminStats} users={adminUsers} departments={departments} reload={loadAdmin} notify={notify} /> : <section className={`mail-workspace ${selectedEmail ? 'detail-open' : ''}`}>
        <div className={`mail-list-pane ${selectedEmail ? 'hide-on-mobile' : ''}`}>
          <div className="list-heading"><div><div className="eyebrow">YOUR MAIL</div><h1>{query ? 'Search results' : activeFolder.label}<span className="heading-count">{folder === 'inbox' ? unreadCount : emails.length}</span></h1><p>{folder === 'inbox' ? 'All conversations in one place.' : folder === 'starred' ? 'The messages you marked important.' : folder === 'trash' ? 'Deleted messages are kept here.' : folder === 'drafts' ? 'Pick up where you left off.' : 'Messages you’ve sent.'}</p></div><button className="round-action" onClick={() => loadList()} aria-label="Refresh mail"><RotateCcw size={16} /></button></div>
          <div className="list-toolbar"><button className="toolbar-button" onClick={() => loadList()}><RotateCcw size={15} /> Refresh</button><div className="toolbar-spacer" /><span className="results-count">{emails.length === 200 ? 'Latest 200 messages' : `${emails.length} message${emails.length === 1 ? '' : 's'}`}</span></div>
          <div className="email-list" aria-live="polite">
            {loadingList ? <div className="loading-state"><LoaderCircle className="spin" size={20} /> Loading your mail…</div> : emails.length ? emails.map((email) => <EmailRow key={email.id} email={email} folder={folder} selected={Number(selectedId) === Number(email.id)} onOpen={() => openEmail(email.id)} onStar={(e) => toggleStar(e, email)} />) : <EmptyList folder={folder} searching={Boolean(query)} onCompose={() => setCompose({ to: '', cc: '', subject: '', body: '', departmentIds: [], companyWide: false, files: [] })} />}
          </div>
        </div>
        <div className={`detail-pane ${selectedEmail ? 'detail-visible' : ''}`}>
          {selectedEmail ? <EmailDetail email={selectedEmail} folder={folder} loading={loadingDetail} onBack={() => { setSelectedId(null); setSelectedEmail(null); }} onStar={() => toggleStar(null, selectedEmail)} onTrash={() => moveToTrash(selectedEmail.id)} onRestore={() => restoreEmail(selectedEmail.id)} onPermanent={() => emptyTrash(selectedEmail.id)} onReply={() => beginReplyOrForward('reply')} onForward={() => beginReplyOrForward('forward')} onEdit={editSelectedDraft} onToggleRead={() => toggleRead(selectedEmail)} notify={notify} /> : <WelcomePane user={user} />}
        </div>
      </section>}
    </main>

    {mobileNav && <button className="scrim nav-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
    {compose && <ComposeWindow initial={compose} contacts={contacts} departments={departments} onClose={() => setCompose(null)} onSaved={async (id, message) => { setCompose(null); setFolder('drafts'); setPanel('mail'); setSelectedId(null); setSelectedEmail(null); await loadList('drafts'); if (id) await openEmail(id); notify(message); }} onSent={async () => { setCompose(null); setFolder('sent'); setPanel('mail'); setSelectedId(null); setSelectedEmail(null); await loadList('sent'); notify('Your email is on its way'); }} notify={notify} />}
    {showContacts && <ContactsModal contacts={contacts} onClose={() => setShowContacts(false)} onCompose={(person) => { setShowContacts(false); setCompose({ to: person.email, cc: '', subject: '', body: '', departmentIds: [], companyWide: false, files: [] }); }} />}
    {showProfile && <ProfileModal user={user} onClose={() => setShowProfile(false)} onSave={(updated) => { setUser(updated); setShowProfile(false); notify('Profile updated'); }} onLogout={logout} notify={notify} />}
    {toast && <div className="toast"><Check size={16} />{toast}</div>}
  </div>;
}

function Login({ onLogin, error, setError }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [showPassword, setShowPassword] = useState(false); const [busy, setBusy] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL;
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { onLogin(await request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const openAdminContact = () => {
    if (supportEmail) window.location.href = `mailto:${supportEmail}?subject=${encodeURIComponent('Staff Mail access')}`;
    else setShowContact(true);
  };
  return <div className="login-screen"><div className="login-left"><div className="login-brand"><div className="brand-mark"><Mail size={19} strokeWidth={2.5} /></div><span>staff mail</span><span className="brand-dot">.</span></div><div className="login-pitch"><div className="pitch-label"><span /> INTERNAL COMMUNICATION, REIMAGINED</div><h1>Good work<br />starts with a<br /><em>hello.</em></h1><p>A quieter, more focused space for your team to share ideas and get things done.</p><div className="pitch-art"><div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-circle"><Mail size={33} /></div><div className="art-note note-one"><span className="note-avatar avatar-mint">JM</span><div><b>Just sent it over</b><small>2 minutes ago</small></div><Check size={15} /></div><div className="art-note note-two"><span className="note-avatar avatar-orange">AK</span><div><b>Project update</b><small>Thanks for sharing!</small></div></div><span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✦</span></div><div className="login-footer"><Shield size={14} /> Private to your organization <span>·</span> Built for better work</div></div></div>
    <div className="login-right"><div className="login-form-wrap"><div className="mobile-login-brand"><div className="brand-mark"><Mail size={19} /></div><span>staff mail</span></div><div className="form-eyebrow">WELCOME BACK</div><h2>Sign in to your account</h2><p className="login-subtitle">Enter your work email to pick up where you left off.</p><form onSubmit={submit} className="login-form" autoComplete="off"><label>Work email<div className="input-with-icon"><AtSign size={17} /><input name="staff-work-email" type="email" autoComplete="off" required placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div></label><label>Password<div className="input-with-icon"><Shield size={17} /><input name="staff-account-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" required placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" className="show-password" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>{error && <div className="form-error">{error}</div>}<button className="primary-button login-submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : null} Sign in <ArrowRight size={17} /></button></form><div className="no-account">Need a staff account? <button type="button" className="contact-admin-link" onClick={openAdminContact}>Contact your administrator</button></div><div className="login-legal">By continuing, you agree to your organization’s <a href="#security">acceptable use policy</a>.</div></div><div className="login-side-footer"><span>© 2026 Staff Mail</span><button type="button" onClick={openAdminContact}>Need help?</button></div>{showContact && <div className="modal-scrim contact-scrim" onMouseDown={(event) => event.target === event.currentTarget && setShowContact(false)}><section className="modal-card contact-card"><div className="modal-header"><div><span className="modal-icon"><CircleHelp size={18} /></span><div><h2>Account access</h2><p>Staff accounts are managed by your organization.</p></div></div><button className="icon-button" onClick={() => setShowContact(false)} aria-label="Close"><X size={18} /></button></div><div className="contact-body"><p>Ask your workspace administrator to create your staff account or reset your password. Public signup is disabled for this system.</p>{supportEmail ? <a className="primary-button" href={`mailto:${supportEmail}?subject=${encodeURIComponent('Staff Mail access')}`}><Mail size={15} /> Email administrator</a> : <p className="contact-config-note">No administrator email is configured here yet. Set <code>VITE_SUPPORT_EMAIL</code> in <code>client/.env</code> to enable direct email contact.</p>}</div></section></div>}</div></div>;
}

function Avatar({ name, small = false }) { return <span className={`avatar ${small ? 'avatar-small' : ''}`}>{initials(name)}</span>; }

function EmailRow({ email, folder, selected, onOpen, onStar }) {
  const sender = folder === 'sent' ? `To: ${email.recipient_names || 'No recipients'}` : email.sender_name;
  const preview = (email.body || '').replace(/\s+/g, ' ').trim();
  return <article className={`email-row ${!email.is_read && folder === 'inbox' ? 'unread' : ''} ${selected ? 'selected' : ''}`} onClick={onOpen} tabIndex="0" onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
    <button className={`star-button ${email.is_starred ? 'starred' : ''}`} onClick={onStar} aria-label={email.is_starred ? 'Remove star' : 'Star email'}><Star size={16} fill={email.is_starred ? 'currentColor' : 'none'} /></button>
    <Avatar name={folder === 'sent' ? 'Me' : email.sender_name} /><div className="email-row-content"><div className="email-row-top"><span className="sender-name">{sender}</span><span className="row-date">{prettyDate(email.created_at)}</span></div><div className="email-subject">{email.subject || '(no subject)'}{Number(email.attachment_count) > 0 && <Paperclip size={13} />}</div><div className="email-preview">{preview || 'No message content'}</div></div>
  </article>;
}

function EmptyList({ folder, searching, onCompose }) {
  const content = searching ? ['No results found', 'Try another name, subject, or keyword.'] : folder === 'inbox' ? ['Your inbox is all clear', 'When someone emails you, it’ll show up here.'] : folder === 'drafts' ? ['No drafts yet', 'Start a note and save it for later.'] : folder === 'sent' ? ['Nothing sent yet', 'Messages you send will appear here.'] : folder === 'starred' ? ['No starred messages', 'Star important conversations to find them quickly.'] : ['Trash is empty', 'Deleted messages will stay here until you remove them.'];
  return <div className="empty-state"><div className="empty-icon"><Mail size={23} /></div><h3>{content[0]}</h3><p>{content[1]}</p>{folder === 'inbox' && !searching && <button className="text-button" onClick={onCompose}><Plus size={15} /> Compose a message</button>}</div>;
}

function WelcomePane({ user }) {
  return <div className="welcome-pane"><div className="welcome-art"><div className="welcome-sun" /><div className="welcome-card"><div className="welcome-card-head"><span /><span /><span /></div><div className="welcome-avatar"><Mail size={24} /></div><div className="welcome-lines"><i /><i /><i /></div><div className="welcome-card-footer"><span /> <b>All caught up</b></div></div><div className="welcome-float float-left"><Check size={14} /> Sent with care</div><div className="welcome-float float-right"><Star size={14} /> For later</div></div><div className="welcome-copy"><span className="welcome-kicker">A LITTLE SPACE TO THINK</span><h2>Make room for<br />good conversations.</h2><p>Choose an email from your list to read it here. Your next great idea might be one message away.</p><div className="welcome-user"><Avatar name={user.name} small /><span>Signed in as <strong>{user.name}</strong></span><span className="online-dot" /></div></div></div>;
}

function EmailDetail({ email, folder, loading, onBack, onStar, onTrash, onRestore, onPermanent, onReply, onForward, onEdit, onToggleRead, notify }) {
  const recipientNames = (email.recipients || []).map((person) => person.name).join(', ') || (folder === 'drafts' ? email.draft_to : '') || 'you';
  const downloadFile = async (attachment) => {
    try {
      const blob = await request(`/emails/${email.id}/attachments/${attachment.id}`);
      const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = attachment.original_name; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { notify(error.message); }
  };
  if (loading) return <div className="loading-state detail-loading"><LoaderCircle className="spin" size={20} /> Opening message…</div>;
  return <div className="message-view"><div className="message-toolbar"><button className="icon-button back-button" onClick={onBack} aria-label="Back to mail"><ArrowLeft size={18} /></button><div className="message-toolbar-actions"><button className="toolbar-icon" title={email.is_read ? 'Mark unread' : 'Mark read'} onClick={onToggleRead}><Mail size={17} /></button>{folder === 'trash' ? <><button className="toolbar-icon" title="Restore" onClick={onRestore}><RotateCcw size={17} /></button><button className="toolbar-icon danger-icon" title="Delete permanently" onClick={onPermanent}><Trash2 size={17} /></button></> : <button className="toolbar-icon" title="Move to trash" onClick={onTrash}><Trash2 size={17} /></button>}<span className="toolbar-separator" /><button className="toolbar-icon" title="More actions" onClick={() => notify('More message actions coming soon.')}><MoreHorizontal size={18} /></button></div><span className="message-position">{prettyDate(email.created_at)}</span></div>
    <div className="message-content"><div className="message-subject-row"><h2>{email.subject || '(no subject)'}</h2><button className={`star-button message-star ${email.is_starred ? 'starred' : ''}`} onClick={onStar} aria-label="Star email"><Star size={19} fill={email.is_starred ? 'currentColor' : 'none'} /></button></div><div className="message-sender-row"><Avatar name={email.sender_name} /><div className="sender-details"><strong>{email.sender_name}</strong><span>{email.sender_email}</span></div><span className="message-time">{longDate(email.created_at)}</span></div><div className="message-recipients">to {recipientNames || 'you'} <button title="Show details" onClick={() => notify(`Sent to: ${recipientNames || 'you'}`)}><ChevronDown size={13} /></button></div><div className="message-body">{email.body}</div>
      {email.attachments?.length > 0 && <div className="attachment-list"><div className="attachment-heading"><Paperclip size={15} /> {email.attachments.length} attachment{email.attachments.length === 1 ? '' : 's'}</div>{email.attachments.map((file) => <button key={file.id} className="attachment-card" onClick={() => downloadFile(file)}><span className="file-icon"><FileText size={18} /></span><span className="attachment-name"><strong>{file.original_name}</strong><small>{(Number(file.size_bytes) / 1024).toFixed(0)} KB · Click to download</small></span><Download size={16} /></button>)}</div>}
      {folder === 'drafts' ? <div className="reply-actions"><button className="outline-button" onClick={onEdit}><Pencil size={15} /> Edit draft</button></div> : folder !== 'trash' && <div className="reply-actions"><button className="outline-button" onClick={onReply}><Reply size={16} /> Reply</button><button className="outline-button" onClick={onForward}><Forward size={16} /> Forward</button></div>}</div></div>;
}

function ComposeWindow({ initial, contacts, departments, onClose, onSaved, onSent, notify }) {
  const [to, setTo] = useState(initial.to || ''); const [cc, setCc] = useState(initial.cc || ''); const [subject, setSubject] = useState(initial.subject || ''); const [body, setBody] = useState(initial.body || '');
  const [departmentIds, setDepartmentIds] = useState(initial.departmentIds || []); const [companyWide, setCompanyWide] = useState(Boolean(initial.companyWide));
  const [files, setFiles] = useState(initial.files || []); const [busy, setBusy] = useState(false); const [showCc, setShowCc] = useState(Boolean(initial.cc));
  const bodyRef = useRef(null); const fileRef = useRef(null);
  // Multipart form data lets text fields and uploaded files travel in one request.
  const makeForm = (saveAs) => { const form = new FormData(); form.append('to', to); form.append('cc', cc); form.append('subject', subject); form.append('body', body); form.append('departmentIds', JSON.stringify(departmentIds)); form.append('companyWide', String(companyWide)); form.append('saveAs', saveAs); files.forEach((file) => form.append('attachments', file)); return form; };
  const submit = async (asDraft) => {
    setBusy(true);
    try {
      const isDraft = asDraft;
      const path = initial.draftId ? (asDraft ? `/emails/${initial.draftId}/draft` : `/emails/${initial.draftId}/send`) : '/emails';
      const method = initial.draftId && asDraft ? 'PUT' : 'POST';
      const result = await request(path, { method, body: makeForm(isDraft ? 'draft' : 'send') });
      if (asDraft) await onSaved(result.id || initial.draftId, 'Draft saved'); else await onSent();
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };
  const toggleDepartment = (id) => setDepartmentIds((old) => old.includes(Number(id)) ? old.filter((item) => item !== Number(id)) : [...old, Number(id)]);
  const close = async () => {
    if (to || cc || subject || body || departmentIds.length || companyWide || files.length) await submit(true); else onClose();
  };
  return <div className="compose-overlay"><div className="compose-window"><div className="compose-titlebar"><div><span className="compose-title-icon"><Pencil size={15} /></span><strong>{initial.draftId ? 'Edit draft' : 'New message'}</strong><span className="save-state"><Check size={12} /> Saved privately</span></div><div className="compose-title-actions"><button onClick={close} title="Close and save"><X size={17} /></button></div></div>
    <div className="compose-fields"><label className="compose-line"><span>To</span><input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Work email; separate multiple with commas" autoFocus list="staff-contacts" /><button className="cc-toggle" onClick={() => setShowCc((v) => !v)}>{showCc ? 'Hide CC' : 'CC'}</button></label>
      {showCc && <label className="compose-line"><span>CC</span><input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Add people to copy" list="staff-contacts" /></label>}
      <datalist id="staff-contacts">{contacts.map((person) => <option key={person.id} value={person.email}>{person.name}</option>)}</datalist>
      <label className="compose-line"><span>Subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Add a subject" /></label>
      <div className="group-send-row"><span>Send to</span><div className="group-options"><select value="" onChange={(e) => e.target.value && toggleDepartment(e.target.value)}><option value="">＋ Department</option>{departments.map((team) => <option key={team.id} value={team.id}>{team.name} ({team.member_count})</option>)}</select><label className="company-option"><input type="checkbox" checked={companyWide} onChange={(e) => setCompanyWide(e.target.checked)} /><span>Everyone</span></label>{departmentIds.map((id) => { const team = departments.find((item) => Number(item.id) === Number(id)); return <button key={id} className="selected-team" onClick={() => toggleDepartment(id)}>{team?.name || 'Department'} <X size={12} /></button>; })}</div></div>
    </div>
    <textarea ref={bodyRef} className="compose-body" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message..." />
    {files.length > 0 && <div className="compose-files">{files.map((file, index) => <div className="compose-file" key={`${file.name}-${index}`}><Paperclip size={14} /><span>{file.name}</span><button onClick={() => setFiles((old) => old.filter((_, i) => i !== index))}><X size={14} /></button></div>)}</div>}
    <div className="compose-footer"><div><button className="primary-button send-button" disabled={busy} onClick={() => submit(false)}>{busy ? <LoaderCircle className="spin" size={16} /> : <Send size={15} />} Send <ArrowRight size={14} /></button><button className="compose-tool" onClick={() => fileRef.current?.click()} title="Attach files"><Paperclip size={18} /></button><input ref={fileRef} type="file" multiple hidden onChange={(e) => setFiles((old) => [...old, ...Array.from(e.target.files || [])].slice(0, 8))} /><button className="compose-tool" title="Formatting" onClick={() => { bodyRef.current?.focus(); notify('Tip: plain text keeps messages easy to read.'); }}><Settings2 size={18} /></button></div><div className="compose-footer-right"><span>{body.length}/100,000</span><button className="save-draft" onClick={() => submit(true)} disabled={busy}><FileText size={15} /> Save draft</button></div></div>
    </div></div>;
}

function ContactsModal({ contacts, onClose, onCompose }) {
  const [filter, setFilter] = useState('');
  const people = useMemo(() => contacts.filter((person) => `${person.name} ${person.email} ${person.department_name || ''} ${person.title || ''}`.toLowerCase().includes(filter.toLowerCase())), [contacts, filter]);
  return <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><section className="modal-card contacts-modal"><div className="modal-header"><div><span className="modal-icon"><Users size={18} /></span><div><h2>People</h2><p>{contacts.length} colleagues in your organization</p></div></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><div className="modal-search"><Search size={16} /><input placeholder="Find a colleague..." value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus /></div><div className="people-list">{people.map((person) => <div className="person-row" key={person.id}><Avatar name={person.name} /><div className="person-info"><strong>{person.name}</strong><span>{person.title || person.role} {person.department_name && `· ${person.department_name}`}</span><small>{person.email}</small></div><button className="person-mail" onClick={() => onCompose(person)}><MailPlus size={15} /><span>Message</span></button></div>)}{!people.length && <div className="no-people">No colleagues match that search.</div>}</div></section></div>;
}

function ProfileModal({ user, onClose, onSave, onLogout, notify }) {
  const [name, setName] = useState(user.name); const [title, setTitle] = useState(user.title || ''); const [phone, setPhone] = useState(user.phone || '');
  const [currentPassword, setCurrentPassword] = useState(''); const [newPassword, setNewPassword] = useState(''); const [busy, setBusy] = useState(false);
  const saveProfile = async (event) => { event.preventDefault(); setBusy(true); try { const { user: updated } = await request('/auth/profile', { method: 'PATCH', body: JSON.stringify({ name, title, phone }) }); onSave(updated); } catch (error) { notify(error.message); } finally { setBusy(false); } };
  const changePassword = async (event) => { event.preventDefault(); setBusy(true); try { await request('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }); setCurrentPassword(''); setNewPassword(''); notify('Password updated'); } catch (error) { notify(error.message); } finally { setBusy(false); } };
  return <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><section className="modal-card profile-modal"><div className="modal-header"><div><span className="modal-icon"><UserRound size={18} /></span><div><h2>Your profile</h2><p>Manage your account and preferences</p></div></div><button className="icon-button" onClick={onClose}><X size={18} /></button></div><div className="profile-summary"><Avatar name={user.name} /><div><strong>{user.name}</strong><span>{user.email}</span><small>{user.role === 'admin' ? 'Administrator' : 'Staff member'}{user.department_name ? ` · ${user.department_name}` : ''}</small></div></div><form className="profile-form" onSubmit={saveProfile}><div className="section-title">PERSONAL DETAILS</div><label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required minLength="2" /></label><div className="profile-two-col"><label>Job title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Product Designer" /></label><label>Phone number<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Optional" /></label></div><button className="primary-button profile-save" disabled={busy}>Save changes</button></form><form className="profile-form password-form" onSubmit={changePassword}><div className="section-title">CHANGE PASSWORD</div><label>Current password<input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required /></label><label>New password <small className="label-hint">At least 10 characters</small><input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength="10" /></label><button className="outline-button">Update password</button></form><button className="logout-row" onClick={onLogout}><LogOut size={16} /> Sign out of Staff Mail <ArrowRight size={15} /></button></section></div>;
}

function AdminDashboard({ stats, users, departments, reload, notify }) {
  const [showUserForm, setShowUserForm] = useState(false); const [showDeptForm, setShowDeptForm] = useState(false);
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', departmentId: '', title: '' }); const [deptName, setDeptName] = useState(''); const [deptDescription, setDeptDescription] = useState(''); const [busy, setBusy] = useState(false);
  const createUser = async (event) => { event.preventDefault(); setBusy(true); try { await request('/admin/users', { method: 'POST', body: JSON.stringify({ ...userForm, departmentId: userForm.departmentId || null }) }); setUserForm({ name: '', email: '', password: '', departmentId: '', title: '' }); setShowUserForm(false); await reload(); notify('Staff account created'); } catch (error) { notify(error.message); } finally { setBusy(false); } };
  const createDepartment = async (event) => { event.preventDefault(); setBusy(true); try { await request('/admin/departments', { method: 'POST', body: JSON.stringify({ name: deptName, description: deptDescription }) }); setDeptName(''); setDeptDescription(''); setShowDeptForm(false); await reload(); notify('Department added'); } catch (error) { notify(error.message); } finally { setBusy(false); } };
  const updateAccountStatus = async (person, status) => {
    const action = status === 'active' ? 'Reactivate' : status === 'suspended' ? 'Suspend' : 'Deactivate';
    const detail = status === 'active'
      ? 'They will regain access to their existing messages, drafts, and attachments.'
      : 'They will not be able to sign in. Their existing messages, drafts, and attachments will be kept.';
    if (!window.confirm(`${action} ${person.name}’s account? ${detail}`)) return;
    try {
      await request(`/admin/users/${person.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await reload();
      notify(`Account ${status}`);
    } catch (error) { notify(error.message); }
  };
  const deleteDepartment = async (team) => { if (!window.confirm(`Delete ${team.name}? Staff will become unassigned.`)) return; try { await request(`/admin/departments/${team.id}`, { method: 'DELETE' }); await reload(); notify('Department deleted'); } catch (error) { notify(error.message); } };
  return <section className="admin-page"><div className="admin-heading"><div><div className="eyebrow">WORKSPACE OVERVIEW</div><h1>Admin dashboard</h1><p>Manage the people and teams behind your organization.</p></div><div className="admin-date"><span className="online-dot" /> System active</div></div>
    <div className="stats-grid"><StatCard Icon={Users} label="Total users" value={stats?.totalUsers ?? '—'} note="Across all departments" tone="lavender" /><StatCard Icon={ActivityIcon} label="Active users" value={stats?.activeUsers ?? '—'} note="Active in the last 30 days" tone="mint" /><StatCard Icon={Mail} label="Total emails" value={stats?.totalEmails ?? '—'} note="Messages in the system" tone="peach" /></div>
    <div className="admin-content-grid"><div className="admin-card user-admin-card"><div className="admin-card-head"><div><h2>Staff accounts</h2><p>Manage access to your workspace.</p></div><button className="primary-button small-primary" onClick={() => setShowUserForm((v) => !v)}><Plus size={15} /> Add staff</button></div>
      {showUserForm && <form className="admin-form" onSubmit={createUser} autoComplete="off"><div className="form-grid"><label>Full name<input name="new-staff-name" autoComplete="off" required minLength="2" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} placeholder="Jordan Lee" /></label><label>Work email<input name="new-staff-email" type="email" autoComplete="off" required value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} placeholder="jordan@company.com" /></label><label>Temporary password<input name="new-staff-password" type="password" autoComplete="new-password" required minLength="10" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="At least 10 characters" /></label><label>Department<select value={userForm.departmentId} onChange={(e) => setUserForm({ ...userForm, departmentId: e.target.value })}><option value="">Unassigned</option>{departments.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label><label>Job title<input autoComplete="off" value={userForm.title} onChange={(e) => setUserForm({ ...userForm, title: e.target.value })} placeholder="Optional" /></label></div><div className="form-actions"><button type="button" className="text-button" onClick={() => setShowUserForm(false)}>Cancel</button><button className="primary-button" disabled={busy}>Create account <ArrowRight size={14} /></button></div></form>}
      <div className="users-table-wrap"><table className="users-table"><thead><tr><th>NAME</th><th>DEPARTMENT</th><th>STATUS</th><th>LAST ACTIVE</th><th>ACTIONS</th></tr></thead><tbody>{users.map((person) => {
        const status = person.account_status || (person.is_active ? 'active' : 'deactivated');
        const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
        return <tr key={person.id}>
          <td><div className="staff-cell"><Avatar name={person.name} small /><div><strong>{person.name}</strong><span>{person.email}</span></div></div></td>
          <td>{person.department_name || <span className="table-muted">Unassigned</span>}</td>
          <td><span className={`status-pill status-${status}`}><i /> {statusLabel}</span></td>
          <td className="table-date">{person.last_active_at ? prettyDate(person.last_active_at) : 'Never'}</td>
          <td><div className="account-actions">
            {status === 'active' && <button className="account-action-button account-suspend" onClick={() => updateAccountStatus(person, 'suspended')} aria-label={`Suspend ${person.name}`} title="Suspend temporarily">Suspend</button>}
            {status !== 'deactivated' && <button className="account-action-button account-deactivate" onClick={() => updateAccountStatus(person, 'deactivated')} aria-label={`Deactivate ${person.name}`} title="Deactivate this account">Deactivate</button>}
            {status !== 'active' && <button className="account-action-button account-reactivate" onClick={() => updateAccountStatus(person, 'active')} aria-label={`Reactivate ${person.name}`} title="Restore sign-in access">Reactivate</button>}
          </div></td>
        </tr>;
      })}</tbody></table>{!users.length && <div className="table-empty">No staff accounts yet.</div>}</div>
    </div>
    <div className="admin-card department-card"><div className="admin-card-head"><div><h2>Departments</h2><p>Group your colleagues into teams.</p></div><button className="outline-button small-outline" onClick={() => setShowDeptForm((v) => !v)}><Plus size={15} /> Add team</button></div>{showDeptForm && <form className="dept-form" onSubmit={createDepartment}><input required minLength="2" placeholder="Department name" value={deptName} onChange={(e) => setDeptName(e.target.value)} /><input placeholder="Short description (optional)" value={deptDescription} onChange={(e) => setDeptDescription(e.target.value)} /><button className="primary-button" disabled={busy}>Add</button></form>}<div className="department-list">{departments.map((team, index) => <div className="department-row" key={team.id}><span className={`department-icon dept-tone-${index % 4}`}><Building2 size={17} /></span><div><strong>{team.name}</strong><small>{team.description || `${team.member_count} ${Number(team.member_count) === 1 ? 'member' : 'members'}`}</small></div><span className="department-members">{team.member_count} people</span><button className="table-action" title={`Delete ${team.name}`} onClick={() => deleteDepartment(team)}><X size={15} /></button></div>)}{!departments.length && <div className="table-empty">Create your first department to organize staff.</div>}</div></div></div>
    <div className="admin-note"><Shield size={15} /><span>Suspending or deactivating blocks sign-in but keeps existing messages, drafts, and attachments. Reactivating restores access to that saved account data.</span></div>
  </section>;
}
function StatCard({ Icon, label, value, note, tone }) { return <div className="stat-card"><span className={`stat-icon stat-${tone}`}><Icon size={18} /></span><span className="stat-label">{label}</span><strong>{value}</strong><small>{note}</small><span className={`stat-decoration deco-${tone}`}><Icon size={72} /></span></div>; }
function ActivityIcon(props) { return <Clock3 {...props} />; }

export default App;
