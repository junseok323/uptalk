const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': true }
export const ChatIcon = () => <svg {...P}><path d="M3 4h14v9H8l-4 3v-3H3z" /></svg>
export const CalIcon = () => <svg {...P}><rect x="3" y="4" width="14" height="13" /><path d="M3 8h14M7 2v4M13 2v4" /></svg>
export const HashIcon = () => <svg {...P}><path d="M8 3L6 17M14 3l-2 14M3 7h14M3 13h14" /></svg>
export const MegaIcon = () => <svg {...P}><path d="M3 8v4h3l6 4V4L6 8zM15 7c1 1 1 5 0 6" /></svg>
export const UserIcon = () => <svg {...P}><circle cx="10" cy="7" r="3.5" /><path d="M3 17c1-4 13-4 14 0" /></svg>
export const UsersIcon = () => <svg {...P}><circle cx="7.5" cy="7" r="3" /><path d="M2 16c.8-3.5 10.2-3.5 11 0M13 4.5a3 3 0 010 5.5M15 12.5c1.5.5 2.5 1.8 3 3.5" /></svg>
export const SearchIcon = () => <svg {...P}><circle cx="9" cy="9" r="5.5" /><path d="M13 13l4 4" /></svg>
export const PinIcon = () => <svg {...P}><path d="M7 3h6l-1 5 3 3H5l3-3zM10 11v6" /></svg>
export const TrashIcon = () => <svg {...P}><path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11" /></svg>
export const SunIcon = () => <svg {...P}><circle cx="10" cy="10" r="3.5" /><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4" /></svg>
export const MoonIcon = () => <svg {...P}><path d="M16 12.5A6.5 6.5 0 017.5 4a6.5 6.5 0 108.5 8.5z" /></svg>
export const SendIcon = () => <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10l14-7-5 14-2-6z" fill="currentColor" /></svg>
export const DesktopIcon = () => <svg {...P}><rect x="2.5" y="3.5" width="15" height="10" /><path d="M7 17h6M10 13.5V17" /></svg>
export const CameraIcon = () => <svg {...P}><path d="M3 6.5h3l1.5-2h5L14 6.5h3v9.5H3z" /><circle cx="10" cy="11" r="3" /></svg>
export const SparkIcon = () => <svg {...P}><path d="M10 2v4M10 14v4M2 10h4M14 10h4M4.5 4.5l2.5 2.5M13 13l2.5 2.5M4.5 15.5L7 13M13 7l2.5-2.5" /></svg>
export const ClipIcon = () => <svg {...P}><path d="M14 9l-5.5 5.5a3 3 0 01-4.2-4.2L10 4.5a2 2 0 012.8 2.8L7.5 12.6a1 1 0 01-1.4-1.4L11 6.3" /></svg>
export const SmileIcon = () => <svg {...P}><circle cx="10" cy="10" r="7" /><path d="M7 12c1.5 1.5 4.5 1.5 6 0M7.5 8h0M12.5 8h0" strokeLinecap="round" strokeWidth="2.2" /></svg>
export const BellIcon = ({ off }) => <svg {...P}><path d="M10 3a4.5 4.5 0 014.5 4.5c0 4 1.5 5.5 1.5 5.5H4s1.5-1.5 1.5-5.5A4.5 4.5 0 0110 3zM8.5 16h3" />{off && <path d="M3 3l14 14" />}</svg>
export const ReplyIcon = () => <svg {...P}><path d="M8 5L3 10l5 5M3 10h9a5 5 0 015 5" /></svg>
export const ForwardIcon = () => <svg {...P}><path d="M12 5l5 5-5 5M17 10H8a5 5 0 00-5 5" /></svg>
export const EditIcon = () => <svg {...P}><path d="M13 3l4 4-9 9H4v-4z" /></svg>
export const CopyIcon = () => <svg {...P}><rect x="7" y="7" width="10" height="10" /><path d="M13 7V3H3v10h4" /></svg>
