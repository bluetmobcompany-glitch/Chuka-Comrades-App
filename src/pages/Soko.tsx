import { useEffect, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { ArrowRight, CheckCircle2, MapPin, MessageCircle, Search, ShieldCheck, ShoppingBag, Store } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './Soko.css'

const BASE = import.meta.env.BASE_URL

type ContactProfile = { phone: string | null; whatsapp: string | null }

function normalizeKenyanPhone(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.startsWith('254') && digits.length === 12) return digits
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`
  if (digits.length === 9 && /^[17]/.test(digits)) return `254${digits}`
  return null
}

function displayKenyanPhone(value: string) {
  const normalized = normalizeKenyanPhone(value)
  return normalized ? `+${normalized}` : value
}

export default function Soko({ user }: { user: User | null }) {
  const [profile, setProfile] = useState<ContactProfile>({ phone: null, whatsapp: null })
  const [phone, setPhone] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    async function loadContactDetails() {
      if (!user || !supabase) {
        if (active) {
          if (user && !supabase) setError('Supabase is not configured. Please try again after the app configuration is fixed.')
          setLoading(false)
        }
        return
      }
      const { data, error: loadError } = await supabase.from('profiles')
        .select('phone,whatsapp')
        .eq('id', user.uid)
        .maybeSingle()
      if (!active) return
      if (loadError) {
        setError(`We couldn't load your contact details: ${loadError.message}`)
      } else {
        const next = { phone: data?.phone ?? null, whatsapp: data?.whatsapp ?? null }
        setProfile(next)
        setPhone(next.phone ?? '')
        setWhatsapp(next.whatsapp ?? '')
        setReady(Boolean(next.phone && next.whatsapp))
      }
      setLoading(false)
    }
    void loadContactDetails()
    return () => { active = false }
  }, [user])

  async function saveContactDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !supabase) {
      setError('Please sign in to Chuka Comrades before setting up Soko.')
      return
    }
    const normalizedPhone = normalizeKenyanPhone(phone)
    const normalizedWhatsapp = normalizeKenyanPhone(whatsapp)
    if (!normalizedPhone || !normalizedWhatsapp) {
      setError('Enter valid Kenyan numbers, for example 0712345678 or 254712345678.')
      return
    }
    setSaving(true)
    setError('')
    const values = { phone: normalizedPhone, whatsapp: normalizedWhatsapp }
    try {
      const { data, error: updateError } = await supabase.from('profiles')
        .update(values).eq('id', user.uid).select('id').maybeSingle()
      if (updateError) throw updateError
      if (!data) {
        const { error: insertError } = await supabase.from('profiles').upsert({
          id: user.uid,
          email: user.email,
          display_name: user.displayName,
          photo_url: user.photoURL,
          ...values,
        }, { onConflict: 'id' })
        if (insertError) throw insertError
      }
      setProfile(values)
      setPhone(values.phone)
      setWhatsapp(values.whatsapp)
      setReady(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your contact details. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (!user) {
    return <main className="soko-page">
      <header className="soko-topbar"><div className="soko-topbar-brands"><a href="#home" className="soko-chuka-brand"><img src={`${BASE}chukalogo.png`} alt="Chuka University crest" /><span>Chuka Comrades</span></a><a href="#/soko" className="soko-brand"><img src={`${BASE}soko-logo.svg`} alt="Chuka Soko" /></a></div><a href="#home" className="soko-back-link"><ArrowRight size={16} className="soko-back-icon"/> Back to Chuka Comrades</a></header>
      <section className="soko-signin-card"><img src={`${BASE}soko-logo.svg`} alt="Chuka Soko" /><h1>Sign in to continue</h1><p>Chuka Soko is part of your Chuka Comrades account. Sign in first, then set up your contact details.</p><a href="#home" className="soko-primary-button">Go to sign in <ArrowRight size={17}/></a></section>
    </main>
  }

  return <main className="soko-page">
    <header className="soko-topbar">
      <div className="soko-topbar-brands"><a href="#home" className="soko-chuka-brand"><img src={`${BASE}chukalogo.png`} alt="Chuka University crest" /><span>Chuka Comrades</span></a><a href="#/soko" className="soko-brand"><img src={`${BASE}soko-logo.svg`} alt="Chuka Soko" /></a></div>
      <div className="soko-topbar-right"><span className="soko-location"><MapPin size={15}/> Chuka, Kenya</span><span className="soko-user-greeting">Hi, {user.displayName?.split(' ')[0] || 'Comrade'}</span><a href="#home" className="soko-back-link"><ArrowRight size={16} className="soko-back-icon"/> Back to Chuka Comrades</a></div>
    </header>

    <section className="soko-hero">
      <div className="soko-hero-copy">
        <span className="soko-eyebrow"><span/> THE CHUKA CAMPUS MARKETPLACE</span>
        <h1>Find it. Connect.<br/><em>Get it done.</em></h1>
        <p>Buy, sell, request and discover what you need around the Chuka community.</p>
        <div className="soko-hero-points"><span><ShoppingBag size={16}/> Buy & sell</span><span><MessageCircle size={16}/> Connect on WhatsApp</span><span><ShieldCheck size={16}/> Chuka community</span></div>
      </div>
      <div className="soko-hero-mark"><img src={`${BASE}soko-logo.svg`} alt="Chuka Soko shopping cart logo" /></div>
      <div className="soko-search"><Search size={19}/><span>Search products, services or requests...</span><button type="button" disabled>Search</button></div>
    </section>

    {loading ? <section className="soko-loading">Preparing your marketplace…</section> : !ready ? <section className="soko-setup-wrap">
      <div className="soko-setup-card">
        <div className="soko-setup-icon"><Store size={23}/></div>
        <span className="soko-eyebrow">ONE-TIME SETUP</span>
        <h2>Welcome to Chuka Soko</h2>
        <p>Before you start buying, selling or posting requests, tell the Chuka community how to reach you. You only need to do this once.</p>
        <form className="soko-contact-form" onSubmit={event => void saveContactDetails(event)}>
          <label>Phone number <span>Used as your Soko contact identity</span><input type="tel" autoComplete="tel" placeholder="0712 345 678" value={phone} onChange={event => setPhone(event.target.value)} required /></label>
          <label>WhatsApp number <span>Where buyers and sellers can message you</span><input type="tel" autoComplete="tel" placeholder="0712 345 678" value={whatsapp} onChange={event => setWhatsapp(event.target.value)} required /></label>
          <button className="soko-primary-button" type="submit" disabled={saving}>{saving ? 'Saving your details…' : 'Save and enter Soko'} <ArrowRight size={17}/></button>
          <small className="soko-form-note">You can use the same number for both. No OTP or phone verification is required.</small>
          {error && <p className="soko-error" role="alert">{error}</p>}
        </form>
      </div>
      <aside className="soko-setup-aside"><img src={`${BASE}soko-logo.svg`} alt="" /><h3>Your campus marketplace</h3><p>One Chuka Comrades account. One Soko identity for buying, selling and requests.</p><ul><li><CheckCircle2 size={16}/> Browse the marketplace</li><li><CheckCircle2 size={16}/> Contact sellers on WhatsApp</li><li><CheckCircle2 size={16}/> Post items and requests</li></ul></aside>
    </section> : <section className="soko-welcome">
      <div className="soko-welcome-card"><span className="soko-eyebrow">YOUR MARKETPLACE IS READY</span><h2>Welcome to Chuka Soko, {user.displayName?.split(' ')[0] || 'Comrade'}.</h2><p>Your contact details are saved. The marketplace listings and request tools will appear here as we build the next stage.</p><div className="soko-saved-details"><div><span>Phone number</span><strong>{displayKenyanPhone(profile.phone ?? '')}</strong></div><div><span>WhatsApp number</span><strong>{displayKenyanPhone(profile.whatsapp ?? '')}</strong></div></div><button type="button" className="soko-secondary-button" onClick={() => setReady(false)}>Edit contact details</button></div>
      <div className="soko-next-card"><ShoppingBag size={27}/><h3>Discover Chuka</h3><p>Products, services and student requests in one local marketplace.</p><div className="soko-coming-grid"><span><Store size={18}/> Listings</span><span><MessageCircle size={18}/> Requests</span><span><Search size={18}/> Smart search</span></div></div>
    </section>}

    <footer className="soko-footer"><img src={`${BASE}soko-logo.svg`} alt="Chuka Soko"/><span>Powered by Chuka Comrades · Chuka, Kenya</span><a href="#home">Back to Chuka Comrades</a></footer>
  </main>
}
