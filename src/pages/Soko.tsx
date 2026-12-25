import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import { ArrowRight, CheckCircle2, MapPin, MessageCircle, Search, ShieldCheck, ShoppingBag, Store, X, Tag, SlidersHorizontal } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './Soko.css'

const BASE = import.meta.env.BASE_URL
const CATEGORIES = ['All items','Electronics','Fashion','Books & Notes','Hostels & Housing','Food & Groceries','Beauty & Personal Care','Home & Living','Services','Sports & Gaming','Other'] as const

type ContactProfile = { phone: string | null; whatsapp: string | null }
type Listing = {
  id: string
  seller_id: string
  seller_name: string
  seller_whatsapp: string
  title: string
  description: string
  category: string
  item_condition: string
  price_kes: number | null
  location: string
  image_url: string | null
  status: string
  created_at: string
}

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

function money(value: number | null) {
  return value === null ? 'Price on request' : `KSh ${Number(value).toLocaleString('en-KE')}`
}

function timeAgo(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recently posted'
  const days = Math.floor((Date.now() - date.getTime()) / 86400000)
  if (days < 1) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return date.toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })
}

export default function Soko({ user }: { user: User | null }) {
  const [profile, setProfile] = useState<ContactProfile>({ phone: null, whatsapp: null })
  const [phone, setPhone] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [listings, setListings] = useState<Listing[]>([])
  const [listingsLoading, setListingsLoading] = useState(false)
  const [listingsError, setListingsError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All items')
  const [selected, setSelected] = useState<Listing | null>(null)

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

  useEffect(() => {
    let active = true
    async function loadListings() {
      if (!ready || !supabase) return
      setListingsLoading(true)
      setListingsError('')
      const { data, error: loadError } = await supabase.from('soko_listings')
        .select('id,seller_id,seller_name,seller_whatsapp,title,description,category,item_condition,price_kes,location,image_url,status,created_at')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(60)
      if (!active) return
      if (loadError) setListingsError(`Could not load marketplace listings: ${loadError.message}`)
      else setListings((data ?? []) as Listing[])
      setListingsLoading(false)
    }
    void loadListings()
    return () => { active = false }
  }, [ready])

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

  const visibleListings = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return listings.filter(item => {
      const categoryMatch = category === 'All items' || item.category === category
      const textMatch = !needle || [item.title, item.description, item.category, item.location, item.seller_name].join(' ').toLowerCase().includes(needle)
      return categoryMatch && textMatch
    })
  }, [listings, query, category])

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
      <div className="soko-search"><Search size={19}/><input aria-label="Search marketplace" placeholder="Search products, services or requests..." value={query} onChange={event => setQuery(event.target.value)} /><button type="button" onClick={() => document.getElementById('soko-listings')?.scrollIntoView({ behavior: 'smooth' })}>Search</button></div>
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
    </section> : <>
      <section className="soko-market-wrap" id="soko-listings">
        <div className="soko-market-heading"><div><span className="soko-eyebrow">MADE FOR THE CHUKA COMMUNITY</span><h2>Explore the marketplace</h2><p>Find affordable items, useful services and great deals from around campus.</p></div><button type="button" className="soko-contact-edit" onClick={() => setReady(false)}>Edit contact details</button></div>
        <div className="soko-category-strip" aria-label="Marketplace categories">
          {CATEGORIES.map(item => <button type="button" key={item} className={category === item ? 'active' : ''} onClick={() => setCategory(item)}>{item}</button>)}
        </div>
        <div className="soko-results-line"><span><SlidersHorizontal size={15}/> {visibleListings.length} {visibleListings.length === 1 ? 'listing' : 'listings'} {category !== 'All items' ? `in ${category}` : 'available'}</span><span>Newest first</span></div>
        {listingsLoading ? <div className="soko-empty-state"><span className="soko-spinner"/><h3>Loading listings…</h3><p>Finding the latest items around Chuka.</p></div> : listingsError ? <div className="soko-empty-state soko-load-error"><h3>We couldn't load the marketplace</h3><p>{listingsError}</p><button type="button" className="soko-secondary-button" onClick={() => setReady(false)}>Check your details and retry</button></div> : visibleListings.length ? <div className="soko-listing-grid">
          {visibleListings.map(item => <article className="soko-listing-card" key={item.id} onClick={() => setSelected(item)} tabIndex={0} onKeyDown={event => { if (event.key === 'Enter') setSelected(item) }}>
            <div className="soko-listing-image">{item.image_url ? <img src={item.image_url} alt={item.title} loading="lazy"/> : <div className="soko-image-placeholder"><ShoppingBag size={34}/><span>{item.category}</span></div>}<span className="soko-condition">{item.item_condition}</span></div>
            <div className="soko-listing-info"><span className="soko-listing-category">{item.category}</span><h3>{item.title}</h3><strong className="soko-listing-price">{money(item.price_kes)}</strong><div className="soko-listing-meta"><span><MapPin size={13}/> {item.location}</span><span>{timeAgo(item.created_at)}</span></div><div className="soko-seller-line"><span>{item.seller_name}</span><span>View details <ArrowRight size={13}/></span></div></div>
          </article>)}
        </div> : <div className="soko-empty-state"><div className="soko-empty-icon"><ShoppingBag size={26}/></div><h3>{query || category !== 'All items' ? 'No matching listings yet' : 'The marketplace is ready for its first listings'}</h3><p>{query || category !== 'All items' ? 'Try another search or choose a different category.' : 'New products and services posted by Chuka students will appear here. Check back soon.'}</p>{(query || category !== 'All items') && <button type="button" className="soko-secondary-button" onClick={() => { setQuery(''); setCategory('All items') }}>Clear filters</button>}</div>}
      </section>
      {selected && <div className="soko-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null) }}><section className="soko-listing-modal" role="dialog" aria-modal="true" aria-label={selected.title}><button type="button" className="soko-modal-close" onClick={() => setSelected(null)} aria-label="Close details"><X size={20}/></button>{selected.image_url ? <img className="soko-modal-image" src={selected.image_url} alt={selected.title}/> : <div className="soko-modal-placeholder"><ShoppingBag size={42}/></div>}<div className="soko-modal-content"><span className="soko-listing-category">{selected.category} · {selected.item_condition}</span><h2>{selected.title}</h2><strong className="soko-modal-price">{money(selected.price_kes)}</strong><p>{selected.description || 'The seller has not added a description.'}</p><div className="soko-modal-facts"><span><MapPin size={15}/> {selected.location}</span><span>Posted {timeAgo(selected.created_at)}</span><span>Seller: {selected.seller_name}</span></div><a className="soko-whatsapp-button" href={`https://wa.me/${selected.seller_whatsapp}?text=${encodeURIComponent(`Hi ${selected.seller_name}, I saw your "${selected.title}" listing on Chuka Soko. Is it still available?`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18}/> Chat with seller on WhatsApp</a></div></section></div>}
    </>}

    <footer className="soko-footer"><img src={`${BASE}soko-logo.svg`} alt="Chuka Soko"/><span>Powered by Chuka Comrades · Chuka, Kenya</span><a href="#home">Back to Chuka Comrades</a></footer>
  </main>
}
