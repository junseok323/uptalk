// + 메뉴용 단색 선 아이콘 (src/Icons.jsx 와 같은 결, 크기만 크게)
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': true }
export const IcAlbum = () => <svg {...P}><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4" /></svg>
export const IcCamera = () => <svg {...P}><path d="M4 8.5A2 2 0 016 6.5h2l1.5-2h5l1.5 2h2a2 2 0 012 2V17a2 2 0 01-2 2H6a2 2 0 01-2-2z" /><circle cx="12" cy="12.5" r="3.5" /></svg>
export const IcFile = () => <svg {...P}><path d="M17 10.5l-6.2 6.2a3.6 3.6 0 01-5.1-5.1l6.6-6.6a2.4 2.4 0 013.4 3.4l-6.4 6.4a1.2 1.2 0 01-1.7-1.7l5.8-5.8" /></svg>
export const IcPlace = () => <svg {...P}><path d="M12 20.5s-6.5-5.6-6.5-10.5a6.5 6.5 0 0113 0c0 4.9-6.5 10.5-6.5 10.5z" /><circle cx="12" cy="10" r="2.3" /></svg>
export const IcMic = () => <svg {...P}><rect x="9" y="3.5" width="6" height="11" rx="3" /><path d="M6 11.5a6 6 0 0012 0M12 17.5v3" /></svg>
export const IcCal = () => <svg {...P}><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2" /></svg>
export const IcPoll = () => <svg {...P}><path d="M5 20V11M12 20V5M19 20v-6" strokeWidth="2.2" /></svg>
export const IcClock = () => <svg {...P}><circle cx="12" cy="13" r="7.5" /><path d="M12 9v4l2.5 2M5 4.5L3 6.5M19 4.5l2 2" /></svg>
export const IcGauge = () => <svg {...P}><path d="M4 16a8 8 0 1116 0" /><path d="M12 16l4-5" /><circle cx="12" cy="16" r="1.2" /><path d="M4 19.5h16" /></svg>
export const IcNav = () => <svg {...P}><path d="M20 4L4 11l7 2 2 7z" /></svg>
export const IcHome = () => <svg {...P}><path d="M4 11l8-6.5 8 6.5M6 9.5V19.5h12V9.5" /><path d="M10 19.5v-5h4v5" /></svg>
export const IcOffice = () => <svg {...P}><rect x="5" y="3.5" width="14" height="17" rx="1.5" /><path d="M9 7.5h2M13 7.5h2M9 11h2M13 11h2M9 14.5h2M13 14.5h2M10.5 20.5v-3h3v3" /></svg>
export const IcMates = () => <svg {...P}><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><circle cx="16.5" cy="9.5" r="2.4" /><path d="M15.5 14.2c2.6-.3 4.5 1.3 5 4.3" /></svg>
