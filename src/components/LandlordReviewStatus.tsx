type Props = { status: 'pending' | 'approved'; onSignOut: () => void; onContinue: () => void };

export default function LandlordReviewStatus({ status, onSignOut, onContinue }: Props) {
  const approved = status === 'approved';
  return <div className="modal-layer">
    <section className="auth-dialog landlord-status-card" role="dialog" aria-modal="true" aria-labelledby="landlord-status-title">
      <img className="student-welcome-logo" src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" />
      <span className="eyebrow">LANDLORD ACCOUNT</span>
      <h2 id="landlord-status-title">{approved ? 'Your profile is approved.' : 'Your profile is under review.'}</h2>
      <p className="dialog-subtitle">{approved
        ? 'An accommodation manager verified your details and ownership documents. Hostel listing tools will be the next landlord section.'
        : 'An accommodation manager will review your selfie, ID, and ownership proof. We will show your decision here when it is recorded.'}</p>
      <div className={`landlord-status-banner${approved ? ' approved' : ''}`}><span>{approved ? '✓' : '◷'}</span><strong>{approved ? 'Approved' : 'Pending manager review'}</strong></div>
      <button className="button button-dark form-submit" type="button" onClick={onContinue}>Continue <span>→</span></button>
      <p className="dialog-foot"><button type="button" onClick={onSignOut}>Sign out</button></p>
    </section>
  </div>;
}
