// ════════════════════════════════
//  DATA LAYER
// ════════════════════════════════
const DB={get:k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set:(k,v)=>localStorage.setItem(k,JSON.stringify(v))};
let gdriveToken=null; // declared early so persist() can reference it
let _testDateOffset=null; // declared early so getNow() can reference it

// uid must be defined before defaultCats/Needs/Wants which call it at parse time
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,7)}

function defaultCats(){return[
  {id:uid(),name:'Food & Dining',color:'#FF6B6B',icon:'bi-cup-hot',type:'expense'},
  {id:uid(),name:'Transport',color:'#3399FF',icon:'bi-car-front',type:'expense'},
  {id:uid(),name:'Utilities',color:'#F59E0B',icon:'bi-lightning-charge',type:'expense'},
  {id:uid(),name:'Entertainment',color:'#A855F7',icon:'bi-film',type:'expense'},
  {id:uid(),name:'Health',color:'#10B981',icon:'bi-heart-pulse',type:'expense'},
  {id:uid(),name:'Shopping',color:'#EC4899',icon:'bi-bag',type:'expense'},
  {id:uid(),name:'Salary',color:'#10B981',icon:'bi-briefcase',type:'income'},
  {id:uid(),name:'Savings',color:'#3399FF',icon:'bi-piggy-bank',type:'expense'},
  {id:uid(),name:'Others',color:'#94A3B8',icon:'bi-three-dots',type:'both'},
]}
function defaultNeeds(){return[
  {id:uid(),name:'Internet Bill',amount:1500,catId:'',active:true},
  {id:uid(),name:'Electricity',amount:2000,catId:'',active:true},
  {id:uid(),name:'Water Bill',amount:500,catId:'',active:true},
]}
function defaultWants(){return[
  {id:uid(),name:'Netflix',amount:549,catId:'',active:true},
  {id:uid(),name:'Spotify',amount:179,catId:'',active:true},
]}

function loadState(){return{
  transactions:DB.get('jns_tx')||[],
  categories:DB.get('jns_cats')||defaultCats(),
  goals:DB.get('jns_goals')||[],
  needsItems:DB.get('jns_needs')||defaultNeeds(),
  wantsItems:DB.get('jns_wants')||defaultWants(),
  needsPaid:DB.get('jns_needs_paid')||{},
  period:DB.get('jns_period')||{type:'monthly',startDay:1},
  currency:DB.get('jns_cur')||{symbol:'₱',format:'en'},
  dark:DB.get('jns_dark')||false,
  budgetRule:DB.get('jns_budget_rule')||{needs:50,wants:30,savings:20},
  cutoff:DB.get('jns_cutoff')||{enabled:false,days:[]},
  favorites:DB.get('jns_favs')||[], // one-tap presets [{id,desc,amount,catId,type}] (new key, safe default)
  theme:readThemePref(), // 'system' | 'light' | 'dark' (new key jns_theme; missing → 'system'). S.dark stays the resolved boolean.
}}
const THEMES=['system','light','dark'];
function readThemePref(){
  const raw=localStorage.getItem('jns_theme');if(!raw)return'system';
  try{const v=JSON.parse(raw);if(THEMES.includes(v))return v;}catch(e){}
  return THEMES.includes(raw)?raw:'system'; // also accept a plain (non-JSON) value
}
// Fill in fields that older data / older JSON backups don't have, so they keep loading
// Category type: which side of Add Transaction a category shows on ('both' = income and expense)
const CAT_TYPES=['expense','income','both'];
function defaultCatType(c){
  if(c&&c._isRollover)return'income'; // rollover transactions are income
  const n=String(c&&c.name||'').trim().toLowerCase();
  return n==='salary'?'income':n==='others'?'both':'expense';
}
function catAllowed(c,type){return!!c&&(c.type===type||c.type==='both');}
// Returns true when something had to be filled in (so the caller can persist)
function normalizeState(){
  let changed=false;
  if(!Array.isArray(S.favorites)){S.favorites=[];changed=true;}
  if(!THEMES.includes(S.theme)){S.theme='system';changed=true;}
  if(!Array.isArray(S.categories)){S.categories=defaultCats();changed=true;}
  S.categories.forEach(c=>{if(c&&!CAT_TYPES.includes(c.type)){c.type=defaultCatType(c);changed=true;}});
  return changed;
}
function persist(){
  DB.set('jns_tx',S.transactions);DB.set('jns_cats',S.categories);DB.set('jns_goals',S.goals);
  DB.set('jns_needs',S.needsItems);DB.set('jns_wants',S.wantsItems);
  DB.set('jns_needs_paid',S.needsPaid);
  DB.set('jns_period',S.period);DB.set('jns_cur',S.currency);DB.set('jns_dark',S.dark);
  DB.set('jns_budget_rule',S.budgetRule);
  DB.set('jns_cutoff',S.cutoff);
  DB.set('jns_favs',S.favorites||[]);
  DB.set('jns_theme',THEMES.includes(S.theme)?S.theme:'system');
  // Auto-sync to Google Drive if enabled
  if(gdriveToken&&localStorage.getItem('jns_gdrive_autosync')==='1'){
    gdriveSyncNow();
  }
}
let S=loadState();

// Auto-inject Savings category for existing users who don't have it yet
(function ensureSavingsCategory(){
  const hasSavings=S.categories.some(c=>c.name.toLowerCase().includes('saving'));
  if(!hasSavings){
    S.categories.push({id:uid(),name:'Savings',color:'#3399FF',icon:'bi-piggy-bank',type:'expense'});
    persist();
  }
})();

// Auto-inject Rollover category for cutoff users
(function ensureRolloverCategory(){
  const has=S.categories.some(c=>c._isRollover);
  if(!has&&S.cutoff?.enabled){
    S.categories.push({id:uid(),name:'Budget Rollover',color:'#8B5CF6',icon:'bi-arrow-repeat',_isRollover:true,type:'income'});
    persist();
  }
})();
// Existing data from before category types: assign them once (Salary → income, Others → both, rest → expense)
if(normalizeState())persist();

// ════════════════════════════════
//  HELPERS
// ════════════════════════════════
function fmt(n){const sym=S.currency.symbol;const v=Number(n).toLocaleString(S.currency.format==='de'?'de-DE':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2});return sym+v}
function getCat(id){return S.categories.find(c=>c.id===id)||{name:'Unknown',color:'#94A3B8',icon:'bi-question'}}
function sortedCats(){return[...S.categories].sort((a,b)=>a.name.localeCompare(b.name))}
function catIcon(cat,size=14){return`<i class="bi ${cat.icon}" style="color:${cat.color};font-size:${size}px"></i>`}
// Escape user-entered text before putting it in HTML template strings
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
// Local calendar date as YYYY-MM-DD (toISOString() is UTC and gives yesterday before 8am in PH)
function ymd(d){d=d||getNow();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}

// ── Money inputs (<input data-money>): typed as text, shown as 12,345,678.90 (or 12.345.678,90 for 'de') ──
// Display/input only: stored amounts stay plain numbers.
const AMOUNT_MAX_INT_DIGITS=9; // max 999,999,999.99
function amtSeps(){return S.currency&&S.currency.format==='de'?{g:'.',d:','}:{g:',',d:'.'};}
// Keep digits + ONE decimal separator (max 2 decimals), strip leading zeros, cap the integer part, group thousands
function formatAmountInput(str){
  const{g,d}=amtSeps();
  let int='',dec='',dot=false;
  for(const ch of String(str??'')){
    if(ch>='0'&&ch<='9'){if(dot){if(dec.length<2)dec+=ch;}else int+=ch;}
    else if(ch===d&&!dot)dot=true;
  }
  int=int.replace(/^0+(?=\d)/,'').slice(0,AMOUNT_MAX_INT_DIGITS);
  if(!int&&!dot)return'';
  if(!int)int='0'; // a leading separator becomes "0."
  return int.replace(/\B(?=(\d{3})+(?!\d))/g,g)+(dot?d+dec:'');
}
// Formatted (or plain) text → Number, or NaN when empty/invalid
function parseAmount(str){
  if(typeof str==='number')return str;
  const{g,d}=amtSeps();
  let s=String(str??'').trim().split(g).join('');
  if(d!=='.')s=s.replace(d,'.');
  if(!s||s==='.'||!/^\d*\.?\d*$/.test(s))return NaN;
  return Number(s);
}
// Fill a money input from a stored number (2 decimals only when there are cents)
function setAmountInput(el,n){
  if(typeof el==='string')el=document.getElementById(el);if(!el)return;
  const v=(n===null||n===undefined||n===''||isNaN(Number(n)))?'':Number(n);
  const txt=v===''?'':(Number.isInteger(v)?String(v):v.toFixed(2)).replace('.',amtSeps().d);
  el.value=formatAmountInput(txt);el._amtPrev=el.value;
}
// One delegated listener formats live while typing and keeps the caret after the same digit
(function initAmountInputs(){
  const isMoney=el=>el&&el.matches&&el.matches('input[data-money]');
  document.addEventListener('input',e=>{
    const el=e.target;if(!isMoney(el))return;
    const{g,d}=amtSeps();
    let raw=el.value,caret=el.selectionStart==null?raw.length:el.selectionStart;
    const prev=el._amtPrev||'';
    // Backspace/delete over a separator removes the digit next to it instead (the separator would just come back)
    if(prev.length-raw.length===1){
      if(e.inputType==='deleteContentBackward'&&prev[caret]===g&&caret>0){raw=raw.slice(0,caret-1)+raw.slice(caret);caret--;}
      else if(e.inputType==='deleteContentForward'&&prev[caret]===g){raw=raw.slice(0,caret)+raw.slice(caret+1);}
    }
    // 'de' format: a "." typed from the keypad means the decimal comma
    if(d===','&&e.inputType==='insertText'&&e.data==='.'&&raw[caret-1]==='.'&&!raw.includes(','))raw=raw.slice(0,caret-1)+','+raw.slice(caret);
    const out=formatAmountInput(raw);
    const isSig=ch=>(ch>='0'&&ch<='9')||ch===d;
    const k=[...formatAmountInput(raw.slice(0,caret))].filter(isSig).length; // significant chars before the caret
    let pos=0,seen=0;
    if(k>0){for(let i=0;i<out.length;i++){if(isSig(out[i])&&++seen===k){pos=i+1;break;}}if(seen<k)pos=out.length;}
    el.value=out;el._amtPrev=out;
    try{el.setSelectionRange(pos,pos);}catch(err){}
  });
  document.addEventListener('focusout',e=>{
    const el=e.target;if(!isMoney(el))return;
    const d=amtSeps().d;
    if(el.value.endsWith(d)){el.value=el.value.slice(0,-1);el._amtPrev=el.value;}
  });
})();

// toast(msg, type) still works as before; opts = {actionLabel, onAction, duration} adds e.g. an Undo button
let _toastTimer=null;
function toast(msg,type='info',opts={}){
  const t=document.getElementById('toast');
  clearTimeout(_toastTimer); // a previous toast's timer must not hide this one early
  t.innerHTML=`<i class="bi bi-${type==='success'?'check-circle-fill':type==='error'?'x-circle-fill':'info-circle-fill'}" style="color:${type==='success'?'var(--green)':type==='error'?'var(--red)':'var(--accent)'}"></i> <span class="toast-msg">${msg}</span>`;
  t.onclick=null;t.classList.remove('has-action');
  const hide=()=>{clearTimeout(_toastTimer);t.classList.remove('show');};
  if(opts.actionLabel){
    const b=document.createElement('button');
    b.className='toast-action';b.type='button';b.textContent=opts.actionLabel;
    b.onclick=e=>{e.stopPropagation();hide();if(opts.onAction)opts.onAction();};
    t.appendChild(b);t.classList.add('has-action');
    t.onclick=hide; // tapping the rest of the toast just dismisses it
  }
  t.classList.add('show');
  _toastTimer=setTimeout(hide,opts.duration||(opts.actionLabel?5000:2600));
}
// Re-render whatever is on screen after an undo (without resetting the page's filters)
function refreshCurrentPage(){
  renderTransactions();renderDashboard();
  const p=document.querySelector('.page.active')?.id;
  if(p==='page-calendar')renderCalendar();
  if(p==='page-split')renderSplit();
  if(p==='page-goals')renderGoals();
  if(p==='page-reports')renderReports();
  if(p==='page-settings'){renderCatList();renderNeedsList();renderWantsList();if(typeof renderFavList==='function')renderFavList();}
}
// Delete-now + "Deleted · Undo": restore() puts back exactly what was removed
function undoToast(msg,restore,after){
  toast(msg,'success',{actionLabel:'Undo',onAction:()=>{restore();persist();refreshCurrentPage();if(after)after();toast('Restored','success');}});
}
// Remove S[key][i] and return an undo function that re-inserts the same object at the same index.
// Looks the array up on S again at undo time (some code replaces S.transactions with .filter()).
function spliceWithUndo(key,i){
  const item=S[key].splice(i,1)[0];
  return()=>{const a=S[key];a.splice(Math.min(i,a.length),0,item);};
}
// In-app confirm dialog (replaces the native browser pop-up for destructive bulk actions). Resolves true/false.
let _confirmResolve=null;
// html: optional pre-escaped markup instead of the plain-text message. danger=false → primary (non-red) confirm button.
function confirmDialog({title,message,html,okLabel='Delete',icon='bi-exclamation-triangle-fill',danger=true}){
  document.getElementById('confirmTitle').innerHTML=`<i class="bi ${icon}" style="color:${danger?'var(--red)':'var(--accent)'}"></i> ${esc(title)}`;
  const msg=document.getElementById('confirmMsg');
  if(html!=null)msg.innerHTML=html;else msg.textContent=message;
  const ok=document.getElementById('confirmOk');
  ok.className='btn '+(danger?'btn-danger-solid':'btn-primary');
  ok.innerHTML=`<i class="bi bi-check-lg"></i> ${esc(okLabel)}`;
  document.getElementById('confirmModal').classList.add('open');
  if(_confirmResolve)_confirmResolve(false);
  return new Promise(res=>{_confirmResolve=res;});
}
function closeConfirmDialog(ok){
  document.getElementById('confirmModal').classList.remove('open');
  const r=_confirmResolve;_confirmResolve=null;if(r)r(!!ok);
}

// "New version ready" bar — called from the service worker script in index.html
function showUpdateBar(){document.getElementById('updateBar')?.classList.add('show')}
function hideUpdateBar(){document.getElementById('updateBar')?.classList.remove('show')}

function getPeriodTxs(){
  const now=getNow(),p=S.period;
  return S.transactions.filter(tx=>{
    const d=new Date(tx.date);
    if(p.type==='monthly'){
      let start=new Date(now.getFullYear(),now.getMonth(),p.startDay||1);
      if(start>now)start.setMonth(start.getMonth()-1);
      const end=new Date(start);end.setMonth(end.getMonth()+1);
      return d>=start&&d<end;
    } else {
      const sd=p.startDay||1;
      const todayDiff=(now.getDay()-sd+7)%7;
      const weekStart=new Date(now);weekStart.setDate(now.getDate()-todayDiff);weekStart.setHours(0,0,0,0);
      const weekEnd=new Date(weekStart);weekEnd.setDate(weekStart.getDate()+7);
      return d>=weekStart&&d<weekEnd;
    }
  });
}

function getMonthTxs(year,month){
  return S.transactions.filter(tx=>{
    const d=new Date(tx.date);
    return d.getFullYear()===year&&d.getMonth()===month;
  });
}

function getPeriodLabel(){
  const p=S.period;
  if(p.type==='weekly')return`Weekly budget period`;
  return`Monthly budget period`;
}

// ════════════════════════════════
//  CUTOFF HELPERS
// ════════════════════════════════
// Returns sorted unique cutoff days (numbers)
function getCutoffDays(){
  return (S.cutoff?.days||[]).slice().sort((a,b)=>a-b);
}

// Given a date, returns {start, end} of the cutoff period it belongs to
// Period boundaries: cutoff day is the START of the new period (payday inclusive)
// e.g. cutoffs [5, 20]:
//   Period A: 20th (prev) → 4th (this month)   [20th=payday, ends day before next cutoff]
//   Period B: 5th (this)  → 19th (this month)
//   Period C: 20th (this) → 4th (next month)
function getCutoffPeriodFor(date){
  const d=new Date(date+'T00:00:00');
  const day=d.getDate(),year=d.getFullYear(),month=d.getMonth();
  const days=getCutoffDays();
  if(!days.length)return null;

  let periodStart, periodEnd;

  // Find the most recent cutoff day <= today (that's our period start)
  const startIdx=[...days].reverse().findIndex(cd=>cd<=day);
  if(startIdx===-1){
    // day is before the first cutoff day of the month
    // period started on the last cutoff day of the PREVIOUS month
    const lastDay=days[days.length-1];
    periodStart=new Date(year,month-1,lastDay);
    // ends the day before the first cutoff of this month
    periodEnd=new Date(year,month,days[0]-1);
  } else {
    const revIdx=days.length-1-startIdx;
    const cutStart=days[revIdx];
    periodStart=new Date(year,month,cutStart);
    // end is the day before the next cutoff day
    if(revIdx+1<days.length){
      periodEnd=new Date(year,month,days[revIdx+1]-1);
    } else {
      // next cutoff is first day of next month's cutoffs
      periodEnd=new Date(year,month+1,days[0]-1);
    }
  }

  return{start:periodStart,end:periodEnd};
}

// Returns all distinct cutoff periods that have transactions, ordered newest first
function getAllCutoffPeriods(){
  const days=getCutoffDays();
  if(!days.length)return[];
  const seen=new Set();
  const periods=[];
  S.transactions.forEach(tx=>{
    const p=getCutoffPeriodFor(tx.date);
    if(!p)return;
    const key=p.start.toISOString().slice(0,10)+'|'+p.end.toISOString().slice(0,10);
    if(!seen.has(key)){seen.add(key);periods.push(p);}
  });
  // Also include current period even if no txs yet
  const now=getNow();
  const curP=getCutoffPeriodFor(now.toISOString().slice(0,10));
  if(curP){
    const key=curP.start.toISOString().slice(0,10)+'|'+curP.end.toISOString().slice(0,10);
    if(!seen.has(key)){seen.add(key);periods.push(curP);}
  }
  return periods.sort((a,b)=>b.start-a.start);
}

function getCutoffPeriodTxs(period){
  return S.transactions.filter(tx=>{
    const d=new Date(tx.date+'T00:00:00');
    return d>=period.start&&d<=period.end;
  });
}

function fmtCutoffPeriod(period){
  const opts={month:'short',day:'numeric'};
  return period.start.toLocaleDateString('en-US',opts)+' – '+period.end.toLocaleDateString('en-US',{...opts,year:'numeric'});
}

// Returns the next cutoff date from today
function getNextCutoffDate(){
  const days=getCutoffDays();
  if(!days.length)return null;
  const now=getNow();
  const today=now.getDate(),month=now.getMonth(),year=now.getFullYear();
  // Find next cutoff day >= today+1
  for(const d of days){
    if(d>today)return new Date(year,month,d);
  }
  // Next month's first cutoff day
  return new Date(year,month+1,days[0]);
}

function getDaysUntilNextCutoff(){
  const next=getNextCutoffDate();
  if(!next)return null;
  const now=getNow();now.setHours(0,0,0,0);
  return Math.round((next-now)/(1000*60*60*24));
}

// Build cutoff select options for a <select> element
function buildCutoffOptions(selectId,selectedKey){
  const periods=getAllCutoffPeriods();
  const el=document.getElementById(selectId);
  if(!el)return;
  el.innerHTML=periods.map(p=>{
    const key=p.start.toISOString().slice(0,10)+'|'+p.end.toISOString().slice(0,10);
    return`<option value="${key}" ${key===selectedKey?'selected':''}>${fmtCutoffPeriod(p)}</option>`;
  }).join('');
  // Default to current period
  if(!selectedKey){
    const now=getNow();
    const curP=getCutoffPeriodFor(now.toISOString().slice(0,10));
    if(curP){
      const key=curP.start.toISOString().slice(0,10)+'|'+curP.end.toISOString().slice(0,10);
      el.value=key;
    }
  }
}

// Build cutoff options showing only the 2 periods that fall within a specific month
// e.g. cutoffs [5,20], month=April -> "Apr 21-May 5" era period and "Apr 6-Apr 20" period
function buildCutoffOptionsForMonth(selectId, year, month, selectedKey){
  const days=getCutoffDays();
  const el=document.getElementById(selectId);
  if(!el||!days.length)return;

  // For a month with 2 cutoff days [d1, d2], there are exactly 2 periods whose END date falls in this month:
  // Period A: (prev_d2 + 1) of prev month  ->  d1 of this month
  // Period B: (d1 + 1) of this month        ->  d2 of this month
  // We use the end-date to anchor periods to a month, so users filter by "which month do I want to see"
  const periods=[];
  days.forEach(cutDay=>{
    // This cutoff day ends a period. Compute that period's start.
    const endDate=new Date(year,month,cutDay);
    const p=getCutoffPeriodFor(endDate.toISOString().slice(0,10));
    if(p){
      const key=p.start.toISOString().slice(0,10)+'|'+p.end.toISOString().slice(0,10);
      // Avoid duplicates
      if(!periods.find(x=>x.key===key)) periods.push({key,p});
    }
  });

  // Sort chronologically
  periods.sort((a,b)=>a.p.start-b.p.start);

  el.innerHTML=periods.map(({key,p})=>{
    return`<option value="${key}" ${key===selectedKey?'selected':''}>${fmtCutoffPeriod(p)}</option>`;
  }).join('');

  // Auto-select: prefer current period if it belongs to this month, else first option
  if(!selectedKey||!periods.find(x=>x.key===selectedKey)){
    const now=getNow();
    const curP=getCutoffPeriodFor(now.toISOString().slice(0,10));
    if(curP){
      const curKey=curP.start.toISOString().slice(0,10)+'|'+curP.end.toISOString().slice(0,10);
      const match=periods.find(x=>x.key===curKey);
      el.value=match?curKey:periods[0]?.key||'';
    } else {
      el.value=periods[0]?.key||'';
    }
  }
}

function parseCutoffKey(key){
  if(!key||!key.includes('|'))return null;
  const [s,e]=key.split('|');
  return{start:new Date(s+'T00:00:00'),end:new Date(e+'T00:00:00')};
}

// Render the "Next Cutoff" badge on dashboard
function renderCutoffBadge(){
  const wrap=document.getElementById('cutoffBadgeWrap');
  if(!wrap)return;
  if(!S.cutoff?.enabled||!getCutoffDays().length){wrap.innerHTML='';return;}
  const daysLeft=getDaysUntilNextCutoff();
  const next=getNextCutoffDate();
  if(daysLeft===null){wrap.innerHTML='';return;}
  const color=daysLeft<=2?'var(--red)':daysLeft<=5?'var(--yellow)':'var(--accent)';
  const label=daysLeft===0?'Today!':daysLeft===1?'Tomorrow':daysLeft+' days';
  wrap.innerHTML=`<div class="cutoff-badge" style="border-color:${color};color:${color}">
    <i class="bi bi-scissors"></i>
    <span>Next CutOff: <strong>${label}</strong></span>
    <span style="font-size:10px;opacity:.7">${next.toLocaleDateString('en-US',{month:'short',day:'numeric'})}</span>
  </div>`;
}

// Render balance projection card
function renderProjectionCard(txs){
  const projCard=document.getElementById('cutoffProjectionCard');
  const projBody=document.getElementById('projectionBody');
  const periodSummary=document.getElementById('cutoffPeriodSummary');
  if(!projCard)return;

  const mode=document.getElementById('dashFilterMode')?.value||'period';
  const cutoffEnabled=S.cutoff?.enabled&&getCutoffDays().length>0;

  if(mode!=='cutoff'||!cutoffEnabled){projCard.style.display='none';return;}
  projCard.style.display='';

  // Use the SELECTED period from the dropdown (not always current period)
  const selectedKey=document.getElementById('dashFilterCutoff')?.value||'';
  const selectedPeriod=parseCutoffKey(selectedKey);
  const now=getNow();now.setHours(0,0,0,0);
  const curPeriod=getCutoffPeriodFor(now.toISOString().slice(0,10));
  const displayPeriod=selectedPeriod||curPeriod;
  if(!displayPeriod){projCard.style.display='none';return;}

  // Is this the current ongoing period?
  const isCurrentPeriod=!selectedPeriod||(
    curPeriod&&
    displayPeriod.start.getTime()===curPeriod.start.getTime()&&
    displayPeriod.end.getTime()===curPeriod.end.getTime()
  );

  // Use txs already filtered for this period (passed in from renderDashboard)
  const income=txs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const spent=txs.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  const balance=income-spent;

  const start=displayPeriod.start;
  const end=displayPeriod.end;
  const totalDays=Math.max(1,Math.round((end-start)/(1000*60*60*24))+1);
  const effectiveNow=isCurrentPeriod?now:end;
  const daysElapsed=Math.max(1,Math.min(totalDays,Math.round((effectiveNow-start)/(1000*60*60*24))+1));
  const daysRemaining=isCurrentPeriod?Math.max(0,Math.round((end-now)/(1000*60*60*24))):0;

  const dailyBurn=daysElapsed>0?spent/daysElapsed:0;
  const projectedTotal=isCurrentPeriod?dailyBurn*totalDays:spent;
  const willOverspend=projectedTotal>income&&income>0;

  periodSummary.innerHTML=`
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
      <div style="background:var(--green-soft);border-radius:8px;padding:10px 12px">
        <div style="font-size:10.5px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Income</div>
        <div style="font-weight:700;color:var(--green);font-size:15px">${fmt(income)}</div>
      </div>
      <div style="background:var(--red-soft);border-radius:8px;padding:10px 12px">
        <div style="font-size:10.5px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Spent</div>
        <div style="font-weight:700;color:var(--red);font-size:15px">${fmt(spent)}</div>
      </div>
    </div>
    <div style="font-size:12.5px;color:var(--text2);margin-bottom:6px">
      <i class="bi bi-calendar3"></i> <strong>${fmtCutoffPeriod(displayPeriod)}</strong>
      ${!isCurrentPeriod?'<span style="font-size:11px;color:var(--text3);margin-left:6px">(Past Period)</span>':''}
    </div>
    <div style="font-size:12.5px;color:var(--text2)">
      <i class="bi bi-clock-history"></i> Day ${daysElapsed} of ${totalDays} &nbsp;·&nbsp; ${isCurrentPeriod?daysRemaining+' day'+(daysRemaining!==1?'s':'')+' remaining':'Completed'}
    </div>
    <div class="divider" style="margin:12px 0"></div>
    <div style="display:flex;justify-content:space-between;align-items:center">
      <span style="font-size:12.5px;color:var(--text2)">Net Balance</span>
      <span style="font-weight:700;font-size:16px;color:${balance>=0?'var(--green)':'var(--red)'}">${fmt(balance)}</span>
    </div>`;

  if(income===0){
    projBody.innerHTML=`<div style="font-size:13px;color:var(--text3);padding:12px 0"><i class="bi bi-info-circle"></i> No income recorded for this cutoff period yet. Add your salary to see projections.</div>`;
    return;
  }
  const pct=Math.min(100,Math.round(projectedTotal/income*100));
  const safeDaily=income/totalDays;
  projBody.innerHTML=`
    <div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text3);margin-bottom:6px">
        <span>${isCurrentPeriod?'Projected spending by end of period':'Actual spending this period'}</span>
        <span style="color:${willOverspend?'var(--red)':'var(--green)'};font-weight:600">${pct}%</span>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${willOverspend?'var(--red)':pct>80?'var(--yellow)':'var(--green)'}"></div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
      <div style="background:var(--surface2);border-radius:8px;padding:10px 12px">
        <div style="font-size:10.5px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Daily Burn</div>
        <div style="font-weight:700;font-size:14px">${fmt(dailyBurn)}</div>
      </div>
      <div style="background:var(--surface2);border-radius:8px;padding:10px 12px">
        <div style="font-size:10.5px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Safe Daily</div>
        <div style="font-weight:700;font-size:14px;color:var(--green)">${fmt(safeDaily)}</div>
      </div>
    </div>
    <div style="background:${willOverspend?'var(--red-soft)':'var(--green-soft)'};border-radius:8px;padding:10px 14px;font-size:13px">
      <i class="bi bi-${willOverspend?'exclamation-triangle-fill':'check-circle-fill'}" style="color:${willOverspend?'var(--red)':'var(--green)'}"></i>
      ${isCurrentPeriod
        ?(willOverspend
          ?`At this rate you'll <strong style="color:var(--red)">overspend by ${fmt(projectedTotal-income)}</strong> by ${end.toLocaleDateString('en-US',{month:'short',day:'numeric'})}`
          :`You're on track to save <strong style="color:var(--green)">${fmt(income-projectedTotal)}</strong> by end of period`)
        :(willOverspend
          ?`This period ended <strong style="color:var(--red)">over budget by ${fmt(spent-income)}</strong>`
          :`This period ended with <strong style="color:var(--green)">${fmt(balance)}</strong> remaining`)
      }
    </div>`;
}

// ════════════════════════════════
//  DARK MODE
// ════════════════════════════════
// Theme: 'system' follows the iPhone (prefers-color-scheme); 'light'/'dark' are manual overrides.
const _darkMQ=window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)'):null;
function resolveDark(){const t=S.theme||'system';return t==='dark'||(t==='system'&&!!(_darkMQ&&_darkMQ.matches));}
// Sidebar toggle: switches to an explicit light/dark choice
function toggleDark(){
  S.theme=S.dark?'light':'dark';applyDark();persist(); // applyDark first so jns_dark saves the new value
}
function setTheme(t){
  if(!THEMES.includes(t))return;
  S.theme=t;applyDark();persist();
}
function applyDark(){
  const prev=document.documentElement.getAttribute('data-theme');
  S.dark=resolveDark();
  document.documentElement.setAttribute('data-theme',S.dark?'dark':'light');
  document.getElementById('darkIcon').className='bi bi-'+(S.dark?'sun':'moon')+' nav-icon';
  document.getElementById('darkLabel').textContent=S.dark?'Light Mode':'Dark Mode';
  document.querySelectorAll('#themeToggle .seg').forEach(b=>b.classList.toggle('active',b.dataset.themeOpt===(S.theme||'system')));
  // Chart colors are read from CSS variables at render time → redraw visible charts when the theme flips
  if(prev&&prev!==(S.dark?'dark':'light'))redrawCharts();
}
function redrawCharts(){
  const p=document.querySelector('.page.active')?.id;
  if(p==='page-dashboard'&&pieInst)renderDashboard();
  if(p==='page-reports')renderReports();
}
if(_darkMQ){
  const onSystemTheme=()=>{if((S.theme||'system')==='system')applyDark();};
  if(_darkMQ.addEventListener)_darkMQ.addEventListener('change',onSystemTheme);else if(_darkMQ.addListener)_darkMQ.addListener(onSystemTheme);
}
// Resolve a CSS variable to a real color (Chart.js can't read 'var(--x)' strings)
function cssVar(name){return getComputedStyle(document.documentElement).getPropertyValue(name).trim()}

// ════════════════════════════════
//  VIRTUAL CLOCK (device time + testable override)
// ════════════════════════════════
// To override from DevTools: setTestDate('2025-05-20T10:30:00') / clearTestDate()
function getNow(){
  if(_testDateOffset!==null)return new Date(Date.now()+_testDateOffset);
  return new Date();
}
function setTestDate(isoString){
  const target=new Date(isoString);
  _testDateOffset=target.getTime()-Date.now();
  localStorage.setItem('jns_test_date_offset',String(_testDateOffset));
  tickClock();renderCutoffBadge();
  toast('Test date set: '+target.toLocaleString(),'info');
  updateTestDateStatus();
}
function clearTestDate(){
  _testDateOffset=null;
  localStorage.removeItem('jns_test_date_offset');
  tickClock();
  toast('Back to device time','info');
  updateTestDateStatus();
}
function applyTestDate(){
  const input=document.getElementById('testDateInput');
  if(!input||!input.value){toast('Pick a date/time first','error');return;}
  setTestDate(input.value);
  // Re-run rollover check whenever the test date changes
  setTimeout(checkCutoffRollover,100);
}
function updateTestDateStatus(){
  const el=document.getElementById('testDateStatus');
  if(!el)return;
  if(_testDateOffset!==null){
    el.innerHTML=`<span style="color:var(--yellow)"><i class="bi bi-clock-history"></i> Override active: <strong>${getNow().toLocaleString()}</strong></span>`;
  }else{
    el.textContent='No override — using device time.';
  }
}
function saveRolloverSetting(on){
  localStorage.setItem('jns_rollover_auto',on?'1':'0');
  toast('Rollover auto-check '+(on?'enabled':'disabled'),'info');
}
// Restore persisted test offset on load
(function(){const saved=localStorage.getItem('jns_test_date_offset');if(saved)_testDateOffset=parseFloat(saved);})();

function tickClock(){
  const now=getNow();
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const dd=String(now.getDate()).padStart(2,'0');
  const month=months[now.getMonth()];
  const year=now.getFullYear();
  const dateEl=document.getElementById('sidebarDate');
  if(dateEl){dateEl.textContent=`${dd} ${month} ${year}`;dateEl.style.color=_testDateOffset!==null?'var(--yellow)':'';}
  let h=now.getHours();
  const ampm=h>=12?'PM':'AM';
  h=h%12||12;
  const hh=String(h).padStart(2,'0');
  const mm=String(now.getMinutes()).padStart(2,'0');
  const timeEl=document.getElementById('sidebarTime');
  if(timeEl){timeEl.textContent=`${hh}:${mm} ${ampm}`;timeEl.style.color=_testDateOffset!==null?'var(--yellow)':'var(--accent)';}
}
tickClock();
setInterval(tickClock,10000);

// ════════════════════════════════
//  TOOLTIP SYSTEM
// ════════════════════════════════
(function initTooltips(){
  const tip=document.createElement('div');
  tip.id='globalTooltip';
  tip.className='global-tooltip';
  document.body.appendChild(tip);
  let hideTimer=null;
  document.addEventListener('mouseover',e=>{
    const el=e.target.closest('.info-icon[data-tip]');
    if(!el)return;
    clearTimeout(hideTimer);
    tip.textContent=el.dataset.tip;
    tip.classList.add('visible');
    const rect=el.getBoundingClientRect();
    const tipW=240;
    let left=rect.left+rect.width/2-tipW/2;
    left=Math.max(8,Math.min(left,window.innerWidth-tipW-8));
    let top=rect.top-8;
    tip.style.cssText=`left:${left}px;top:${top}px;width:${tipW}px;transform:translateY(-100%)`;
  });
  document.addEventListener('mouseout',e=>{
    const el=e.target.closest('.info-icon[data-tip]');
    if(!el)return;
    hideTimer=setTimeout(()=>tip.classList.remove('visible'),120);
  });
})();

// ════════════════════════════════
//  SIDEBAR (mobile)
// ════════════════════════════════
function toggleSidebar(){
  const sb=document.getElementById('sidebar');
  const ov=document.getElementById('sidebarOverlay');
  sb.classList.toggle('open');
  ov.classList.toggle('open');
}
function closeSidebar(){
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
}

// ════════════════════════════════
//  NAVIGATION
// ════════════════════════════════
const PAGE_TITLES={dashboard:'Dashboard',transactions:'Transactions',calendar:'Calendar',split:'Budget Rule',goals:'Budget Goals',reports:'Reports',settings:'Settings'};
function navigate(page){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n=>n.classList.remove('active'));
  document.getElementById('page-'+page).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n=>{if(n.getAttribute('onclick')?.includes("'"+page+"'"))n.classList.add('active')});
  document.getElementById('topbarTitle').textContent=PAGE_TITLES[page]||page;
  // Bottom tab bar (phones): pages without a tab (goals, reports, settings) light up the header More button instead
  const tabKey=['dashboard','transactions','calendar','split'].includes(page)?page:null;
  document.querySelectorAll('.tab-item').forEach(t=>t.classList.toggle('active',t.dataset.tab===tabKey));
  document.getElementById('topbarMoreBtn')?.classList.toggle('active',!tabKey);
  closeSidebar();
  if(page==='dashboard'){initDashFilters();renderDashboard();}
  if(page==='transactions'){fillTxFilters();renderTransactions();}
  if(page==='calendar'){initCalSelects();renderCalendar();}
  if(page==='split'){initSplitSelects();renderSplit();}
  if(page==='goals')renderGoals();
  if(page==='reports'){initReportFilters();renderReports();}
  if(page==='settings')renderSettings();
}

function initDashFilters(){
  const yEl=document.getElementById('dashFilterYear');
  const mEl=document.getElementById('dashFilterMonth');
  const now=getNow();
  // Always rebuild year list so newly imported/synced years appear
  const years=new Set(S.transactions.map(t=>t.date.slice(0,4)));
  years.add(String(now.getFullYear()));
  const sorted=[...years].sort().reverse();
  const curVal=yEl.value||String(now.getFullYear());
  yEl.innerHTML=sorted.map(y=>`<option value="${y}" ${y===curVal?'selected':''}>${y}</option>`).join('');
  if(!yEl.value)yEl.value=String(now.getFullYear());
  // Set month only on first load (don't override user's selection)
  if(!mEl.dataset.initialized){mEl.value=now.getMonth();mEl.dataset.initialized='1';}
  // Show/hide controls based on current mode
  const mode=document.getElementById('dashFilterMode')?.value||'month';
  yEl.style.display=mode==='month'?'':'none';
  mEl.style.display=mode==='month'?'':'none';
  const cEl=document.getElementById('dashFilterCutoff');
  if(cEl)cEl.style.display=mode==='cutoff'?'':'none';
}
function onDashFilterModeChange(){
  const mode=document.getElementById('dashFilterMode').value;
  const yEl=document.getElementById('dashFilterYear');
  const mEl=document.getElementById('dashFilterMonth');
  const cEl=document.getElementById('dashFilterCutoff');
  yEl.style.display=mode==='month'?'':'none';
  mEl.style.display=mode==='month'?'':'none';
  if(cEl)cEl.style.display=mode==='cutoff'?'':'none';
  if(mode==='cutoff')buildCutoffOptions('dashFilterCutoff');
  _recentPage=0;
  renderDashboard();
}

// ════════════════════════════════
//  DASHBOARD
// ════════════════════════════════
let _recentPage=0;
function getDashTxs(){
  const mode=document.getElementById('dashFilterMode')?.value||'month';
  if(mode==='month'){
    const year=parseInt(document.getElementById('dashFilterYear')?.value||new Date().getFullYear());
    const month=parseInt(document.getElementById('dashFilterMonth')?.value??new Date().getMonth());
    return getMonthTxs(year,month);
  }
  if(mode==='cutoff'){
    const key=document.getElementById('dashFilterCutoff')?.value||'';
    const period=parseCutoffKey(key);
    if(period)return getCutoffPeriodTxs(period);
    return getPeriodTxs();
  }
  return getPeriodTxs();
}
function getDashLabel(){
  const mode=document.getElementById('dashFilterMode')?.value||'month';
  if(mode==='month'){
    const year=document.getElementById('dashFilterYear')?.value||new Date().getFullYear();
    const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
    const month=parseInt(document.getElementById('dashFilterMonth')?.value??new Date().getMonth());
    return`${monthNames[month]} ${year}`;
  }
  if(mode==='cutoff'){
    const key=document.getElementById('dashFilterCutoff')?.value||'';
    const period=parseCutoffKey(key);
    if(period)return'CutOff: '+fmtCutoffPeriod(period);
    return'CutOff Period';
  }
  return getPeriodLabel();
}
let pieInst=null;
function renderDashboard(){
  initDashFilters();
  renderBackupBanner();
  renderCutoffBadge();
  document.getElementById('dashPeriodLabel').textContent=getDashLabel();
  const txs=getDashTxs();
  renderProjectionCard(txs);
  const inc=txs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const exp=txs.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  const bal=inc-exp;
  document.getElementById('dashIncome').textContent=fmt(inc);
  document.getElementById('dashExpense').textContent=fmt(exp);
  const bel=document.getElementById('dashBalance');
  bel.textContent=fmt(bal);
  bel.className='stat-number '+(bal>=0?'blue':'red');
  document.getElementById('dashTxCount').textContent=txs.length;

  // Recent Transactions — always use the already-filtered txs so the filter is respected
  const rec=document.getElementById('recentTxList');
  const recentLabel=document.getElementById('recentTxLabel');
  const recentTxs=[...txs].sort((a,b)=>new Date(b.date)-new Date(a.date));
  if(recentLabel)recentLabel.textContent=`Recent — ${getDashLabel()}`;

  const PAGE_SIZE=10;
  const totalPages=Math.max(1,Math.ceil(recentTxs.length/PAGE_SIZE));
  if(_recentPage>=totalPages)_recentPage=totalPages-1;
  const pageSlice=recentTxs.slice(_recentPage*PAGE_SIZE,(_recentPage+1)*PAGE_SIZE);

  if(!recentTxs.length){
    rec.innerHTML='<div class="empty-state" style="padding:24px"><i class="bi bi-inbox"></i><p>No transactions for this period</p></div>';
  } else {
    const rows=pageSlice.map(t=>{
      const cat=getCat(t.catId);
      return`<div style="display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--border)">
        <div class="gap-6">${catIcon(cat,13)}<span style="font-size:13px;color:var(--text)">${t.desc}</span><span style="font-size:11px;color:var(--text3);margin-left:4px">${t.date}</span></div>
        <span style="font-size:13px;font-weight:600;color:${t.type==='income'?'var(--green)':'var(--red)'}">${t.type==='expense'?'-':'+'}${fmt(t.amount)}</span>
      </div>`;
    }).join('');
    const pagination=totalPages>1?`<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0 2px;margin-top:4px">
      <button onclick="_recentPage=Math.max(0,_recentPage-1);renderDashboard()" ${_recentPage===0?'disabled':''} style="background:none;border:1px solid var(--border);border-radius:6px;padding:4px 10px;cursor:pointer;color:var(--text2);font-size:12px"><i class="bi bi-chevron-left"></i></button>
      <span style="font-size:12px;color:var(--text3)">Page ${_recentPage+1} of ${totalPages}</span>
      <button onclick="_recentPage=Math.min(${totalPages-1},_recentPage+1);renderDashboard()" ${_recentPage===totalPages-1?'disabled':''} style="background:none;border:1px solid var(--border);border-radius:6px;padding:4px 10px;cursor:pointer;color:var(--text2);font-size:12px"><i class="bi bi-chevron-right"></i></button>
    </div>`:'';
    rec.innerHTML=rows+pagination;
  }

  // Pie
  const expTxs=txs.filter(t=>t.type==='expense');
  const catMap={};expTxs.forEach(t=>{catMap[t.catId]=(catMap[t.catId]||0)+t.amount});
  const pl=[],pd=[],pc=[];
  Object.keys(catMap).forEach(id=>{const c=getCat(id);pl.push(c.name);pd.push(catMap[id]);pc.push(c.color)});
  if(pieInst)pieInst.destroy();
  const ctx=document.getElementById('catPieChart').getContext('2d');
  if(pd.length){
    pieInst=new Chart(ctx,{type:'doughnut',data:{labels:pl,datasets:[{data:pd,backgroundColor:pc,borderWidth:0,hoverOffset:4}]},options:{plugins:{legend:{position:'bottom',labels:{color:getComputedStyle(document.documentElement).getPropertyValue('--text2'),font:{family:'DM Sans',size:11},boxWidth:10,padding:12}}},cutout:'65%',responsive:true,maintainAspectRatio:false}});
  }

  // Goals
  const ge=document.getElementById('dashGoalBars');
  if(!S.goals.length){ge.innerHTML='<p class="text-sm">No goals set. <a href="#" onclick="navigate(\'goals\')" style="color:var(--accent)">Add a goal</a></p>';return;}
  ge.innerHTML=S.goals.map(g=>{
    const cat=getCat(g.catId);
    const spent=txs.filter(t=>t.type==='expense'&&t.catId===g.catId).reduce((a,t)=>a+t.amount,0);
    const pct=Math.min(100,Math.round(spent/g.limit*100));
    const over=spent>g.limit;
    return`<div style="margin-bottom:16px">
      <div class="progress-label">
        <span class="gap-6">${catIcon(cat,12)}<span>${cat.name}</span></span>
        <span>${fmt(spent)} / ${fmt(g.limit)}</span>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${over?'var(--red)':'var(--green)'}"></div></div>
      ${over?`<div style="font-size:11.5px;color:var(--red);margin-top:4px"><i class="bi bi-exclamation-triangle-fill"></i> Over by ${fmt(spent-g.limit)}</div>`:''}
    </div>`;
  }).join('');
}

// ════════════════════════════════
//  TRANSACTIONS
// ════════════════════════════════
let editTxId=null;
function openTxModal(id){
  editTxId=id||null;
  const tx=id?S.transactions.find(t=>t.id===id):null;
  _txKeepCatId=tx?.catId||null;
  const type=tx?.type||'expense';
  document.getElementById('txModalTitle').textContent=id?'Edit Transaction':'Add Transaction';
  document.getElementById('txType').value=type;
  setAmountInput('txAmount',tx?tx.amount:'');
  document.getElementById('txDesc').value=tx?.desc||'';
  document.getElementById('txDate').value=tx?.date||ymd();
  document.getElementById('txAmountCur').textContent=S.currency?.symbol||'₱';
  document.getElementById('txSaveAnother').style.display=id?'none':'';
  document.getElementById('txModalBox').classList.toggle('editing',!!id);
  document.getElementById('txSaveFav').checked=false;
  syncTxTypeToggle(type);
  populateTxCatSelect(type, tx?.catId||null);
  syncTxDateChips();
  renderFavRow(!id);
  document.getElementById('txModal').classList.add('open');
  scrollTxCatChips();
  // Focus synchronously (still inside the tap) so iOS opens the decimal keypad. Not when editing.
  if(!id)document.getElementById('txAmount').focus();
}
// A category that must stay visible even if its type doesn't match (the edited tx's or an applied favorite's),
// so old data is never silently re-categorised
let _txKeepCatId=null;
function txCatVisible(c,type){return catAllowed(c,type)||(!!c&&!!_txKeepCatId&&c.id===_txKeepCatId);}
// Categories for this type (its own + 'both'), ordered by how often they're used for this type, then overall, then by name
function txCatOrder(type){
  const byType={},all={};
  S.transactions.forEach(t=>{all[t.catId]=(all[t.catId]||0)+1;if(t.type===type)byType[t.catId]=(byType[t.catId]||0)+1;});
  return S.categories.filter(c=>txCatVisible(c,type)).sort((a,b)=>(byType[b.id]||0)-(byType[a.id]||0)||(all[b.id]||0)-(all[a.id]||0)||a.name.localeCompare(b.name));
}
function populateTxCatSelect(type, selectedCatId){
  const sel=document.getElementById('txCat');
  const list=sortedCats().filter(c=>txCatVisible(c,type)); // same filtered list as the chips
  sel.innerHTML=list.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  const salary=list.find(c=>c.name.toLowerCase()==='salary');
  if(selectedCatId&&list.some(c=>c.id===selectedCatId)){
    sel.value=selectedCatId;
  } else if(type==='income'&&salary){
    sel.value=salary.id; // Default to Salary category for income
  } else {
    // Otherwise preselect the most-used allowed category (first chip)
    const order=txCatOrder(type);
    const first=order.find(c=>!c._isRollover)||order[0];
    sel.value=first?first.id:'';
  }
  renderTxCatChips();
}
function renderTxCatChips(){
  const el=document.getElementById('txCatChips');if(!el)return;
  const type=document.getElementById('txType').value,cur=document.getElementById('txCat').value;
  el.innerHTML=txCatOrder(type).map(c=>`<button type="button" class="cat-chip${c.id===cur?' selected':''}" data-cat="${esc(c.id)}" onclick="selectTxCat(this.dataset.cat)">
    <span class="cat-chip-icon" style="background:${esc(catTint(c.color))}"><i class="bi ${esc(c.icon)}" style="color:${esc(c.color)}"></i></span><span>${esc(c.name)}</span></button>`).join('');
  scrollTxCatChips();
}
// Bring the selected chip into view (only works once the modal is displayed)
function scrollTxCatChips(){
  const el=document.getElementById('txCatChips');if(!el)return;
  const s=el.querySelector('.cat-chip.selected');
  el.scrollLeft=s?Math.max(0,s.offsetLeft-12):0;
}
function selectTxCat(id){
  document.getElementById('txCat').value=id;
  document.querySelectorAll('#txCatChips .cat-chip').forEach(c=>c.classList.toggle('selected',c.dataset.cat===id));
}
function syncTxTypeToggle(type){
  document.querySelectorAll('#txTypeToggle .seg').forEach(b=>b.classList.toggle('active',b.dataset.type===type));
  document.getElementById('txModalBox').dataset.type=type;
}
function setTxType(type){
  document.getElementById('txType').value=type;
  syncTxTypeToggle(type);
  // Keep the selected category if it's allowed for the new type, else pick the first allowed one
  const cur=document.getElementById('txCat').value;
  populateTxCatSelect(type,txCatVisible(S.categories.find(c=>c.id===cur),type)?cur:null);
}
function setTxDateOffset(daysBack){
  const n=getNow();
  document.getElementById('txDate').value=ymd(new Date(n.getFullYear(),n.getMonth(),n.getDate()-daysBack));
  syncTxDateChips();
}
function syncTxDateChips(){
  const v=document.getElementById('txDate').value,n=getNow();
  document.getElementById('txDateToday').classList.toggle('active',v===ymd(n));
  document.getElementById('txDateYesterday').classList.toggle('active',v===ymd(new Date(n.getFullYear(),n.getMonth(),n.getDate()-1)));
}
document.addEventListener('DOMContentLoaded',()=>{
  document.getElementById('txType').addEventListener('change',function(){setTxType(this.value)});
  document.getElementById('txDate').addEventListener('input',syncTxDateChips);
  document.getElementById('txDate').addEventListener('change',syncTxDateChips);
  ['txAmount','txDesc'].forEach(id=>document.getElementById(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();saveTx();}}));
});
function closeTxModal(){
  const m=document.getElementById('txModal');
  if(m.contains(document.activeElement))document.activeElement.blur(); // don't leave the keyboard up on a hidden input
  m.classList.remove('open');
}
function getWantsBudgetInfo(date,excludeTxId){
  const d=new Date(date);
  const year=d.getFullYear(),month=d.getMonth();
  const txs=getMonthTxs(year,month);
  const income=txs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const br=S.budgetRule||{needs:50,wants:30,savings:20};
  const w30=income*(br.wants/100);
  const aW=S.wantsItems.filter(w=>w.active);
  const wFixed=aW.reduce((a,w)=>a+w.amount,0);
  const savingsCatIds=S.categories.filter(c=>c.name.toLowerCase().includes('saving')).map(c=>c.id);
  const wantsTxTotal=txs
    .filter(t=>t.type==='expense'&&!savingsCatIds.includes(t.catId)&&t.id!==excludeTxId&&!t._needsKey)
    .reduce((a,t)=>a+t.amount,0);
  const usedSoFar=wFixed+wantsTxTotal;
  return{alloc:w30,used:usedSoFar,remaining:w30-usedSoFar};
}

let _pendingTxData=null;
function saveTx(addAnother){
  addAnother=addAnother===true&&!editTxId;
  const type=document.getElementById('txType').value;
  const amount=parseAmount(document.getElementById('txAmount').value);
  const catId=document.getElementById('txCat').value;
  const date=document.getElementById('txDate').value;
  // Only amount and date are required; an empty description becomes the category name
  const desc=document.getElementById('txDesc').value.trim()||getCat(catId).name;
  if(!amount||isNaN(amount)||amount<0){toast('Enter an amount','error');document.getElementById('txAmount').focus();return;}
  if(!date){toast('Pick a date','error');return;}
  const fav=document.getElementById('txSaveFav').checked;

  // Check wants budget warning only for non-savings expense transactions
  if(type==='expense'){
    const savingsCatIds=S.categories.filter(c=>c.name.toLowerCase().includes('saving')).map(c=>c.id);
    if(!savingsCatIds.includes(catId)){
      const budget=getWantsBudgetInfo(date,editTxId||null);
      if(budget.alloc>0&&amount>budget.remaining){
        // Store pending data and show warning modal
        _pendingTxData={type,amount,desc,catId,date,addAnother,fav};
        const overBy=amount-(budget.remaining>0?budget.remaining:0);
        document.getElementById('warnBudgetMsg').innerHTML=
          `You are about to record an expense of <strong>${fmt(amount)}</strong> which exceeds your available Wants budget for this month.<br><br>`+
          `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;font-size:13px">`+
          `<div style="background:var(--surface2);border-radius:8px;padding:10px"><div style="color:var(--text3);font-size:11px;text-transform:uppercase;letter-spacing:.06em">Wants Budget</div><div style="font-weight:700;font-size:16px;color:var(--yellow)">${fmt(budget.alloc)}</div></div>`+
          `<div style="background:var(--surface2);border-radius:8px;padding:10px"><div style="color:var(--text3);font-size:11px;text-transform:uppercase;letter-spacing:.06em">Remaining</div><div style="font-weight:700;font-size:16px;color:${budget.remaining<=0?'var(--red)':'var(--text)'}">${fmt(budget.remaining)}</div></div>`+
          `</div>`+
          `<div style="margin-top:14px;padding:10px 14px;background:var(--red-soft);border-radius:8px;font-size:13px;color:var(--red)"><i class="bi bi-exclamation-triangle-fill"></i> This transaction exceeds your remaining budget by <strong>${fmt(overBy)}</strong>.</div>`;
        document.getElementById('warnBudgetModal').classList.add('open');
        return;
      }
    }
  }
  commitSaveTx({type,amount,desc,catId,date,addAnother,fav});
}

function commitSaveTx(data){
  const{type,amount,desc,catId,date,addAnother,fav}=data||_pendingTxData;
  if(fav)upsertFavorite({desc,amount,catId,type});
  if(editTxId){
    const i=S.transactions.findIndex(t=>t.id===editTxId);
    S.transactions[i]={...S.transactions[i],type,amount,desc,catId,date};
    toast('Transaction updated','success');
  } else {
    S.transactions.push({id:uid(),type,amount,desc,catId,date});
    toast(addAnother?'Saved':'Transaction added','success');
  }
  _pendingTxData=null;
  persist();
  if(addAnother&&!editTxId){
    // Keep the modal open: clear amount + description, keep type, category and date
    setAmountInput('txAmount','');
    document.getElementById('txDesc').value='';
    document.getElementById('txSaveFav').checked=false;
    renderFavRow(true);
    document.getElementById('txAmount').focus();
  } else closeTxModal();
  renderTransactions();renderDashboard();
}

// ── Favorites (one-tap presets) ──
function favAmountLabel(f){return(S.currency?.symbol||'₱')+Number(f.amount).toLocaleString(S.currency?.format==='de'?'de-DE':'en-US',{minimumFractionDigits:Number.isInteger(Number(f.amount))?0:2,maximumFractionDigits:2})}
function renderFavRow(show){
  const el=document.getElementById('txFavRow');if(!el)return;
  const favs=S.favorites||[];
  if(!show||!favs.length){el.innerHTML='';el.style.display='none';return;}
  el.style.display='';
  el.innerHTML=`<div class="fav-row-label"><i class="bi bi-star-fill"></i> Favorites</div><div class="fav-chips">${favs.map(f=>{
    const c=getCat(f.catId);
    return`<button type="button" class="fav-chip" data-fav="${esc(f.id)}" onclick="applyFavorite(this.dataset.fav)"><i class="bi ${esc(c.icon)}" style="color:${esc(c.color)}"></i><span>${esc(f.desc)}</span><strong class="${f.type==='income'?'amount-positive':'amount-negative'}">${esc(favAmountLabel(f))}</strong></button>`;
  }).join('')}</div>`;
}
function applyFavorite(id){
  const f=(S.favorites||[]).find(x=>x.id===id);if(!f)return;
  _txKeepCatId=f.catId; // a favorite keeps its category even if its type doesn't match
  document.getElementById('txType').value=f.type;
  syncTxTypeToggle(f.type);
  populateTxCatSelect(f.type,f.catId);
  setAmountInput('txAmount',f.amount);
  document.getElementById('txDesc').value=f.desc; // date stays as is (today by default)
  document.getElementById('txSaveFav').checked=false;
  document.querySelectorAll('#txFavRow .fav-chip').forEach(c=>c.classList.toggle('selected',c.dataset.fav===id));
}
// Store or update a favorite; same description (any case) + category + type = same favorite
function upsertFavorite({desc,amount,catId,type}){
  if(!Array.isArray(S.favorites))S.favorites=[];
  const key=String(desc).trim().toLowerCase();
  const ex=S.favorites.find(f=>String(f.desc).trim().toLowerCase()===key&&f.catId===catId&&f.type===type);
  if(ex)ex.amount=amount; // keep the original name/casing, update the amount
  else S.favorites.push({id:uid(),desc,amount,catId,type});
}
function renderFavList(){
  const el=document.getElementById('favList');if(!el)return;
  const favs=S.favorites||[];
  if(!favs.length){el.innerHTML='<p class="text-sm" style="padding:12px 0">No favorites yet. Tick "☆ Save as favorite" when adding a transaction.</p>';return;}
  el.innerHTML=favs.map(f=>{
    const c=getCat(f.catId);
    return`<div class="fav-list-row" data-fav="${esc(f.id)}">
      <div class="gap-8" style="min-width:0"><i class="bi ${esc(c.icon)}" style="color:${esc(c.color)};font-size:15px"></i>
        <div style="min-width:0"><div class="fav-list-desc">${esc(f.desc)}</div><div class="text-xs">${esc(c.name)} · ${f.type==='income'?'Income':'Expense'}</div></div></div>
      <div class="gap-6"><span class="${f.type==='income'?'amount-positive':'amount-negative'}">${fmt(f.amount)}</span>
        <button class="btn btn-icon btn-sm" onclick="deleteFavorite(this.closest('.fav-list-row').dataset.fav)" title="Delete favorite"><i class="bi bi-trash3"></i></button></div>
    </div>`;
  }).join('');
}
function deleteFavorite(id){
  const i=(S.favorites||[]).findIndex(f=>f.id===id);if(i<0)return;
  const restore=spliceWithUndo('favorites',i);
  persist();renderFavList();undoToast('Favorite deleted',restore);
}

function closeWarnBudgetModal(){
  document.getElementById('warnBudgetModal').classList.remove('open');
  _pendingTxData=null;
}
function proceedAnyway(){
  document.getElementById('warnBudgetModal').classList.remove('open');
  commitSaveTx();
}
function deleteTx(id){
  const i=S.transactions.findIndex(t=>t.id===id);if(i<0)return;
  const restore=spliceWithUndo('transactions',i);
  persist();renderTransactions();renderDashboard();
  undoToast('Deleted',restore);
}
function fillTxFilters(){
  const sel=document.getElementById('txFilterCat');
  sel.innerHTML='<option value="">All Categories</option>'+sortedCats().map(c=>`<option value="${c.id}">${c.name}</option>`).join('');
  // Year filter
  const yEl=document.getElementById('txFilterYear');
  const now=getNow();
  const years=new Set(S.transactions.map(t=>t.date.slice(0,4)));
  years.add(String(now.getFullYear()));
  const sortedYears=[...years].sort().reverse();
  yEl.innerHTML='<option value="">All Years</option>'+sortedYears.map(y=>`<option value="${y}" ${y===String(now.getFullYear())?'selected':''}>${y}</option>`).join('');
  // Default month filter to current month (only on first load)
  const mEl=document.getElementById('txFilterMonth');
  if(mEl.dataset.initialized!=='1'){
    mEl.value=String(now.getMonth());
    mEl.dataset.initialized='1';
  }
  // Cutoff filter toggle visibility
  const modeEl=document.getElementById('txFilterMode');
  const cEl=document.getElementById('txFilterCutoff');
  const cmEl=document.getElementById('txFilterCutoffMonth');
  const cyEl=document.getElementById('txFilterCutoffYear');
  if(modeEl&&cEl){
    const isCutoff=modeEl.value==='cutoff';
    yEl.style.display=isCutoff?'none':'';
    mEl.style.display=isCutoff?'none':'';
    cEl.style.display=isCutoff?'':'';
    if(cmEl)cmEl.style.display=isCutoff?'':'';
    if(cyEl)cyEl.style.display=isCutoff?'':'';
    if(!isCutoff){cEl.style.display='none';}
    if(cmEl&&!isCutoff)cmEl.style.display='none';
    if(cyEl&&!isCutoff)cyEl.style.display='none';
    if(isCutoff){
      // Populate cutoff year selector
      if(cyEl&&!cyEl.dataset.initialized){
        cyEl.innerHTML=sortedYears.map(y=>`<option value="${y}" ${y===String(now.getFullYear())?'selected':''} >${y}</option>`).join('');
        cyEl.dataset.initialized='1';
      }
      // Populate cutoff month selector (only on first init)
      if(cmEl&&!cmEl.dataset.initialized){
        cmEl.value=String(now.getMonth());
        cmEl.dataset.initialized='1';
      }
      // Build the 2 period options for the selected month
      const selYear=parseInt(cyEl?cyEl.value:now.getFullYear());
      const selMonth=parseInt(cmEl?cmEl.value:now.getMonth());
      buildCutoffOptionsForMonth('txFilterCutoff',selYear,selMonth);
    }
  }
}
function onTxFilterModeChange(){
  // Reset cutoff month/year initialized flags so they re-populate for the new mode
  const cmEl=document.getElementById('txFilterCutoffMonth');
  const cyEl=document.getElementById('txFilterCutoffYear');
  if(cmEl)cmEl.dataset.initialized='';
  if(cyEl)cyEl.dataset.initialized='';
  fillTxFilters();
  renderTransactions();
}
function onTxCutoffMonthChange(){
  // Rebuild cutoff period options when the month/year selector changes
  const cyEl=document.getElementById('txFilterCutoffYear');
  const cmEl=document.getElementById('txFilterCutoffMonth');
  const now=getNow();
  const selYear=parseInt(cyEl?cyEl.value:now.getFullYear());
  const selMonth=parseInt(cmEl?cmEl.value:now.getMonth());
  buildCutoffOptionsForMonth('txFilterCutoff',selYear,selMonth);
  renderTransactions();
}
function renderTransactions(){
  const search=document.getElementById('txSearch').value.toLowerCase();
  const type=document.getElementById('txFilterType').value;
  const catId=document.getElementById('txFilterCat').value;
  const modeEl=document.getElementById('txFilterMode');
  const filterMode=modeEl?modeEl.value:'month';
  let txs=[...S.transactions].sort((a,b)=>new Date(b.date)-new Date(a.date));
  if(filterMode==='cutoff'){
    const key=document.getElementById('txFilterCutoff')?.value||'';
    const period=parseCutoffKey(key);
    if(period)txs=txs.filter(t=>{const d=new Date(t.date+'T00:00:00');return d>=period.start&&d<=period.end;});
  } else {
    const filterYear=document.getElementById('txFilterYear').value;
    const filterMonth=document.getElementById('txFilterMonth').value;
    if(filterYear)txs=txs.filter(t=>t.date.startsWith(filterYear));
    if(filterMonth!=='')txs=txs.filter(t=>new Date(t.date).getMonth()===parseInt(filterMonth));
  }
  if(search)txs=txs.filter(t=>t.desc.toLowerCase().includes(search));
  if(type)txs=txs.filter(t=>t.type===type);
  if(catId)txs=txs.filter(t=>t.catId===catId);
  document.getElementById('txEmpty').style.display=txs.length?'none':'block';
  renderTxCards(txs);
  document.getElementById('txTableBody').innerHTML=txs.map(t=>{
    const cat=getCat(t.catId);
    return`<tr>
      <td style="color:var(--text3);white-space:nowrap">${t.date}</td>
      <td style="font-weight:500">${esc(t.desc)}</td>
      <td><span class="badge badge-neutral gap-6">${catIcon(cat,11)} ${esc(cat.name)}</span></td>
      <td><span class="badge badge-${t.type}">${t.type}</span></td>
      <td class="${t.type==='income'?'amount-positive':'amount-negative'}">${t.type==='expense'?'-':'+'}${fmt(t.amount)}</td>
      <td><div class="gap-6">
        <button class="btn btn-icon btn-sm" onclick="openTxModal('${t.id}')"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-icon btn-sm" onclick="deleteTx('${t.id}')"><i class="bi bi-trash3"></i></button>
      </div></td>
    </tr>`;
  }).join('');
}

// Phone card list: grouped by day ("Today", "Yesterday", "Sat, Dec 13") with the day's net
function txDayLabel(date){
  const now=getNow();
  if(date===ymd(now))return'Today';
  if(date===ymd(new Date(now.getFullYear(),now.getMonth(),now.getDate()-1)))return'Yesterday';
  const d=new Date(date+'T00:00:00');if(isNaN(d))return esc(date);
  return d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}
function catTint(color){return/^#[0-9a-f]{6}$/i.test(color||'')?color+'1F':'var(--surface2)'}
function txCardRow(t){
  const cat=getCat(t.catId);const inc=t.type==='income';
  return`<div class="tx-swipe" data-id="${esc(t.id)}">
    <div class="tx-actions">
      <button type="button" class="tx-act tx-act-edit" onclick="swipeAction('edit','${esc(t.id)}')"><i class="bi bi-pencil"></i><span>Edit</span></button>
      <button type="button" class="tx-act tx-act-del" onclick="swipeAction('delete','${esc(t.id)}')"><i class="bi bi-trash3"></i><span>Delete</span></button>
    </div>
    <div class="tx-row" onclick="onTxRowTap('${esc(t.id)}')">
      <div class="tx-row-icon" style="background:${esc(catTint(cat.color))}"><i class="bi ${esc(cat.icon)}" style="color:${esc(cat.color)}"></i></div>
      <div class="tx-row-main"><div class="tx-row-desc">${esc(t.desc)}</div><div class="tx-row-cat">${esc(cat.name)}</div></div>
      <div class="tx-row-amt ${inc?'amount-positive':'amount-negative'}">${inc?'+':'-'}${fmt(t.amount)}</div>
    </div>
  </div>`;
}
function renderTxCards(txs){
  const el=document.getElementById('txCards');if(!el)return;
  _swipeOpen=null;
  const groups=[];
  txs.forEach(t=>{const g=groups[groups.length-1];if(g&&g.date===t.date)g.items.push(t);else groups.push({date:t.date,items:[t]});});
  el.innerHTML=groups.map(g=>{
    const net=g.items.reduce((a,t)=>a+(t.type==='income'?t.amount:-t.amount),0);
    return`<div class="tx-day">
      <div class="tx-day-head"><span>${txDayLabel(g.date)}</span><span class="${net>=0?'amount-positive':'amount-negative'}">${net>=0?'+':'−'}${fmt(Math.abs(net))}</span></div>
      ${g.items.map(txCardRow).join('')}
    </div>`;
  }).join('');
}
// ── Swipe left on a card → Edit / Delete (touch only; vertical scrolling is never blocked) ──
const SWIPE_W=144; // two 72px action buttons
let _swipe=null,_swipeOpen=null,_swipeClosedAt=0;
function openSwipe(sw){if(_swipeOpen&&_swipeOpen!==sw)closeSwipe();sw.classList.add('open');_swipeOpen=sw;}
function closeSwipe(sw){sw=sw||_swipeOpen;if(!sw)return;sw.classList.remove('open');if(_swipeOpen===sw)_swipeOpen=null;}
function swipeAction(action,id){closeSwipe();if(action==='edit')openTxModal(id);else deleteTx(id);}
function onTxRowTap(id){
  // A tap that just closed an open row (or that ended a swipe) must not also open the editor
  if(performance.now()-_swipeClosedAt<400)return; // monotonic clock (not affected by the test-date override)
  if(_swipeOpen){closeSwipe();return;}
  openTxModal(id);
}
function initTxSwipe(){
  const root=document.getElementById('txCards');if(!root)return;
  root.addEventListener('touchstart',e=>{
    if(e.touches.length!==1||e.target.closest('.tx-actions'))return;
    const sw=e.target.closest('.tx-swipe');if(!sw)return;
    _swipe={sw,row:sw.querySelector('.tx-row'),x0:e.touches[0].clientX,y0:e.touches[0].clientY,base:sw.classList.contains('open')?-SWIPE_W:0,lock:null,dx:0};
  },{passive:true});
  root.addEventListener('touchmove',e=>{
    if(!_swipe)return;
    const dx=e.touches[0].clientX-_swipe.x0,dy=e.touches[0].clientY-_swipe.y0;
    if(!_swipe.lock){
      if(Math.abs(dx)<8&&Math.abs(dy)<8)return;
      _swipe.lock=Math.abs(dx)>Math.abs(dy)?'x':'y'; // lock to horizontal only when |dx| > |dy|
      if(_swipe.lock==='x'){if(_swipeOpen&&_swipeOpen!==_swipe.sw)closeSwipe();_swipe.row.style.transition='none';}
    }
    if(_swipe.lock!=='x')return;
    e.preventDefault();
    _swipe.dx=dx;
    _swipe.row.style.transform=`translateX(${Math.max(-SWIPE_W-30,Math.min(0,_swipe.base+dx))}px)`;
  },{passive:false});
  const end=()=>{
    if(!_swipe)return;const s=_swipe;_swipe=null;
    if(s.lock!=='x')return;
    s.row.style.transition='';s.row.style.transform='';
    if(s.base+s.dx<-SWIPE_W/2)openSwipe(s.sw);else closeSwipe(s.sw);
    _swipeClosedAt=performance.now();
  };
  root.addEventListener('touchend',end);root.addEventListener('touchcancel',end);
  // Tapping anywhere outside the open row's buttons closes it
  document.addEventListener('touchstart',e=>{
    if(!_swipeOpen||_swipeOpen.querySelector('.tx-actions').contains(e.target))return;
    closeSwipe();_swipeClosedAt=performance.now();
  },{passive:true,capture:true});
}

// ════════════════════════════════
//  CALENDAR
// ════════════════════════════════
function initCalSelects(){
  const yEl=document.getElementById('calYear');
  const now=getNow();
  if(!yEl.options.length){
    for(let y=now.getFullYear()-3;y<=now.getFullYear()+1;y++){
      yEl.innerHTML+=`<option value="${y}" ${y===now.getFullYear()?'selected':''}>${y}</option>`;
    }
  }
  document.getElementById('calMonth').value=now.getMonth();
}
function calToday(){
  const now=getNow();
  document.getElementById('calYear').value=now.getFullYear();
  document.getElementById('calMonth').value=now.getMonth();
  renderCalendar();
}
function renderCalendar(){
  const year=parseInt(document.getElementById('calYear').value);
  const month=parseInt(document.getElementById('calMonth').value);
  const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  document.getElementById('calDayHeaders').innerHTML=days.map(d=>`<div class="cal-header-day">${d}</div>`).join('');
  const firstDay=new Date(year,month,1).getDay();
  const daysInMonth=new Date(year,month+1,0).getDate();
  const today=getNow();
  const txs=getMonthTxs(year,month);
  // build day map
  const dayMap={};
  txs.forEach(tx=>{
    const d=new Date(tx.date).getDate();
    if(!dayMap[d])dayMap[d]={income:[],expense:[]};
    dayMap[d][tx.type].push(tx);
  });
  let html='';
  for(let i=0;i<firstDay;i++)html+='<div class="cal-day empty"></div>';
  for(let d=1;d<=daysInMonth;d++){
    const isToday=today.getFullYear()===year&&today.getMonth()===month&&today.getDate()===d;
    const data=dayMap[d];
    const hasInc=data&&data.income.length>0;
    const hasExp=data&&data.expense.length>0;
    const incTotal=hasInc?data.income.reduce((a,t)=>a+t.amount,0):0;
    const expTotal=hasExp?data.expense.reduce((a,t)=>a+t.amount,0):0;
    const dateStr=`${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    html+=`<div class="cal-day${isToday?' today':''}${hasInc||hasExp?' has-data':''}${hasInc?' has-income':''}${hasExp?' has-expense':''}" onclick="openCalDayModal('${dateStr}')">
      <div class="cal-date">${d}</div>
      ${hasInc?`<div class="cal-entry income"><i class="bi bi-arrow-down-short"></i>${fmt(incTotal)}</div>`:''}
      ${hasExp?`<div class="cal-entry expense"><i class="bi bi-arrow-up-short"></i>${fmt(expTotal)}</div>`:''}
    </div>`;
  }
  document.getElementById('calGrid').innerHTML=html;
  // stats
  const totalInc=txs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const totalExp=txs.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  document.getElementById('calIncomeStat').textContent=fmt(totalInc);
  document.getElementById('calExpenseStat').textContent=fmt(totalExp);
}

function openCalDayModal(dateStr){
  const dayTxs=S.transactions.filter(t=>t.date===dateStr).sort((a,b)=>a.type.localeCompare(b.type));
  const d=new Date(dateStr+'T00:00:00');
  const label=d.toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
  const incTotal=dayTxs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const expTotal=dayTxs.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);

  let rows='';
  if(!dayTxs.length){
    rows=`<div class="empty-state" style="padding:28px 0"><i class="bi bi-calendar-x" style="font-size:32px;color:var(--text3)"></i><p style="margin-top:8px;color:var(--text3)">No transactions on this day</p></div>`;
  } else {
    rows=dayTxs.map(t=>{
      const cat=getCat(t.catId);
      return`<div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)">
        <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0">
          ${catIcon(cat,14)}
          <div style="min-width:0">
            <div style="font-size:13.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${t.desc}</div>
            <div style="font-size:11.5px;color:var(--text3)">${cat.name}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;margin-left:12px">
          <span style="font-size:13.5px;font-weight:600;color:${t.type==='income'?'var(--green)':'var(--red)'}">${t.type==='expense'?'-':'+'}${fmt(t.amount)}</span>
          <button class="btn btn-icon btn-sm" onclick="closeCalDayModal();openTxModal('${t.id}')"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-icon btn-sm" onclick="calDeleteTx('${t.id}','${dateStr}')"><i class="bi bi-trash3"></i></button>
        </div>
      </div>`;
    }).join('');
  }

  const summaryHtml=dayTxs.length?`
    <div style="display:flex;gap:10px;margin-bottom:16px">
      ${incTotal>0?`<div style="flex:1;background:var(--green-soft);border-radius:8px;padding:10px 14px"><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em">Income</div><div style="font-weight:700;color:var(--green)">${fmt(incTotal)}</div></div>`:''}
      ${expTotal>0?`<div style="flex:1;background:var(--red-soft);border-radius:8px;padding:10px 14px"><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.06em">Expenses</div><div style="font-weight:700;color:var(--red)">${fmt(expTotal)}</div></div>`:''}
    </div>`:'';

  document.getElementById('calDayModalTitle').textContent=label;
  document.getElementById('calDayModalBody').innerHTML=summaryHtml+rows;
  document.getElementById('calDayAddBtn').onclick=()=>{closeCalDayModal();openTxModal();document.getElementById('txDate').value=dateStr;syncTxDateChips();};
  document.getElementById('calDayModal').classList.add('open');
}
function closeCalDayModal(){document.getElementById('calDayModal').classList.remove('open');}
function calDeleteTx(id,dateStr){
  const i=S.transactions.findIndex(t=>t.id===id);if(i<0)return;
  const restore=spliceWithUndo('transactions',i);
  persist();renderTransactions();renderDashboard();renderCalendar();
  openCalDayModal(dateStr); // refresh the modal in place
  undoToast('Deleted',restore,()=>{renderCalendar();if(document.getElementById('calDayModal').classList.contains('open'))openCalDayModal(dateStr);});
}

// ════════════════════════════════
//  50/30/20 SPLIT
// ════════════════════════════════
function initSplitSelects(){
  const yEl=document.getElementById('splitYear');
  const now=getNow();
  if(!yEl.options.length){
    for(let y=now.getFullYear()-3;y<=now.getFullYear()+1;y++){
      yEl.innerHTML+=`<option value="${y}" ${y===now.getFullYear()?'selected':''}>${y}</option>`;
    }
  }
  document.getElementById('splitMonth').value=now.getMonth();
}
function getNeedsPaidKey(itemId,year,month){return`${itemId}_${year}_${month}`;}
function toggleNeedsPaid(itemId){
  const year=parseInt(document.getElementById('splitYear').value);
  const month=parseInt(document.getElementById('splitMonth').value);
  const key=getNeedsPaidKey(itemId,year,month);
  const nowPaid=!S.needsPaid[key];
  S.needsPaid[key]=nowPaid;
  const item=S.needsItems.find(n=>n.id===itemId);
  if(item){
    const txKey='jns_needs_tx_'+key;
    if(nowPaid){
      // Create an expense transaction dated today
      const today=getNow().toISOString().slice(0,10);
      const newTx={id:uid(),type:'expense',amount:item.amount,desc:item.name+' (Needs)',catId:item.catId||'',date:today,_needsKey:key};
      S.transactions.push(newTx);
      S.needsPaid[txKey]=newTx.id; // store the txId so we can delete it later
    } else {
      // Remove the auto-created transaction
      const txId=S.needsPaid[txKey];
      if(txId)S.transactions=S.transactions.filter(t=>t.id!==txId);
      delete S.needsPaid[txKey];
    }
  }
  persist();renderSplit();renderDashboard();
}
function isNeedsPaid(itemId,year,month){
  return !!S.needsPaid[getNeedsPaidKey(itemId,year,month)];
}

function renderSplit(){
  const year=parseInt(document.getElementById('splitYear').value);
  const month=parseInt(document.getElementById('splitMonth').value);
  const txs=getMonthTxs(year,month);
  const income=txs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  document.getElementById('splitIncomeDisplay').textContent=fmt(income);
  const br=S.budgetRule||{needs:50,wants:30,savings:20};
  const nPct=br.needs/100,wPct=br.wants/100,sPct=br.savings/100;
  const n50=income*nPct,w30=income*wPct,s20=income*sPct;

  // Needs: only active items that are marked PAID this month
  const aN=S.needsItems.filter(n=>n.active);
  const nPaidItems=aN.filter(n=>isNeedsPaid(n.id,year,month));
  const nFixed=nPaidItems.reduce((a,n)=>a+n.amount,0);

  // Wants: fixed wants items + expense transactions that are NOT in a Savings category
  const aW=S.wantsItems.filter(w=>w.active);
  const wFixed=aW.reduce((a,w)=>a+w.amount,0);
  const savingsCatIds=S.categories.filter(c=>c.name.toLowerCase().includes('saving')).map(c=>c.id);
  const expenseTxs=txs.filter(t=>t.type==='expense');
  const wantsTxTotal=expenseTxs.filter(t=>!savingsCatIds.includes(t.catId)&&!t._needsKey).reduce((a,t)=>a+t.amount,0);
  const wTotal=wFixed+wantsTxTotal;

  // Savings: expense transactions in Savings category
  const savingsTxTotal=expenseTxs.filter(t=>savingsCatIds.includes(t.catId)).reduce((a,t)=>a+t.amount,0);

  document.getElementById('splitBuckets').innerHTML=
    renderNeedsBucket(n50,aN,year,month)+
    renderWantsBucket(w30,wTotal,wFixed,wantsTxTotal,aW)+
    renderSavingsBucket(s20,savingsTxTotal);
}

function renderNeedsBucket(alloc,items,year,month){
  const paidItems=items.filter(n=>isNeedsPaid(n.id,year,month));
  const unpaidItems=items.filter(n=>!isNeedsPaid(n.id,year,month));
  const paidTotal=paidItems.reduce((a,n)=>a+n.amount,0);
  const rem=alloc-paidTotal;
  const over=paidTotal>alloc;
  const usedPct=alloc>0?Math.min(100,Math.round(paidTotal/alloc*100)):0;
  const renderItem=n=>{
    const paid=isNeedsPaid(n.id,year,month);
    return`<div class="bucket-item-row" style="opacity:${paid?1:0.6}">
      <span style="display:flex;align-items:center;gap:8px;flex:1">
        <i class="bi bi-${paid?'check-circle-fill':'circle'}" style="color:${paid?'var(--green)':'var(--text3)'}"></i>
        <span style="${paid?'text-decoration:line-through;color:var(--text3)':''}">${n.name}</span>
        ${paid?'<span class="badge" style="background:var(--green-soft);color:var(--green);font-size:10px">Paid</span>':'<span class="badge" style="background:var(--yellow-soft);color:var(--yellow);font-size:10px">Unpaid</span>'}
      </span>
      <span style="display:flex;align-items:center;gap:8px">
        <span style="font-weight:600;color:${paid?'var(--text3)':'var(--text)'}">${paid?'−':''} ${fmt(n.amount)}</span>
        <button onclick="toggleNeedsPaid('${n.id}')" class="btn btn-sm" style="padding:3px 10px;font-size:11px;background:${paid?'var(--red-soft)':'var(--green-soft)'};color:${paid?'var(--red)':'var(--green)'};border:none;border-radius:6px;cursor:pointer">
          ${paid?'Mark Unpaid':'Mark Paid'}
        </button>
      </span>
    </div>`;
  };
  return`<div class="bucket">
    <div class="bucket-header">
      <div class="bucket-info">
        <div class="bucket-tag needs"><i class="bi bi-house"></i> Needs — 50%</div>
        <div class="bucket-amount needs">${fmt(alloc)}</div>
      </div>
      <div class="bucket-right">
        <div class="deducted"><i class="bi bi-dash-circle-fill"></i> ${fmt(paidTotal)} deducted</div>
        <div class="remaining">Remaining: <strong style="color:${over?'var(--red)':'var(--green)'}">${fmt(rem)}</strong></div>
      </div>
    </div>
    <div class="progress-bar"><div class="progress-fill" style="width:${usedPct}%;background:var(--${over?'red':'green'})"></div></div>
    ${items.length?`<div class="bucket-items">${items.map(renderItem).join('')}</div>`:'<p class="text-sm" style="margin-top:10px">No fixed needs items. Add them in Settings.</p>'}
    ${paidItems.length&&unpaidItems.length?`<div style="font-size:12px;color:var(--text3);margin-top:8px"><i class="bi bi-info-circle"></i> ${unpaidItems.length} unpaid item(s) not yet deducted</div>`:''}
  </div>`;
}

function renderWantsBucket(alloc,wTotal,wFixed,wantsTxTotal,fixedItems){
  const rem=alloc-wTotal;
  const over=wTotal>alloc;
  const usedPct=alloc>0?Math.min(100,Math.round(wTotal/alloc*100)):0;
  return`<div class="bucket">
    <div class="bucket-header">
      <div class="bucket-info">
        <div class="bucket-tag wants"><i class="bi bi-stars"></i> Wants — 30%</div>
        <div class="bucket-amount wants">${fmt(alloc)}</div>
      </div>
      <div class="bucket-right">
        <div class="deducted"><i class="bi bi-dash-circle-fill"></i> ${fmt(wTotal)} deducted</div>
        <div class="remaining">Remaining: <strong style="color:${over?'var(--red)':'var(--green)'}">${fmt(rem)}</strong></div>
      </div>
    </div>
    <div class="progress-bar"><div class="progress-fill" style="width:${usedPct}%;background:var(--${over?'red':'green'})"></div></div>
    <div class="bucket-items">
      ${fixedItems.map(i=>`<div class="bucket-item-row"><span><i class="bi bi-pin-angle" style="color:var(--text3)"></i> ${i.name}</span><span>− ${fmt(i.amount)}</span></div>`).join('')}
      ${wantsTxTotal>0?`<div class="bucket-item-row"><span><i class="bi bi-arrow-left-right" style="color:var(--text3)"></i> Expense Transactions</span><span>− ${fmt(wantsTxTotal)}</span></div>`:''}
      ${!fixedItems.length&&!wantsTxTotal?'<p class="text-sm" style="padding:8px 0">No wants spending this month.</p>':''}
    </div>
  </div>`;
}

function renderSavingsBucket(alloc,savingsTxTotal){
  const rem=alloc-savingsTxTotal;
  const over=savingsTxTotal>alloc;
  const usedPct=alloc>0?Math.min(100,Math.round(savingsTxTotal/alloc*100)):0;
  return`<div class="bucket">
    <div class="bucket-header">
      <div class="bucket-info">
        <div class="bucket-tag savings"><i class="bi bi-piggy-bank"></i> Savings — 20%</div>
        <div class="bucket-amount savings">${fmt(alloc)}</div>
      </div>
      <div class="bucket-right">
        <div class="deducted"><i class="bi bi-dash-circle-fill"></i> ${fmt(savingsTxTotal)} saved</div>
        <div class="remaining">Remaining target: <strong style="color:${over?'var(--accent)':'var(--green)'}">${fmt(Math.abs(rem))}</strong></div>
      </div>
    </div>
    <div class="progress-bar"><div class="progress-fill" style="width:${usedPct}%;background:var(--accent)"></div></div>
    <div class="bucket-items">
      ${savingsTxTotal>0?`<div class="bucket-item-row"><span><i class="bi bi-piggy-bank" style="color:var(--accent)"></i> Savings Transactions</span><span style="color:var(--accent)">− ${fmt(savingsTxTotal)}</span></div>`:'<p class="text-sm" style="padding:8px 0">No savings transactions yet. Add a transaction with a Savings category.</p>'}
    </div>
    ${savingsTxTotal>=alloc?`<div style="font-size:12px;color:var(--green);margin-top:8px"><i class="bi bi-check-circle-fill"></i> Savings goal reached!</div>`:''}
  </div>`;
}

// ════════════════════════════════
//  GOALS
// ════════════════════════════════
let editGoalId=null;
function openGoalModal(id){
  editGoalId=id||null;
  const g=id?S.goals.find(g=>g.id===id):null;
  document.getElementById('goalModalTitle').textContent=id?'Edit Goal':'Add Budget Goal';
  const sel=document.getElementById('goalCat');
  sel.innerHTML=sortedCats().map(c=>`<option value="${c.id}" ${g?.catId===c.id?'selected':''}>${c.name}</option>`).join('');
  setAmountInput('goalAmount',g?g.limit:'');
  document.getElementById('goalModal').classList.add('open');
}
function closeGoalModal(){document.getElementById('goalModal').classList.remove('open')}
function saveGoal(){
  const catId=document.getElementById('goalCat').value;
  const limit=parseAmount(document.getElementById('goalAmount').value);
  if(!limit||isNaN(limit)){toast('Enter a valid amount','error');return;}
  if(editGoalId){
    const i=S.goals.findIndex(g=>g.id===editGoalId);
    S.goals[i]={...S.goals[i],catId,limit};
  } else {
    if(S.goals.find(g=>g.catId===catId)){toast('Goal already exists for this category','error');return;}
    S.goals.push({id:uid(),catId,limit});
  }
  persist();closeGoalModal();renderGoals();toast('Goal saved','success');
}
function deleteGoal(id){
  const i=S.goals.findIndex(g=>g.id===id);if(i<0)return;
  const restore=spliceWithUndo('goals',i);
  persist();renderGoals();undoToast('Goal deleted',restore);
}
function renderGoals(){
  const el=document.getElementById('goalsList');
  const txs=getPeriodTxs();
  if(!S.goals.length){el.innerHTML='<div class="card empty-state"><i class="bi bi-trophy"></i><p>No goals yet.</p></div>';return;}
  el.innerHTML=S.goals.map(g=>{
    const cat=getCat(g.catId);
    const spent=txs.filter(t=>t.type==='expense'&&t.catId===g.catId).reduce((a,t)=>a+t.amount,0);
    const pct=Math.min(100,Math.round(spent/g.limit*100));
    const over=spent>g.limit;
    return`<div class="goal-card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px">
        <div class="gap-8">${catIcon(cat,16)}<div><div class="fw-600">${cat.name}</div><div class="text-xs">Limit: ${fmt(g.limit)}</div></div></div>
        <div class="gap-6">
          <button class="btn btn-icon btn-sm" onclick="openGoalModal('${g.id}')"><i class="bi bi-pencil"></i></button>
          <button class="btn btn-icon btn-sm" onclick="deleteGoal('${g.id}')"><i class="bi bi-trash3"></i></button>
        </div>
      </div>
      <div class="progress-label"><span>Spent: ${fmt(spent)}</span><span style="color:${over?'var(--red)':'var(--text3)'}">${pct}%</span></div>
      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;background:${over?'var(--red)':'var(--green)'}"></div></div>
      <div style="font-size:12px;margin-top:6px;color:${over?'var(--red)':'var(--green)'}">
        <i class="bi bi-${over?'exclamation-triangle-fill':'check-circle-fill'}"></i>
        ${over?`Over budget by ${fmt(spent-g.limit)}`:`Remaining: ${fmt(g.limit-spent)}`}
      </div>
    </div>`;
  }).join('');
}

// ════════════════════════════════
//  REPORTS
// ════════════════════════════════
let trendInst=null,rPieInst=null;
function initReportFilters(){
  const yEl=document.getElementById('reportFilterYear');
  const now=getNow();
  if(yEl&&!yEl.options.length){
    const years=new Set(S.transactions.map(t=>t.date.slice(0,4)));
    years.add(String(now.getFullYear()));
    const sorted=[...years].sort().reverse();
    yEl.innerHTML='<option value="">All Years</option>'+sorted.map(y=>`<option value="${y}" ${y===String(now.getFullYear())?'selected':''}>${y}</option>`).join('');
    const mEl=document.getElementById('reportFilterMonth');
    if(mEl)mEl.value=String(now.getMonth());
  }
}
function getReportTxs(){
  const filterYear=document.getElementById('reportFilterYear')?.value||'';
  const filterMonth=document.getElementById('reportFilterMonth')?.value??'';
  let txs=[...S.transactions];
  if(filterYear)txs=txs.filter(t=>t.date.startsWith(filterYear));
  if(filterMonth!=='')txs=txs.filter(t=>new Date(t.date).getMonth()===parseInt(filterMonth));
  return txs;
}
function renderReports(){
  initReportFilters();
  const allTxs=getReportTxs();
  const months={};
  allTxs.forEach(t=>{
    const m=t.date.slice(0,7);
    if(!months[m])months[m]={income:0,expense:0};
    months[m][t.type]+=t.amount;
  });
  const sorted=Object.keys(months).sort();
  document.getElementById('monthSummaryBody').innerHTML=sorted.length?sorted.reverse().map(m=>{
    const d=months[m];const net=d.income-d.expense;
    return`<tr><td>${m}</td><td class="amount-positive">${fmt(d.income)}</td><td class="amount-negative">${fmt(d.expense)}</td><td style="font-weight:600;color:${net>=0?'var(--green)':'var(--red)'}">${fmt(net)}</td></tr>`;
  }).join(''):`<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:20px">No data yet</td></tr>`;
  // Trend — show last 12 months relative to filter or overall
  const filterYear=document.getElementById('reportFilterYear')?.value||'';
  const filterMonth=document.getElementById('reportFilterMonth')?.value??'';
  const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
  let last12;
  // Update chart title dynamically
  const trendTitleEl=document.querySelector('#page-reports .grid-2 .card:first-child .card-label');
  if(filterYear&&filterMonth!==''){
    // Single month selected — show daily breakdown as bar chart
    const yr=parseInt(filterYear),mo=parseInt(filterMonth);
    if(trendTitleEl)trendTitleEl.textContent=`Daily Breakdown — ${monthNames[mo]} ${yr}`;
    const days=new Date(yr,mo+1,0).getDate();
    last12=Array.from({length:days},(_,i)=>`${filterYear}-${String(mo+1).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`);
    const dayInc=last12.map(d=>allTxs.filter(t=>t.date===d&&t.type==='income').reduce((a,t)=>a+t.amount,0));
    const dayExp=last12.map(d=>allTxs.filter(t=>t.date===d&&t.type==='expense').reduce((a,t)=>a+t.amount,0));
    if(trendInst)trendInst.destroy();
    trendInst=new Chart(document.getElementById('trendChart').getContext('2d'),{
      type:'bar',data:{labels:last12.map(d=>d.slice(8)),datasets:[
        {label:'Income',data:dayInc,backgroundColor:'rgba(16,185,129,0.7)',borderRadius:4},
        {label:'Expense',data:dayExp,backgroundColor:'rgba(239,68,68,0.7)',borderRadius:4},
      ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:cssVar('--text2'),font:{family:'DM Sans',size:11}}}},scales:{x:{ticks:{color:cssVar('--text3')},grid:{display:false}},y:{ticks:{color:cssVar('--text3')},grid:{color:cssVar('--border')}}}}
    });
  } else if(filterYear){
    if(trendTitleEl)trendTitleEl.textContent=`Monthly Trend — ${filterYear}`;
    last12=getLast12();
    const incD=last12.map(m=>months[m]?.income||0);
    const expD=last12.map(m=>months[m]?.expense||0);
    if(trendInst)trendInst.destroy();
    trendInst=new Chart(document.getElementById('trendChart').getContext('2d'),{
      type:'bar',data:{labels:last12.map(m=>m.slice(5)),datasets:[
        {label:'Income',data:incD,backgroundColor:'rgba(16,185,129,0.7)',borderRadius:4},
        {label:'Expense',data:expD,backgroundColor:'rgba(239,68,68,0.7)',borderRadius:4},
      ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:cssVar('--text2'),font:{family:'DM Sans',size:11}}}},scales:{x:{ticks:{color:cssVar('--text3')},grid:{display:false}},y:{ticks:{color:cssVar('--text3')},grid:{color:cssVar('--border')}}}}
    });
  } else {
    if(trendTitleEl)trendTitleEl.textContent='Monthly Trend (Last 12 Months)';
    last12=getLast12();
    const incD=last12.map(m=>months[m]?.income||0);
    const expD=last12.map(m=>months[m]?.expense||0);
    if(trendInst)trendInst.destroy();
    trendInst=new Chart(document.getElementById('trendChart').getContext('2d'),{
      type:'bar',data:{labels:last12.map(m=>m.slice(5)),datasets:[
        {label:'Income',data:incD,backgroundColor:'rgba(16,185,129,0.7)',borderRadius:4},
        {label:'Expense',data:expD,backgroundColor:'rgba(239,68,68,0.7)',borderRadius:4},
      ]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:cssVar('--text2'),font:{family:'DM Sans',size:11}}}},scales:{x:{ticks:{color:cssVar('--text3')},grid:{display:false}},y:{ticks:{color:cssVar('--text3')},grid:{color:cssVar('--border')}}}}
    });
  }
  // Pie — filtered
  const catMap={};
  allTxs.filter(t=>t.type==='expense').forEach(t=>{catMap[t.catId]=(catMap[t.catId]||0)+t.amount});
  const pl=[],pd=[],pc=[];
  Object.keys(catMap).forEach(id=>{const c=getCat(id);pl.push(c.name);pd.push(catMap[id]);pc.push(c.color)});
  if(rPieInst)rPieInst.destroy();
  if(pd.length)rPieInst=new Chart(document.getElementById('reportPieChart').getContext('2d'),{
    type:'doughnut',data:{labels:pl,datasets:[{data:pd,backgroundColor:pc,borderWidth:0}]},
    options:{plugins:{legend:{position:'bottom',labels:{color:cssVar('--text2'),font:{family:'DM Sans',size:11},boxWidth:10,padding:12}}},cutout:'65%',responsive:true,maintainAspectRatio:false}
  });
  renderCutoffCompare();
}
function getLast12(){
  const r=[];const now=getNow();
  for(let i=11;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);r.push(d.toISOString().slice(0,7));}
  return r;
}

// Render cutoff comparison chart & table in Reports
let cutoffCompareInst=null;
function renderCutoffCompare(){
  const card=document.getElementById('cutoffCompareCard');
  if(!card)return;
  if(!S.cutoff?.enabled||!getCutoffDays().length){card.style.display='none';return;}
  card.style.display='';
  const periods=getAllCutoffPeriods().slice(0,8).reverse(); // last 8 periods, oldest first
  if(!periods.length){card.style.display='none';return;}
  const labels=periods.map(p=>fmtCutoffPeriod(p));
  const incomes=periods.map(p=>getCutoffPeriodTxs(p).filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0));
  const expenses=periods.map(p=>getCutoffPeriodTxs(p).filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0));
  if(cutoffCompareInst)cutoffCompareInst.destroy();
  cutoffCompareInst=new Chart(document.getElementById('cutoffCompareChart').getContext('2d'),{
    type:'bar',
    data:{labels,datasets:[
      {label:'Income',data:incomes,backgroundColor:'rgba(16,185,129,0.75)',borderRadius:5},
      {label:'Expenses',data:expenses,backgroundColor:'rgba(239,68,68,0.75)',borderRadius:5},
    ]},
    options:{responsive:true,maintainAspectRatio:false,
      plugins:{legend:{labels:{color:getComputedStyle(document.documentElement).getPropertyValue('--text2'),font:{family:'DM Sans',size:11}}}},
      scales:{x:{ticks:{color:cssVar('--text3'),maxRotation:30,font:{size:10}},grid:{display:false}},y:{ticks:{color:cssVar('--text3')},grid:{color:cssVar('--border')}}}}
  });
  // Table
  document.getElementById('cutoffCompareTable').innerHTML=`
    <div class="table-wrap"><table>
      <thead><tr><th>Period</th><th>Income</th><th>Expenses</th><th>Net</th></tr></thead>
      <tbody>${[...periods].reverse().map((p,i)=>{
        const ri=periods.length-1-i;
        const net=incomes[ri]-expenses[ri];
        return`<tr>
          <td style="font-size:12px">${labels[ri]}</td>
          <td class="amount-positive">${fmt(incomes[ri])}</td>
          <td class="amount-negative">${fmt(expenses[ri])}</td>
          <td style="font-weight:600;color:${net>=0?'var(--green)':'var(--red)'}">${fmt(net)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
}
function exportCSV(){
  const rows=[['Date','Type','Category','Description','Amount']];
  S.transactions.forEach(t=>{const cat=getCat(t.catId);rows.push([t.date,t.type,cat.name,t.desc,t.amount])});
  const csv=rows.map(r=>r.map(c=>`"${c}"`).join(',')).join('\n');
  const a=document.createElement('a');a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(csv);a.download='jns-budget-export.csv';a.click();
}

// ════════════════════════════════
//  SETTINGS
// ════════════════════════════════
// Grouped navigation. key = the panel id suffix (#panel-<key>); sum() = live summary shown on phones
const SETTINGS_GROUPS=[
  {label:'Budget setup',rows:[
    {key:'categories',title:'Categories',icon:'bi-tags-fill',color:'#3399FF',sum:()=>plural(S.categories.length,'category','categories')},
    {key:'needs',title:'Needs Items',icon:'bi-house-fill',color:'#10B981',sum:()=>plural(S.needsItems.length,'item')},
    {key:'wants',title:'Wants Items',icon:'bi-stars',color:'#A855F7',sum:()=>plural(S.wantsItems.length,'item')},
    {key:'budgetrule',title:'Budget Rule',icon:'bi-pie-chart-fill',color:'#F97316',sum:()=>{const b=S.budgetRule||{needs:50,wants:30,savings:20};return`${b.needs}/${b.wants}/${b.savings}`;}},
  ]},
  {label:'Pay cycle',rows:[
    {key:'period',title:'Period',icon:'bi-calendar-range-fill',color:'#6366F1',sum:()=>{const p=S.period||{};return p.type==='weekly'?'Weekly · starts '+(['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][p.startDay]||'Monday'):'Monthly · starts day '+(p.startDay||1);}},
    {key:'cutoff',title:'CutOff',icon:'bi-scissors',color:'#EF4444',sum:()=>S.cutoff?.enabled&&getCutoffDays().length?'Days '+getCutoffDays().join(', '):'Off'},
    {key:'rollover',title:'Rollover',icon:'bi-arrow-repeat',color:'#8B5CF6',sum:()=>localStorage.getItem('jns_rollover_auto')==='0'?'Manual':'Auto'},
  ]},
  {label:'Preferences',rows:[
    {key:'currency',title:'Currency',icon:'bi-currency-exchange',color:'#14B8A6',sum:()=>`${S.currency?.symbol||'₱'} · ${S.currency?.format||'en'}`},
    {key:'appearance',title:'Appearance',icon:'bi-circle-half',color:'#64748B',sum:()=>({system:'System',light:'Light',dark:'Dark'})[S.theme]||'System'},
    {key:'favorites',title:'Favorites',icon:'bi-star-fill',color:'#F59E0B',sum:()=>(S.favorites||[]).length?plural(S.favorites.length,'favorite'):'None'},
  ]},
  {label:'Data',rows:[
    {key:'data',title:'Backup & Import',icon:'bi-database-fill',color:'#0EA5E9',sum:()=>{const t=localStorage.getItem('jns_last_backup'),d=t?new Date(t):null;return d&&!isNaN(d)?'Last backup '+d.toLocaleDateString('en-US',{month:'short',day:'numeric'}):'Never';}},
    {key:'cloudsync',title:'Cloud Sync',icon:'bi-cloud-arrow-up-fill',color:'#2563EB',sum:()=>gdriveToken?'Connected':'Not connected'},
  ]},
];
function plural(n,one,many){return n+' '+(n===1?one:(many||one+'s'));}
let _settingsPanel='categories',_settingsListScroll=0;
const _phoneMQ=window.matchMedia?window.matchMedia('(max-width: 640px)'):null;
function isPhone(){return!!(_phoneMQ&&_phoneMQ.matches);}
function settingsRowFor(key){for(const g of SETTINGS_GROUPS){const r=g.rows.find(r=>r.key===key);if(r)return r;}return null;}
function renderSettingsNav(){
  const el=document.getElementById('settingsNav');if(!el)return;
  el.innerHTML=SETTINGS_GROUPS.map(g=>`<div class="settings-group"><div class="settings-group-label">${esc(g.label)}</div><div class="settings-group-card">${g.rows.map(r=>{
    let sum='';try{sum=r.sum();}catch(e){}
    return`<button type="button" class="settings-row${r.key===_settingsPanel?' active':''}" data-panel="${r.key}" onclick="openSettingsPanel(this.dataset.panel)"><span class="settings-icon" style="background:${r.color}"><i class="bi ${r.icon}"></i></span><span class="settings-row-title">${esc(r.title)}</span><span class="settings-row-sum">${esc(sum)}</span><i class="bi bi-chevron-right settings-row-chev" aria-hidden="true"></i></button>`;
  }).join('')}</div></div>`).join('');
}
// Show one panel (phones: full screen with a "‹ Settings" back header; desktop: the right column)
function openSettingsPanel(key){
  const panel=document.getElementById('panel-'+key);if(!panel)return;
  const page=document.getElementById('page-settings'),main=document.querySelector('.main');
  if(page.classList.contains('settings-list')&&main)_settingsListScroll=main.scrollTop;
  _settingsPanel=key;
  document.querySelectorAll('.spanel').forEach(p=>p.classList.toggle('active',p===panel));
  document.querySelectorAll('#settingsNav .settings-row').forEach(r=>r.classList.toggle('active',r.dataset.panel===key));
  document.getElementById('spanelTitle').textContent=settingsRowFor(key)?.title||'';
  page.classList.remove('settings-list');page.classList.add('settings-detail');
  if(isPhone()&&main)main.scrollTop=0;
}
// Phones: back to the list (summaries refreshed, scroll position restored)
function settingsBack(){
  const page=document.getElementById('page-settings'),main=document.querySelector('.main');
  page.classList.remove('settings-detail');page.classList.add('settings-list');
  renderSettingsNav();
  if(main)main.scrollTop=_settingsListScroll;
}
function stab(tab){openSettingsPanel(tab);} // old name, kept for compatibility
function renderSettings(){
  // Opening Settings always starts on the list (phones); desktop keeps the last panel (Categories by default)
  const page=document.getElementById('page-settings');
  page.classList.remove('settings-detail');page.classList.add('settings-list');
  _settingsListScroll=0;
  document.querySelectorAll('.spanel').forEach(p=>p.classList.toggle('active',p.id==='panel-'+_settingsPanel));
  document.getElementById('spanelTitle').textContent=settingsRowFor(_settingsPanel)?.title||'';
  renderSettingsNav();
  document.getElementById('settingPeriod').value=S.period.type||'monthly';
  document.getElementById('settingCurrency').value=S.currency.symbol||'₱';
  document.getElementById('settingNumFormat').value=S.currency.format||'en';
  renderPeriodOpts();renderCatList();renderNeedsList();renderWantsList();renderGdriveUI();
  renderBudgetRulePanel();
  updateNeedsWantsPanelDesc();
  renderCutoffSettingsPanel();
  renderRolloverPanel();
  renderBackupStatus();
  renderFavList();
}
function renderRolloverPanel(){
  const autoEl=document.getElementById('rolloverAutoCheck');
  if(autoEl)autoEl.checked=localStorage.getItem('jns_rollover_auto')!=='0';
  const input=document.getElementById('testDateInput');
  if(input){
    const now=getNow();
    const pad=n=>String(n).padStart(2,'0');
    input.value=`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }
  updateTestDateStatus();
  renderRolloverFlagsList();
}

function renderRolloverFlagsList(){
  const el=document.getElementById('rolloverFlagsList');
  if(!el)return;
  const keys=Object.keys(localStorage).filter(k=>k.startsWith('jns_rollover_'));
  if(!keys.length){el.innerHTML='<span style="color:var(--text3)"><i class="bi bi-check-circle"></i> No rollover flags stored.</span>';return;}
  el.innerHTML=keys.map(k=>{
    const val=localStorage.getItem(k);
    const period=k.replace('jns_rollover_','');
    const badge=val==='1'
      ?`<span style="background:var(--green-soft);color:var(--green);padding:1px 7px;border-radius:6px;font-size:11px">confirmed</span>`
      :`<span style="background:var(--surface2);color:var(--text3);padding:1px 7px;border-radius:6px;font-size:11px">dismissed</span>`;
    return`<div style="display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)">
      <span><i class="bi bi-flag" style="color:var(--text3);margin-right:5px"></i>${period} ${badge}</span>
      <button class="btn btn-icon btn-sm" title="Remove this flag" onclick="removeSingleRolloverFlag('${k}')"><i class="bi bi-trash3" style="color:var(--red)"></i></button>
    </div>`;
  }).join('');
}

function removeSingleRolloverFlag(key){
  localStorage.removeItem(key);
  renderRolloverFlagsList();
  toast('Flag cleared — you can re-test this period now','success');
}

function resetRolloverFlags(){
  const keys=Object.keys(localStorage).filter(k=>k.startsWith('jns_rollover_'));
  if(!keys.length){toast('No rollover flags to clear','info');return;}
  keys.forEach(k=>localStorage.removeItem(k));
  renderRolloverFlagsList();
  toast(`${keys.length} rollover flag${keys.length>1?'s':''} cleared — modal will show again on next check`,'success');
}

// ════════════════════════════════
//  CUTOFF SETTINGS
// ════════════════════════════════
function renderCutoffSettingsPanel(){
  const co=S.cutoff||{enabled:false,days:[]};
  const enableEl=document.getElementById('cutoffEnabled');
  if(enableEl)enableEl.checked=!!co.enabled;
  const configEl=document.getElementById('cutoffDaysConfig');
  if(configEl)configEl.style.display=co.enabled?'':'none';
  renderCutoffDaysList();
}
function onCutoffToggle(on){
  if(!S.cutoff)S.cutoff={enabled:false,days:[]};
  S.cutoff.enabled=on;
  document.getElementById('cutoffDaysConfig').style.display=on?'':'none';
  // Auto-add default days if none set
  if(on&&!S.cutoff.days.length){
    S.cutoff.days=[5,20];
    persist();
    renderCutoffDaysList();
    toast('Default cutoff days (5th & 20th) added','info');
  }
}
function renderCutoffDaysList(){
  const el=document.getElementById('cutoffDaysList');
  if(!el)return;
  const days=getCutoffDays();
  if(!days.length){el.innerHTML='<span style="font-size:13px;color:var(--text3)">No cutoff days set yet.</span>';return;}
  el.innerHTML=days.map(d=>`
    <div class="cutoff-day-chip">
      <span>${d}${d===1?'st':d===2?'nd':d===3?'rd':'th'} of month</span>
      <button onclick="removeCutoffDay(${d})" style="background:none;border:none;cursor:pointer;padding:0;margin-left:4px;color:var(--text3);display:flex;align-items:center">
        <i class="bi bi-x" style="font-size:14px"></i>
      </button>
    </div>`).join('');
}
function addCutoffDay(){
  const input=document.getElementById('cutoffDayInput');
  const day=parseInt(input.value);
  if(!day||day<1||day>28){toast('Enter a valid day between 1 and 28','error');return;}
  if(!S.cutoff)S.cutoff={enabled:true,days:[]};
  if(S.cutoff.days.includes(day)){toast('That day is already added','error');return;}
  if(S.cutoff.days.length>=4){toast('Maximum 4 cutoff days allowed','error');return;}
  S.cutoff.days.push(day);
  input.value='';
  renderCutoffDaysList();
}
function removeCutoffDay(day){
  if(!S.cutoff)return;
  S.cutoff.days=S.cutoff.days.filter(d=>d!==day);
  renderCutoffDaysList();
}
function saveCutoff(){
  if(!S.cutoff)S.cutoff={enabled:false,days:[]};
  S.cutoff.enabled=document.getElementById('cutoffEnabled').checked;
  if(S.cutoff.enabled&&!S.cutoff.days.length){toast('Add at least one cutoff day','error');return;}
  persist();
  toast('CutOff settings saved','success');
  renderCutoffBadge();
  renderDashboard();
}
function savePeriod(){
  const type=document.getElementById('settingPeriod').value;
  const startDay=parseInt(document.getElementById('periodStart')?.value)||1;
  S.period={type,startDay};persist();toast('Period saved','success');
}
function saveCurrency(){
  S.currency={symbol:document.getElementById('settingCurrency').value,format:document.getElementById('settingNumFormat').value};
  persist();toast('Currency saved','success');
}
function renderPeriodOpts(){
  const type=document.getElementById('settingPeriod').value;
  document.getElementById('periodOpts').innerHTML=type==='monthly'
    ?`<div class="form-group"><label class="form-label">Start Day of Month</label><input class="form-control" type="number" id="periodStart" min="1" max="28" value="${S.period.startDay||1}"/></div>`
    :`<div class="form-group"><label class="form-label">Start Day of Week</label><select class="form-control" id="periodStart"><option value="1">Monday</option><option value="2">Tuesday</option><option value="0">Sunday</option></select></div>`;
}

// CATEGORIES
let editCatId=null;
function openCatModal(id){
  editCatId=id||null;
  const cat=id?S.categories.find(c=>c.id===id):null;
  document.getElementById('catModalTitle').textContent=id?'Edit Category':'Add Category';
  document.getElementById('catName').value=cat?.name||'';
  document.getElementById('catColor').value=cat?.color||'#3399FF';
  document.getElementById('catIcon').value=cat?.icon||'bi-tag';
  setCatType(cat?(CAT_TYPES.includes(cat.type)?cat.type:defaultCatType(cat)):'expense'); // new categories default to Expense
  updateCatPreview();
  document.getElementById('catModal').classList.add('open');
}
function closeCatModal(){document.getElementById('catModal').classList.remove('open')}
function setCatType(type){
  document.getElementById('catType').value=type;
  document.querySelectorAll('#catTypeToggle .seg').forEach(b=>b.classList.toggle('active',b.dataset.catType===type));
  updateCatPreview();
}
const CAT_TYPE_LABEL={income:'Income',expense:'Expense',both:'Both'};
function catTypeBadge(c){const t=CAT_TYPES.includes(c.type)?c.type:defaultCatType(c);return`<span class="badge cat-type-badge ${t==='income'?'badge-income':t==='expense'?'badge-expense':'badge-neutral'}">${CAT_TYPE_LABEL[t]}</span>`;}
function updateCatPreview(){
  const name=document.getElementById('catName').value||'Category Name';
  const color=document.getElementById('catColor').value;
  const icon=document.getElementById('catIcon').value||'bi-tag';
  document.getElementById('catPreview').innerHTML=`<i class="bi ${esc(icon)}" style="color:${esc(color)};font-size:20px"></i><span style="font-weight:500">${esc(name)}</span>${catTypeBadge({type:document.getElementById('catType').value})}<span class="badge badge-neutral" style="margin-left:auto">${esc(icon)}</span>`;
}
document.getElementById('catName').addEventListener('input',updateCatPreview);
document.getElementById('catColor').addEventListener('input',updateCatPreview);
document.getElementById('catIcon').addEventListener('input',updateCatPreview);
function saveCat(){
  const name=document.getElementById('catName').value.trim();
  const color=document.getElementById('catColor').value;
  const icon=document.getElementById('catIcon').value.trim()||'bi-tag';
  const tv=document.getElementById('catType').value,type=CAT_TYPES.includes(tv)?tv:'expense';
  if(!name){toast('Enter a category name','error');return;}
  if(editCatId){const i=S.categories.findIndex(c=>c.id===editCatId);S.categories[i]={...S.categories[i],name,color,icon,type};}
  else S.categories.push({id:uid(),name,color,icon,type});
  persist();closeCatModal();renderCatList();toast('Category saved','success');
}
function deleteCat(id){
  // Only the category itself is removed (transactions/goals keep their catId), so that's all Undo restores
  const i=S.categories.findIndex(c=>c.id===id);if(i<0)return;
  const restore=spliceWithUndo('categories',i);
  persist();renderCatList();undoToast('Category deleted',restore);
}
function renderCatList(){
  document.getElementById('catList').innerHTML=sortedCats().map(c=>`
    <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)">
      <div class="gap-8" style="min-width:0"><i class="bi ${esc(c.icon)}" style="color:${esc(c.color)};font-size:16px"></i><span style="font-weight:500">${esc(c.name)}</span>${catTypeBadge(c)}</div>
      <div class="gap-6">
        <button class="btn btn-icon btn-sm" onclick="openCatModal('${c.id}')"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-icon btn-sm" onclick="deleteCat('${c.id}')"><i class="bi bi-trash3"></i></button>
      </div>
    </div>`).join('');
}

// NEEDS
let editNeedsId=null;
function openNeedsModal(id){
  editNeedsId=id||null;
  const item=id?S.needsItems.find(n=>n.id===id):null;
  document.getElementById('needsModalTitle').textContent=id?'Edit Needs Item':'Add Needs Item';
  document.getElementById('needsName').value=item?.name||'';
  setAmountInput('needsAmount',item?item.amount:'');
  const sel=document.getElementById('needsCat');
  sel.innerHTML='<option value="">— No Category —</option>'+sortedCats().map(c=>`<option value="${c.id}" ${item?.catId===c.id?'selected':''}>${c.name}</option>`).join('');
  document.getElementById('needsModal').classList.add('open');
}
function closeNeedsModal(){document.getElementById('needsModal').classList.remove('open')}
function saveNeedsItem(){
  const name=document.getElementById('needsName').value.trim();
  const amount=parseAmount(document.getElementById('needsAmount').value);
  const catId=document.getElementById('needsCat').value;
  if(!name||!amount||isNaN(amount)){toast('Fill all fields','error');return;}
  if(editNeedsId){const i=S.needsItems.findIndex(n=>n.id===editNeedsId);S.needsItems[i]={...S.needsItems[i],name,amount,catId};}
  else S.needsItems.push({id:uid(),name,amount,catId,active:true});
  persist();closeNeedsModal();renderNeedsList();toast('Saved','success');
}
function deleteNeedsItem(id){
  const i=S.needsItems.findIndex(n=>n.id===id);if(i<0)return;
  const restore=spliceWithUndo('needsItems',i);
  persist();renderNeedsList();undoToast('Deleted',restore);
}
function toggleNeeds(id){
  const i=S.needsItems.findIndex(n=>n.id===id);S.needsItems[i].active=!S.needsItems[i].active;persist();renderNeedsList();
}
function renderNeedsList(){
  const el=document.getElementById('needsList');
  if(!S.needsItems.length){el.innerHTML='<p class="text-sm" style="padding:12px">No fixed needs items yet.</p>';return;}
  el.innerHTML=S.needsItems.map(n=>{
    const cat=n.catId?getCat(n.catId):null;
    return`<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--border)">
      <div class="gap-8">
        ${cat?`<i class="bi ${cat.icon}" style="color:${cat.color};font-size:15px"></i>`:'<i class="bi bi-pin-angle" style="color:var(--text3)"></i>'}
        <div><div style="font-weight:500;opacity:${n.active?1:0.5}">${n.name}</div>${cat?`<div class="text-xs">${cat.name}</div>`:''}</div>
      </div>
      <div class="gap-6">
        <span style="font-weight:600;opacity:${n.active?1:0.5}">${fmt(n.amount)}</span>
        <button class="btn btn-icon btn-sm" onclick="toggleNeeds('${n.id}')" title="${n.active?'Deactivate':'Activate'}">
          <i class="bi bi-${n.active?'toggle-on':'toggle-off'}" style="color:${n.active?'var(--accent)':'var(--text3)'}"></i>
        </button>
        <button class="btn btn-icon btn-sm" onclick="openNeedsModal('${n.id}')"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-icon btn-sm" onclick="deleteNeedsItem('${n.id}')"><i class="bi bi-trash3"></i></button>
      </div>
    </div>`;
  }).join('');
}

// WANTS
let editWantsId=null;
function openWantsModal(id){
  editWantsId=id||null;
  const item=id?S.wantsItems.find(w=>w.id===id):null;
  document.getElementById('wantsModalTitle').textContent=id?'Edit Wants Item':'Add Wants Item';
  document.getElementById('wantsName').value=item?.name||'';
  setAmountInput('wantsAmount',item?item.amount:'');
  const sel=document.getElementById('wantsCat');
  sel.innerHTML='<option value="">— No Category —</option>'+sortedCats().map(c=>`<option value="${c.id}" ${item?.catId===c.id?'selected':''}>${c.name}</option>`).join('');
  document.getElementById('wantsModal').classList.add('open');
}
function closeWantsModal(){document.getElementById('wantsModal').classList.remove('open')}
function saveWantsItem(){
  const name=document.getElementById('wantsName').value.trim();
  const amount=parseAmount(document.getElementById('wantsAmount').value);
  const catId=document.getElementById('wantsCat').value;
  if(!name||!amount||isNaN(amount)){toast('Fill all fields','error');return;}
  if(editWantsId){const i=S.wantsItems.findIndex(w=>w.id===editWantsId);S.wantsItems[i]={...S.wantsItems[i],name,amount,catId};}
  else S.wantsItems.push({id:uid(),name,amount,catId,active:true});
  persist();closeWantsModal();renderWantsList();toast('Saved','success');
}
function deleteWantsItem(id){
  const i=S.wantsItems.findIndex(w=>w.id===id);if(i<0)return;
  const restore=spliceWithUndo('wantsItems',i);
  persist();renderWantsList();undoToast('Deleted',restore);
}
function toggleWants(id){
  const i=S.wantsItems.findIndex(w=>w.id===id);S.wantsItems[i].active=!S.wantsItems[i].active;persist();renderWantsList();
}
function renderWantsList(){
  const el=document.getElementById('wantsList');
  if(!S.wantsItems.length){el.innerHTML='<p class="text-sm" style="padding:12px">No fixed wants items yet.</p>';return;}
  el.innerHTML=S.wantsItems.map(w=>{
    const cat=w.catId?getCat(w.catId):null;
    return`<div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--border)">
      <div class="gap-8">
        ${cat?`<i class="bi ${cat.icon}" style="color:${cat.color};font-size:15px"></i>`:'<i class="bi bi-pin-angle" style="color:var(--text3)"></i>'}
        <div><div style="font-weight:500;opacity:${w.active?1:0.5}">${w.name}</div>${cat?`<div class="text-xs">${cat.name}</div>`:''}</div>
      </div>
      <div class="gap-6">
        <span style="font-weight:600;opacity:${w.active?1:0.5}">${fmt(w.amount)}</span>
        <button class="btn btn-icon btn-sm" onclick="toggleWants('${w.id}')" title="${w.active?'Deactivate':'Activate'}">
          <i class="bi bi-${w.active?'toggle-on':'toggle-off'}" style="color:${w.active?'var(--accent)':'var(--text3)'}"></i>
        </button>
        <button class="btn btn-icon btn-sm" onclick="openWantsModal('${w.id}')"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-icon btn-sm" onclick="deleteWantsItem('${w.id}')"><i class="bi bi-trash3"></i></button>
      </div>
    </div>`;
  }).join('');
}

// ════════════════════════════════
//  BUDGET RULE SETTINGS
// ════════════════════════════════
function renderBudgetRulePanel(){
  const br=S.budgetRule||{needs:50,wants:30,savings:20};
  document.getElementById('brNeeds').value=br.needs;
  document.getElementById('brWants').value=br.wants;
  document.getElementById('brSavings').value=br.savings;
  validateBudgetRule();
}
function updateNeedsWantsPanelDesc(){
  const br=S.budgetRule||{needs:50,wants:30,savings:20};
  const nd=document.getElementById('needsPanelDesc');
  const wd=document.getElementById('wantsPanelDesc');
  if(nd)nd.textContent=`Auto-deducted from your ${br.needs}% Needs budget each month`;
  if(wd)wd.textContent=`Auto-deducted from your ${br.wants}% Wants budget each month`;
}
function validateBudgetRule(){
  const n=parseInt(document.getElementById('brNeeds').value)||0;
  const w=parseInt(document.getElementById('brWants').value)||0;
  const s=parseInt(document.getElementById('brSavings').value)||0;
  const total=n+w+s;
  const msgEl=document.getElementById('brValidationMsg');
  const saveBtn=document.getElementById('brSaveBtn');
  if(total===100){
    msgEl.innerHTML=`<span style="color:var(--green)"><i class="bi bi-check-circle-fill"></i> Total: ${total}% — Ready to save</span>`;
    if(saveBtn)saveBtn.disabled=false;
  } else {
    msgEl.innerHTML=`<span style="color:${total>100?'var(--red)':'var(--yellow)'}"><i class="bi bi-exclamation-triangle-fill"></i> Total: ${total}% — Must equal 100%</span>`;
    if(saveBtn)saveBtn.disabled=true;
  }
}
function onBudgetRuleInput(){validateBudgetRule();}
function saveBudgetRule(){
  const n=parseInt(document.getElementById('brNeeds').value)||0;
  const w=parseInt(document.getElementById('brWants').value)||0;
  const s=parseInt(document.getElementById('brSavings').value)||0;
  if(n+w+s!==100){toast('Percentages must total 100%','error');return;}
  S.budgetRule={needs:n,wants:w,savings:s};
  persist();
  updateNeedsWantsPanelDesc();
  toast('Budget Rule saved','success');
}
function resetBudgetRule(){
  S.budgetRule={needs:50,wants:30,savings:20};
  persist();
  renderBudgetRulePanel();
  updateNeedsWantsPanelDesc();
  toast('Reset to 50/30/20','success');
}

// ════════════════════════════════
//  DATA MANAGEMENT
// ════════════════════════════════
// Backup: iPhone Share sheet (Save to Files / iCloud / Messenger) when available, else a download
// Always the same name, so iOS Files offers "Replace" instead of piling up dated copies
const BACKUP_FILE_NAME='jns-budget-backup.json';
// What goes into a backup file: the state plus a _backup info block (never stored in S itself)
function backupPayload(){
  return{...S,_backup:{app:'JNS Budget',exportedAt:getNow().toISOString(),txCount:S.transactions.length,catCount:S.categories.length,goalCount:(S.goals||[]).length}};
}
async function exportData(){
  const json=JSON.stringify(backupPayload(),null,2);
  const name=BACKUP_FILE_NAME;
  let file=null;
  try{file=new File([json],name,{type:'application/json'});}catch(e){}
  if(file&&navigator.canShare&&navigator.canShare({files:[file]})){
    try{await navigator.share({files:[file],title:'JNS Budget backup'});markBackupDone();return;}
    catch(e){if(e&&e.name==='AbortError')return;} // user cancelled: save nothing, no error
  }
  const a=document.createElement('a');
  a.href='data:application/json;charset=utf-8,'+encodeURIComponent(json);
  a.download=name;a.click();
  markBackupDone();
}
function markBackupDone(silent){
  localStorage.setItem('jns_last_backup',getNow().toISOString());
  if(!silent)toast('Backup saved','success');
  renderBackupBanner();renderBackupStatus();
}
function backupAgeDays(){
  const t=localStorage.getItem('jns_last_backup');if(!t)return null;
  const d=new Date(t);if(isNaN(d))return null;
  return Math.max(0,Math.floor((getNow()-d)/864e5));
}
function renderBackupBanner(){
  const el=document.getElementById('backupBanner');if(!el)return;
  const age=backupAgeDays();
  const snooze=parseInt(localStorage.getItem('jns_backup_snooze')||'0',10);
  const show=S.transactions.length>0&&(age===null||age>7)&&!(snooze>getNow().getTime());
  if(!show){el.innerHTML='';return;}
  const msg=age===null?"You haven't backed up yet":`Last backup: ${age} day${age===1?'':'s'} ago`;
  el.innerHTML=`<div class="backup-banner">
    <i class="bi bi-shield-exclamation backup-banner-icon"></i>
    <div class="backup-banner-text"><strong>Back up your data</strong><span>${msg}</span></div>
    <div class="backup-banner-actions">
      <button class="btn btn-primary btn-sm" onclick="exportData()">Back up now</button>
      <button class="btn btn-ghost btn-sm" onclick="snoozeBackupReminder()">Later</button>
    </div>
  </div>`;
}
function snoozeBackupReminder(){
  localStorage.setItem('jns_backup_snooze',String(getNow().getTime()+864e5));
  renderBackupBanner();
}
function renderBackupStatus(){
  const el=document.getElementById('lastBackupInfo');if(!el)return;
  const t=localStorage.getItem('jns_last_backup');const d=t?new Date(t):null;
  el.innerHTML=`<i class="bi bi-clock-history"></i> Last backup: <strong>${d&&!isNaN(d)?d.toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'Never'}</strong>`;
}
function importData(e){
  const input=e.target,file=input.files&&input.files[0];
  input.value=''; // so picking the same file again still fires "change"
  if(!file)return;
  const r=new FileReader();
  r.onload=ev=>{
    let imp;
    try{imp=JSON.parse(ev.target.result);if(!imp||typeof imp!=='object'||!Array.isArray(imp.transactions))throw 0;}
    catch{toast('Invalid backup file','error');return;}
    confirmImport(imp);
  };
  r.readAsText(file);
}
// When a transaction was created, from its uid() (base36 Date.now() + 5 random chars); 0 if unknown
function txCreatedAt(t){
  const u=Date.parse(t&&t.updatedAt);if(!isNaN(u))return u;
  const ms=parseInt(String(t&&t.id||'').slice(0,-5),36);
  return ms>1.5e12&&ms<Date.now()+3e10?ms:0;
}
// Preview what a restore does, warn about data that would be lost, replace S only after confirming
function restorePreview(imp){
  const info=imp._backup&&typeof imp._backup==='object'?imp._backup:null;
  const at=info&&info.exportedAt?new Date(info.exportedAt):null;
  const hasDate=!!(at&&!isNaN(at));
  const ids=new Set(imp.transactions.map(t=>t&&t.id));
  const missing=S.transactions.filter(t=>!ids.has(t.id)).length;
  const newest=S.transactions.reduce((m,t)=>Math.max(m,txCreatedAt(t)),0);
  const newerOnDevice=hasDate&&newest>at.getTime()+6e4; // this device changed after the backup was made
  const n=a=>Array.isArray(a)?a.length:0;
  const rows=[['Transactions',n(imp.transactions),n(S.transactions)],['Categories',n(imp.categories),n(S.categories)],['Goals',n(imp.goals),n(S.goals)]];
  const dt=d=>d.toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  const warns=[];
  if(missing)warns.push(`⚠ ${missing} transaction${missing===1?' on this device is':'s on this device are'} not in this backup and will be removed.`);
  if(newerOnDevice)warns.push(`⚠ This device has changes from ${dt(new Date(newest))}, after this backup was made.`);
  const html=`<div class="restore-date"><i class="bi bi-calendar-check"></i> ${hasDate?'Backup from <strong>'+esc(dt(at))+'</strong>':'<strong>Unknown date (older backup)</strong>'}</div>
    <table class="restore-table"><thead><tr><th></th><th>Backup</th><th>This device</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</tbody></table>
    ${warns.map(w=>`<div class="restore-warn">${esc(w)}</div>`).join('')}
    <p class="restore-note">Everything on this device will be replaced by the backup.</p>`;
  return{html,warn:warns.length>0,missing,newerOnDevice,hasDate};
}
async function confirmImport(imp){
  const p=restorePreview(imp);
  const ok=await confirmDialog({title:'Restore this backup?',html:p.html,okLabel:'Replace my data',icon:p.warn?'bi-exclamation-triangle-fill':'bi-arrow-counterclockwise',danger:p.warn});
  if(!ok)return;
  delete imp._backup;
  S=imp;normalizeState();persist();navigate('dashboard');toast('Data imported','success');
}
async function clearAllData(){
  const ok=await confirmDialog({title:'Delete all data?',message:'This permanently deletes every transaction, category, goal and setting stored on this device. It cannot be undone — export a backup first if you might need it.',okLabel:'Delete everything'});
  if(!ok)return;
  localStorage.clear();S=loadState();navigate('dashboard');toast('All data cleared');
}

// ════════════════════════════════
//  GOOGLE DRIVE SYNC
// ════════════════════════════════
const GDRIVE_FILE_NAME='jns-budget-cloud.json';
const GDRIVE_MIME='application/json';

function saveGdriveClientId(){
  const val=document.getElementById('gdriveClientId').value.trim();
  localStorage.setItem('jns_gdrive_client_id',val);
}
function toggleAutoSync(on){
  localStorage.setItem('jns_gdrive_autosync',on?'1':'0');
  toast('Auto-sync '+(on?'enabled':'disabled'),'success');
}

function renderGdriveUI(){
  const connected=!!gdriveToken;
  document.getElementById('gdriveSignInBtn').style.display=connected?'none':'';
  document.getElementById('gdriveSyncBtn').style.display=connected?'':'none';
  document.getElementById('gdriveRestoreBtn').style.display=connected?'':'none';
  document.getElementById('gdriveSignOutBtn').style.display=connected?'':'none';
  const statusEl=document.getElementById('gdriveSyncStatus');
  if(connected){
    statusEl.innerHTML=`<div style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;background:var(--green-soft);color:var(--green);border-radius:8px;font-size:13px;font-weight:600"><i class="bi bi-cloud-check-fill"></i> Connected to Google Drive</div>`;
  } else {
    statusEl.innerHTML=`<div style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;background:var(--surface2);color:var(--text3);border-radius:8px;font-size:13px"><i class="bi bi-cloud-slash"></i> Not connected</div>`;
  }
  // restore saved client id
  const savedId=localStorage.getItem('jns_gdrive_client_id')||'';
  const cidEl=document.getElementById('gdriveClientId');
  if(cidEl)cidEl.value=savedId;
  // restore autosync toggle
  const autoEl=document.getElementById('gdriveAutoSync');
  if(autoEl)autoEl.checked=localStorage.getItem('jns_gdrive_autosync')==='1';
}

function gdriveSignIn(){
  const clientId=document.getElementById('gdriveClientId')?.value.trim()||localStorage.getItem('jns_gdrive_client_id')||'';
  if(!clientId){
    toast('Enter your Google OAuth Client ID first','error');
    return;
  }
  if(typeof google==='undefined'||!google.accounts){
    toast('Google Sign-In not loaded. Check your internet connection.','error');
    return;
  }
  google.accounts.oauth2.initTokenClient({
    client_id:clientId,
    scope:'https://www.googleapis.com/auth/drive.appdata',
    callback:(resp)=>{
      if(resp.error){toast('Sign-in failed: '+resp.error,'error');return;}
      gdriveToken=resp.access_token;
      localStorage.setItem('jns_gdrive_token_hint','connected');
      renderGdriveUI();
      toast('Connected to Google Drive!','success');
    }
  }).requestAccessToken();
}

function gdriveSignOut(){
  if(gdriveToken&&typeof google!=='undefined'){
    google.accounts.oauth2.revoke(gdriveToken,()=>{});
  }
  gdriveToken=null;
  localStorage.removeItem('jns_gdrive_token_hint');
  renderGdriveUI();
  toast('Disconnected from Google Drive','info');
}

async function gdriveFindFile(){
  const r=await fetch('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name%3D%27'+encodeURIComponent(GDRIVE_FILE_NAME)+'%27&fields=files(id,name,modifiedTime)',{
    headers:{Authorization:'Bearer '+gdriveToken}
  });
  const data=await r.json();
  return data.files&&data.files.length?data.files[0]:null;
}

async function gdriveSyncNow(){
  if(!gdriveToken){toast('Connect Google Drive first','error');return;}
  const btn=document.getElementById('gdriveSyncBtn');
  btn.disabled=true;btn.innerHTML='<i class="bi bi-arrow-repeat spin"></i> Syncing...';
  try{
    const json=JSON.stringify(S,null,2);
    const existing=await gdriveFindFile();
    let url,method;
    if(existing){
      url=`https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`;
      method='PATCH';
    } else {
      // Create with metadata in appDataFolder
      const meta=new Blob([JSON.stringify({name:GDRIVE_FILE_NAME,parents:['appDataFolder']})],{type:'application/json'});
      const content=new Blob([json],{type:GDRIVE_MIME});
      const form=new FormData();
      form.append('metadata',meta);
      form.append('file',content);
      const cr=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',{
        method:'POST',headers:{Authorization:'Bearer '+gdriveToken},body:form
      });
      if(!cr.ok)throw new Error('Create failed');
      const now=new Date().toLocaleString();
      document.getElementById('gdriveSyncLog').innerHTML=`<i class="bi bi-check-circle" style="color:var(--green)"></i> Last synced: ${now}`;
      toast('Synced to Google Drive!','success');
      markBackupDone(true);
      btn.disabled=false;btn.innerHTML='<i class="bi bi-cloud-arrow-up"></i> Sync Now';
      return;
    }
    const r2=await fetch(url,{method,headers:{Authorization:'Bearer '+gdriveToken,'Content-Type':GDRIVE_MIME},body:json});
    if(!r2.ok)throw new Error('Upload failed');
    const now=new Date().toLocaleString();
    document.getElementById('gdriveSyncLog').innerHTML=`<i class="bi bi-check-circle" style="color:var(--green)"></i> Last synced: ${now}`;
    toast('Synced to Google Drive!','success');
    markBackupDone(true);
  }catch(e){
    toast('Sync failed: '+e.message,'error');
    document.getElementById('gdriveSyncLog').innerHTML=`<i class="bi bi-x-circle" style="color:var(--red)"></i> Sync failed: ${e.message}`;
  }
  btn.disabled=false;btn.innerHTML='<i class="bi bi-cloud-arrow-up"></i> Sync Now';
}

async function gdriveRestore(){
  if(!gdriveToken){toast('Connect Google Drive first','error');return;}
  const ok=await confirmDialog({title:'Restore from Google Drive?',message:'This will overwrite your current local data on this device with the copy saved in Google Drive.',okLabel:'Restore',icon:'bi-cloud-arrow-down-fill'});
  if(!ok)return;
  const btn=document.getElementById('gdriveRestoreBtn');
  btn.disabled=true;btn.innerHTML='<i class="bi bi-arrow-repeat spin"></i> Restoring...';
  try{
    const file=await gdriveFindFile();
    if(!file){toast('No backup found in Google Drive','error');btn.disabled=false;btn.innerHTML='<i class="bi bi-cloud-arrow-down"></i> Restore from Drive';return;}
    const r=await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,{
      headers:{Authorization:'Bearer '+gdriveToken}
    });
    const imp=await r.json();
    if(!imp.transactions)throw new Error('Invalid backup');
    S=imp;normalizeState();persist();navigate('dashboard');
    toast('Data restored from Google Drive!','success');
  }catch(e){
    toast('Restore failed: '+e.message,'error');
  }
  btn.disabled=false;btn.innerHTML='<i class="bi bi-cloud-arrow-down"></i> Restore from Drive';
}

// ════════════════════════════════
//  CUTOFF ROLLOVER
// ════════════════════════════════
let _pendingRollover=null;

function getRolloverCat(){
  // Find or create the Rollover category
  let cat=S.categories.find(c=>c._isRollover);
  if(!cat){
    cat={id:uid(),name:'Budget Rollover',color:'#8B5CF6',icon:'bi-arrow-repeat',_isRollover:true,type:'income'};
    S.categories.push(cat);
    persist();
  }
  return cat;
}

function checkCutoffRollover(){
  if(!S.cutoff?.enabled||!getCutoffDays().length)return;
  const now=getNow();
  const todayStr=now.toISOString().slice(0,10);
  const days=getCutoffDays();
  const todayDay=now.getDate();
  // Only trigger on cutoff days themselves
  if(!days.includes(todayDay)){
    // Only show this debug toast when a test date override is active
    if(_testDateOffset!==null){
      toast(`Rollover skipped — day ${todayDay} is not a cutoff day (${days.join(', ')})`, 'error');
    }
    return;
  }
  // Find the period that just ENDED — it ends the day before today (the cutoff day)
  const yesterday=new Date(now);yesterday.setDate(now.getDate()-1);
  const prevPeriod=getCutoffPeriodFor(yesterday.toISOString().slice(0,10));
  if(!prevPeriod){
    toast('Rollover skipped — could not determine previous cutoff period','error');
    return;
  }
  // Check we haven't already processed this rollover
  const rolloverKey='jns_rollover_'+prevPeriod.start.toISOString().slice(0,10);
  const rolloverStatus=localStorage.getItem(rolloverKey);
  if(rolloverStatus==='1'){
    if(_testDateOffset!==null) toast('Rollover already confirmed for this period','info');
    return;
  }
  // If dismissed in the same real-calendar day (not test date), skip it silently.
  // But if a test date override is active, always re-show so testers can verify.
  if(rolloverStatus==='dismissed'&&_testDateOffset===null)return;
  // Calculate remaining balance from previous period
  const prevTxs=getCutoffPeriodTxs(prevPeriod);
  const prevIncome=prevTxs.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const prevExpenses=prevTxs.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  const remaining=prevIncome-prevExpenses;
  if(remaining<=0){
    toast(
      remaining===0
        ? 'No rollover — previous period ended with ₱0.00 balance'
        : `No rollover — expenses exceeded income by ${fmt(Math.abs(remaining))} last period`,
      'info'
    );
    return;
  }
  _pendingRollover={remaining,prevPeriod,rolloverKey,todayStr};
  // Show confirmation modal
  const body=document.getElementById('rolloverModalBody');
  if(body){
    const incomeLines=prevTxs.filter(t=>t.type==='income').map(t=>`<div style="display:flex;justify-content:space-between"><span>${t.desc}</span><span style="color:var(--green);font-weight:600">${fmt(t.amount)}</span></div>`).join('');
    const expenseTotal=fmt(prevExpenses);
    body.innerHTML=`
      <div style="background:var(--accent-soft);border-radius:10px;padding:14px 16px;margin-bottom:16px;display:flex;align-items:center;gap:14px">
        <i class="bi bi-piggy-bank" style="font-size:28px;color:var(--accent);flex-shrink:0"></i>
        <div>
          <div style="font-weight:700;font-size:16px;color:var(--accent)">${fmt(remaining)}</div>
          <div style="font-size:12px;color:var(--text3);margin-top:2px">Unspent balance from ${fmtCutoffPeriod(prevPeriod)}</div>
        </div>
      </div>
      <div style="font-size:12.5px;background:var(--surface2);border-radius:8px;padding:10px 14px;margin-bottom:14px;display:flex;flex-direction:column;gap:4px">
        <div style="font-weight:600;margin-bottom:4px;color:var(--text2)">Period Summary</div>
        ${incomeLines||'<div style="color:var(--text3)">No income recorded in this period</div>'}
        <div style="border-top:1px solid var(--border);margin-top:6px;padding-top:6px;display:flex;justify-content:space-between"><span>Total Expenses</span><span style="color:var(--red);font-weight:600">−${expenseTotal}</span></div>
        <div style="display:flex;justify-content:space-between;font-weight:700"><span>Remaining</span><span style="color:var(--accent)">${fmt(remaining)}</span></div>
      </div>
      <p>Would you like to carry this over into the new period as a <strong style="color:#8B5CF6">Budget Rollover</strong> income entry? It will be recorded as today's date (${todayStr}).</p>
      <p style="margin-top:10px;font-size:12px;color:var(--text3)">You can always dismiss this and record it manually later.</p>`;
  }
  document.getElementById('rolloverModal').classList.add('open');
}

function confirmRollover(){
  if(!_pendingRollover)return;
  const{remaining,prevPeriod,rolloverKey,todayStr}=_pendingRollover;
  const cat=getRolloverCat();
  const tx={
    id:uid(),
    type:'income',
    amount:remaining,
    desc:`Budget Rollover — ${fmtCutoffPeriod(prevPeriod)}`,
    catId:cat.id,
    date:todayStr,
    _rollover:true
  };
  S.transactions.push(tx);
  persist();
  localStorage.setItem(rolloverKey,'1');
  _pendingRollover=null;
  closeRolloverModal();
  renderDashboard();
  renderTransactions();
  toast(`${fmt(remaining)} rolled over to new period`,'success');
}

function closeRolloverModal(){
  if(_pendingRollover){
    // Mark as dismissed so we don't show again today
    localStorage.setItem(_pendingRollover.rolloverKey,'dismissed');
    _pendingRollover=null;
  }
  document.getElementById('rolloverModal').classList.remove('open');
}

// ════════════════════════════════
//  INIT
// ════════════════════════════════
// Ask the browser to keep our storage (helps stop iOS from evicting data). Console only.
if(navigator.storage&&navigator.storage.persist){
  navigator.storage.persist().then(r=>console.log('Persistent storage:',r)).catch(()=>{});
}
applyDark();
initTxSwipe();
initDashFilters();
renderDashboard();
// Check for cutoff rollover after a short delay so the UI is ready
setTimeout(checkCutoffRollover,800);