import { useEffect, useState } from 'react'
import { BookOpen, MapPin, Music2, Tv, Users, Youtube } from 'lucide-react'
import './Preloader.css'

const BASE = import.meta.env.BASE_URL
const MIN_MS = 2600

type Props = { ready?: boolean; onDone: () => void }

/** Shows for at least MIN_MS, and until the app's initial authentication check is complete. */
export default function Preloader({ ready = true, onDone }: Props) {
  const [minElapsed, setMinElapsed] = useState(false)
  const [leaving, setLeaving] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setMinElapsed(true), MIN_MS)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!(minElapsed && ready)) return
    setLeaving(true)
    const timer = window.setTimeout(onDone, 500)
    return () => window.clearTimeout(timer)
  }, [minElapsed, ready, onDone])

  return (
    <main className={`preloader${leaving ? ' leaving' : ''}`} aria-label="Loading Chuka Comrades" role="status">
      <div className="preloader-inner">
        <img className="pl-crest" src={`${BASE}chukalogo.png`} alt="Chuka University crest" />
        <h1 className="pl-name">Chuka Comrades</h1>
        <p className="pl-tagline">Your campus. Your community.</p>

        <div className="pl-row" aria-hidden="true">
          <span className="pl-chip" style={{ animationDelay: '.40s' }}><Youtube size={27} /></span>
          <span className="pl-chip" style={{ animationDelay: '.48s' }}><MapPin size={29} /></span>
          <span className="pl-chip" style={{ animationDelay: '.56s' }}><BookOpen size={28} /></span>
          <span className="pl-chip" style={{ animationDelay: '.64s' }}><Users size={28} /></span>
          <span className="pl-chip" style={{ animationDelay: '.72s' }}><Music2 size={28} /></span>
          <span className="pl-chip" style={{ animationDelay: '.80s' }}><Tv size={27} /></span>
          <span className="pl-chip pl-cr" style={{ animationDelay: '.88s' }}>
            <img src={`${BASE}chukalogo.png`} alt="" />
          </span>
        </div>

        <p className="pl-solved">All your problems solved</p>
        <div className="pl-bar" aria-hidden="true">
          <span className="pl-bar-fill" style={{ animationDuration: `${MIN_MS}ms` }} />
        </div>
        <p className="pl-welcome">Welcome to Chuka Comrades</p>
      </div>
    </main>
  )
}
