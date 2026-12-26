import { useEffect, useState } from 'react'
import type { User } from 'firebase/auth'
import { ArrowLeft, Camera, CheckCircle2, CircleAlert, ScanLine, ShieldCheck, XCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'

type Assignment = { event_id: string; role: string; gate_name: string | null }
type EventInfo = { id: string; title: string; starts_at: string; venue: string }
type ScanResult = { result: 'accepted' | 'duplicate' | 'invalid' | 'refunded'; message: string; ticket?: { code: string; attendee_name: string } | null }
type Detector = { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> }
type DetectorWindow = Window & { BarcodeDetector?: new (options?: { formats: string[] }) => Detector }

export default function EventScanner({ user }: { user: User | null }) {
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [events, setEvents] = useState<EventInfo[]>([])
  const [eventId, setEventId] = useState('')
  const [token, setToken] = useState('')
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<ScanResult | null>(null)
  const [cameraMessage, setCameraMessage] = useState('')
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)

  useEffect(() => {
    let alive = true
    async function load() {
      if (!supabase || !user) { setLoading(false); return }
      const { data, error: queryError } = await supabase.from('event_staff')
        .select('event_id,role,gate_name').eq('user_id', user.uid).eq('active', true)
      if (!alive) return
      if (queryError) setError(queryError.message)
      const rows = (data || []) as Assignment[]
      setAssignments(rows)
      if (rows.length) {
        const { data: eventRows, error: eventError } = await supabase.from('events')
          .select('id,title,starts_at,venue').in('id', rows.map(row => row.event_id))
        if (!alive) return
        if (eventError) setError('Could not load event details. Ask the organiser to confirm the event is published.')
        const available = (eventRows || []) as EventInfo[]
        setEvents(available)
        if (available.length) setEventId(available[0].id)
      }
      setLoading(false)
    }
    void load()
    return () => { alive = false }
  }, [user])

  useEffect(() => {
    if (!scanning || !video) return
    const DetectorClass = (window as DetectorWindow).BarcodeDetector
    if (!DetectorClass) { setCameraMessage('Live QR camera scanning is not supported in this browser. Use a QR scanner keyboard or paste the ticket QR text below.'); return }
    let active = true
    let stream: MediaStream | null = null
    let timer = 0
    const detector = new DetectorClass({ formats: ['qr_code'] })
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (!active) { stream.getTracks().forEach(track => track.stop()); return }
        video.srcObject = stream
        await video.play()
        setCameraMessage('Camera ready. Hold the QR code inside the frame.')
        const tick = async () => {
          if (!active || !video || video.readyState < 2) return
          try {
            const codes = await detector.detect(video)
            if (codes[0]?.rawValue) {
              setToken(codes[0].rawValue)
              setScanning(false)
              return
            }
          } catch { /* wait for the next camera frame */ }
          timer = window.setTimeout(tick, 250)
        }
        void tick()
      } catch {
        setCameraMessage('Camera permission was not granted. You can still scan using a connected QR scanner or paste the QR text.')
      }
    }
    void start()
    return () => {
      active = false
      window.clearTimeout(timer)
      stream?.getTracks().forEach(track => track.stop())
      if (video) video.srcObject = null
    }
  }, [scanning, video])

  async function checkIn() {
    if (!supabase || !eventId || !token.trim()) return
    setSubmitting(true); setError(''); setResult(null)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('event-ticket-scan', {
        body: { event_id: eventId, qr_token: token.trim() },
      })
      if (invokeError) throw invokeError
      if (data?.error) throw new Error(data.error)
      setResult(data as ScanResult)
      setToken('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not scan this ticket.')
    } finally { setSubmitting(false) }
  }

  if (!user) return <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}><section><h1>Staff sign-in required</h1><p>Sign in with the account the organiser assigned to the event team.</p><a href="#/events">Back to events</a></section></main>

  const selected = events.find(item => item.id === eventId)
  const activeAssignment = assignments.find(item => item.event_id === eventId)
  return <main style={{ minHeight: '100vh', background: '#080d18', color: '#f7f8fc', padding: '24px 16px 56px' }}>
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <a href="#/events" style={{ color: '#aab7cc', display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none', marginBottom: 28 }}><ArrowLeft size={16}/> Events</a>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10, color: '#9aacc8' }}><ShieldCheck size={18}/> CHUKA COMRADES · GATE CONTROL</div>
      <h1 style={{ fontSize: 'clamp(30px,6vw,46px)', margin: '0 0 8px' }}>Ticket scanner</h1>
      <p style={{ color: '#aab7cc', marginTop: 0 }}>Scan each attendee's QR ticket once. A successful scan marks the ticket as used.</p>
      {error && <div role="alert" style={{ padding: 14, borderRadius: 12, background: '#4a1d2b', margin: '16px 0' }}>{error}</div>}
      {loading ? <p>Loading your event assignments…</p> : !assignments.length ? <section style={{ background: '#111b2c', padding: 22, borderRadius: 18, marginTop: 22 }}><h2>No active event assignments</h2><p style={{ color: '#aab7cc' }}>Ask an event organiser to add your Firebase account UID as a scanner, gate manager or event manager.</p></section> :
      <section style={{ background: '#111b2c', border: '1px solid #26344b', padding: 20, borderRadius: 18, marginTop: 22 }}>
        <label style={{ display: 'grid', gap: 8, color: '#b7c4d9' }}>Choose event
          <select value={eventId} onChange={e => { setEventId(e.target.value); setResult(null) }} style={{ padding: 13, borderRadius: 10, background: '#080d18', color: 'white', border: '1px solid #35445c' }}>
            {events.map(item => <option key={item.id} value={item.id}>{item.title} · {item.venue}</option>)}
          </select>
        </label>
        {activeAssignment && <p style={{ color: '#9aacc8', fontSize: 13 }}>Role: {activeAssignment.role.replace('_', ' ')}{activeAssignment.gate_name ? ' · ' + activeAssignment.gate_name : ''}</p>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '18px 0' }}>
          <button onClick={() => { setScanning(!scanning); setCameraMessage('') }} style={{ padding: '12px 16px', borderRadius: 10, border: 0, background: '#d7e7ff', color: '#10213d', fontWeight: 700, display: 'inline-flex', gap: 8, alignItems: 'center' }}><Camera size={17}/>{scanning ? 'Stop camera' : 'Open camera scanner'}</button>
        </div>
        {scanning && <div style={{ marginBottom: 16 }}><video ref={setVideo} playsInline muted style={{ width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 14, background: '#03060c' }}/><p style={{ color: '#aab7cc', fontSize: 13 }}>{cameraMessage}</p></div>}
        <label style={{ display: 'grid', gap: 8, color: '#b7c4d9' }}>QR ticket text
          <input autoFocus value={token} onChange={e => setToken(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void checkIn() }} placeholder="Scan QR or paste CHUKA-TICKET:…" style={{ padding: 15, borderRadius: 10, background: '#080d18', color: 'white', border: '1px solid #35445c', fontSize: 16 }}/>
        </label>
        <button disabled={submitting || !token.trim()} onClick={() => void checkIn()} style={{ marginTop: 12, width: '100%', padding: 15, borderRadius: 10, border: 0, background: '#8bd5ad', color: '#082315', fontWeight: 800, opacity: submitting || !token.trim() ? .5 : 1 }}>{submitting ? 'Checking ticket…' : 'Validate & check in'}</button>
        {result && <div role="status" style={{ marginTop: 18, padding: 18, borderRadius: 14, background: result.result === 'accepted' ? '#123c2b' : '#48252c', border: '1px solid ' + (result.result === 'accepted' ? '#26794e' : '#9d4b55') }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, fontSize: 19 }}>{result.result === 'accepted' ? <CheckCircle2/> : result.result === 'duplicate' ? <CircleAlert/> : <XCircle/>}{result.message}</div>
          {result.ticket && <p style={{ marginBottom: 0 }}>{result.ticket.attendee_name} · {result.ticket.code}</p>}
        </div>}
      </section>}
      <p style={{ color: '#7e8da5', fontSize: 12, marginTop: 22 }}>Ticket validation happens on the server. Staff cannot mark a ticket valid by changing the browser. Duplicate scans are rejected.</p>
    </div>
  </main>
}
