import { BookOpen, CalendarDays, Home, Users } from 'lucide-react'
import './StudentSideMenu.css'
export default function StudentSideMenu({active='home'}:{active?:'home'|'library'|'class'}) {
 const items=[{id:'home',label:'Overview',href:'#/my-class',Icon:Home},{id:'class',label:'Class space',href:'#/my-class',Icon:Users},{id:'library',label:'Learning library',href:'#/my-class#learning-library',Icon:BookOpen}] as const
 return <nav className="student-nav" aria-label="Student navigation">{items.map(({id,label,href,Icon})=><a key={id} href={href} className={active===id?'active':''}><Icon size={17}/><span>{label}</span></a>)}<a href="#/my-class#timetable"><CalendarDays size={17}/><span>Timetable</span></a></nav>
}
