import { BookOpen,Briefcase,Building2,CalendarDays,ExternalLink,Gamepad2,Home,MessageCircle,Users } from 'lucide-react'
import './StudentSideMenu.css'
export default function StudentSideMenu({active='home'}:{active?:'home'|'library'|'attachment'|'class'}){
 const items=[
  {id:'home',label:'Overview',href:'#/my-class',Icon:Home},
  {id:'class',label:'Class space',href:'#/my-class',Icon:Users},
  {id:'library',label:'Learning library',href:'#/my-class#learning-library',Icon:BookOpen},
  {id:'attachment',label:'Attachment',href:'#/attachment',Icon:Briefcase},
  {id:'hostel',label:'Hostel',href:'#/hostel',Icon:Building2},
  {id:'chat',label:'Chuka Chat',href:'#/chat',Icon:MessageCircle},
  {id:'gta',label:'Chuka GTA',href:'#/chuka-city',Icon:Gamepad2},
 ] as const
 return <nav className="student-nav" aria-label="Student navigation">{items.map(({id,label,href,Icon})=><a key={id} href={href} className={active===id?'active':''}><Icon size={17}/><span>{label}</span></a>)}<a href="#/my-class#timetable"><CalendarDays size={17}/><span>Timetable</span></a><a href="https://portal.chuka.ac.ke/" target="_blank" rel="noopener noreferrer"><GraduationCapIcon/> <span>Student Portal</span><ExternalLink size={13}/></a></nav>
}
function GraduationCapIcon(){return <span aria-hidden="true" className="student-portal-mark">CU</span>}
