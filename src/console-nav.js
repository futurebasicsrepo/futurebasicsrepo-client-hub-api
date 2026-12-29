// The work console's navigation, shared by every staff page. Two levels, the same on every page:
//   - the sidebar on the left lists the sections (My day, Inbox, Clients, Sales, Design Lab, Money, Trading floor, Sites & health, Settings;
//     Trading floor is the owners' own and shows only to them);
//   - the section you are in shows its parts as one row of tabs across the top of the page (Sales: Today · Pipeline · Contacts…).
// A page adds <script src="/console-nav.js" defer></script> and nothing else: this file draws both, shifts the page over, and on a phone turns the
// sidebar into a drawer opened from a button in the page's header. It only shows once the page itself is signed in (the page's sign-in panel hides it).
// A page shown as a window inside another (the Studio's graphic studio) sets <html data-fbnav="off"> and gets no menu or tabs at all.
// A workspace that has its own way through (the Studio with a piece open, which has the piece's step bar) sets <html data-fbtabs="off"> to leave the tab row out.
(() => {
  if (window.fbNav) return;
  const KEY = 'fb.nav.collapsed';
  const I = {
    home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5.2a3.2 3.2 0 010 6M18 14.2c1.7.7 3 2.4 3 5.8"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v10M14.6 9.6c-.4-1-1.4-1.6-2.6-1.6-1.5 0-2.6.8-2.6 2s1 1.7 2.6 2 2.6.8 2.6 2-1.1 2-2.6 2c-1.2 0-2.2-.6-2.6-1.6"/>',
    brand: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="9" cy="9" r="1.6"/><path d="M4 16.5l4.5-4.5 3.5 3.5 3-3 5 5"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    candles: '<path d="M6.5 3.5v3M6.5 15.5v4M12 5v4M12 17.5v3M17.5 3.5v2M17.5 12.5v5"/><rect x="4.5" y="6.5" width="4" height="9" rx="1"/><rect x="10" y="9" width="4" height="8.5" rx="1"/><rect x="15.5" y="5.5" width="4" height="7" rx="1"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'
  };
  // The sections, in the order the day goes, each with its parts (the tabs). Every place the menu led to before is still here. `words` are extra
  // things a person might type into Jump to; `also` are other addresses that belong to a part (old links keep working and are marked).
  const NAV = [
    { id: 'home', label: 'My day', icon: 'home', items: [{ label: 'My day', href: '/home', words: 'today home' }] },
    { id: 'inbox', label: 'Inbox', icon: 'chat', items: [
      { label: 'Messages', href: '/admin#inbox', badge: '#mcCount', module: 'messages', words: 'mail chat client messages' },
      { label: 'Chats', href: '/sales#chats', badge: '#chatCount', module: 'messages', words: 'website visitors live chat' },
      { label: 'Team spaces', href: '/workspace', module: 'messages', words: 'team chat channels board tasks assignments who is here presence room' }] },
    { id: 'clients', label: 'Clients', icon: 'box', also: ['/tech-packs/', '/clients/'], items: [
      { label: 'Clients', href: '/admin#clientsHead', module: 'clients', words: 'rooms accounts customers cards' },
      { label: 'Projects', href: '/home#projPanel', module: 'clients', words: 'in flight work' },
      { label: 'Waiting on approval', href: '/admin#approvals', module: 'clients', words: 'approve sign off' },
      { label: 'Production attention', href: '/admin#production', module: 'clients', words: 'problems late factory' },
      { label: 'Factories', href: '/factories', key: 'factories', module: 'factories', words: 'suppliers map' },
      { label: 'Contracts', href: '/contracts', module: 'contracts', words: 'agreements sign autopay' },
      { label: 'Fair contacts', href: '/admin#partnersSection', module: 'clients', words: 'trade show partners' },
      { label: 'Assistant learning', href: '/admin#assistantLearning', module: 'clients', words: 'ai corrections' }] },
    { id: 'sales', label: 'Sales', icon: 'target', items: [
      { label: 'Today', key: 'Sales today', href: '/sales#today', module: 'crm', words: 'sales today' },
      { label: 'Pipeline', href: '/sales#pipeline', module: 'crm', words: 'deals' },
      { label: 'Contacts', href: '/sales#contacts', module: 'crm', words: 'leads people companies' },
      { label: 'Tasks', href: '/sales#tasks', badge: '#taskCount', module: 'crm', words: 'to do follow up' },
      { label: 'Opportunities', href: '/sales#opportunities', badge: '#oppCount', module: 'crm', words: 'who to talk to' },
      { label: 'Intelligence', href: '/intel', module: 'intel', words: 'signals posts reddit' },
      { label: 'Site prototypes', href: '/prototypes', module: 'prototypes', words: 'lead finder websites' },
      { label: 'Builds showcase', href: '/builds/admin#builds', badge: '#newCount', module: 'builds', words: 'demos software' },
      { label: 'Automations', href: '/sales#automations', module: 'automations', words: 'emails rules' },
      { label: 'Press', href: '/sales#press', module: 'press', words: 'pitch media releases' }] },
    { id: 'lab', label: 'Design Lab', key: 'Design Lab', icon: 'brand', also: ['/lab'], action: { label: 'New design', href: '/lab/create', data: 'data-new-design' }, items: [
      { label: 'Line plans', href: '/lab#plans', module: 'lab', group: 'Plan', words: 'season assortment plan' },
      { label: 'Assortment', href: '/lab#assort', module: 'lab', group: 'Plan', words: 'assortment board range' },
      { label: 'Concepts', href: '/lab#board', module: 'lab', group: 'Design', words: 'board approve' },
      { label: 'Studio', href: '/lab/studio', module: 'lab', group: 'Design', also: ['/lab/flats', '/lab/shoe-flats', '/lab/pattern'], words: 'design picture flats pattern draw' },
      { label: 'Recipe menu', href: '/lab/recipe', module: 'lab', group: 'Design', words: 'recipe base add-ons pockets colour system pick design by picking' },
      { label: 'Sketch pack', href: '/lab/sketches', module: 'lab', group: 'Library', words: 'flat sketches templates parts' },
      { label: 'Graphics & techniques', href: '/lab/library', module: 'lab', group: 'Library', words: 'graphics artwork embroidery print fonts' },
      { label: 'Materials', href: '/lab/materials', module: 'lab', group: 'Library', words: 'fabrics trims tags swatches' },
      { label: 'Research', href: '/lab#research', module: 'lab', group: 'Research', also: ['/lab#library', '/lab#trends', '/lab#brands', '/lab#code'], words: 'pieces we found trends brands brand code what is moving' }] },
    { id: 'money', label: 'Money', icon: 'coin', items: [
      { label: 'Money', href: '/money', gated: 'money', words: 'invoices payouts ledger' }] },
    // The owners' family trading floor (src/trading.html, docs/trading-floor.md): one page, its parts chosen by #part. The first six are the floor's own
    // sections, then its chart wall and the family's sign-up page. Owners only: nobody else sees the section, and the service gives nobody else its addresses.
    { id: 'trading', label: 'Trading floor', icon: 'candles', items: [
      { label: 'Floor', href: '/trading#floor', owner: true, words: 'trading floor desks live stocks crypto agents robo investing family practice paper' },
      { label: 'Digest', href: '/trading#digest', owner: true, badge: '#tradeNew', words: 'morning brief closing summary what happened today trading' },
      { label: 'Desks', href: '/trading#desks', owner: true, words: 'analysts holdings positions sell plan watch list scorecard claude gpt grok' },
      { label: 'Record', href: '/trading#record', owner: true, words: 'trades history journal download csv trading' },
      { label: 'Signals', href: '/trading#signals', owner: true, words: 'news wire radar analyst calls congress funds disclosures' },
      { label: 'Accounts', href: '/trading#accounts', owner: true, words: 'alpaca paper account floor rules real money' },
      { label: 'Chart wall', href: '/trading#wall', owner: true, words: 'charts monitors graphs candles wall' },
      { label: 'Family', href: '/trading#family', owner: true, words: 'family sign-up invites invite links members practice accounts' }] },
    { id: 'health', label: 'Sites & health', icon: 'pulse', items: [
      { label: 'Platform health', href: '/platform', key: 'platform', module: 'platform', words: 'status uptime sites watch' },
      { label: 'Platform map', href: '/platform/map', module: 'platform', words: 'architecture how it works diagram partners system map flows' },
      { label: 'Pack pictures', href: '/platform/pictures', module: 'platform', words: 'storage clean-up cleanup trash pictures images space disk unused' },
      { label: 'Connections', href: '/admin#connections', module: 'platform', words: 'shopify resend quickbooks' },
      { label: 'Engineering benchmark', href: '/lab/engineering/benchmark', module: 'lab', words: 'benchmark engineering known products score review accuracy' },
      { label: 'Image models', href: '/lab/images/trial', module: 'lab', words: 'image model side by side trial compare nano banana google openai render concept picture switch' },
      { label: 'Flats ↔ picture', href: '/lab/trip', module: 'lab', words: 'flats picture round trip details missing check read quality ratchet test cases' }] },
    { id: 'settings', label: 'Settings', icon: 'gear', items: [
      { label: 'Team access', href: '/team', owner: true, waiting: true, words: 'staff permissions' },
      { label: 'Brand and assets', href: '/brand', module: 'brand', words: 'logo fonts colours' },
      { label: 'My signature', href: '/signature', words: 'sign signature ink contracts tech packs' },
      { label: 'Payment gate', href: '/admin#accessPanel', owner: true, words: 'tech pack billing free access' }] }
  ];
  const ITEMS = NAV.flatMap(n => n.items.map(it => ({ ...it, section: n.id })));
  const DEFAULT_HASH = { '/sales': 'today', '/builds/admin': 'builds', '/lab': 'plans', '/admin': 'clientsHead', '/trading': 'floor' };
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const svg = n => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
  const pathOf = () => { const p = location.pathname.replace(/\/$/, '') || '/'; return p === '/' || p === '/home' ? '/home' : p.startsWith('/clients/') ? '/admin' : p; };
  const split = href => { const [p, h = ''] = href.split('#'); return { p, h }; };
  let collapsed = false; try { const v = localStorage.getItem(KEY); collapsed = v === '1'; } catch {}
  const chosen = () => { try { return localStorage.getItem(KEY) !== null; } catch { return false; } };

  const css = `
.fbside{position:fixed;left:0;top:72px;bottom:0;width:var(--fbw,224px);background:#fff;border-right:1px solid rgba(20,20,22,.14);z-index:15;display:flex;flex-direction:column;overflow-y:auto;overflow-x:hidden;font:400 14px/1.35 'Space Grotesk',system-ui,sans-serif;color:#141416;transition:width .2s}
body.fbnav{--fbw:224px}body.fbnav.fbcollapsed{--fbw:64px}
body.fbnav{padding-left:var(--fbw);transition:padding-left .2s}
body.fbnav>header{margin-left:calc(var(--fbw) * -1);padding-left:clamp(18px,2.4vw,30px)}
body.fbnav:has(#auth:not(.hidden)),body.fbnav:has(#needSignin:not(.hidden)){padding-left:0}
body.fbnav:has(#auth:not(.hidden))>header,body.fbnav:has(#needSignin:not(.hidden))>header{margin-left:0}
body.fbnav:has(#auth:not(.hidden)) .fbside,body.fbnav:has(#needSignin:not(.hidden)) .fbside,body.fbnav:has(#auth:not(.hidden)) .fbburger,body.fbnav:has(#needSignin:not(.hidden)) .fbburger,body.fbnav:has(#auth:not(.hidden)) .fbtabs,body.fbnav:has(#needSignin:not(.hidden)) .fbtabs{display:none}
.fbside nav{padding:12px 10px 8px;display:grid;gap:2px;flex:1;align-content:start}
.fbside a{display:flex;align-items:center;gap:11px;color:inherit;text-decoration:none;border-radius:10px;padding:9px 10px;position:relative;white-space:nowrap;font-weight:500}
.fbside a[hidden]{display:none!important}.fbside a:hover{background:#f1f1ec}.fbside a:focus-visible{outline:2px solid #141416;outline-offset:1px}
.fbside a.on{background:#f1f1ec;color:#141416;font-weight:600;box-shadow:inset 0 0 0 1px rgba(20,20,22,.1)}
.fbside a.on::after{content:"";position:absolute;left:25px;top:6px;width:7px;height:7px;border-radius:50%;background:#4bff9a;box-shadow:0 0 0 1.5px #141416}
body.fbcollapsed .fbside a.on::after{left:auto;right:12px}
.fbside a svg{flex:none}
.fbside .quick{padding:12px 10px 0;display:grid;gap:8px;position:relative}
.fbside .quick button.start{display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:999px;background:#4bff9a;color:#141416;font:600 13.5px 'Space Grotesk',system-ui,sans-serif;padding:10px 14px;cursor:pointer}.fbside .quick button.start:hover{background:#38e888}.fbside .quick button.start:focus-visible{outline:2px solid #141416;outline-offset:2px}
.fbside .quick input{width:100%;border:1px solid rgba(20,20,22,.14);border-radius:10px;background:#f5f5f2;padding:8px 10px;font:inherit;font-size:13px;color:#141416}.fbside .quick input:focus{outline:2px solid #141416;outline-offset:0;background:#fff}
.fbjump{display:grid;gap:1px;background:#fff;border:1px solid rgba(20,20,22,.14);border-radius:12px;padding:4px;box-shadow:0 12px 30px rgba(20,20,22,.12)}.fbjump[hidden]{display:none}
.fbjump a{display:grid;gap:1px;padding:7px 9px;border-radius:8px;text-decoration:none;color:#141416;font-size:13.5px;white-space:normal}.fbjump a small{font:500 10px 'IBM Plex Mono',monospace;letter-spacing:.1em;text-transform:uppercase;color:#727278}
.fbjump a:hover,.fbjump a.first{background:#f5f5f2}.fbjump p{margin:0;padding:8px 9px;color:#727278;font-size:13px}
body.fbcollapsed .fbside .quick input,body.fbcollapsed .fbjump{display:none}body.fbcollapsed .fbside .quick button.start span{display:none}body.fbcollapsed .fbside .quick button.start{padding:10px}
.fbtabs{position:sticky;top:72px;z-index:12;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:10px clamp(14px,2.2vw,28px);background:rgba(241,241,236,.9);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-bottom:1px solid rgba(20,20,22,.1);font:500 13px/1.3 'Space Grotesk',system-ui,sans-serif;align-items:center}
.fbtabs::-webkit-scrollbar{display:none}.fbtabs[hidden],html[data-fbtabs="off"] .fbtabs{display:none}
.fbtabs>b{flex:none;font:500 10px 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#727278;margin-right:6px}
.fbtabs a{flex:none;display:inline-flex;align-items:center;gap:6px;border:1px solid rgba(20,20,22,.14);background:#fff;border-radius:999px;padding:6px 13px;text-decoration:none;color:#141416;font-weight:600;white-space:nowrap}
.fbtabs a.act{background:#4bff9a;border-color:#4bff9a;color:#141416}.fbtabs a.act:hover{background:#3df08c}.fbtabs a.act.here{box-shadow:0 0 0 2px #141416}.fbtabs a:hover{background:#efefeb}.fbtabs a.on{background:#141416;border-color:#141416;color:#fff}.fbtabs a:focus-visible{outline:2px solid #141416;outline-offset:2px}.fbtabs a[hidden]{display:none}
.fbdlg{position:fixed;inset:0;z-index:70;background:rgba(20,20,22,.5);display:grid;place-items:center;padding:16px;font:400 14px/1.45 'Space Grotesk',system-ui,sans-serif;color:#141416}
.fbdlg form{background:#fff;border-radius:22px;padding:22px;width:min(480px,100%);max-height:92vh;overflow:auto;display:grid;gap:12px;box-shadow:0 24px 70px rgba(20,20,22,.35)}
.fbdlg h2{margin:0;font-size:22px;font-weight:500;letter-spacing:-.02em}.fbdlg p{margin:0;color:#727278;font-size:13px}
.fbdlg label{display:grid;gap:4px;font:500 11px 'IBM Plex Mono',monospace;letter-spacing:.08em;text-transform:uppercase;color:#727278}
.fbdlg input,.fbdlg select,.fbdlg textarea{font:400 15px 'Space Grotesk',system-ui,sans-serif;letter-spacing:0;text-transform:none;color:#141416;border:1px solid rgba(20,20,22,.2);border-radius:12px;padding:10px 12px;background:#fff;width:100%}
.fbdlg .row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;align-items:center}.fbdlg .row .err{margin-right:auto;color:#9a2419;font-size:13px}
.fbdlg button{border:1px solid #141416;background:#fff;color:#141416;border-radius:999px;padding:10px 18px;font:600 14px 'Space Grotesk',system-ui,sans-serif;cursor:pointer}.fbdlg button.go{background:#141416;color:#fff}.fbdlg button:disabled{opacity:.5;cursor:default}
/* a group's name shows where the row has room for it; on a narrower screen it is a hairline between the groups, so the row still fits */
.fbtabs .grp{flex:none;width:1px;height:18px;margin:0 6px;background:rgba(20,20,22,.16);font:500 0/1 'IBM Plex Mono',monospace;font-style:normal;letter-spacing:.14em;text-transform:uppercase;color:#727278;overflow:hidden}
@media(min-width:1640px){.fbtabs .grp{width:auto;height:auto;margin:0 2px 0 8px;background:none;font-size:10px;line-height:1.3;overflow:visible}}.fbtabs .grp:first-of-type{margin-left:4px}.fbtabs [data-tabs]:has(.grp)>b{display:none} /* the groups' names say enough: the section's own is in the header */
.fbdock{display:none}
@media(max-width:700px){
 .fbtabs .grp,.fbtabs a[data-away],body.fbdocked .fbtabs a.act{display:none}
 body.fbnav.fbdocked{padding-bottom:calc(84px + env(safe-area-inset-bottom,0px));--fbb:calc(82px + env(safe-area-inset-bottom,0px))} /* --fbb: the help tab rides above the dock */
 .fbdock:not([hidden]){display:flex;position:fixed;z-index:30;left:10px;right:10px;bottom:calc(8px + env(safe-area-inset-bottom,0px));height:62px;align-items:center;justify-content:space-around;gap:2px;padding:0 8px;border-radius:999px;background:rgba(255,255,255,.72);-webkit-backdrop-filter:blur(24px) saturate(1.8);backdrop-filter:blur(24px) saturate(1.8);box-shadow:0 12px 36px rgba(20,20,22,.16),0 0 0 1px rgba(20,20,22,.08),inset 0 1px 0 rgba(255,255,255,.85);font:500 10.5px/1 'Space Grotesk',system-ui,sans-serif}
 .fbdock a{flex:1 1 0;min-width:0;display:grid;justify-items:center;gap:5px;padding:7px 2px;border-radius:18px;color:#727278;text-decoration:none;-webkit-tap-highlight-color:transparent}
 .fbdock a[hidden]{display:none}.fbdock a svg{width:22px;height:22px;display:block}.fbdock a.on{color:#141416}.fbdock a:active{background:rgba(20,20,22,.07)}
 .fbdock a.act{flex:none;width:48px;height:48px;padding:0;border-radius:50%;background:#141416;color:#fff;place-items:center;font-size:26px;font-weight:400;line-height:1}
 .fbdock a:focus-visible{outline:2px solid #141416;outline-offset:2px}
 html[data-fbtabs="off"] .fbdock{display:none}
}
.fbside .bdg[hidden],.fbtabs .bdg[hidden]{display:none!important}
.fbside .bdg,.fbtabs .bdg{margin-left:auto;background:#d8451f;color:#fff;border-radius:999px;font:500 10px 'IBM Plex Mono',monospace;padding:1px 7px;min-width:20px;text-align:center}.fbtabs .bdg{margin-left:0}
.fbside .foot{padding:8px 10px 14px;border-top:1px solid rgba(20,20,22,.14)}
.fbside .foot button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;cursor:pointer;color:#727278;font:inherit;font-size:13px;padding:8px 10px;border-radius:10px}.fbside .foot button:hover{background:#f5f5f2;color:#141416}
.fbside .foot svg{transition:transform .2s}
.fbside .lbl{font:inherit;letter-spacing:normal;text-transform:none;color:inherit;margin:0} /* a page's own .lbl never restyles the menu */
body.fbcollapsed .fbside .lbl,body.fbcollapsed .fbside .bdg,body.fbcollapsed .fbside .foot b{display:none}
body.fbcollapsed .fbside a{justify-content:center;padding:10px}body.fbcollapsed .fbside .foot svg{transform:rotate(180deg)}body.fbcollapsed .fbside .foot button{justify-content:center}
body.fbcollapsed .fbside a .dot{position:absolute;top:6px;right:8px;width:8px;height:8px;border-radius:50%;background:#d8451f}.fbside a .dot{display:none}body.fbcollapsed .fbside a .dot:not([hidden]){display:block}
.fbburger{display:none;border:1px solid rgba(20,20,22,.18);background:transparent;color:#141416;border-radius:10px;width:40px;height:40px;cursor:pointer;align-items:center;justify-content:center;flex:none}
.fbscrim{display:none}.fbclose,.fbfan{display:none}
@media(max-width:900px){
 body.fbnav{padding-left:0}body.fbnav>header{margin-left:0}
 .fbburger{display:inline-flex}
 .fbtabs{top:64px}.fbtabs>b,.fbtabs [data-tabs]>b{display:none}
 /* The drawer is its own scroller: a block (not a flex column), exactly as tall as what is visible (dvh follows the phone's address bar), with room under the last item for the home indicator, and a drag on it or on the dimmed page never moves the page behind. */
 .fbside{top:0;bottom:auto;height:100vh;height:100dvh;display:block;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;width:min(300px,86vw);transform:translateX(-102%);transition:transform .22s;z-index:40}
 .fbside nav{padding-bottom:calc(32px + env(safe-area-inset-bottom,0px))}
 /* the tray: on a phone the menu is an ink sheet over the whole screen, the sections in big light type at the right, joined by lines to one dot */
 .fbside{width:100vw;background:#141416;color:#fff;transform:translateY(-102%);transition:transform .5s cubic-bezier(.2,.8,.2,1)}
 body.fbopen .fbside{box-shadow:none}
 .fbside .quick{padding:14px 64px 0 18px;position:relative;z-index:2}
 .fbside .quick input{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.18);color:#fff;caret-color:#4bff9a;font-size:16px;padding:10px 12px}.fbside .quick input::placeholder{color:rgba(255,255,255,.55)}
 /* focused on the ink tray it stays dark with light text (the light-page focus turned it white, so white text vanished), and 16px keeps a phone from zooming in */
 .fbside .quick input:focus{background:rgba(255,255,255,.14);color:#fff;outline:2px solid #4bff9a;outline-offset:0}
 .fbclose{display:grid;place-items:center;position:absolute;top:10px;right:10px;width:44px;height:44px;border:0;border-radius:12px;background:transparent;color:#fff;cursor:pointer;z-index:3}
 .fbclose:focus-visible{outline:2px solid #4bff9a}
 .fbside nav{position:relative;z-index:2;padding:22px 22px calc(40px + env(safe-area-inset-bottom,0px));gap:4px}
 .fbside nav a{justify-content:flex-end;font:300 30px/1.2 'Space Grotesk',system-ui,sans-serif;letter-spacing:-.015em;padding:8px 4px;border-radius:8px;color:#f4f4f2}
 .fbside nav a svg{display:none}
 .fbside nav a:hover{background:rgba(255,255,255,.06)}
 .fbside nav a.on{background:transparent;box-shadow:none;font-weight:400;color:#fff}
 .fbside nav a.on::after,body.fbcollapsed .fbside nav a.on::after{display:block;position:static;flex:none;order:3;width:10px;height:10px;margin:0 2px 0 14px;border-radius:50%;background:#4bff9a;box-shadow:0 0 0 4px rgba(75,255,154,.18),0 0 18px rgba(75,255,154,.55)}
 .fbside nav a:not(.on)::after{display:block;content:"";flex:none;order:3;width:10px;height:10px;margin:0 2px 0 14px}
 .fbside nav a .bdg{margin-left:0;order:-1;align-self:center;margin-right:10px}
 body.fbopen .fbside nav a{animation:fbIn .7s .18s cubic-bezier(.2,.8,.2,1) both}
 body.fbopen .fbside nav a:nth-child(2){animation-delay:0.25s}body.fbopen .fbside nav a:nth-child(3){animation-delay:0.32s}body.fbopen .fbside nav a:nth-child(4){animation-delay:0.39s}body.fbopen .fbside nav a:nth-child(5){animation-delay:0.46s}body.fbopen .fbside nav a:nth-child(6){animation-delay:0.53s}body.fbopen .fbside nav a:nth-child(7){animation-delay:0.60s}body.fbopen .fbside nav a:nth-child(8){animation-delay:0.67s}
 .fbfan{display:block;position:absolute;left:0;top:0;pointer-events:none;z-index:1}
 .fbfan path{fill:none;stroke:rgba(75,255,154,.55);stroke-width:1;stroke-dasharray:var(--len,600);stroke-dashoffset:var(--len,600)}
 body.fbopen .fbfan path{animation:fbDraw 1.8s .3s cubic-bezier(.3,.7,.2,1) forwards}
 body.fbopen{overflow:hidden}html:has(body.fbopen){overflow:hidden}
 body.fbopen .fbside{transform:none;box-shadow:0 20px 60px rgba(20,20,22,.3)} /* the shadow only while open: closed, it bled onto the page's left edge */
 body.fbopen .fbscrim{display:block;position:fixed;inset:0;background:rgba(20,20,22,.5);z-index:35;touch-action:none;overscroll-behavior:contain}
 body.fbcollapsed .fbside .lbl{display:revert}body.fbcollapsed .fbside a{justify-content:flex-start;padding:9px 10px}body.fbcollapsed .fbside nav a{justify-content:flex-end;padding:8px 4px}body.fbcollapsed .fbside a .dot{display:none!important}
 .fbside .foot{display:none}
 body.fbcollapsed .fbside .quick input{display:block}body.fbcollapsed .fbside .quick button.start span{display:inline}
 /* the tray opens full width even when the desktop rail is collapsed, so the search results show too */
 body.fbcollapsed .fbside .fbjump:not([hidden]){display:grid}
 body.fbcollapsed .fbside .bdg:not([hidden]){display:inline-block}
}
@keyframes fbIn{from{opacity:0;transform:translateX(18px)}}@keyframes fbDraw{to{stroke-dashoffset:0}}
@media(prefers-reduced-motion:reduce){.fbside,body.fbnav{transition:none}body.fbopen .fbside nav a,body.fbopen .fbfan path{animation:none}.fbfan path{stroke-dashoffset:0}}
`;

  const attrs = it => `data-nav="${esc(it.key || it.label)}" data-href="${esc(it.href)}"${it.group ? ` data-grp="${esc(it.group)}"` : ''}${it.gated ? ` data-gated="${esc(it.gated)}" hidden` : ''}${it.module ? ` data-module="${esc(it.module)}" hidden` : ''}${it.owner ? ' data-owner="1" hidden' : ''}`;
  function render() {
    return `<div class="quick"><button type="button" class="start" id="fbStart" title="Start a tech pack for a client"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Start a tech pack</span></button><input type="search" id="fbJump" placeholder="Jump to…  ( / )" autocomplete="off" aria-label="Jump to a page" aria-controls="fbJumpList"><div class="fbjump" id="fbJumpList" role="listbox" hidden></div></div>
    <nav aria-label="Work console">${NAV.map(n => `<a href="${esc(n.items[0].href)}" data-section="${n.id}" data-href="${esc(n.items[0].href)}" title="${esc(n.label)}">${svg(n.icon)}<span class="lbl">${esc(n.label)}</span><span class="bdg" data-sum hidden></span><span class="dot" data-sum-dot hidden></span>${n.id === 'settings' ? '<span class="bdg" data-waiting hidden></span>' : ''}</a>`).join('')}</nav>
    <button type="button" class="fbclose" id="fbClose" aria-label="Close the menu"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button><svg class="fbfan" id="fbFan" aria-hidden="true"></svg>
    <div class="foot"><button type="button" id="fbCollapse" aria-label="Collapse the menu"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 6l-6 6 6 6"/></svg><b style="font-weight:400">Collapse</b></button></div>`;
  }
  // the tab row: every section's parts are drawn once (so a person's access hides them the same way) and only the current section's show
  function renderTabs() {
    // a section's one action (Design Lab: New design) leads its row, in cue, before the parts
    return NAV.map(n => `<div data-tabs="${n.id}" hidden style="display:contents"><b>${esc(n.label)}</b>${n.action ? `<a class="act" href="${esc(n.action.href)}" ${n.action.data || ''}><span aria-hidden="true">+</span> ${esc(n.action.label)}</a>` : ''}${n.items.map((it, i) => `${it.group && (!i || n.items[i - 1].group !== it.group) ? `<i class="grp" data-grp-name="${esc(it.group)}">${esc(it.group)}</i>` : ''}<a href="${esc(it.href)}" ${attrs(it)}>${esc(it.label)}${it.badge ? `<span class="bdg" data-badge="${esc(it.badge)}" hidden></span>` : ''}</a>`).join('')}</div>`).join('');
  }
  // A section whose parts are in groups (the Design Lab: Plan, Design, Library, Research) gets a dock along the foot of a phone, the way an
  // app has: one press per group, the section's action (New design) in the middle. The tab row then shows only the parts of the group you are in.
  const GROUP_ICON = { Plan: '<path d="M4 5h16v14H4z"/><path d="M4 10h16M9 10v9"/>', Design: '<path d="M4 20l4.5-1L19.5 8l-3.5-3.5L5 15.5z"/><path d="M13.5 7l3.5 3.5"/>', Library: '<path d="M5 4.5h10.5a3 3 0 013 3V20H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h10.5"/>', Research: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.6-4.6"/>' };
  const groupsOf = n => [...new Set(n.items.map(it => it.group).filter(Boolean))];
  function renderDock() {
    return NAV.filter(n => groupsOf(n).length > 1).map(n => { const gs = groupsOf(n), mid = Math.ceil(gs.length / 2);
      const one = g => `<a href="#" data-dock-grp="${esc(g)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GROUP_ICON[g] || '<circle cx="12" cy="12" r="3"/>'}</svg><span>${esc(g)}</span></a>`;
      return `<div data-dock="${n.id}" hidden style="display:contents">${gs.slice(0, mid).map(one).join('')}${n.action ? `<a class="act" href="${esc(n.action.href)}" ${n.action.data || ''} aria-label="${esc(n.action.label)}"><span aria-hidden="true">+</span></a>` : ''}${gs.slice(mid).map(one).join('')}</div>`; }).join('');
  }

  // where you are: the part whose address matches best (its path and #section, then any other address that belongs to it), and its section
  function where() {
    const p = pathOf(), h = (location.hash || '').slice(1) || DEFAULT_HASH[p] || '', full = location.pathname + location.hash;
    const platform = p === '/platform' || (p === '/admin' && document.getElementById('platformPage') && !document.getElementById('platformPage').classList.contains('hidden'));
    let best = null, score = 0;
    for (const it of ITEMS) {
      const t = split(it.href); let s = 0;
      if (platform) s = t.p === '/platform' ? 9 : 0;
      else if (t.p === p && (!t.h || t.h === h)) s = t.h ? 8 : 7; // a page's own #part (the library's #graphics) is still that page
      else if ((it.also || []).some(a => a.includes('#') ? full === a || (a.split('#')[0] === p && a.split('#')[1] === h) : p === a || p.startsWith(a + '/'))) s = 6;
      if (s > score) { score = s; best = it; }
    }
    const sec = best ? best.section : (NAV.find(n => (n.also || []).some(a => p === a || p.startsWith(a))) || {}).id || '';
    return { item: best, section: sec };
  }
  function paintActive() {
    const w = where(), tabs = document.getElementById('fbTabs');
    document.querySelectorAll('.fbside a[data-section]').forEach(a => { const on = a.dataset.section === w.section; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (tabs) {
      tabs.querySelectorAll('[data-tabs]').forEach(g => { g.hidden = g.dataset.tabs !== w.section; g.style.display = g.hidden ? 'none' : 'contents'; });
      const shown = tabs.querySelector(`[data-tabs="${w.section}"]`), visible = shown ? [...shown.querySelectorAll('a:not(.act)')].filter(a => !a.hidden).length : 0;
      tabs.hidden = visible < 2;
      // the group you are in: on a phone the row keeps only its parts, and the dock marks it and leads to each group's part (the one last opened there)
      const grp = (w.item && w.item.group) || '', dock = document.getElementById('fbDock'), mine = dock && dock.querySelector(`[data-dock="${w.section}"]`);
      if (grp) { try { sessionStorage.setItem(`fb.grp.${w.section}.${grp}`, w.item.href); } catch {} }
      if (shown) shown.querySelectorAll('a[data-grp]').forEach(a => { if (grp && a.dataset.grp !== grp) a.dataset.away = '1'; else delete a.dataset.away; });
      if (dock) { dock.querySelectorAll('[data-dock]').forEach(g => { g.hidden = g !== mine; g.style.display = g.hidden ? 'none' : 'contents'; }); dock.hidden = !mine || tabs.hidden; document.body.classList.toggle('fbdocked', !dock.hidden);
        if (mine) mine.querySelectorAll('a[data-dock-grp]').forEach(a => { const g = a.dataset.dockGrp, parts = [...shown.querySelectorAll('a[data-grp]')].filter(x => x.dataset.grp === g && !x.hidden); let last = ''; try { last = sessionStorage.getItem(`fb.grp.${w.section}.${g}`) || ''; } catch {}
          const to = parts.find(x => x.dataset.href === last) || parts[0]; a.hidden = !to; if (to) { a.href = to.getAttribute('href'); a.dataset.href = to.dataset.href; } const on = g === grp; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }); }
      document.querySelectorAll('.fbtabs a.act,.fbdock a.act').forEach(a => { const on = a.getAttribute('href') === location.pathname; a.classList.toggle('here', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }); // New design is a page of its own (/lab/create)
      tabs.querySelectorAll('a[data-href]').forEach(a => { const on = Boolean(w.item) && a.dataset.href === w.item.href; a.classList.toggle('on', on); if (on) { a.setAttribute('aria-current', 'page'); if (!a.dataset.seen) { a.dataset.seen = '1'; try { a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {} } } else { a.removeAttribute('aria-current'); delete a.dataset.seen; } });
    }
    return Boolean(w.item);
  }

  function go(e) {
    const a = e.target.closest('a[data-href]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    closeDrawer(); hideJump();
    const t = split(a.dataset.href), here = pathOf();
    if (t.p === '/platform' && typeof window.openPlatform === 'function') { e.preventDefault(); window.openPlatform(e); return; }
    if (t.p === '/admin' && here === '/admin' && document.getElementById('app')) {
      e.preventDefault();
      if (typeof window.closePlatform === 'function' && document.getElementById('platformPage') && !document.getElementById('platformPage').classList.contains('hidden')) window.closePlatform();
      if (typeof window.closeClientPage === 'function' && document.getElementById('clientPage') && !document.getElementById('clientPage').classList.contains('hidden')) window.closeClientPage();
      history.pushState(null, '', '/admin' + (t.h ? '#' + t.h : '')); window.dispatchEvent(new HashChangeEvent('hashchange')); scrollTo({ top: 0 }); paintActive(); return;
    }
    if (t.p === here && t.h) { e.preventDefault(); history.pushState(null, '', '#' + t.h); window.dispatchEvent(new HashChangeEvent('hashchange')); scrollTo({ top: 0 }); }
  }

  // the counts the pages draw (unread messages, tasks due) on their part, and added up on their section in the sidebar
  function badges() {
    const sums = {};
    document.querySelectorAll('.fbtabs [data-badge]').forEach(b => {
      const src = document.querySelector(b.dataset.badge), txt = src ? (src.textContent || '').trim() : '';
      const n = /^\d+$/.test(txt) ? txt : (/\d+/.exec(txt) || [''])[0]; b.textContent = n; b.hidden = !n || n === '0';
      const sec = b.closest('[data-tabs]').dataset.tabs, a = b.closest('a'); if (n && !a.hidden) sums[sec] = (sums[sec] || 0) + Number(n);
    });
    document.querySelectorAll('.fbside a[data-section]').forEach(a => { const n = sums[a.dataset.section] || 0, b = a.querySelector('[data-sum]'), d = a.querySelector('[data-sum-dot]'); b.textContent = n; b.hidden = !n; d.hidden = !n; });
  }

  const setCollapsed = (v, persist) => { collapsed = v; document.body.classList.toggle('fbcollapsed', v); if (persist) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch {} } const b = document.getElementById('fbCollapse'); if (b) b.setAttribute('aria-label', v ? 'Expand the menu' : 'Collapse the menu'); };
  // a client's own room has its own rail, and Design (the picture and its flats) needs the width: both start collapsed, as does any page on a
// touch screen narrower than a desktop (an iPad), unless the person has chosen
const autoCollapse = () => { if (!chosen()) { let touch = false; try { touch = matchMedia('(pointer:coarse)').matches && innerWidth < 1400; } catch {} setCollapsed(location.pathname.startsWith('/clients/') || location.pathname === '/lab/studio' || touch, false); } };
  // the tray's lines: one dot at the left, a curve to each section's name; drawn each time it opens, from where the names actually are
  function drawFan() {
    const side = document.getElementById('fbSide'), svgEl = document.getElementById('fbFan'); if (!side || !svgEl) return;
    // each line ends just before the name, or before its count when it has one
    const left = a => [...a.querySelectorAll('.lbl, .bdg:not([hidden])')].map(e => e.getBoundingClientRect()).filter(r => r.width).reduce((m, r) => (r.left < m.left ? r : m));
    const links = [...side.querySelectorAll('nav a:not([hidden])')], box = side.getBoundingClientRect(); if (!links.length) return;
    // measured where the names come to rest, not mid-slide (they start a little to the right)
    links.forEach(a => { a.style.animation = 'none'; }); const rest = links.map(left); links.forEach(a => { a.style.animation = ''; });
    const H = side.scrollHeight, W = box.width, mid = rest, oy = (mid[0].top + mid[mid.length - 1].bottom) / 2 - box.top + side.scrollTop, ox = 26;
    svgEl.setAttribute('width', W); svgEl.setAttribute('height', H); svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.innerHTML = mid.map(r => { const x = r.left - box.left - 12, y = (r.top + r.bottom) / 2 - box.top + side.scrollTop; return `<path style="--len:${Math.round(Math.hypot(x - ox, y - oy) * 1.4)}" d="M${ox} ${oy} C ${ox + (x - ox) * .45} ${oy}, ${x - (x - ox) * .45} ${y}, ${x} ${y}"/>`; }).join('') + `<circle cx="${ox}" cy="${oy}" r="7" fill="#141416" stroke="#4bff9a" stroke-width="1.5"/><circle cx="${ox}" cy="${oy}" r="2.5" fill="#4bff9a"/>`;
  }
  function closeDrawer() { document.body.classList.remove('fbopen'); const b = document.querySelector('.fbburger'); if (b) b.setAttribute('aria-expanded', 'false'); }

  // Menu items only some people may see (Money) stay hidden until the service says this person is allowed.
  function gates() {
    let t = ''; try { t = localStorage.getItem('fb.admin.token') || ''; } catch {}
    if (!t) return;
    document.querySelectorAll('.fbtabs a[data-gated]').forEach(a => fetch(`/v1/${a.dataset.gated}/me`, { headers: { Authorization: 'Bearer ' + t } }).then(r => { if (r.ok) { a.removeAttribute('hidden'); sections(); } }).catch(() => {}));
  }
  // a section shows when this person can open any of its parts, and leads to the first of them
  function sections() {
    document.querySelectorAll('.fbside a[data-section]').forEach(a => {
      const first = [...document.querySelectorAll(`.fbtabs [data-tabs="${a.dataset.section}"] a:not(.act)`)].find(x => !x.hidden); // the section's action (New design) is not one of its parts
      a.hidden = !first; if (first) { a.setAttribute('href', first.getAttribute('href')); a.dataset.href = first.dataset.href; }
    });
    paintActive();
  }

  // What this person has been given (Team access, /team). The menu only shows what they can open; the service refuses the rest anyway, so if the answer cannot be
  // had the menu shows everything rather than nothing. A page that belongs to one module says so, plainly, when the person has not been given it.
  const PAGE_MODULE = { '/contracts': 'contracts', '/intel': 'intel', '/prototypes': 'prototypes', '/builds/admin': 'builds', '/factories': 'factories', '/lab': 'lab', '/lab/studio': 'lab', '/lab/library': 'lab', '/lab/flats': 'lab', '/lab/shoe-flats': 'lab', '/lab/materials': 'lab', '/lab/sketches': 'lab', '/lab/recipe': 'lab', '/lab/create': 'lab', '/platform': 'platform', '/platform/map': 'platform', '/platform/pictures': 'platform', '/brand': 'brand' };
  const toast = (text, key) => {
    if (!text) return; const id = 'fbNoAccess'; let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; el.setAttribute('role', 'status'); el.style.cssText = 'position:fixed;top:84px;left:50%;transform:translateX(-50%);z-index:60;background:#141416;color:#fff;border-radius:14px;padding:12px 18px;font:400 14px/1.4 \'Space Grotesk\',system-ui,sans-serif;max-width:min(92vw,520px);box-shadow:0 12px 40px rgba(20,20,22,.3)'; document.body.appendChild(el); }
    el.textContent = text; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 6000);
  };
  function wall(title, text) {
    if (document.getElementById('fbWall')) return;
    const el = document.createElement('div'); el.id = 'fbWall';
    el.style.cssText = 'position:fixed;top:72px;right:0;bottom:0;left:var(--fbw,0px);z-index:14;background:#f5f5f2;display:grid;place-items:center;padding:24px;font:400 15px/1.5 \'Space Grotesk\',system-ui,sans-serif;color:#141416';
    el.innerHTML = `<div style="max-width:460px;background:#fff;border:1px solid rgba(20,20,22,.14);border-radius:22px;padding:26px"><h1 style="margin:0 0 8px;font-size:24px;font-weight:500;letter-spacing:-.02em">${esc(title)}</h1><p style="margin:0 0 16px;color:#33333a">${esc(text)}</p><a href="/home" style="display:inline-block;border:1px solid #141416;border-radius:999px;padding:9px 16px;text-decoration:none;color:#141416;font-weight:600">Back to My day</a></div>`;
    document.body.appendChild(el);
  }
  const wrapFetch = () => {
    if (window.fetch.__fbAccess) return; const orig = window.fetch;
    window.fetch = function () {
      return orig.apply(this, arguments).then(r => {
        if (r.status === 403) r.clone().json().then(j => { if (j && (j.code === 'MODULE_ACCESS' || j.code === 'STAFF_PAUSED' || j.code === 'OWNER_ONLY')) toast(j.error, j.module || j.code); }).catch(() => {});
        return r;
      });
    };
    window.fetch.__fbAccess = true;
  };
  function applyAccess(me) {
    const all = !me, mods = new Set(me ? me.modules : []), owner = Boolean(me && me.owner);
    document.querySelectorAll('.fbtabs a[data-module]').forEach(a => { if (all || owner || (!me.blocked && mods.has(a.dataset.module))) a.removeAttribute('hidden'); else a.setAttribute('hidden', ''); });
    document.querySelectorAll('.fbtabs a[data-owner]').forEach(a => { if (all || owner) a.removeAttribute('hidden'); else a.setAttribute('hidden', ''); });
    sections(); // an item the service reveals later (Money) shows its section again
    const w = document.querySelector('.fbside [data-waiting]'); if (w) { const n = me && me.owner ? Number(me.waiting) || 0 : 0; w.textContent = n; w.hidden = !n; }
    if (!me) return;
    if (me.blocked) return wall('Your access is paused', 'Ask Kyle or Danielle to turn it back on.');
    const p = pathOf(), need = PAGE_MODULE[p];
    if (need && !owner && !mods.has(need)) wall('This part of the console is not turned on for you', `Ask Kyle or Danielle to give you access to ${(me.labels && me.labels[need]) || need}.`);
    if (p === '/team' && !owner) wall('Only Danielle and Kyle can change who sees what', 'If you need access to something, ask one of them.');
    if (p === '/trading' && !owner) wall('The trading floor is only for Danielle and Kyle', 'It is not part of the team\'s work, so there is nothing here to ask for.');
  }
  let accessDone = false; // the page may sign in after the menu is drawn: ask again, once, when a token turns up
  function access() {
    let t = ''; try { t = localStorage.getItem('fb.admin.token') || ''; } catch {}
    wrapFetch(); if (!t || accessDone) return; accessDone = true;
    fetch('/v1/staff-access/me', { headers: { Authorization: 'Bearer ' + t } }).then(r => r.ok ? r.json() : null).then(applyAccess).catch(() => applyAccess(null));
  }
  // Jump to: type a few letters and every part that matches is listed under the box (with its section), Enter opens the first. "/" focuses it from anywhere.
  function jump(q) {
    const list = document.getElementById('fbJumpList'); q = q.trim().toLowerCase();
    if (!q) { hideJump(); return null; }
    const hits = ITEMS.filter(it => { const a = document.querySelector(`.fbtabs a[data-href="${it.href}"]`); return a && !a.hidden && `${it.label} ${it.words || ''} ${NAV.find(n => n.id === it.section).label}`.toLowerCase().includes(q); }).slice(0, 8);
    list.innerHTML = hits.length ? hits.map((it, i) => `<a href="${esc(it.href)}" data-href="${esc(it.href)}" role="option" class="${i ? '' : 'first'}"><small>${esc(NAV.find(n => n.id === it.section).label)}</small>${esc(it.label)}</a>`).join('') : '<p>Nothing by that name.</p>';
    list.hidden = false;
    return list.querySelector('a');
  }
  function hideJump() { const l = document.getElementById('fbJumpList'); if (l) { l.hidden = true; l.innerHTML = ''; } }

  // "Start a tech pack": pick the client (newest first), name the product, optionally add a photo; the product is made the way the client room makes one and the pack opens.
  const tok = () => { try { return localStorage.getItem('fb.admin.token') || ''; } catch { return ''; } };
  const shrink = file => new Promise((res, rej) => {
    const r = new FileReader(); r.onerror = () => rej(new Error('That photo could not be read')); r.onload = () => {
      const im = new Image(); im.onerror = () => rej(new Error('That photo could not be opened: use a JPG or PNG'));
      im.onload = () => { const k = Math.min(1, 2000 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .86)); };
      im.src = r.result;
    }; r.readAsDataURL(file);
  });
  async function startTechPack(opts = {}) {
    if (document.getElementById('fbStartDlg')) return;
    const d = document.createElement('div'); d.className = 'fbdlg'; d.id = 'fbStartDlg';
    d.innerHTML = `<form role="dialog" aria-modal="true" aria-labelledby="fbStartH"><h2 id="fbStartH">Start a tech pack</h2><p>Pick the client, name the product and, if you have one, add a photo. The assistant drafts the pack and it opens ready to edit.</p>
      <label>Client<select id="fbsClient" required><option value="">Loading clients…</option></select></label>
      <label>Product name<input id="fbsTitle" required maxlength="140" placeholder="Heavyweight hoodie" autocomplete="off"></label>
      <label>Reference photo (optional)<input id="fbsPhoto" type="file" accept="image/*"></label>
      <label>Anything the assistant should know (optional)<textarea id="fbsNote" rows="2" maxlength="600" placeholder="Fit, fabric, who it is for"></textarea></label>
      <div class="row"><span class="err" id="fbsErr" role="alert"></span><button type="button" id="fbsCancel">Cancel</button><button type="submit" class="go" id="fbsGo">Start it</button></div></form>`;
    document.body.appendChild(d);
    const $ = id => d.querySelector('#' + id), close = () => d.remove(), err = t => { $('fbsErr').textContent = t || ''; };
    $('fbsCancel').onclick = close; d.addEventListener('mousedown', e => { if (e.target === d) close(); }); d.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    $('fbsTitle').focus();
    try {
      const r = await fetch('/v1/admin/client-picker', { headers: { Authorization: 'Bearer ' + tok() } }), j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not load the clients');
      $('fbsClient').innerHTML = '<option value="">Choose a client…</option>' + (j.clients || []).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      if (opts.clientId) $('fbsClient').value = opts.clientId;
    } catch (x) { $('fbsClient').innerHTML = '<option value="">No clients available</option>'; err(x.message); }
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); err(''); const go = $('fbsGo'); go.disabled = true; go.textContent = 'Starting…';
      try {
        const body = { title: $('fbsTitle').value.trim(), descriptionHtml: $('fbsNote').value.trim() ? '<p>' + esc($('fbsNote').value.trim()) + '</p>' : undefined };
        const f = $('fbsPhoto').files[0]; if (f) body.referencePhotos = [await shrink(f)];
        const r = await fetch('/v1/admin/clients/' + $('fbsClient').value + '/products', { method: 'POST', headers: { Authorization: 'Bearer ' + tok(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Could not start the tech pack');
        const id = j.id || (j.product && j.product.id); if (!id) throw new Error('The product was made but its tech pack did not open: find it in the client room');
        location.href = '/tech-packs/' + id;
      } catch (x) { err(x.message); go.disabled = false; go.textContent = 'Start it'; }
    });
  }

  function mount() {
    // a page shown inside another as a window (the graphic studio opened from a piece) sets <html data-fbnav="off">: no side menu, no tab row
    if (document.documentElement.dataset.fbnav === 'off') return;
    const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
    document.body.classList.add('fbnav');
    const side = document.createElement('aside'); side.className = 'fbside'; side.id = 'fbSide'; side.innerHTML = render(); document.body.appendChild(side);
    const scrim = document.createElement('div'); scrim.className = 'fbscrim'; scrim.addEventListener('click', closeDrawer); document.body.appendChild(scrim);
    const head = document.querySelector('body > header');
    const tabs = document.createElement('nav'); tabs.className = 'fbtabs'; tabs.id = 'fbTabs'; tabs.setAttribute('aria-label', 'In this section'); tabs.hidden = true; tabs.innerHTML = renderTabs();
    if (head) head.insertAdjacentElement('afterend', tabs); else document.body.prepend(tabs);
    tabs.addEventListener('click', go);
    const dock = document.createElement('nav'); dock.className = 'fbdock'; dock.id = 'fbDock'; dock.setAttribute('aria-label', 'The parts of this section'); dock.hidden = true; dock.innerHTML = renderDock(); document.body.appendChild(dock); dock.addEventListener('click', go);
    if (head) { const b = document.createElement('button'); b.className = 'fbburger'; b.type = 'button'; b.setAttribute('aria-label', 'Menu'); b.setAttribute('aria-controls', 'fbSide'); b.setAttribute('aria-expanded', 'false'); b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'; b.addEventListener('click', () => { const o = document.body.classList.toggle('fbopen'); b.setAttribute('aria-expanded', String(o)); if (o) { requestAnimationFrame(drawFan); const c = document.getElementById('fbClose'); if (c) c.focus({ preventScroll: true }); } }); head.prepend(b); }
    side.addEventListener('click', go);
    document.getElementById('fbClose').addEventListener('click', () => { closeDrawer(); const b = document.querySelector('.fbburger'); if (b) b.focus(); });
    document.getElementById('fbStart').addEventListener('click', () => { closeDrawer(); startTechPack(); });
    const jin = document.getElementById('fbJump');
    jin.addEventListener('input', () => jump(jin.value));
    jin.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = jump(jin.value); if (f) { jin.value = ''; f.click(); } } if (e.key === 'Escape') { jin.value = ''; hideJump(); jin.blur(); } });
    jin.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== jin) { hideJump(); } }, 200));
    document.addEventListener('keydown', e => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName) && !(document.activeElement || {}).isContentEditable && document.querySelector('.fbside').offsetParent) { e.preventDefault(); if (document.body.classList.contains('fbcollapsed')) setCollapsed(false, true); jin.focus(); } });
    document.getElementById('fbCollapse').addEventListener('click', () => setCollapsed(!collapsed, true));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });
    setCollapsed(collapsed, false); autoCollapse(); sections(); badges();
    for (const m of ['pushState', 'replaceState']) { const orig = history[m]; history[m] = function () { const r = orig.apply(this, arguments); window.dispatchEvent(new Event('fb:nav')); return r; }; }
    for (const ev of ['hashchange', 'popstate', 'fb:nav']) window.addEventListener(ev, () => { autoCollapse(); paintActive(); });
    gates(); access(); setInterval(() => { badges(); paintActive(); if (!accessDone) access(); }, 1500); // the pages draw their own counts and open sub-pages themselves
  }
  // ---- Saved: one control at the top of every staff page that says whether the last change took ----
  // The console saves as you go (a dropdown, a switch, a form), so this watches the page's own requests: any change sent to the service
  // (POST, PUT, PATCH, DELETE under /v1/) shows "Saving…", then "Saved 2:31 PM", or what went wrong. A change that failed can be sent again
  // from it (edits and deletes; a new item is not re-sent, so nothing is made twice). Background traffic (presence, live checks, sign-in) is left
  // out, and a page with its own save label (the Studio, the flats) keeps its own.
  const QUIET = /\/v1\/(workspace\/presence|team-chat\/live|lab\/door|auth\/|telemetry|feedback|lab\/concepts\/[^/]+\/flats\/check|.*\/read$|.*\/seen$|notifications\/read)/;
  function saveBar() {
    if (window.fbSaveBar || document.getElementById('saved') || document.documentElement.dataset.fbsave === 'own') return;
    window.fbSaveBar = true;
    const st = { busy: 0, at: null, err: null, retry: null };
    const b = document.createElement('button'); b.type = 'button'; b.id = 'fbSaved'; b.className = 'fbsaved'; b.hidden = true; b.tabIndex = -1; b.setAttribute('aria-live', 'polite');
    document.body.appendChild(b);
    const css = document.createElement('style');
    css.textContent = `.fbsaved{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:70;display:inline-flex;align-items:center;gap:7px;border:1px solid #d9d8d2;background:#fff;color:#141416;border-radius:999px;padding:6px 14px;font:600 12.5px/1.2 'Space Grotesk',system-ui,sans-serif;box-shadow:0 6px 18px rgba(20,20,22,.10);cursor:default}
      .fbsaved[hidden]{display:none}.fbsaved:focus{outline:none}.fbsaved.bad:focus-visible{outline:2px solid #8f2418;outline-offset:2px}
      .fbsaved i{width:8px;height:8px;border-radius:50%;background:#1f9d55;flex:none}.fbsaved.busy i{background:#d49a00;animation:fbsp 1s infinite alternate}.fbsaved.bad{border-color:#e9b8b1;color:#8f2418;cursor:pointer}.fbsaved.bad i{background:#c0392b}
      @keyframes fbsp{to{opacity:.3}}@media(prefers-reduced-motion:reduce){.fbsaved.busy i{animation:none}}@media print{.fbsaved{display:none}}`;
    document.head.appendChild(css);
    const time = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const paint = () => {
      b.hidden = !(st.busy || st.at || st.err); b.tabIndex = st.err && st.retry ? 0 : -1; b.className = 'fbsaved' + (st.busy ? ' busy' : st.err ? ' bad' : '');
      b.innerHTML = '<i></i>' + (st.busy ? 'Saving…' : st.err ? `Not saved: ${String(st.err).replace(/[<&>]/g, '').slice(0, 90)}${st.retry ? ' · Save again' : ''}` : `Saved ${time(st.at)}`);
      b.title = st.err ? (st.retry ? 'Press to send the change again' : 'Make the change again on the page') : st.at ? `Your last change was saved at ${new Date(st.at).toLocaleString()}` : '';
    };
    const orig = window.fetch.bind(window);
    window.fetch = async function (input, init) {
      const url = typeof input === 'string' ? input : input?.url || '', method = String(init?.method || input?.method || 'GET').toUpperCase();
      const tracked = !['GET', 'HEAD', 'OPTIONS'].includes(method) && /\/v1\//.test(url) && !QUIET.test(url);
      if (!tracked) return orig(input, init);
      st.busy++; paint();
      try {
        const r = await orig(input, init);
        if (r.ok) { st.at = Date.now(); st.err = null; st.retry = null; }
        else { let msg = `the service answered ${r.status}`; try { const j = await r.clone().json(); if (j?.error) msg = j.error; } catch {} st.err = msg; st.retry = ['PUT', 'PATCH', 'DELETE'].includes(method) && !(init?.body instanceof FormData) ? [input, init] : null; }
        return r;
      } catch (e) { st.err = 'no connection'; st.retry = ['PUT', 'PATCH', 'DELETE'].includes(method) && !(init?.body instanceof FormData) ? [input, init] : null; throw e; }
      finally { st.busy = Math.max(0, st.busy - 1); paint(); }
    };
    b.addEventListener('click', () => { if (st.err && st.retry) window.fetch(...st.retry).catch(() => {}); });
    setInterval(() => { if (st.at && !st.busy && !st.err) paint(); }, 30000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', saveBar); else saveBar();
  window.fbNav = { badge: badges, startTechPack };
  const labClient = () => { try { return document.documentElement.dataset.labClient === '1' || (location.pathname.startsWith('/lab') && !localStorage.getItem('fb.admin.token') && Boolean(localStorage.getItem('fb.client.token'))); } catch { return false; } };
  if (labClient()) return; // a client in the Design Lab: their hub is their home, not the console
  // the Design Lab session cookie (src/guard.js), fetched quietly once per tab, so opening the Lab goes straight in rather than through its door
  function warmLab(key){try{const t=localStorage.getItem(key);if(!t||sessionStorage.getItem('fb.lab.warm'))return;sessionStorage.setItem('fb.lab.warm','1');fetch('/v1/lab/door',{headers:{Authorization:'Bearer '+t}}).then(r=>r.text()).catch(()=>{})}catch{}}
  if (!location.pathname.startsWith('/lab')) setTimeout(() => warmLab('fb.admin.token'), 1500);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
