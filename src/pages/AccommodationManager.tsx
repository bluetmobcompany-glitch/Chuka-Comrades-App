import type { User } from 'firebase/auth';
import { signOut } from 'firebase/auth';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Building2, House, LogOut, ShieldCheck, Search, RefreshCw, ExternalLink, CheckCircle2, XCircle, Clock3, FileText } from 'lucide-react';
import { auth } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import './AccommodationManager.css';

type Props = { user: User | null; onSignIn: () => Promise<void> };
type Status = 'pending' | 'approved' | 'rejected';
type HostelIssue = {id:string;student_name:string;student_phone:string;reporter_name?:string;reporter_phone?:string|null;is_roommate_report?:boolean;category:string;subject:string;description:string;status:string;landlord_reply:string|null;manager_note:string|null;created_at:string;hostel_name:string;area:string;room_number:string};
type Oversight = {summary:{hostels:number;active_tenants:number;open_issues:number;escalated_issues:number;verified_payments_kes:number};issues:HostelIssue[]};
type Application = { id: string; full_name: string; email: string; phone_e164: string; whatsapp_e164: string; status: Status; review_note: string | null; created_at: string; reviewed_at: string | null; selfie_url?: string; id_front_url?: string; id_back_url?: string; ownership_proof_url?: string };
const base = import.meta.env.BASE_URL;
const MANAGER_EMAIL = 'barasasido@gmail.com';

export default function AccommodationManager({ user, onSignIn }: Props) {
  const authorised = user?.email?.trim().toLowerCase() === MANAGER_EMAIL;
  const [applications, setApplications] = useState<Application[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState<'all' | Status>('pending');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Application | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewMessage, setReviewMessage] = useState('');
  const [oversight,setOversight]=useState<Oversight|null>(null);
  const [oversightLoading,setOversightLoading]=useState(false);
  const [oversightError,setOversightError]=useState('');
  const [issueFilter,setIssueFilter]=useState('escalated');
  const [semesterOverview,setSemesterOverview]=useState<{active_semester:{id:string;name:string;starts_on:string;ends_on:string;amount_kes:number}|null;paid_count:number;pending_count:number}|null>(null);
  const [semesterName,setSemesterName]=useState('Semester 1');
  const [semesterStart,setSemesterStart]=useState(new Date().toISOString().slice(0,10));
  const [semesterEnd,setSemesterEnd]=useState('');
  const [semesterBusy,setSemesterBusy]=useState(false);
  const [semesterMessage,setSemesterMessage]=useState('');

  const loadApplications = useCallback(async () => {
    if (!supabase || !authorised) return;
    setLoadingApps(true); setLoadError('');
    const { data, error } = await supabase.functions.invoke('landlord-onboarding', { body: { action: 'manager-list' } });
    if (error || data?.error) setLoadError(data?.error || error?.message || 'Could not load applications.');
    else setApplications(data.applications || []);
    setLoadingApps(false);
  }, [authorised]);
  useEffect(() => { if (authorised) void loadApplications(); }, [authorised, loadApplications]);
  const loadOversight=useCallback(async()=>{if(!supabase||!authorised)return;setOversightLoading(true);setOversightError('');const {data,error}=await supabase.rpc('manager_hostel_overview');if(error)setOversightError(error.message);else setOversight(data as Oversight);setOversightLoading(false)},[authorised]);
  useEffect(()=>{if(authorised)void loadOversight()},[authorised,loadOversight]);
  const loadSemester=useCallback(async()=>{if(!supabase||!authorised)return;const {data,error}=await supabase.rpc('manager_hostel_semester_overview');if(error){setSemesterMessage(error.message);return;}const result=data as {active_semester:{id:string;name:string;starts_on:string;ends_on:string;amount_kes:number}|null;paid_count:number;pending_count:number};setSemesterOverview(result);if(result.active_semester){setSemesterName(result.active_semester.name);setSemesterStart(result.active_semester.starts_on);setSemesterEnd(result.active_semester.ends_on)}},[authorised]);
  useEffect(()=>{if(authorised)void loadSemester()},[authorised,loadSemester]);
  async function activateSemester(e:FormEvent){e.preventDefault();if(!supabase)return;if(!window.confirm('Activating this semester will expire hostel subscriptions from the previous semester. Students will need to pay KSh 300 again. Continue?'))return;setSemesterBusy(true);setSemesterMessage('');const {data,error}=await supabase.rpc('manager_set_hostel_semester',{p_semester_name:semesterName.trim(),p_starts_on:semesterStart,p_ends_on:semesterEnd});if(error||data?.error)setSemesterMessage(data?.error||error?.message||'Could not activate this semester.');else{setSemesterMessage('New semester activated. Hostel subscriptions now apply to this semester.');await loadSemester()}setSemesterBusy(false)}

  async function updateHostelIssue(issue:HostelIssue,status:string){if(!supabase)return;const note=window.prompt('Add a manager note for the case record:',issue.manager_note||'');if(note===null)return;const {error}=await supabase.rpc('manager_update_hostel_issue',{p_issue_id:issue.id,p_status:status,p_manager_note:note});if(error)setOversightError(error.message);else await loadOversight()}

  const visibleApps = useMemo(() => applications.filter(a => (filter === 'all' || a.status === filter) && `${a.full_name} ${a.email} ${a.phone_e164}`.toLowerCase().includes(search.toLowerCase())), [applications, filter, search]);
  const counts = useMemo(() => ({ pending: applications.filter(a => a.status === 'pending').length, approved: applications.filter(a => a.status === 'approved').length, rejected: applications.filter(a => a.status === 'rejected').length }), [applications]);

  async function leave() { if (auth) await signOut(auth); window.location.hash = ''; }
  async function openApplication(app: Application) {
    setSelected(app); setReviewNote(app.review_note || ''); setReviewMessage('');
    if (!supabase) return;
    const { data, error } = await supabase.functions.invoke('landlord-onboarding', { body: { action: 'manager-documents', application_id: app.id } });
    if (error || data?.error) { setReviewMessage(data?.error || error?.message || 'Could not load private documents.'); return; }
    setSelected({ ...app, ...data.documents });
  }
  async function reviewApplication(status: 'approved' | 'rejected') {
    if (!selected || !supabase) return;
    if (status === 'rejected' && reviewNote.trim().length < 5) { setReviewMessage('Add a reason of at least five characters before rejecting.'); return; }
    setReviewBusy(true); setReviewMessage('');
    const { data, error } = await supabase.functions.invoke('landlord-onboarding', { body: { action: 'manager-review', application_id: selected.id, status, review_note: reviewNote.trim() } });
    if (error || data?.error) setReviewMessage(data?.error || error?.message || 'Could not save this decision.');
    else { setReviewMessage(status === 'approved' ? 'Landlord approved successfully.' : 'Application rejected.'); await loadApplications(); setSelected({ ...selected, status, review_note: reviewNote.trim() }); }
    setReviewBusy(false);
  }

  return <div className="accommodation-manager">
    <header className="am-topbar"><a className="am-brand" href={base}><img src={`${base}hostel-logo.svg`} alt="Chuka House Connect" /><span><strong>CHUKA HOUSE CONNECT</strong><small>Accommodation management</small></span></a>{user && authorised && <button className="am-signout" onClick={leave}><LogOut size={16}/> Sign out</button>}</header>
    <main className="am-main">
      <div className="am-welcome"><span className="am-kicker"><ShieldCheck size={15}/> RESTRICTED STAFF PROFILE</span><h1>Accommodation <em>Manager</em></h1><p>Review landlord applications, verify supporting documents and control who can list accommodation.</p></div>
      {!user ? <section className="am-card am-login"><div className="am-icon"><ShieldCheck size={28}/></div><h2>Manager sign in</h2><p>This profile is restricted to the authorised accommodation manager email.</p><button className="am-primary" onClick={() => void onSignIn()}>Continue with Google</button></section>
      : !authorised ? <section className="am-card am-denied"><ShieldCheck size={28}/><h2>Access not authorised</h2><p>This Google account is not permitted to access the accommodation manager profile.</p><button className="am-primary" onClick={leave}>Sign out</button></section>
      : <section className="am-dashboard">
        <div className="am-account"><div className="am-avatar">{(user.displayName || 'A').charAt(0).toUpperCase()}</div><div><strong>{user.displayName || 'Accommodation Manager'}</strong><small>{MANAGER_EMAIL}</small></div><span className="am-authorised"><ShieldCheck size={14}/> Authorised</span></div>
        <div className="am-stats">
          <button className={filter === 'pending' ? 'active' : ''} onClick={() => setFilter('pending')}><Clock3/><span><b>{counts.pending}</b><small>Pending review</small></span></button>
          <button className={filter === 'approved' ? 'active' : ''} onClick={() => setFilter('approved')}><CheckCircle2/><span><b>{counts.approved}</b><small>Approved</small></span></button>
          <button className={filter === 'rejected' ? 'active' : ''} onClick={() => setFilter('rejected')}><XCircle/><span><b>{counts.rejected}</b><small>Rejected</small></span></button>
        </div>
        <section className="am-card am-subscription-admin">
          <div className="am-section-head"><div><span className="am-kicker">STUDENT HOSTEL ACCESS</span><h2>Semester subscription control</h2><p>Set the active semester. Students pay KSh 300 once for access to the Student Hostel page during that semester.</p></div><button className="am-refresh" onClick={()=>void loadSemester()}>Refresh</button></div>
          {semesterOverview?.active_semester?<div className="am-semester-current"><div><small>ACTIVE SEMESTER</small><b>{semesterOverview.active_semester.name}</b><span>{semesterOverview.active_semester.starts_on} – {semesterOverview.active_semester.ends_on}</span></div><strong>KSh {semesterOverview.active_semester.amount_kes}</strong><div className="am-semester-counts"><span><b>{semesterOverview.paid_count}</b><small>Paid</small></span><span><b>{semesterOverview.pending_count}</b><small>Pending</small></span></div></div>:<p className="am-semester-empty">No semester is active. Create one below to enable student hostel subscriptions.</p>}
          <form className="am-semester-form" onSubmit={activateSemester}><label>New semester name<input required minLength={3} maxLength={80} value={semesterName} onChange={e=>setSemesterName(e.target.value)} placeholder="e.g. Semester 1 2027"/></label><label>Start date<input required type="date" value={semesterStart} onChange={e=>setSemesterStart(e.target.value)}/></label><label>End date<input required type="date" min={semesterStart} value={semesterEnd} onChange={e=>setSemesterEnd(e.target.value)}/></label><button className="am-primary" disabled={semesterBusy||!semesterEnd}>{semesterBusy?'Activating…':'Activate new semester'}</button></form>
          {semesterMessage&&<p className={semesterMessage.includes('activated')?'am-success':'am-error'}>{semesterMessage}</p>}
          <small className="am-semester-warning">Activating a new semester makes the previous semester inactive. Previous payment records remain available for audit, but do not unlock the new semester.</small>
        </section>
        <section className="am-card am-oversight"><div className="am-section-head"><div><span className="am-kicker">OPERATIONS & STUDENT WELFARE</span><h2>Accommodation oversight</h2><p>Track landlord activity, tenant accounts and student issues across Chuka hostels.</p></div><button className="am-refresh" onClick={()=>void loadOversight()} disabled={oversightLoading}><RefreshCw size={16}/> Refresh</button></div>{oversightError&&<p className="am-error">{oversightError}</p>}{oversightLoading&&!oversight?<div className="am-empty">Loading accommodation records…</div>:oversight&&<><div className="am-oversight-stats"><article><b>{oversight.summary.hostels}</b><small>Listed hostels</small></article><article><b>{oversight.summary.active_tenants}</b><small>Active tenants</small></article><article><b>{oversight.summary.open_issues}</b><small>Open issues</small></article><article><b>{oversight.summary.escalated_issues}</b><small>Escalated</small></article><article><b>KSh {Number(oversight.summary.verified_payments_kes||0).toLocaleString('en-KE')}</b><small>Payments landlords recorded</small></article></div><div className="am-tools"><label className="am-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search student, hostel or issue"/></label><select className="am-filter" value={issueFilter} onChange={e=>setIssueFilter(e.target.value)}><option value="escalated">Escalated only</option><option value="all">All issues</option><option value="submitted">Submitted</option><option value="acknowledged">Acknowledged</option><option value="in_progress">In progress</option><option value="waiting_for_student">Waiting for student</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></div><div className="am-issue-list">{oversight.issues.filter(i=>(issueFilter==='all'||i.status===issueFilter)&&[i.student_name,i.reporter_name,i.hostel_name,i.subject,i.description].join(' ').toLowerCase().includes(search.toLowerCase())).map(issue=><article key={issue.id}><div className="am-issue-title"><div><b>{issue.subject}</b><span className={'am-status '+(issue.status==='escalated'?'rejected':issue.status==='resolved'?'approved':'pending')}>{issue.status.replace('_',' ')}</span></div><small>Reported by {issue.reporter_name||issue.student_name}{issue.is_roommate_report?' (roommate)':''} · {issue.reporter_phone||issue.student_phone} · Primary tenant: {issue.student_name} · {issue.hostel_name}, {issue.area} · Room {issue.room_number}</small><p>{issue.description}</p>{issue.landlord_reply&&<p><strong>Landlord response:</strong> {issue.landlord_reply}</p>}{issue.manager_note&&<p><strong>Manager note:</strong> {issue.manager_note}</p>}</div><div className="am-issue-actions"><button onClick={()=>void updateHostelIssue(issue,'in_progress')}>Investigating</button><button onClick={()=>void updateHostelIssue(issue,'waiting_for_student')}>Awaiting student</button><button onClick={()=>void updateHostelIssue(issue,'resolved')}>Resolve</button>{issue.is_roommate_report&&!issue.reporter_phone?<a href={'https://wa.me/'+issue.student_phone.replace(/\D/g,'')+'?text='+encodeURIComponent('Hello '+issue.student_name+', the Accommodation Manager is following up on a room issue reported by your roommate: '+issue.subject)} target="_blank" rel="noreferrer">Contact primary tenant</a>:<a href={'https://wa.me/'+(issue.reporter_phone||issue.student_phone).replace(/\D/g,'')+'?text='+encodeURIComponent('Hello '+(issue.reporter_name||issue.student_name)+', the Accommodation Manager is following up on your hostel issue: '+issue.subject)} target="_blank" rel="noreferrer">Contact reporter</a>}</div></article>)}{!oversight.issues.length&&<div className="am-empty">No student accommodation issues have been reported.</div>}</div></>}</section>
        <section className="am-card am-applications">
          <div className="am-section-head"><div><span className="am-kicker">LANDLORD VERIFICATION</span><h2>Applications</h2><p>Open an application to inspect its documents and record a decision.</p></div><button className="am-refresh" onClick={() => void loadApplications()} disabled={loadingApps}><RefreshCw size={16}/> Refresh</button></div>
          <div className="am-tools"><label className="am-search"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email or phone"/></label><button className={filter === 'all' ? 'am-filter active' : 'am-filter'} onClick={() => setFilter('all')}>All applications</button></div>
          {loadError && <p className="am-error">{loadError}</p>}
          {loadingApps ? <div className="am-empty">Loading applications…</div> : visibleApps.length === 0 ? <div className="am-empty">No applications found in this view.</div> : <div className="am-list">{visibleApps.map(app => <button className="am-app-row" key={app.id} onClick={() => void openApplication(app)}><span className="am-app-avatar">{app.full_name.charAt(0).toUpperCase()}</span><span className="am-app-info"><b>{app.full_name}</b><small>{app.email} · {app.phone_e164}</small><small>Submitted {new Date(app.created_at).toLocaleString()}</small></span><span className={`am-status ${app.status}`}>{app.status}</span><ExternalLink size={16}/></button>)}</div>}
        </section>
        <div className="am-grid"><article className="am-card"><div className="am-card-icon"><House/></div><h2>Hostel & property management</h2><p>Property management workspace will be connected to approved landlord accounts.</p><span className="am-coming">Next workspace</span></article><article className="am-card"><div className="am-card-icon"><Building2/></div><h2>Accommodation oversight</h2><p>Monitor accommodation records and maintain accurate listings for students.</p><span className="am-coming">Operations workspace</span></article></div>
        <p className="am-security">Only {MANAGER_EMAIL} can list, inspect or decide landlord applications from this staff workspace. Identity documents are served through short-lived private links.</p>
      </section>}
    </main>
    {selected && <div className="am-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setSelected(null); }}><section className="am-modal" role="dialog" aria-modal="true" aria-labelledby="am-review-title"><div className="am-modal-head"><div><span className="am-kicker">APPLICATION REVIEW</span><h2 id="am-review-title">{selected.full_name}</h2><p>{selected.email} · {selected.phone_e164}</p></div><button className="am-close" onClick={() => setSelected(null)}>×</button></div>
      <div className="am-doc-grid">{([{label:'Selfie',url:selected.selfie_url},{label:'National ID · Front',url:selected.id_front_url},{label:'National ID · Back',url:selected.id_back_url},{label:'Ownership / authority proof',url:selected.ownership_proof_url}] as const).map(doc => <div className="am-doc" key={doc.label}><b><FileText size={15}/>{doc.label}</b>{doc.url ? <a href={doc.url} target="_blank" rel="noreferrer">Open secure document <ExternalLink size={13}/></a> : <small>Generating secure link… or unavailable</small>}</div>)}</div>
      <label className="am-note-label">Review note {selected.status === 'pending' && <small>(required when rejecting)</small>}<textarea value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="Record verification notes or explain what needs correction…" rows={3}/></label>
      {reviewMessage && <p className={reviewMessage.includes('successfully') || reviewMessage === 'Application rejected.' ? 'am-success' : 'am-error'}>{reviewMessage}</p>}
      <div className="am-modal-actions"><span className={`am-status ${selected.status}`}>{selected.status}</span>{selected.status === 'pending' && <><button className="am-reject" disabled={reviewBusy} onClick={() => void reviewApplication('rejected')}><XCircle size={16}/> Reject</button><button className="am-approve" disabled={reviewBusy} onClick={() => void reviewApplication('approved')}><CheckCircle2 size={16}/>{reviewBusy ? 'Saving…' : 'Approve landlord'}</button></>}</div>
    </section></div>}
    <footer>© {new Date().getFullYear()} Chuka Comrades · Chuka House Connect</footer>
  </div>;
}
