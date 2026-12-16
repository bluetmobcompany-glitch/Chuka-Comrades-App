import { useState } from 'react';
import type { User } from 'firebase/auth';
import UserProfileMenu from './UserProfileMenu';
import StudentAccommodationPanel from './StudentAccommodationPanel';
import StudentSupportCenter from './StudentSupportCenter';
import StudentPaymentCasePanel from './StudentPaymentCasePanel';
import StudentHostelBrowser from './StudentHostelBrowser';
import { GoogleMapsLogo } from './BrandLogos';

type Filters={area:string;roomType:string;minPrice:string;maxPrice:string;rentPeriod:string;distance:string;facilities:string[]};
type Props={user:User;fullName:string;trialEndsAt:string|null;onSignOut:()=>void};
const initialFilters:Filters={area:'',roomType:'',minPrice:'',maxPrice:'',rentPeriod:'',distance:'',facilities:[]};
const facilities=['Wi-Fi','Water','Security','Furnished','Kitchen'];

export default function StudentDashboard({user,fullName,trialEndsAt,onSignOut}:Props){
  const [filters,setFilters]=useState<Filters>(initialFilters);const [browserOpen,setBrowserOpen]=useState(false);
  const trialEnd=trialEndsAt?new Date(trialEndsAt):null;const trialActive=Boolean(trialEnd&&trialEnd.getTime()>Date.now());
  const change=(key:keyof Omit<Filters,'facilities'>,value:string)=>setFilters(old=>({...old,[key]:value}));
  const toggleFacility=(facility:string)=>setFilters(old=>({...old,facilities:old.facilities.includes(facility)?old.facilities.filter(item=>item!==facility):[...old.facilities,facility]}));
  const firstName=(fullName||user.displayName||'Student').trim().split(/\s+/)[0];
  return <>
    <main className="staff-page student-dashboard-page"><header className="staff-header"><a className="brand" href="#student-dashboard"><span className="brand-mark"><img src={`${import.meta.env.BASE_URL}hostel-logo.png`} alt="Chuka Hostel" /></span><span className="brand-name">chuka<span>comrades</span><small>STUDENT ACCOMMODATION</small></span></a><div className="staff-account"><span><small>Student account</small><strong>{user.email}</strong></span><UserProfileMenu user={user} role="student" onSignOut={onSignOut} /></div></header>
      <section className="staff-content" id="student-dashboard"><div className="student-dashboard-welcome"><div><span className="eyebrow">YOUR CHUKA COMRADES ACCOUNT</span><h1>Welcome, {firstName}.</h1><p className="staff-lead">Search off-campus rooms, keep track of your stay, and reach your landlord or the accommodation officer.</p></div>{trialActive&&<span className="student-trial-badge">7-day free period · ends {trialEnd?.toLocaleDateString('en-KE',{day:'numeric',month:'short'})}</span>}</div>
        <section className="student-dashboard-search"><div className="student-dashboard-search-head"><div><span className="eyebrow">OFF-CAMPUS HOSTELS</span><h2>Find your next room.</h2><p>Browse manager-approved hostels and real room numbers.</p></div><a className="maps-brand-link" href="https://www.google.com/maps/search/?api=1&query=Chuka+University" target="_blank" rel="noreferrer"><GoogleMapsLogo size={24}/><span>Chuka on Maps</span><b>↗</b></a></div>
          <div className="student-dashboard-filters"><label>Area<select value={filters.area} onChange={e=>change('area',e.target.value)}><option value="">Any area</option><option>Marine</option><option>Chuka Town</option><option>Mungoni</option><option>Slaughter</option><option>Lowlands</option></select></label><label>Room type<select value={filters.roomType} onChange={e=>change('roomType',e.target.value)}><option value="">Any room type</option><option>Bedsitter</option><option>Single room</option><option>One-room</option><option>Shared room</option></select></label><label>Min rent (KSh)<input type="number" min="0" value={filters.minPrice} onChange={e=>change('minPrice',e.target.value)} placeholder="No minimum" /></label><label>Max rent (KSh)<input type="number" min="0" value={filters.maxPrice} onChange={e=>change('maxPrice',e.target.value)} placeholder="No maximum" /></label><label>Rent period<select value={filters.rentPeriod} onChange={e=>change('rentPeriod',e.target.value)}><option value="">Any period</option><option value="monthly">Per month</option><option value="semester">Per semester</option></select></label><label>Walking distance<select value={filters.distance} onChange={e=>change('distance',e.target.value)}><option value="">Any distance</option><option value="0-1">Under 1 km</option><option value="1-2">1–2 km</option><option value="2-5">2–5 km</option><option value="5+">Over 5 km</option></select></label></div><fieldset className="student-dashboard-facilities"><legend>Facilities</legend>{facilities.map(item=><label key={item}><input type="checkbox" checked={filters.facilities.includes(item)} onChange={()=>toggleFacility(item)}/>{item}</label>)}</fieldset><button className="button button-green" onClick={()=>setBrowserOpen(true)}>Search available rooms <span>→</span></button>
        </section>
        <StudentAccommodationPanel user={user}/><StudentSupportCenter user={user}/><StudentPaymentCasePanel user={user}/>
        <footer className="student-dashboard-footer"><span>Chuka Comrades · Off-campus accommodation</span><button className="button button-quiet" onClick={onSignOut}>Sign out</button></footer>
      </section>
    </main>
    {browserOpen&&<StudentHostelBrowser user={user} filters={filters} onClose={()=>setBrowserOpen(false)}/>}
  </>;
}
