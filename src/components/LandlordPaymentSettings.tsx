import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';

type Props = { userId: string };
type Instructions = { mpesa_instructions: string; bank_instructions: string; cash_instructions: string };
const blank: Instructions = { mpesa_instructions: '', bank_instructions: '', cash_instructions: '' };

export default function LandlordPaymentSettings({ userId }: Props) {
  const [values, setValues] = useState<Instructions>(blank);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) { setError('Supabase is not connected.'); setLoading(false); return; }
      const { data, error: loadError } = await supabase.from('landlord_payment_instructions')
        .select('mpesa_instructions,bank_instructions,cash_instructions').eq('landlord_user_id', userId).maybeSingle();
      if (!active) return;
      if (loadError) setError(loadError.message);
      else if (data) setValues({ mpesa_instructions: data.mpesa_instructions ?? '', bank_instructions: data.bank_instructions ?? '', cash_instructions: data.cash_instructions ?? '' });
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [userId]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return setError('Supabase is not connected.');
    setSaving(true); setError(''); setNotice('');
    const details = {
      mpesa_instructions: values.mpesa_instructions.trim() || null,
      bank_instructions: values.bank_instructions.trim() || null,
      cash_instructions: values.cash_instructions.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error: saveError } = Object.values(details).slice(0, 3).every((value) => value === null)
      ? await supabase.from('landlord_payment_instructions').delete().eq('landlord_user_id', userId)
      : await supabase.from('landlord_payment_instructions').upsert({ landlord_user_id: userId, ...details });
    if (saveError) setError(saveError.message);
    else setNotice('Your payment instructions are saved. Students assigned to your rooms can view them.');
    setSaving(false);
  };

  return <section className="landlord-payment-settings">
    <div className="landlord-payment-settings-heading"><div><span className="eyebrow">DIRECT TO YOU</span><h2>Rent & deposit payment details</h2><p>Students pay you directly using these details. Chuka Comrades only records payments and balances.</p></div><span className="landlord-payment-settings-mark" aria-hidden="true">↗</span></div>
    {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="staff-success" role="status">{notice}</p>}
    <form className="landlord-payment-settings-form" onSubmit={(event) => void save(event)}>
      <label><span>M-Pesa instructions</span><small>For example: Send to 07… or Paybill 123456, account Green B89</small><textarea rows={2} maxLength={500} value={values.mpesa_instructions} onChange={(event) => setValues((old) => ({ ...old, mpesa_instructions: event.target.value }))} placeholder="Enter your M-Pesa number, Till or Paybill details" /></label>
      <label><span>Bank transfer instructions</span><small>Bank name, account name and account number</small><textarea rows={2} maxLength={500} value={values.bank_instructions} onChange={(event) => setValues((old) => ({ ...old, bank_instructions: event.target.value }))} placeholder="Enter your bank transfer details" /></label>
      <label><span>Cash payment instructions</span><small>Where and how a student should pay cash</small><textarea rows={2} maxLength={500} value={values.cash_instructions} onChange={(event) => setValues((old) => ({ ...old, cash_instructions: event.target.value }))} placeholder="Enter where the student can pay you" /></label>
      <div className="landlord-payment-settings-footer"><small>Leave a method blank if you do not accept it. Students can submit a payment record; your confirmation updates the tracker.</small><button className="button button-dark" disabled={loading || saving}>{loading ? 'Loading…' : saving ? 'Saving…' : 'Save payment details'}</button></div>
    </form>
  </section>;
}
