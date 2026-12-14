type Props = { name: string; trialEndsAt: string | null; onContinue: () => void };

export default function StudentWelcome({ name, trialEndsAt, onContinue }: Props) {
  const endDate = trialEndsAt ? new Date(trialEndsAt) : null;
  const daysLeft = endDate ? Math.max(0, Math.ceil((endDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000))) : 0;
  const trialActive = Boolean(endDate && endDate.getTime() > Date.now());

  return <div className="modal-layer student-welcome-layer">
    <section className="auth-dialog student-welcome-card" role="dialog" aria-modal="true" aria-labelledby="student-welcome-title">
      <img className="student-welcome-logo" src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" />
      <span className="eyebrow">CHUKA COMRADES · OFF-CAMPUS HOSTELS</span>
      <h2 id="student-welcome-title">Welcome, {name.split(' ')[0]}.</h2>
      {trialActive ? <>
        <div className="trial-status"><span className="trial-spark">✳</span><div><strong>Your 7-day free period is active</strong><small>{daysLeft} {daysLeft === 1 ? 'day' : 'days'} remaining · ends {endDate?.toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' })}</small></div></div>
        <p className="dialog-subtitle">Explore off-campus accommodation through Chuka Comrades. Your free period began when you completed your student profile.</p>
      </> : <p className="dialog-subtitle">Your student account is ready. You can explore off-campus accommodation through Chuka Comrades.</p>}
      <button className="button button-dark form-submit" type="button" onClick={onContinue}>Continue to Chuka Comrades <span>→</span></button>
    </section>
  </div>;
}
