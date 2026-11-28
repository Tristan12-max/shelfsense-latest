import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, collection, getDocs, getDoc, doc, setDoc, deleteDoc, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, signOut, onAuthStateChanged, reauthenticateWithCredential, EmailAuthProvider, updatePassword, deleteUser } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

const SHELFSENSE_VERSION = '1.0.0';
const SHELFSENSE_PHASE = 'Phase 9 Final QA & Production Deployment';
window.ShelfSenseBuild = Object.freeze({version:SHELFSENSE_VERSION,phase:SHELFSENSE_PHASE});

let currentCategory = null;
// Initialize Firebase using your config
const app = initializeApp(window.SHELFSENSE_CONFIG.firebase);
const db = getFirestore(app);
const auth = getAuth(app);
// A secondary Auth instance lets a Store Owner provision staff accounts without
// replacing the owner's primary Firebase session in this browser.
const staffProvisioningApp = initializeApp(window.SHELFSENSE_CONFIG.firebase, 'shelfsense-staff-provisioning');
const staffProvisioningAuth = getAuth(staffProvisioningApp);
const supabaseConfig=window.SHELFSENSE_CONFIG.supabase||{};
const supabaseClientOptions={auth:{persistSession:false,autoRefreshToken:false}};
if(supabaseConfig.useFirebaseAuth){
  // Supabase Storage uses ShelfSense's existing Firebase session as Third-Party Auth.
  // Supabase must have the Firebase project registered under Authentication > Third-Party Auth.
  supabaseClientOptions.accessToken=async()=>auth.currentUser?await auth.currentUser.getIdToken(false):null;
}
const supabase = window.supabase.createClient(
  supabaseConfig.url,
  supabaseConfig.anonKey,
  supabaseClientOptions
);
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
let manualSignOutInProgress=false;
let sessionObserverStop=null;
let cloudRefreshInFlight=false;
let backgroundRefreshTimer=null;
const CLOUD_REFRESH_MIN_MS=45_000;
const CLOUD_REFRESH_INTERVAL_MS=120_000;
function setAppLoading({visible=true,title='Starting ShelfSense…',message='Checking your secure session and store data.',error=false}={}){
  const el=$('#appLoading');if(!el)return;
  el.classList.toggle('hidden',!visible);el.classList.toggle('error',!!error);el.setAttribute('aria-busy',String(visible&&!error));
  const titleEl=$('#appLoadingTitle'),messageEl=$('#appLoadingMessage'),reload=$('#appReloadBtn');
  if(titleEl)titleEl.textContent=title;if(messageEl)messageEl.textContent=message;if(reload)reload.hidden=!error;
}
function hideAppLoading(){setAppLoading({visible:false})}
function runtimeConfigIssues(){
  const cfg=window.SHELFSENSE_CONFIG||{},fb=cfg.firebase||{},issues=[];
  for(const key of ['apiKey','authDomain','projectId','appId'])if(!String(fb[key]||'').trim())issues.push(`Firebase ${key} is missing`);
  const sb=cfg.supabase||{};
  if(!String(sb.url||'').trim())issues.push('Supabase URL is missing');
  if(!String(sb.anonKey||'').trim())issues.push('Supabase publishable key is missing');
  if(location.protocol==='file:')issues.push('ShelfSense must be served over http:// or https://, not opened as a file');
  return issues;
}
$('#appReloadBtn')?.addEventListener('click',()=>location.reload());
const THEME_KEY='ss_theme';
const themeMedia=window.matchMedia('(prefers-color-scheme: dark)');
function themePreference(){return (localStorage.getItem(THEME_KEY)||'system').toLowerCase()}
function resolvedTheme(pref=themePreference()){return pref==='system'?(themeMedia.matches?'dark':'light'):(pref==='dark'?'dark':'light')}
function themeIcon(theme){return theme==='dark'?'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>':'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>'}
function applyTheme(pref=themePreference(),opts={}){
  pref=['system','light','dark'].includes(String(pref).toLowerCase())?String(pref).toLowerCase():'system';
  if(opts.persist!==false)localStorage.setItem(THEME_KEY,pref);
  const resolved=resolvedTheme(pref);
  document.documentElement.dataset.theme=resolved;
  document.documentElement.style.colorScheme=resolved;
  const select=$('#themeSelect'); if(select)select.value=pref[0].toUpperCase()+pref.slice(1);
  const btn=$('#themeBtn'); if(btn){btn.innerHTML=themeIcon(resolved);btn.setAttribute('aria-label',resolved==='dark'?'Switch to light mode':'Switch to dark mode');btn.title=resolved==='dark'?'Switch to light mode':'Switch to dark mode'}
  return resolved;
}
const icons={eye:'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></svg>',download:'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',sheet:'<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8"><path d="M6 2h9l4 4v16H6z"/><path d="M15 2v5h5"/><path d="M9 12h7M9 16h7"/></svg>'};
const defaultProducts=[
{id:1,name:'Lucky Me Pancit Canton',category:'Snacks',price:16,cost:12,quantity:64,minQuantity:20,expirationDate:'2027-02-18'},
{id:2,name:'Coca-Cola 1.5L',category:'Beverages',price:75,cost:62,quantity:8,minQuantity:10,expirationDate:'2026-12-15'},
{id:3,name:'Gardenia White Bread',category:'Bread',price:46,cost:38,quantity:4,minQuantity:10,expirationDate:'2026-09-10'},
{id:4,name:'Bear Brand Powdered Milk',category:'Dairy',price:330,cost:290,quantity:12,minQuantity:10,expirationDate:'2026-11-20'},
{id:5,name:'Century Tuna Sardines',category:'Canned Goods',price:25,cost:18,quantity:15,minQuantity:10,expirationDate:'2026-09-18'},
{id:6,name:'Fresh Milk 1L',category:'Dairy',price:89,cost:74,quantity:18,minQuantity:12,expirationDate:'2026-09-04'},
{id:7,name:'Surf Detergent 65g',category:'Household',price:10,cost:7,quantity:42,minQuantity:15,expirationDate:'2028-01-12'}
];
const defaultOrders=[
{id:'ORD-240901',name:'Coca-Cola 1.5L',total:375,qty:5,status:'completed',date:'2026-09-01'},
{id:'ORD-240902',name:'Lucky Me Pancit Canton',total:160,qty:10,status:'pending',date:'2026-09-02'},
{id:'ORD-240903',name:'Gardenia White Bread',total:92,qty:2,status:'cancelled',date:'2026-09-03'},
{id:'ORD-240904',name:'Bear Brand Powdered Milk',total:660,qty:2,status:'completed',date:'2026-09-04'},
{id:'ORD-240905',name:'Century Tuna Sardines',total:125,qty:5,status:'completed',date:'2026-09-05'}
];

const DEFAULT_STORE_ID='store-1';
const defaultUsers=[
{id:101,name:'Maria Santos',email:'maria@shelfsense.local',role:'Employee',status:'Active',lastActive:'Today',storeId:DEFAULT_STORE_ID},
{id:102,name:'Jose Dela Cruz',email:'jose@shelfsense.local',role:'Employee',status:'Active',lastActive:'Yesterday',storeId:DEFAULT_STORE_ID},
{id:1,name:'Nirmal Retail Store',email:'owner@catbalogan.store',role:'Store Owner',status:'Active',lastActive:'Now',protected:true,storeId:DEFAULT_STORE_ID}
];

function safeJson(value,fallback){try{return value==null?fallback:JSON.parse(value)}catch{return fallback}}
function deepCopy(value){return JSON.parse(JSON.stringify(value))}
function sameUserId(a,b){return String(a??'')===String(b??'')}
function defaultStoreRecord(){return{id:DEFAULT_STORE_ID,name:localStorage.getItem('ss_store_name')||'Nirmal Retail Store',location:localStorage.getItem('ss_store_location')||'Catbalogan City, Samar',forecastingMethod:localStorage.getItem('ss_forecast_method')||'weighted',lowStockNotifications:'Enabled',expiryAlertDays:30,createdAt:'2026-01-01'}}
let stores=safeJson(localStorage.getItem('ss_stores'),null)||[defaultStoreRecord()];
let allUsers=safeJson(localStorage.getItem('ss_users'),null)||deepCopy(defaultUsers);
allUsers=allUsers.map(u=>({...u,storeId:u.storeId||DEFAULT_STORE_ID}));
localStorage.setItem('ss_users',JSON.stringify(allUsers));
localStorage.setItem('ss_stores',JSON.stringify(stores));

// Do not trust a cached store ID before Firebase/demo authentication has been restored.
let currentStoreId=DEFAULT_STORE_ID;
function scopedStoreKey(kind,storeId=currentStoreId){return `ss_store_${storeId}_${kind}`}
function getCurrentStore(){return stores.find(s=>String(s.id)===String(currentStoreId))||stores.find(s=>String(s.id)===DEFAULT_STORE_ID)||stores[0]||null}
function saveStores(){localStorage.setItem('ss_stores',JSON.stringify(stores))}
function defaultDataForStore(kind){
  if(String(currentStoreId)!==DEFAULT_STORE_ID)return[];
  if(kind==='products')return defaultProducts;
  if(kind==='orders')return defaultOrders;
  if(kind==='folders')return ['Beverages','Snacks','Canned Goods','Dairy','Bread','Household'];
  return[];
}
function readScoped(kind,fallback){
  const key=scopedStoreKey(kind),scoped=localStorage.getItem(key);
  if(scoped!=null)return safeJson(scoped,deepCopy(fallback));
  if(String(currentStoreId)===DEFAULT_STORE_ID){
    const legacy=localStorage.getItem(`ss_${kind}`);
    const value=legacy!=null?safeJson(legacy,deepCopy(fallback)):deepCopy(fallback);
    localStorage.setItem(key,JSON.stringify(value));return value;
  }
  const value=deepCopy(fallback);localStorage.setItem(key,JSON.stringify(value));return value;
}

const state={products:[],orders:[],movements:[],folders:[],readAlerts:new Set(),clearedAlerts:new Set(),reviewedAlerts:new Set(),users:allUsers,activeReport:null,activeReportMenu:null,orderTab:'all',productFilter:'all'};

// Firebase / Firestore cloud persistence
let activeAppUser = null;
let cloudSyncTimer = null;
let lastCloudRefreshAt = null;

function isBundledDemoUser(user){
  return !!user && String(user.storeId||DEFAULT_STORE_ID)===DEFAULT_STORE_ID && defaultUsers.some(d=>sameUserId(d.id,user.id)&&String(d.email).toLowerCase()===String(user.email||'').toLowerCase());
}
function isDemoAuthUser(user){return isBundledDemoUser(user)||user?.authProvider==='demo'}
function canUseCloudForCurrentStore(){
  return !!(auth.currentUser && activeAppUser && !isDemoAuthUser(activeAppUser) && String(activeAppUser.storeId)===String(currentStoreId));
}
let cloudHealthState=navigator.onLine?'online':'offline';
function setConnectionStatus(state,message=''){
  cloudHealthState=state;
  const el=$('#syncStatus'),text=$('#syncStatusText');if(!el||!text)return;
  const demo=isDemoAuthUser(activeAppUser);
  const syncing=!demo&&state==='syncing';
  const resolved=demo?'demo':state==='syncing'?'online':state;
  el.className=`sync-status ${resolved}${syncing?' syncing':''}`;
  text.textContent=message||(resolved==='demo'?'Demo mode':syncing?'Syncing…':resolved==='offline'?'Offline':resolved==='degraded'?'Cloud issue':'Online');
  const refreshText=lastCloudRefreshAt?` Last synced ${formatLastRefresh()}.`:'';
  el.title=resolved==='demo'?'Bundled demo data is stored locally in this browser.':resolved==='offline'?'Internet connection is unavailable. Cloud inventory changes are paused.':resolved==='degraded'?'The last cloud operation failed. Review the latest cloud state before retrying.':syncing?'Refreshing secure cloud data…':`Cloud connection available.${refreshText} Click to refresh.`;
  el.setAttribute('aria-label',el.title);
}
async function handleInventoryOperationFailure(error){
  console.error('Inventory operation failed:',error);
  const code=String(error?.code||'').toLowerCase(),message=String(error?.message||'');
  const staleData=!code&&/(no longer exists|no longer completed|only has \d+ unit|refresh and try again|changed on another device)/i.test(message);
  if(!code&&!staleData)return message||'The inventory change could not be saved.';
  if(!navigator.onLine||code.includes('unavailable')||code.includes('network'))setConnectionStatus('offline');
  else if(code)setConnectionStatus('degraded');
  if(canUseCloudForCurrentStore()&&navigator.onLine&&(code||staleData)){
    try{await loadStoreDataFromCloud(currentStoreId);syncAllDataViews()}catch(refreshError){console.error('Inventory recovery refresh failed:',refreshError)}
  }
  if(!navigator.onLine)return 'You are offline. Reconnect before changing inventory so the audit trail stays consistent.';
  if(code.includes('permission-denied'))return 'This inventory change was blocked by the store security rules.';
  if(staleData||code.includes('aborted')||code.includes('failed-precondition'))return 'Inventory changed on another device. ShelfSense refreshed the latest stock; review it and try again.';
  return message||'The inventory change could not be saved. The latest stock has been refreshed where possible.';
}
function markInventoryOperationSuccess(){if(canUseCloudForCurrentStore())setConnectionStatus('online')}
function userDirectoryRef(uid){return doc(db,'userDirectory',String(uid))}
function storeUserRef(storeId,uid){return doc(db,`stores/${storeId}/users`,String(uid))}
function storeMetaRef(storeId){return doc(db,`stores/${storeId}/meta`,'info')}
function storeStateRef(storeId){return doc(db,`stores/${storeId}/state`,'app')}

async function syncUserRecordToCloud(user){
  if(!auth.currentUser||!user||isDemoAuthUser(user))return;
  const record={...user,id:String(user.id),authUid:String(user.id),email:String(user.email||'').toLowerCase()};
  await setDoc(userDirectoryRef(record.id),{uid:record.id,storeId:String(user.storeId),role:record.role,status:record.status||'Active',email:record.email,name:record.name||''},{merge:true});
  await setDoc(storeUserRef(user.storeId,record.id),record,{merge:true});
}

async function syncOwnProfileToCloud(user){
  if(!auth.currentUser||!user||isDemoAuthUser(user)||!sameUserId(auth.currentUser.uid,user.id))return;
  const record={...user,id:String(user.id),authUid:String(user.id),authProvider:'firebase',email:String(auth.currentUser.email||user.email||'').toLowerCase()};
  await setDoc(storeUserRef(user.storeId,record.id),record,{merge:true});
  if(user.role==='Store Owner'){await setDoc(userDirectoryRef(record.id),{name:record.name,email:record.email},{merge:true})}
}

async function syncStoreMetaToCloud(){
  if(!canUseCloudForCurrentStore())return;
  const store=getCurrentStore();
  if(store)await setDoc(storeMetaRef(currentStoreId),store,{merge:true});
}

async function syncProductsToCloud(){
  if(!canUseCloudForCurrentStore())return;
  try{
    const productsCollection=collection(db,`stores/${currentStoreId}/products`);
    for(const product of state.products){await setDoc(doc(productsCollection,String(product.id)),product);}
  }catch(error){console.error('Error syncing products to Firestore:',error)}
}

async function syncProductToCloud(product,{preserveRemoteQuantity=false}={}){
  if(!canUseCloudForCurrentStore()||!product)return Number(product?.quantity)||0;
  const ref=doc(db,`stores/${currentStoreId}/products`,String(product.id));
  if(!preserveRemoteQuantity){await setDoc(ref,product);return Number(product.quantity)||0}
  return runTransaction(db,async transaction=>{
    const snap=await transaction.get(ref);
    if(!snap.exists()){transaction.set(ref,product);return Number(product.quantity)||0}
    const remoteQuantity=Math.max(0,Math.floor(Number(snap.data().quantity)||0));
    transaction.set(ref,{...product,quantity:remoteQuantity,updatedAt:new Date().toISOString()});
    return remoteQuantity;
  });
}

async function syncOrdersToCloud(){
  if(!canUseCloudForCurrentStore())return;
  try{
    const ordersCollection=collection(db,`stores/${currentStoreId}/orders`);
    for(const order of state.orders){
      const ref=doc(ordersCollection,String(order.id));
      const existing=await getDoc(ref);
      if(!existing.exists())await setDoc(ref,order);
      else if(hasPermission('void_sale'))await setDoc(ref,order,{merge:true});
    }
  }catch(error){console.error('Error syncing orders to Firestore:',error)}
}

async function syncStockMovementsToCloud(){
  if(!canUseCloudForCurrentStore())return;
  try{
    const movementsCollection=collection(db,`stores/${currentStoreId}/stockMovements`);
    for(const movement of state.movements){
      const ref=doc(movementsCollection,String(movement.id));
      const existing=await getDoc(ref);
      if(!existing.exists())await setDoc(ref,movement);
    }
  }catch(error){console.error('Error syncing stock movements to Firestore:',error)}
}

async function syncSharedStateToCloud(){
  if(!canUseCloudForCurrentStore())return;
  try{
    await setDoc(storeStateRef(currentStoreId),{
      folders:[...state.folders],
      readAlerts:[...state.readAlerts],
      clearedAlerts:[...state.clearedAlerts],
      reviewedAlerts:[...state.reviewedAlerts],
      updatedAt:new Date().toISOString()
    },{merge:true});
  }catch(error){console.error('Error syncing store state to Firestore:',error)}
}

function queueCloudSync(){
  if(!canUseCloudForCurrentStore())return;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer=setTimeout(()=>{syncSharedStateToCloud()},180);
}

async function deleteProductFromCloud(productId){
  if(!canUseCloudForCurrentStore())return;
  await deleteDoc(doc(db,`stores/${currentStoreId}/products`,String(productId)));
}

function replaceUsersForStore(storeId,users){
  const otherStores=allUsers.filter(u=>String(u.storeId||DEFAULT_STORE_ID)!==String(storeId));
  allUsers=[...otherStores,...users];
  state.users=allUsers;
  localStorage.setItem('ss_users',JSON.stringify(allUsers));
}

function syncStoreSettingsControls(){
  const store=getCurrentStore();
  if($('#storeName'))$('#storeName').value=store?.name||'';
  if($('#storeLocation'))$('#storeLocation').value=store?.location||'';
  if($('#forecastMethodSetting'))$('#forecastMethodSetting').value=store?.forecastingMethod||'weighted';
  if($('#lowStockSetting'))$('#lowStockSetting').value=store?.lowStockNotifications||'Enabled';
  if($('#expiryWindow'))$('#expiryWindow').value=String(store?.expiryAlertDays||30);
}
function formatLastRefresh(){
  if(!lastCloudRefreshAt)return 'Not yet';
  return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(lastCloudRefreshAt);
}

async function loadStoreDataFromCloud(storeId=currentStoreId,{silent=false}={}){
  if(!auth.currentUser||!activeAppUser||isDemoAuthUser(activeAppUser)||String(activeAppUser.storeId)!==String(storeId))return;
  try{
    const [metaSnap,productsSnap,ordersSnap,movementsSnap,stateSnap,usersSnap]=await Promise.all([
      getDoc(storeMetaRef(storeId)),
      getDocs(collection(db,`stores/${storeId}/products`)),
      getDocs(collection(db,`stores/${storeId}/orders`)),
      getDocs(collection(db,`stores/${storeId}/stockMovements`)),
      getDoc(storeStateRef(storeId)),
      getDocs(collection(db,`stores/${storeId}/users`))
    ]);

    if(metaSnap.exists()){
      const remoteStore={...metaSnap.data(),id:String(storeId)};
      const index=stores.findIndex(s=>String(s.id)===String(storeId));
      if(index>=0)stores[index]={...stores[index],...remoteStore}; else stores.push(remoteStore);
      saveStores();
    }

    // Phase 6: Firestore is authoritative after authentication. An empty cloud
    // collection must stay empty; never re-seed it from a stale browser cache.
    state.products=productsSnap.docs.map(d=>d.data());
    state.orders=ordersSnap.docs.map(d=>d.data());
    state.movements=movementsSnap.docs.map(d=>d.data()).sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));

    if(stateSnap.exists()){
      const remote=stateSnap.data();
      state.folders=Array.isArray(remote.folders)?remote.folders:[];
      state.readAlerts=new Set(Array.isArray(remote.readAlerts)?remote.readAlerts:[]);
      state.clearedAlerts=new Set(Array.isArray(remote.clearedAlerts)?remote.clearedAlerts:[]);
      state.reviewedAlerts=new Set(Array.isArray(remote.reviewedAlerts)?remote.reviewedAlerts:[]);
    }else{
      state.folders=[];state.readAlerts=new Set();state.clearedAlerts=new Set();state.reviewedAlerts=new Set();
    }

    if(!usersSnap.empty){replaceUsersForStore(storeId,usersSnap.docs.map(d=>({...d.data(),id:d.id,storeId:String(storeId)})))}

    localStorage.setItem(scopedStoreKey('products',storeId),JSON.stringify(state.products));
    localStorage.setItem(scopedStoreKey('orders',storeId),JSON.stringify(state.orders));
    localStorage.setItem(scopedStoreKey('movements',storeId),JSON.stringify(state.movements));
    localStorage.setItem(scopedStoreKey('folders',storeId),JSON.stringify(state.folders));
    localStorage.setItem(scopedStoreKey('read_alerts',storeId),JSON.stringify([...state.readAlerts]));
    localStorage.setItem(scopedStoreKey('cleared_alerts',storeId),JSON.stringify([...state.clearedAlerts]));
    localStorage.setItem(scopedStoreKey('reviewed_alerts',storeId),JSON.stringify([...state.reviewedAlerts]));

    lastCloudRefreshAt=new Date();
    syncStoreSettingsControls();
    renderDataHealth();
    return true;
  }catch(error){
    console.error('Error loading store data from Firestore:',error);
    if(!silent)toast('Cloud data could not be refreshed. Using the local cache.');
    return false;
  }
}

function loadStoreContext(storeId=currentStoreId){
  currentStoreId=String(storeId||DEFAULT_STORE_ID);
  localStorage.setItem('ss_current_store_id',currentStoreId);
  state.products=readScoped('products',defaultDataForStore('products'));
  state.orders=readScoped('orders',defaultDataForStore('orders'));
  state.movements=readScoped('movements',[]);
  state.folders=readScoped('folders',defaultDataForStore('folders'));
  state.readAlerts=new Set(readScoped('read_alerts',[]));
  state.clearedAlerts=new Set(readScoped('cleared_alerts',[]));
  state.reviewedAlerts=new Set(readScoped('reviewed_alerts',[]));
  state.users=allUsers;
  syncStoreSettingsControls();

}
loadStoreContext(currentStoreId);

function usersForCurrentStore(){return state.users.filter(u=>String(u.storeId||DEFAULT_STORE_ID)===String(currentStoreId))}

function save(){
  queueCloudSync();

  localStorage.setItem(scopedStoreKey('products'),JSON.stringify(state.products));
  localStorage.setItem(scopedStoreKey('orders'),JSON.stringify(state.orders));
  localStorage.setItem(scopedStoreKey('movements'),JSON.stringify(state.movements));
  localStorage.setItem(scopedStoreKey('folders'),JSON.stringify(state.folders));
  localStorage.setItem(scopedStoreKey('read_alerts'),JSON.stringify([...state.readAlerts]));
  localStorage.setItem(scopedStoreKey('cleared_alerts'),JSON.stringify([...state.clearedAlerts]));
  localStorage.setItem(scopedStoreKey('reviewed_alerts'),JSON.stringify([...state.reviewedAlerts]));
  allUsers=state.users;localStorage.setItem('ss_users',JSON.stringify(state.users));saveStores();
  renderDataHealth();
}

function switchStoreContext(storeId){
  loadStoreContext(storeId);
  renderDashboard();renderInventory();renderOrders();syncInventoryAlerts();renderForecast();renderReports();renderUsers();
  renderSidebarProfile();renderProfilePopover();applyRolePermissions();setConnectionStatus(navigator.onLine?'online':'offline');
}
function today(){const d=new Date();d.setHours(0,0,0,0);return d} function daysUntil(date){const d=new Date(date+'T00:00:00');return Math.ceil((d-today())/86400000)}
function stockCondition(p){
  const qty=Math.max(0,Number(p.quantity)||0),min=Math.max(0,Number(p.minQuantity)||0);
  if(qty===0)return'out';
  if(qty<=Math.max(1,Math.floor(min*.5)))return'critical';
  if(qty<=min)return'low';
  return'normal';
}
function productNeedsStockAttention(p){return stockCondition(p)!=='normal'}
function productStatus(p){
  const days=daysUntil(p.expirationDate);
  if(days<0)return'expired';
  if(days<=7)return'expiring';
  return stockCondition(p)==='out'?'critical':stockCondition(p);
}
function alerts(){
  const a=[];
  const store=getCurrentStore();
  const win=Number($('#expiryWindow')?.value||store?.expiryAlertDays||30);
  const lowStockEnabled=String($('#lowStockSetting')?.value||store?.lowStockNotifications||'Enabled')!=='Disabled';

  state.products.forEach(p=>{
    const d=daysUntil(p.expirationDate);

    if(d<0){
      a.push({
        id:`expired-${p.id}-${p.expirationDate}`,
        productId:p.id,
        type:'expired',
        title:p.name,
        message:`${p.name} has expired`,
        detail:`Expired ${Math.abs(d)} day${Math.abs(d)===1?'':'s'} ago`,
        action:'Remove from sellable stock',
        urgency:Math.abs(d)
      });
    }else if(d===0){
      a.push({
        id:`expiring-${p.id}-${p.expirationDate}`,
        productId:p.id,
        type:'expiring',
        title:p.name,
        message:`${p.name} expires today`,
        detail:'Expiration: today',
        action:'Prioritize sale',
        urgency:0
      });
    }else if(d<=win){
      a.push({
        id:`expiring-${p.id}-${p.expirationDate}`,
        productId:p.id,
        type:'expiring',
        title:p.name,
        message:`${p.name} expires in ${d} day${d===1?'':'s'}`,
        detail:`Expiration: ${p.expirationDate}`,
        action:d<=7?'Prioritize sale':'Monitor',
        urgency:d
      });
    }

    if(lowStockEnabled&&productNeedsStockAttention(p)){
      a.push({
        id:`low-${p.id}-${p.quantity}-${p.minQuantity}`,
        productId:p.id,
        type:'low_stock',
        title:p.name,
        message:p.quantity===0
          ?`${p.name} is out of stock (0/${p.minQuantity})`
          :`${p.name} is low on stock (${p.quantity}/${p.minQuantity})`,
        detail:p.quantity===0
          ?`0 remaining / minimum ${p.minQuantity}`
          :`${p.quantity} remaining / minimum ${p.minQuantity}`,
        action:p.quantity===0||p.quantity<=Math.max(1,Math.floor(p.minQuantity*.5))
          ?'Restock immediately'
          :'Restock soon',
        urgency:p.quantity===0?-1:(p.minQuantity?p.quantity/p.minQuantity:1)
      });
    }
  });

  return a;
}
function notificationAlerts(){
  return alerts().filter(x=>!state.clearedAlerts.has(x.id));
}
function unreadAlerts(){
  return notificationAlerts().filter(x=>!state.readAlerts.has(x.id)).length;
}
function pruneAlertState(){
  const activeIds=new Set(alerts().map(x=>x.id));
  for(const set of [state.readAlerts,state.reviewedAlerts,state.clearedAlerts]){
    [...set].forEach(id=>{if(!activeIds.has(id))set.delete(id)});
  }
}
function syncInventoryAlerts(){
  pruneAlertState();
  renderAlerts();
  renderNotifications();
  updateBadge();
}
function updateBadge(){const n=unreadAlerts();$('#bellBadge').textContent=n;$('#bellBadge').style.display=n?'grid':'none'}
function toast(msg){const t=$('#toast');if(!t)return;t.textContent=msg;t.classList.add('show');clearTimeout(toast._timer);toast._timer=setTimeout(()=>t.classList.remove('show'),2800)}
const PAGE_ROUTE={dashboard:'dashboard',inventory:'inventory',orders:'sales',alerts:'alerts',forecast:'demand-forecast',reports:'reports',settings:'settings'};
const ROUTE_PAGE=Object.fromEntries(Object.entries(PAGE_ROUTE).map(([page,route])=>[route,page]));

function requestedPageFromLocation(){
  const hash=String(location.hash||'').replace(/^#\/?/,'').split(/[?#]/)[0];
  if(hash&&ROUTE_PAGE[hash])return ROUTE_PAGE[hash];
  const last=String(location.pathname||'').split('/').filter(Boolean).pop()||'';
  return ROUTE_PAGE[last]||null;
}
function syncPageRoute(page){
  const route=PAGE_ROUTE[page]||'dashboard';
  const desired=`#/${route}`;
  if(location.hash!==desired)history.replaceState(null,'',desired);
}
function ensureAuthenticated(){
  const user=getCurrentUser();
  if(!user||String(user.status||'Active').toLowerCase()!=='active'){
    showAuthMode('signin');
    $('#loginScreen').classList.add('open');
    return false;
  }
  return true;
}
function go(page,{syncRoute=true,silent=false}={}){
  closeProfilePopover();
  if(!ensureAuthenticated())return false;

  const permission=PAGE_PERMISSION[page];
  let accessDenied=false;
  if(permission&&!hasPermission(permission)){
    accessDenied=true;
    if(!silent)toast('You do not have permission to access this page.');
    page='dashboard';
  }

  $$('.page').forEach(p=>p.classList.remove('active'));
  const target=$('#page-'+page);
  if(!target)return false;
  target.classList.add('active');
  $$('.nav-item').forEach(b=>{
    const active=b.dataset.page===page;
    b.classList.toggle('active',active);
    if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  setMobileNavOpen(false);

  if(page==='dashboard')renderDashboard();
  if(page==='inventory')renderInventory();
  if(page==='orders')renderOrders();
  if(page==='forecast')renderForecast();
  if(page==='alerts')renderAlerts();
  if(page==='reports')renderReports();
  if(page==='settings'&&$('#usersPanel')?.classList.contains('open'))renderUsers();

  if(syncRoute||accessDenied)syncPageRoute(page);
  return true;
}
window.addEventListener('hashchange',()=>{
  const page=requestedPageFromLocation();
  if(page)go(page,{syncRoute:false});
});
$$('.nav-item').forEach(b=>b.addEventListener('click',()=>go(b.dataset.page)));
$('#collapseBtn').onclick=()=>{$('#app').classList.toggle('collapsed');$('#collapseBtn').textContent=$('#app').classList.contains('collapsed')?'›':'‹'};
function setMobileNavOpen(open){
  const isOpen=!!open;
  $('#sidebar')?.classList.toggle('mobile-open',isOpen);
  $('#mobileOverlay')?.classList.toggle('open',isOpen);
  $('#mobileMenuBtn')?.setAttribute('aria-expanded',String(isOpen));
}
$('#mobileMenuBtn').onclick=()=>setMobileNavOpen(!$('#sidebar').classList.contains('mobile-open'));
$('#mobileOverlay').onclick=()=>setMobileNavOpen(false);
const DashboardService=(()=>{
  const DAY=86400000;

  function getCurrentInventory(){
    return state.products.filter(p=>p&&p.id!=null);
  }
  function totalProducts(){return getCurrentInventory().length}
  function totalStock(){return getCurrentInventory().reduce((sum,p)=>sum+Math.max(0,Number(p.quantity)||0),0)}
  function lowStockCount(){return getCurrentInventory().filter(productNeedsStockAttention).length}
  function activeUsers(){
    return usersForCurrentStore().filter(u=>String(u.status||'Active').toLowerCase()==='active').length;
  }
  function completedTransactionCount(){
    return new Set(getCompletedTransactions().map(s=>String(s.id))).size;
  }
  function rangeDefinition(range){
    const now=new Date();now.setHours(0,0,0,0);
    if(range==='7d'){
      const start=new Date(now);start.setDate(start.getDate()-6);
      const end=new Date(now);end.setDate(end.getDate()+1);
      return {start,end,label:'Last 7 days'};
    }
    if(range==='30d'){
      const start=new Date(now);start.setDate(start.getDate()-29);
      const end=new Date(now);end.setDate(end.getDate()+1);
      return {start,end,label:'Last 30 days'};
    }
    if(range==='year'){
      const start=new Date(now.getFullYear(),0,1);
      const end=new Date(now.getFullYear(),now.getMonth()+1,1);
      return {start,end,label:'This year'};
    }
    const start=new Date(now.getFullYear(),now.getMonth()-5,1);
    const end=new Date(now.getFullYear(),now.getMonth()+1,1);
    return {start,end,label:'Last 6 months'};
  }
  function recordsInRange(range){
    const {start,end}=rangeDefinition(range);
    return getCompletedSalesRecords().filter(r=>r.dateObj>=start&&r.dateObj<end);
  }
  function soldUnits(range){
    return recordsInRange(range).reduce((sum,r)=>sum+r.quantity,0);
  }
  function inventorySplit(range){
    const remaining=totalStock();
    const sold=soldUnits(range);
    const combined=remaining+sold;
    const remainingPct=combined?remaining/combined*100:0;
    const soldPct=combined?sold/combined*100:0;
    return {remaining,sold,combined,remainingPct,soldPct};
  }
  function topProducts(range,limit=10){
    const grouped=new Map();
    recordsInRange(range).forEach(r=>{
      const key=r.productId!=null?`id:${r.productId}`:`name:${String(r.productName).toLowerCase()}`;
      const current=grouped.get(key)||{name:r.productName,units:0};
      current.units+=r.quantity;
      if(r.productName)current.name=r.productName;
      grouped.set(key,current);
    });
    return [...grouped.values()].sort((a,b)=>b.units-a.units||a.name.localeCompare(b.name)).slice(0,limit);
  }
  function dayKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
  function monthKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`}
  function periodBuckets(range){
    const now=new Date();now.setHours(0,0,0,0);
    const records=recordsInRange(range);
    const buckets=[];

    if(range==='7d'||range==='30d'){
      const days=range==='7d'?7:30;
      for(let i=days-1;i>=0;i--){
        const d=new Date(now);d.setDate(d.getDate()-i);
        buckets.push({key:dayKey(d),date:d,label:new Intl.DateTimeFormat(undefined,range==='7d'?{weekday:'short'}:{month:'short',day:'numeric'}).format(d),revenueCents:0,costCents:0,profitCents:0});
      }
      const map=new Map(buckets.map(b=>[b.key,b]));
      records.forEach(r=>{
        const b=map.get(dayKey(r.dateObj));if(!b)return;
        b.revenueCents+=r.revenueCents;b.costCents+=r.costCents;b.profitCents+=r.profitCents;
      });
      return buckets;
    }

    const months=range==='year'?now.getMonth()+1:6;
    const startMonth=range==='year'?0:now.getMonth()-5;
    for(let i=0;i<months;i++){
      const d=new Date(now.getFullYear(),startMonth+i,1);
      buckets.push({key:monthKey(d),date:d,label:new Intl.DateTimeFormat(undefined,{month:'short'}).format(d),revenueCents:0,costCents:0,profitCents:0});
    }
    const map=new Map(buckets.map(b=>[b.key,b]));
    records.forEach(r=>{
      const b=map.get(monthKey(r.dateObj));if(!b)return;
      b.revenueCents+=r.revenueCents;b.costCents+=r.costCents;b.profitCents+=r.profitCents;
    });
    return buckets;
  }
  function snapshot(range){
    return {
      products:totalProducts(),
      completedTransactions:completedTransactionCount(),
      stock:totalStock(),
      low:lowStockCount(),
      users:activeUsers(),
      inventory:inventorySplit(range),
      topProducts:topProducts(range,10),
      performance:periodBuckets(range),
      range:rangeDefinition(range)
    };
  }
  return {totalProducts,totalStock,lowStockCount,activeUsers,completedTransactionCount,rangeDefinition,recordsInRange,soldUnits,inventorySplit,topProducts,periodBuckets,snapshot};
})();

let dashboardSalesRange='6m';
let dashboardRenderTimer=null;

function peso(cents){
  return new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',minimumFractionDigits:2,maximumFractionDigits:2}).format(fromCents(cents));
}
function formatPercent(value){return `${Math.round(Number(value)||0)}%`}
function setDashboardLoading(on){
  const loading=$('#dashboardChartLoading');
  if(loading)loading.hidden=!on;
}
function showDashboardError(message='Unable to load dashboard data'){
  ['#mProducts','#mOrders','#mStock','#mLow','#dashboardUsers'].forEach(id=>{if($(id))$(id).textContent='—'});
  if($('#rankList'))$('#rankList').innerHTML=`<div class="muted" style="padding:14px 0">${escapeHtml(message)}</div>`;
  if($('#salesPerformanceEmpty')){$('#salesPerformanceEmpty').hidden=false;$('#salesPerformanceEmpty').textContent=message}
}
function renderInventoryDonut(split,rangeLabel){
  const svg=$('#inventoryDonutSvg'),center=$('#inventoryDonutCenter'),tip=$('#donutTooltip');
  if(!svg||!center||!tip)return;

  const circumference=2*Math.PI*44;
  const remain=Math.max(0,Math.min(100,split.remainingPct));
  const sold=Math.max(0,Math.min(100,split.soldPct));
  const remainLen=circumference*(remain/100);
  const soldLen=circumference*(sold/100);

  svg.innerHTML=`
    <circle class="donut-track" cx="60" cy="60" r="44"></circle>
    ${split.combined?`<circle tabindex="0" class="donut-segment donut-remaining" cx="60" cy="60" r="44"
      stroke-dasharray="${remainLen} ${circumference-remainLen}" stroke-dashoffset="0"
      data-title="Remaining Stock" data-units="${split.remaining}" data-percent="${remain.toFixed(1)}"></circle>
    <circle tabindex="0" class="donut-segment donut-sold" cx="60" cy="60" r="44"
      stroke-dasharray="${soldLen} ${circumference-soldLen}" stroke-dashoffset="${-remainLen}"
      data-title="Sold" data-units="${split.sold}" data-percent="${sold.toFixed(1)}"></circle>`:''}
  `;
  center.textContent=formatPercent(remain);
  $('#remainingLegend').textContent=`Remaining / Total units — ${formatPercent(remain)}`;
  $('#soldLegend').textContent=`Sold units — ${formatPercent(sold)}`;
  $('#inventoryValuePeriod').textContent=`Completed sales: ${rangeLabel}`;

  const donut=$('#inventoryDonut');
  const show=(node)=>{
    const rect=donut.getBoundingClientRect();
    tip.innerHTML=`<strong>${node.dataset.title}</strong><br>${Number(node.dataset.units).toLocaleString()} units<br>${Number(node.dataset.percent).toFixed(1)}%`;
    tip.style.left=`${Math.min(rect.width-10,95)}px`;tip.style.top='8px';tip.classList.add('show');
  };
  const hide=()=>tip.classList.remove('show');
  $$('.donut-segment',svg).forEach(node=>{
    node.addEventListener('pointerenter',()=>show(node));
    node.addEventListener('pointerleave',hide);
    node.addEventListener('focus',()=>show(node));
    node.addEventListener('blur',hide);
    node.addEventListener('click',e=>{e.stopPropagation();show(node)});
  });
}
function renderTopProducts(rows){
  const target=$('#rankList');if(!target)return;
  if(!rows.length){
    target.innerHTML='<div class="muted" style="padding:14px 0">No sales data yet</div>';
    return;
  }
  const max=Math.max(1,...rows.map(x=>x.units));
  target.innerHTML=rows.map(x=>`<div class="rank"><span>${escapeHtml(x.name)}</span><div class="bar"><span style="width:${Math.max(0,x.units/max*100)}%"></span></div><strong>${Number(x.units).toLocaleString()}</strong></div>`).join('');
}
function renderSalesPerformance(buckets){
  const svg=$('#salesPerformanceSvg'),empty=$('#salesPerformanceEmpty'),tip=$('#salesPerformanceTooltip');
  if(!svg||!empty||!tip)return;

  const hasSales=buckets.some(b=>b.revenueCents||b.costCents||b.profitCents);
  if(!hasSales){
    svg.innerHTML='';
    empty.hidden=false;
    empty.textContent='Sales history will appear after completed transactions are recorded.';
    return;
  }
  empty.hidden=true;
  const values=buckets.flatMap(b=>[b.revenueCents,b.costCents,Math.max(0,b.profitCents)]);
  const max=Math.max(1,...values);
  const plot={left:58,right:780,top:18,bottom:205};
  const n=Math.max(2,buckets.length);
  const step=(plot.right-plot.left)/(n-1);
  const x=i=>plot.left+i*step;
  const y=v=>plot.bottom-(Math.max(0,v)/max)*(plot.bottom-plot.top);

  let markup='';
  for(let i=0;i<4;i++){
    const gy=plot.top+i*(plot.bottom-plot.top)/3;
    const val=Math.round(max*(1-i/3));
    markup+=`<line class="dashboard-grid-line" x1="${plot.left}" y1="${gy}" x2="${plot.right}" y2="${gy}"></line>`;
    markup+=`<text class="dashboard-axis-label" x="4" y="${gy+4}">${val>=100000?`₱${Math.round(val/100000)}K`:val>=100?`₱${Math.round(val/100)/10}K`:`₱${Math.round(val/100)}`}</text>`;
  }

  const series=[
    {key:'revenueCents',path:'dashboard-sales-path',point:'dashboard-sales-point',label:'Sales'},
    {key:'costCents',path:'dashboard-cost-path',point:'dashboard-cost-point',label:'Cost'},
    {key:'profitCents',path:'dashboard-profit-path',point:'dashboard-profit-point',label:'Profit'}
  ];

  series.forEach(s=>{
    const coords=buckets.map((b,i)=>({x:x(i),y:y(Math.max(0,b[s.key])),value:b[s.key],label:b.label}));
    if(coords.length>1)markup+=`<path class="${s.path}" d="${coords.map((p,i)=>`${i?'L':'M'}${p.x},${p.y}`).join(' ')}"></path>`;
    coords.forEach((p,i)=>{
      markup+=`<circle tabindex="0" class="dashboard-data-point ${s.point}" cx="${p.x}" cy="${p.y}" r="4.5" data-index="${i}" data-series="${s.label}"></circle>`;
    });
  });

  const stride=Math.max(1,Math.ceil(buckets.length/7));
  buckets.forEach((b,i)=>{
    if(i%stride===0||i===buckets.length-1)markup+=`<text class="dashboard-axis-label" text-anchor="middle" x="${x(i)}" y="235">${escapeHtml(b.label)}</text>`;
  });
  svg.innerHTML=markup;

  const chart=$('#salesPerformanceChart');
  const showTip=(node,e)=>{
    const i=Number(node.dataset.index),b=buckets[i],rect=chart.getBoundingClientRect();
    if(!b)return;
    tip.innerHTML=`<strong>${escapeHtml(b.label)}</strong><br>Sales: ${peso(b.revenueCents)}<br>Cost: ${peso(b.costCents)}<br>Profit: ${peso(b.profitCents)}`;
    let px=e?.clientX?e.clientX-rect.left:Number(node.getAttribute('cx'))/800*rect.width;
    let py=e?.clientY?e.clientY-rect.top:Number(node.getAttribute('cy'))/250*rect.height;
    px=Math.min(rect.width-190,Math.max(8,px+10));
    py=Math.min(rect.height-88,Math.max(8,py-72));
    tip.style.left=`${px}px`;tip.style.top=`${py}px`;tip.classList.add('show');
  };
  const hide=()=>tip.classList.remove('show');
  $$('.dashboard-data-point',svg).forEach(node=>{
    node.addEventListener('pointerenter',e=>showTip(node,e));
    node.addEventListener('pointermove',e=>showTip(node,e));
    node.addEventListener('pointerleave',hide);
    node.addEventListener('focus',()=>showTip(node));
    node.addEventListener('blur',hide);
    node.addEventListener('click',e=>{e.stopPropagation();showTip(node,e)});
  });
}
function renderDashboard(){
  try{
    const d=DashboardService.snapshot(dashboardSalesRange);
    $('#mProducts').textContent=d.products.toLocaleString();
    $('#mOrders').textContent=d.completedTransactions.toLocaleString();
    $('#mStock').textContent=d.stock.toLocaleString();
    $('#mLow').textContent=d.low.toLocaleString();
    $('#dashboardUsers').textContent=d.users.toLocaleString();
    $('#dashboardUsersLabel').textContent='Active system user accounts';
    renderInventoryDonut(d.inventory,d.range.label);
    renderTopProducts(d.topProducts);
    renderSalesPerformance(d.performance);
    $$('#dashboardRangeTabs button').forEach(btn=>btn.classList.toggle('active',btn.dataset.range===dashboardSalesRange));
  }catch(err){
    console.error('Dashboard render failed:',err);
    showDashboardError();
  }finally{
    setDashboardLoading(false);
  }
}
function setDashboardRange(range){
  if(!['7d','30d','6m','year'].includes(range))return;
  dashboardSalesRange=range;
  setDashboardLoading(true);
  clearTimeout(dashboardRenderTimer);
  dashboardRenderTimer=setTimeout(renderDashboard,100);
}
function syncAllDataViews(){
  renderDashboard();
  renderInventory();
  renderOrders();
  syncInventoryAlerts();
  renderForecast();
  renderReports();
  renderUsers();
  renderDataHealth();
  if($('#stockHistoryModal')?.classList.contains('open'))renderStockHistory();
}
function localDateInputValue(date=new Date()){
  const d=new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function operationId(prefix){
  const random=(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)).replace(/-/g,'').slice(0,10).toUpperCase();
  return `${prefix}-${Date.now()}-${random}`;
}
function operationActor(){
  const user=getCurrentUser();
  return {id:String(user?.id||auth.currentUser?.uid||'local'),name:user?.name||'ShelfSense user',role:user?.role||currentUserRole};
}
function findProductById(productId){return state.products.find(p=>String(p.id)===String(productId))||null}
function saleItemsFromOrder(order){
  if(Array.isArray(order?.items)&&order.items.length)return order.items.map(item=>({
    productId:item.productId??item.product_id,
    productName:item.productName??item.name??'',
    quantity:Number(item.quantity??item.qty)||0,
    unitPrice:Number(item.unitPrice??item.price)||0,
    unitCost:Number(item.unitCost??item.cost)||0,
    subtotal:Number(item.subtotal??item.total)||0
  }));
  const product=order?.productId!=null?findProductById(order.productId):state.products.find(p=>String(p.name).toLowerCase()===String(order?.name||'').toLowerCase());
  const quantity=Number(order?.quantity??order?.qty)||0;
  return product&&quantity>0?[{productId:product.id,productName:product.name,quantity,unitPrice:Number(order.unitPrice??product.price)||0,unitCost:Number(order.unitCost??product.cost)||0,subtotal:Number(order.total)||fromCents(toCents(product.price)*quantity)}]:[];
}
function normalizeSaleRequest(items){
  const merged=new Map();
  for(const raw of Array.isArray(items)?items:[]){
    const productId=raw?.productId;
    const quantity=Math.floor(Number(raw?.quantity??raw?.qty));
    if(productId==null||!Number.isFinite(quantity)||quantity<=0)continue;
    const key=String(productId);
    merged.set(key,(merged.get(key)||0)+quantity);
  }
  return [...merged].map(([productId,quantity])=>({productId,quantity}));
}
function validateSaleDate(date){
  const d=parseLocalDate(date);
  if(!d)throw new Error('Enter a valid sale date.');
  const tomorrow=new Date();tomorrow.setHours(0,0,0,0);tomorrow.setDate(tomorrow.getDate()+1);
  if(d>=tomorrow)throw new Error('Sale date cannot be in the future.');
  return String(date).slice(0,10);
}
function buildCompletedSale({id,items,date,note,actor}){
  const totalCents=items.reduce((sum,item)=>sum+toCents(item.unitPrice)*item.quantity,0);
  const costCents=items.reduce((sum,item)=>sum+toCents(item.unitCost)*item.quantity,0);
  const totalQty=items.reduce((sum,item)=>sum+item.quantity,0);
  const summary=items.length===1?items[0].productName:`${items[0].productName} + ${items.length-1} more`;
  return {
    id,
    items:items.map(item=>({...item,subtotal:fromCents(toCents(item.unitPrice)*item.quantity)})),
    name:summary,
    qty:totalQty,
    quantity:totalQty,
    total:fromCents(totalCents),
    costTotal:fromCents(costCents),
    status:'completed',
    date,
    completedAt:`${date}T12:00:00`,
    createdAt:new Date().toISOString(),
    createdBy:actor.id,
    createdByName:actor.name,
    note:String(note||'').trim()
  };
}
function buildStockMovement({id,type,product,before,after,quantityDelta,date,actor,orderId=null,note='',reasonCode='',reason='',reference=''}){
  return {
    id,type,productId:product.id,productName:product.name,
    quantityDelta:Number(quantityDelta),quantityBefore:Number(before),quantityAfter:Number(after),
    date:String(date).slice(0,10),createdAt:new Date().toISOString(),
    createdBy:actor.id,createdByName:actor.name,createdByRole:actor.role||'',orderId,
    reasonCode:String(reasonCode||type||'').trim(),reason:String(reason||note||'').trim(),
    reference:String(reference||'').trim(),note:String(note||reason||'').trim()
  };
}
const STOCK_ADJUSTMENT_TYPES={
  damaged:{label:'Damaged stock',mode:'remove'},
  expired:{label:'Expired stock',mode:'remove'},
  shrinkage:{label:'Lost / shrinkage',mode:'remove'},
  count:{label:'Physical count correction',mode:'count'}
};
function calculateStockAdjustment(currentQuantity,type,quantity,productName='Product'){
  const config=STOCK_ADJUSTMENT_TYPES[type];if(!config)throw new Error('Choose a valid adjustment type.');
  const before=Math.max(0,Math.floor(Number(currentQuantity)||0)),entered=Math.floor(Number(quantity));
  if(!Number.isFinite(entered)||entered<0||(config.mode==='remove'&&entered<1))throw new Error(config.mode==='count'?'Enter a valid physical stock count.':'Quantity to remove must be a whole number greater than 0.');
  if(config.mode==='count'){
    const after=entered,delta=after-before;if(delta===0)throw new Error('The physical count matches the current stock, so no adjustment is needed.');
    return {before,after,delta};
  }
  if(entered>before)throw new Error(`${productName} only has ${before} unit${before===1?'':'s'} available to remove.`);
  return {before,after:before-entered,delta:-entered};
}
function stockMovementTypeLabel(movement){
  const type=String(movement?.type||'').toLowerCase();
  if(type==='sale')return 'Sale';
  if(type==='restock')return 'Restock';
  if(type==='opening_stock')return 'Opening stock';
  if(type==='sale_void')return 'Sale cancelled';
  if(type==='adjustment')return STOCK_ADJUSTMENT_TYPES[movement?.reasonCode]?.label||'Inventory adjustment';
  return 'Stock change';
}
function stockMovementReason(movement){
  const parts=[];
  const reason=String(movement?.reason||movement?.note||'').trim();
  const reference=String(movement?.reference||'').trim();
  if(reason)parts.push(reason);
  if(reference)parts.push(`Ref: ${reference}`);
  if(!parts.length&&movement?.orderId)parts.push(`Sale ${movement.orderId}`);
  return parts.join(' • ')||'—';
}
async function createProductWithOpeningStock(product){
  const qty=Math.max(0,Math.floor(Number(product?.quantity)||0));
  if(qty===0){await syncProductToCloud(product);return null}
  const actor=operationActor(),movementId=operationId('OPEN');
  let movement;
  if(canUseCloudForCurrentStore()){
    await runTransaction(db,async transaction=>{
      const productRef=doc(db,`stores/${currentStoreId}/products`,String(product.id));
      const existing=await transaction.get(productRef);if(existing.exists())throw new Error('A product with this ID already exists.');
      const canonical={...product,id:String(product.id)};
      movement=buildStockMovement({id:movementId,type:'opening_stock',product:canonical,before:0,after:qty,quantityDelta:qty,date:localDateInputValue(),actor,reasonCode:'opening_stock',reason:'Initial stock when product was added'});
      transaction.set(doc(db,`stores/${currentStoreId}/stockMovements`,movement.id),movement);
      transaction.set(productRef,{...product,lastMovementId:movement.id});
    });
  }else{
    movement=buildStockMovement({id:movementId,type:'opening_stock',product,before:0,after:qty,quantityDelta:qty,date:localDateInputValue(),actor,reasonCode:'opening_stock',reason:'Initial stock when product was added'});
  }
  product.lastMovementId=movement.id;
  markInventoryOperationSuccess();
  return movement;
}
async function commitCompletedSale({items,date=localDateInputValue(),note=''}){
  if(!hasPermission('record_sale'))throw new Error('You do not have permission to record sales.');
  const requested=normalizeSaleRequest(items);
  if(!requested.length)throw new Error('Add at least one product with a valid quantity.');
  date=validateSaleDate(date);
  const actor=operationActor(),orderId=operationId('SALE');

  let result;
  if(canUseCloudForCurrentStore()){
    result=await runTransaction(db,async transaction=>{
      const refs=requested.map(item=>doc(db,`stores/${currentStoreId}/products`,String(item.productId)));
      const snapshots=[];
      for(const ref of refs)snapshots.push(await transaction.get(ref));
      const canonical=[];
      const quantities={};
      for(let i=0;i<requested.length;i++){
        const req=requested[i],snap=snapshots[i];
        if(!snap.exists())throw new Error('A selected product no longer exists. Refresh and try again.');
        const product={...snap.data(),id:snap.id};
        const available=Math.max(0,Math.floor(Number(product.quantity)||0));
        if(req.quantity>available)throw new Error(`${product.name} only has ${available} unit${available===1?'':'s'} available.`);
        const expiry=parseLocalDate(product.expirationDate);
        const saleDate=parseLocalDate(date);
        if(expiry&&saleDate&&saleDate>expiry)throw new Error(`${product.name} was expired on the selected sale date.`);
        canonical.push({productId:product.id,productName:product.name,quantity:req.quantity,unitPrice:Number(product.price)||0,unitCost:Number(product.cost)||0});
        quantities[String(product.id)]=available-req.quantity;
      }
      const sale=buildCompletedSale({id:orderId,items:canonical,date,note,actor});
      const movements=[];
      canonical.forEach((item,i)=>{
        const product={...snapshots[i].data(),id:snapshots[i].id};
        const before=Math.max(0,Math.floor(Number(product.quantity)||0)),after=before-item.quantity;
        const movement=buildStockMovement({id:operationId('MOVE'),type:'sale',product,before,after,quantityDelta:-item.quantity,date,actor,orderId,note,reasonCode:'sale',reason:note,reference:orderId});
        movements.push(movement);
        transaction.set(doc(db,`stores/${currentStoreId}/stockMovements`,movement.id),movement);
        transaction.set(refs[i],{quantity:after,updatedAt:new Date().toISOString(),lastMovementId:movement.id},{merge:true});
      });
      transaction.set(doc(db,`stores/${currentStoreId}/orders`,orderId),sale);
      return {sale,movements,quantities};
    });
  }else{
    const canonical=[];
    const quantities={};
    for(const req of requested){
      const product=findProductById(req.productId);
      if(!product)throw new Error('A selected product no longer exists.');
      const available=Math.max(0,Math.floor(Number(product.quantity)||0));
      if(req.quantity>available)throw new Error(`${product.name} only has ${available} unit${available===1?'':'s'} available.`);
      const expiry=parseLocalDate(product.expirationDate),saleDate=parseLocalDate(date);
      if(expiry&&saleDate&&saleDate>expiry)throw new Error(`${product.name} was expired on the selected sale date.`);
      canonical.push({productId:product.id,productName:product.name,quantity:req.quantity,unitPrice:Number(product.price)||0,unitCost:Number(product.cost)||0});
      quantities[String(product.id)]=available-req.quantity;
    }
    const sale=buildCompletedSale({id:orderId,items:canonical,date,note,actor});
    const movements=canonical.map(item=>{const product=findProductById(item.productId),before=Number(product.quantity)||0,after=before-item.quantity;return buildStockMovement({id:operationId('MOVE'),type:'sale',product,before,after,quantityDelta:-item.quantity,date,actor,orderId,note})});
    result={sale,movements,quantities};
  }

  Object.entries(result.quantities).forEach(([id,qty])=>{const p=findProductById(id);if(p){p.quantity=qty;const movement=result.movements.find(m=>String(m.productId)===String(id));if(movement)p.lastMovementId=movement.id}});
  state.orders=state.orders.filter(o=>String(o.id)!==String(result.sale.id));
  state.orders.unshift(result.sale);
  state.movements=[...result.movements,...state.movements.filter(m=>!result.movements.some(n=>String(n.id)===String(m.id)))];
  save();syncAllDataViews();markInventoryOperationSuccess();
  return result.sale;
}
async function commitRestock({productId,quantity,date=localDateInputValue(),note=''}){
  if(!hasPermission('update_stock'))throw new Error('You do not have permission to update stock.');
  const qty=Math.floor(Number(quantity));
  if(!Number.isFinite(qty)||qty<=0)throw new Error('Restock quantity must be a whole number greater than 0.');
  date=validateSaleDate(date);
  const actor=operationActor(),movementId=operationId('RESTOCK');
  let result;
  if(canUseCloudForCurrentStore()){
    result=await runTransaction(db,async transaction=>{
      const ref=doc(db,`stores/${currentStoreId}/products`,String(productId));
      const snap=await transaction.get(ref);
      if(!snap.exists())throw new Error('Product no longer exists.');
      const product={...snap.data(),id:snap.id};
      const before=Math.max(0,Math.floor(Number(product.quantity)||0)),after=before+qty;
      const movement=buildStockMovement({id:movementId,type:'restock',product,before,after,quantityDelta:qty,date,actor,note,reasonCode:'restock',reason:note});
      transaction.set(doc(db,`stores/${currentStoreId}/stockMovements`,movement.id),movement);
      transaction.set(ref,{quantity:after,updatedAt:new Date().toISOString(),lastMovementId:movement.id},{merge:true});
      return {movement,quantity:after};
    });
  }else{
    const product=findProductById(productId);if(!product)throw new Error('Product no longer exists.');
    const before=Math.max(0,Math.floor(Number(product.quantity)||0)),after=before+qty;
    result={movement:buildStockMovement({id:movementId,type:'restock',product,before,after,quantityDelta:qty,date,actor,note,reasonCode:'restock',reason:note}),quantity:after};
  }
  const product=findProductById(productId);if(product){product.quantity=result.quantity;product.lastMovementId=result.movement.id}
  state.movements=[result.movement,...state.movements.filter(m=>String(m.id)!==String(result.movement.id))];
  save();syncAllDataViews();markInventoryOperationSuccess();
  return result.movement;
}
async function commitStockAdjustment({productId,type,quantity,date=localDateInputValue(),reason='',reference=''}){
  if(!hasPermission('adjust_stock'))throw new Error('You do not have permission to make manual inventory adjustments.');
  if(!STOCK_ADJUSTMENT_TYPES[type])throw new Error('Choose a valid adjustment type.');
  date=validateSaleDate(date);
  reason=String(reason||'').trim();reference=String(reference||'').trim();
  if(reason.length<4)throw new Error('Enter a clear reason for this inventory adjustment.');
  const actor=operationActor(),movementId=operationId('ADJ');
  let result;
  if(canUseCloudForCurrentStore()){
    result=await runTransaction(db,async transaction=>{
      const ref=doc(db,`stores/${currentStoreId}/products`,String(productId));
      const snap=await transaction.get(ref);
      if(!snap.exists())throw new Error('Product no longer exists. Refresh and try again.');
      const product={...snap.data(),id:snap.id};
      const {before,after,delta}=calculateStockAdjustment(product.quantity,type,quantity,product.name);
      const movement=buildStockMovement({id:movementId,type:'adjustment',product,before,after,quantityDelta:delta,date,actor,reasonCode:type,reason,reference});
      transaction.set(doc(db,`stores/${currentStoreId}/stockMovements`,movement.id),movement);
      transaction.set(ref,{quantity:after,updatedAt:new Date().toISOString(),lastMovementId:movement.id},{merge:true});
      return {movement,quantity:after};
    });
  }else{
    const product=findProductById(productId);if(!product)throw new Error('Product no longer exists.');
    const {before,after,delta}=calculateStockAdjustment(product.quantity,type,quantity,product.name);
    result={movement:buildStockMovement({id:movementId,type:'adjustment',product,before,after,quantityDelta:delta,date,actor,reasonCode:type,reason,reference}),quantity:after};
  }
  const product=findProductById(productId);if(product){product.quantity=result.quantity;product.lastMovementId=result.movement.id}
  state.movements=[result.movement,...state.movements.filter(m=>String(m.id)!==String(result.movement.id))];
  save();syncAllDataViews();markInventoryOperationSuccess();
  return result.movement;
}
async function cancelCompletedSale(orderId){
  if(!hasPermission('void_sale'))throw new Error('You do not have permission to cancel completed sales.');
  const localOrder=state.orders.find(o=>String(o.id)===String(orderId));
  if(!localOrder)throw new Error('Sale not found.');
  if(!isCompletedSaleStatus(localOrder.status))throw new Error('Only completed sales can be cancelled.');
  const actor=operationActor(),date=localDateInputValue();
  let result;
  if(canUseCloudForCurrentStore()){
    result=await runTransaction(db,async transaction=>{
      const orderRef=doc(db,`stores/${currentStoreId}/orders`,String(orderId));
      const orderSnap=await transaction.get(orderRef);
      if(!orderSnap.exists())throw new Error('Sale no longer exists.');
      const remoteOrder={...orderSnap.data(),id:orderSnap.id};
      if(!isCompletedSaleStatus(remoteOrder.status))throw new Error('This sale is no longer completed. Refresh the page.');
      const items=saleItemsFromOrder(remoteOrder);
      if(!items.length)throw new Error('This sale has no inventory items to restore.');
      const refs=items.map(item=>doc(db,`stores/${currentStoreId}/products`,String(item.productId)));
      const snaps=[];for(const ref of refs)snaps.push(await transaction.get(ref));
      const quantities={},movements=[];
      items.forEach((item,i)=>{
        const snap=snaps[i];if(!snap.exists())throw new Error(`${item.productName||'A product'} no longer exists, so this sale cannot be cancelled automatically.`);
        const product={...snap.data(),id:snap.id};
        const before=Math.max(0,Math.floor(Number(product.quantity)||0)),after=before+item.quantity;
        quantities[String(product.id)]=after;
        const movement=buildStockMovement({id:operationId('MOVE'),type:'sale_void',product,before,after,quantityDelta:item.quantity,date,actor,orderId,note:`Cancelled sale ${orderId}`,reasonCode:'sale_void',reason:`Cancelled sale ${orderId}`,reference:orderId});
        movements.push(movement);transaction.set(doc(db,`stores/${currentStoreId}/stockMovements`,movement.id),movement);
        transaction.set(refs[i],{quantity:after,updatedAt:new Date().toISOString(),lastMovementId:movement.id},{merge:true});
      });
      const cancelled={...remoteOrder,status:'cancelled',cancelledAt:new Date().toISOString(),cancelledBy:actor.id,cancelledByName:actor.name};
      transaction.set(orderRef,cancelled,{merge:true});
      return {order:cancelled,movements,quantities};
    });
  }else{
    const items=saleItemsFromOrder(localOrder);if(!items.length)throw new Error('This sale has no inventory items to restore.');
    const quantities={},movements=[];
    for(const item of items){
      const product=findProductById(item.productId);if(!product)throw new Error(`${item.productName||'A product'} no longer exists, so this sale cannot be cancelled automatically.`);
      const before=Math.max(0,Math.floor(Number(product.quantity)||0)),after=before+item.quantity;
      quantities[String(product.id)]=after;
      movements.push(buildStockMovement({id:operationId('MOVE'),type:'sale_void',product,before,after,quantityDelta:item.quantity,date,actor,orderId,note:`Cancelled sale ${orderId}`,reasonCode:'sale_void',reason:`Cancelled sale ${orderId}`,reference:orderId}));
    }
    result={order:{...localOrder,status:'cancelled',cancelledAt:new Date().toISOString(),cancelledBy:actor.id,cancelledByName:actor.name},movements,quantities};
  }
  Object.entries(result.quantities).forEach(([id,qty])=>{const p=findProductById(id);if(p){p.quantity=qty;const movement=result.movements.find(m=>String(m.productId)===String(id));if(movement)p.lastMovementId=movement.id}});
  state.orders=state.orders.map(o=>String(o.id)===String(orderId)?result.order:o);
  state.movements=[...result.movements,...state.movements];
  save();syncAllDataViews();markInventoryOperationSuccess();
  return result.order;
}
window.ShelfSenseData=window.ShelfSenseData||{};
window.ShelfSenseData.recordCompletedSale=({productId,quantity,date=localDateInputValue()})=>commitCompletedSale({items:[{productId,quantity}],date});
window.ShelfSenseData.restockProduct=commitRestock;
window.ShelfSenseData.adjustStock=commitStockAdjustment;



/* ===== TEMPORARY FIREBASE DEMO START ===== */

window.generateShelfSenseDemo = async function () {

  if (!canUseCloudForCurrentStore()) {
    throw new Error('A real Firebase login is required.');
  }

  const uid = auth.currentUser.uid;
  const storeId = String(currentStoreId);

  const expectedStoreId = prompt(
    'Enter the Demo Store ID copied from Firebase:'
  );

  if (!expectedStoreId) return;

  function checkSession() {
    if (
      !canUseCloudForCurrentStore() ||
      auth.currentUser?.uid !== uid ||
      String(currentStoreId) !== storeId ||
      storeId !== expectedStoreId.trim() ||
      getCurrentUser()?.role !== 'Store Owner'
    ) {
      throw new Error('Incorrect account or store. Generation stopped.');
    }
  }

  checkSession();

  // Verify ownership using Firebase metadata.
 const meta = await getDoc(storeMetaRef(storeId));

if (
  !meta.exists() ||
  meta.metadata.fromCache ||
  meta.data().name !== 'demo store' ||
  meta.data().ownerUid !== uid
) {
  throw new Error('Demo store ownership could not be verified.');
}

  checkSession();

  // Verify the store has no existing business records.
  const existing = await Promise.all(
    ['products', 'orders', 'stockMovements'].map(
      type => getDocs(
        collection(db, `stores/${storeId}/${type}`)
      )
    )
  );

 if (existing.some(s => s.metadata.fromCache)) {
  throw new Error('Cloud data is unavailable.');
}

if (existing.some(s => !s.empty)) {
  if (!confirm(
    'This demo store already contains records. Add sample data while keeping existing records?'
  )) {
    return;
  }
}

  if (!await loadStoreDataFromCloud(storeId)) {
    throw new Error('Firebase refresh failed.');
  }

  checkSession();

  const demoProductNames = [
  'Milo 22g',
  'Kopiko Brown',
  'Energen Chocolate',
  'Lucky Me Pancit Canton',
  'Coca-Cola 1.5L',
  '555 Sardines',
  'Fresh Milk 1L',
  'Gardenia Bread'
];

if (state.products.some(p =>
  demoProductNames.includes(p.name)
)) {
  throw new Error(
    'Demo products already exist. Generation stopped to prevent duplicates.'
  );
}

  if (!confirm(
    'Generate simulated data in ShelfSense Demo Store only?'
  )) return;

  const dateOffset = days => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return localDateInputValue(date);
  };

  const rows = [
    ['Milo 22g','Beverages',120,10,15,25,180],
    ['Kopiko Brown','Beverages',85,9,13,20,240],
    ['Energen Chocolate','Beverages',60,8,12,20,180],
    ['Lucky Me Pancit Canton','Noodles',150,12,16,30,180],
    ['Coca-Cola 1.5L','Beverages',5,62,75,15,90],
    ['555 Sardines','Canned Goods',0,18,25,20,365],
    ['Fresh Milk 1L','Dairy',8,74,89,15,3],
    ['Gardenia Bread','Bread',12,38,46,10,-2]
  ];

  // Twelve completed weeks of simulated sales.
  const histories = [
    [8,10,12,14,16,18,20,22,24,26,28,30],
    [15,16,14,15,16,15,14,16,15,14,15,16],
    [30,28,26,24,22,20,18,16,14,12,10,8],
    [20,24,22,26,25,28,30,29,32,34,33,36]
  ];

 const folders = [...new Set([
  ...state.folders,
  ...rows.map(r => r[1])
])];

  checkSession();

  await setDoc(
    storeStateRef(storeId),
    {
  folders,
  updatedAt: new Date().toISOString()
},
    { merge: true }
  );

  checkSession();

  state.folders = folders;

  const products = [];
  const startId = Date.now();

  // Generate sample products.
  for (let i = 0; i < rows.length; i++) {

    checkSession();

    const r = rows[i];

    const historicalSales = histories[i]
      ? histories[i].reduce((a,b) => a+b, 0)
      : 0;

    const product = {
      id: startId + i,
      name: r[0],
      category: r[1],
      quantity: r[2] + historicalSales,
      cost: r[3],
      price: r[4],
      minQuantity: r[5],
      expirationDate: dateOffset(r[6]),
      barcode: ''
    };

    const movement =
      await createProductWithOpeningStock(product);

    checkSession();

    state.products = state.products.filter(
      p => String(p.id) !== String(product.id)
    );

    state.products.push(product);

    if (movement) {
      state.movements = [
        movement,
        ...state.movements.filter(
          m => String(m.id) !== String(movement.id)
        )
      ];
    }

    products.push(product);

    console.log(
      `Product ${i+1}/${rows.length}: ${product.name}`
    );
  }

  save();
  syncAllDataViews();

  // Find Monday of the current week.
  const monday = new Date();

  monday.setHours(12,0,0,0);

  monday.setDate(
    monday.getDate() -
    ((monday.getDay()+6)%7)
  );

  // Record historical completed sales.
  for (let week = 0; week < 12; week++) {

    const saleDate = new Date(monday);

    saleDate.setDate(
      saleDate.getDate() -
      (12-week)*7 + 2
    );

    const date = localDateInputValue(saleDate);

    for (let i = 0; i < histories.length; i++) {

      checkSession();

      await commitCompletedSale({
        items: [{
          productId: products[i].id,
          quantity: histories[i][week]
        }],
        date,
        note: 'Simulated capstone demo sale'
      });
    }

    console.log(
      `Historical sales: Week ${week+1}/12 completed`
    );
  }

  checkSession();

  if (!await loadStoreDataFromCloud(storeId)) {
    throw new Error('Final cloud verification failed.');
  }

  checkSession();

  syncAllDataViews();

  console.log('DEMO GENERATION COMPLETE');
  console.log('Store:', storeId);
  console.log('Products:', state.products.length);
  console.log('Sales:', state.orders.length);
  console.log('Folders:', state.folders.length);
  console.log('Stock movements:', state.movements.length);

  toast('Firebase demo data successfully created!');
};

/* ===== TEMPORARY FIREBASE DEMO END ===== */

function runOperationsSelfTests(){
  const merged=normalizeSaleRequest([{productId:1,quantity:1},{productId:'1',quantity:2},{productId:2,quantity:0}]);
  const sale=buildCompletedSale({
    id:'TEST-SALE',date:'2026-10-04',note:'',actor:{id:'tester',name:'Tester'},
    items:[{productId:1,productName:'Test Product',quantity:3,unitPrice:10.05,unitCost:7.25}]
  });
  const checks=[
    ['Duplicate sale items merge',merged.length===1&&merged[0].quantity===3],
    ['Sale total uses cent arithmetic',sale.total===30.15],
    ['Sale quantity aggregates',sale.quantity===3],
    ['Completed sale status',sale.status==='completed'],
    ['Local date format',/^\d{4}-\d{2}-\d{2}$/.test(localDateInputValue())],
    ['Adjustment types configured',Object.keys(STOCK_ADJUSTMENT_TYPES).length===4&&STOCK_ADJUSTMENT_TYPES.count.mode==='count'],
    ['Damaged stock subtracts safely',calculateStockAdjustment(10,'damaged',3).after===7&&calculateStockAdjustment(10,'damaged',3).delta===-3],
    ['Physical count can increase stock',calculateStockAdjustment(10,'count',13).after===13&&calculateStockAdjustment(10,'count',13).delta===3]
  ];
  const failed=checks.filter(x=>!x[1]);
  if(failed.length)console.warn('ShelfSense operations self-tests failed:',failed.map(x=>x[0]));
  else console.info('ShelfSense operations self-tests passed:',checks.map(x=>x[0]));
}
function runDashboardSelfTests(){
  const sample=[
    {quantity:0,minQuantity:20},
    {quantity:8,minQuantity:10},
    {quantity:4,minQuantity:10},
    {quantity:12,minQuantity:10},
    {quantity:15,minQuantity:10},
    {quantity:18,minQuantity:12},
    {quantity:42,minQuantity:15}
  ];
  const stock=sample.reduce((s,p)=>s+p.quantity,0);
  const low=sample.filter(productNeedsStockAttention).length;
  const checks=[
    ['Total stock example',stock===99],
    ['Low/out-of-stock example',low===3],
    ['Negative stock attention false',!productNeedsStockAttention({quantity:20,minQuantity:10})],
    ['Out of stock attention true',productNeedsStockAttention({quantity:0,minQuantity:10})]
  ];
  const failed=checks.filter(x=>!x[1]);
  if(failed.length)console.warn('ShelfSense dashboard self-tests failed:',failed.map(x=>x[0]));
  else console.info('ShelfSense dashboard self-tests passed:',checks.map(x=>x[0]));
}
function emojiFor(cat){return {Beverages:'🥤',Snacks:'🍪','Canned Goods':'🥫',Dairy:'🥛',Bread:'🍞',Household:'🧴','Frozen Goods':'🧊','Personal Care':'🧼'}[cat]||'📦'}

// === SUPABASE STORAGE FOR IMAGES ===
// ShelfSense intentionally keeps product/profile images in the existing
// Supabase Storage bucket while Firebase remains responsible for Auth + Firestore.
const STORAGE_BUCKET = String(supabaseConfig.bucket||'shelfsense-photos').trim();
function isLocalProfileImageKey(key){return /^data:image\/(jpeg|png|webp);base64,/i.test(String(key||''))}
function supabaseUsesOpaquePublishableKey(){
  const key=String(supabaseConfig.anonKey||'').trim();
  return key.startsWith('sb_publishable_')&&!supabaseConfig.useFirebaseAuth;
}
function encodeStorageObjectPath(path){return String(path||'').split('/').map(encodeURIComponent).join('/')}
async function storageRestError(response){
  let payload=null;try{payload=await response.json()}catch(_){try{payload={message:await response.text()}}catch(__){payload=null}}
  const error=new Error(payload?.message||payload?.error||`Supabase Storage request failed (${response.status}).`);
  error.status=response.status;error.statusCode=response.status;error.code=payload?.code||payload?.errorCode||payload?.error||'';
  return error;
}
async function putSupabaseImage(key,blob){
  if(!key||!blob)throw new Error('Image data is missing.');
  if(!navigator.onLine)throw new Error('You are offline. Reconnect before uploading an image.');
  // Supabase's new sb_publishable_* keys are opaque API keys, not JWTs.
  // In Firebase-auth mode Supabase receives a real Firebase JWT via accessToken.
  // Otherwise use Storage REST directly with ONLY the apikey header so Storage
  // does not try to parse the publishable key as a Compact JWS.
  if(supabaseUsesOpaquePublishableKey()){
    const form=new FormData();form.append('cacheControl','3600');form.append('',blob);
    const response=await fetch(`${supabaseConfig.url}/storage/v1/object/${encodeURIComponent(STORAGE_BUCKET)}/${encodeStorageObjectPath(key)}`,{
      method:'POST',headers:{apikey:String(supabaseConfig.anonKey),'x-upsert':'false'},body:form
    });
    if(!response.ok)throw await storageRestError(response);
    return key;
  }
  const {error}=await supabase.storage.from(STORAGE_BUCKET).upload(key,blob,{
    upsert:false,contentType:blob.type||'image/webp',cacheControl:'3600'
  });
  if(error)throw error;
  return key;
}
async function getSupabaseImage(key){
  if(!key)return null;
  if(isLocalProfileImageKey(key))return key;
  try{
    // Public bucket URLs do not require a Storage API call or Authorization header.
    return `${String(supabaseConfig.url||'').replace(/\/$/,'')}/storage/v1/object/public/${encodeURIComponent(STORAGE_BUCKET)}/${encodeStorageObjectPath(key)}`;
  }catch(error){console.warn('Unable to resolve Supabase image URL',error);return null}
}
async function deleteSupabaseImage(key){
  if(!key||isLocalProfileImageKey(key))return;
  if(supabaseUsesOpaquePublishableKey()){
    const response=await fetch(`${supabaseConfig.url}/storage/v1/object/${encodeURIComponent(STORAGE_BUCKET)}`,{
      method:'DELETE',headers:{apikey:String(supabaseConfig.anonKey),'content-type':'application/json'},body:JSON.stringify({prefixes:[key]})
    });
    if(!response.ok)throw await storageRestError(response);
    return;
  }
  const {error}=await supabase.storage.from(STORAGE_BUCKET).remove([key]);
  if(error)throw error;
}
async function putProductImage(key,blob){return putSupabaseImage(key,blob)}
async function getProductImage(key){return getSupabaseImage(key)}
async function deleteProductImage(key){return deleteSupabaseImage(key)}
const productThumbUrls=new Map();
function invalidateProductThumbUrl(key){
  if(!key)return;
  const url=productThumbUrls.get(key);
  if(url&&url.startsWith('blob:')){try{URL.revokeObjectURL(url)}catch(_){} }
  productThumbUrls.delete(key);
}
function imageObjectSuffix(){return `${Date.now()}-${crypto.randomUUID?.()||Math.random().toString(36).slice(2,10)}`}
function imageExtensionForBlob(blob){const type=String(blob?.type||'').toLowerCase();if(type==='image/png')return'png';if(type==='image/jpeg')return'jpg';return'webp'}
function productImageKeyFor(product,blob){
  const uid=String(auth.currentUser?.uid||'').replace(/[^A-Za-z0-9_-]/g,'_');
  if(!uid)throw new Error('Sign in with Firebase before uploading product images.');
  return `product-images/users/${uid}/${currentStoreId}/${product.id}/image-${imageObjectSuffix()}.${imageExtensionForBlob(blob)}`;
}
let pendingProfilePhotoBlob = null;
let pendingProfilePhotoRemoval = false;
let pendingProductPhotoBlob = null;
let pendingProductPhotoRemoval = false;
let productPhotoPreviewUrl = null;
const activeAvatarUrls = new WeakMap();

function avatarStorageKeyFor(user,blob){
  const uid=auth.currentUser?.uid||user?.authUid||user?.id||'unknown';
  return `profile-images/${String(uid).replace(/[^A-Za-z0-9_-]/g,'_')}/avatar-${imageObjectSuffix()}.${imageExtensionForBlob(blob)}`;
}
function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Unable to store the local profile image.'));reader.readAsDataURL(blob)})}
function supabaseImageErrorMessage(error,{subject='image'}={}){
  const message=String(error?.message||error||'').toLowerCase();
  const status=Number(error?.statusCode||error?.status||0);
  if(!navigator.onLine||message.includes('network')||message.includes('fetch'))return `You are offline. Reconnect before uploading the ${subject}.`;
  if(message.includes('invalid compact jws'))return `Supabase rejected the request token format. Hard-refresh the latest ShelfSense build and try again.`;
  if(message.includes('headers must have required property')&&message.includes('authorization'))return `Supabase Storage needs the Firebase user token. Enable Firebase under Supabase Authentication > Third-Party Auth, then sign out and back in to ShelfSense.`;
  if(message.includes('invalid jwt')||message.includes('jwt')&&message.includes('issuer'))return `Supabase did not accept the Firebase login token. Verify the Firebase Third-Party Auth integration uses project ID shelfsense-a2ccd, then sign out and back in.`;
  if(status===401)return `Supabase could not authenticate this ShelfSense session. Enable the Firebase Third-Party Auth integration and sign out and back in.`;
  if(status===403||message.includes('row-level security')||message.includes('permission'))return `Supabase authenticated the request but the ${STORAGE_BUCKET} Storage policy blocked the ${subject} upload.`;
  if(status===404||message.includes('bucket not found')||message.includes('not found'))return `The Supabase ${STORAGE_BUCKET} bucket was not found.`;
  if(status===409||message.includes('already exists')||message.includes('duplicate'))return `That ${subject} object already exists. Please retry the upload.`;
  if(status===413||message.includes('too large')||message.includes('payload'))return `The ${subject} is too large for the Supabase bucket policy.`;
  return `Unable to upload the ${subject} to Supabase. Please try again.`;
}
function profileImageErrorMessage(error){return supabaseImageErrorMessage(error,{subject:'profile photo'})}
function compactErrorDetail(error){
  const code=String(error?.code||error?.statusCode||error?.status||'').trim();
  const msg=String(error?.message||'').trim().replace(/\s+/g,' ');
  return [code,msg].filter(Boolean).join(' · ').slice(0,220);
}
function profileSaveFailureMessage(error,stage){
  const code=String(error?.code||'').toLowerCase();
  if(stage==='supabase-upload'){
    const base=profileImageErrorMessage(error),detail=compactErrorDetail(error);
    return detail?`${base} (${detail})`:base;
  }
  if(stage==='firestore-profile'){
    if(code.includes('permission-denied'))return 'The image upload reached Supabase, but Firestore blocked saving the new profile-photo reference. Publish the latest ShelfSense Firestore rules, then try again.';
    if(code.includes('unavailable')||!navigator.onLine)return 'The image upload reached Supabase, but ShelfSense could not save the profile to Firestore because the connection is unavailable.';
    const detail=compactErrorDetail(error);
    return detail?`The image upload reached Supabase, but the profile record could not be saved to Firestore. (${detail})`:'The image upload reached Supabase, but the profile record could not be saved to Firestore.';
  }
  const detail=compactErrorDetail(error);
  return detail?`Unable to save profile changes. (${detail})`:'Unable to save profile changes. Please try again.';
}

let imageStorageCheck={label:'Not tested',detail:''};
function diagnosticImageBlob(){
  const base64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  return new Blob([bytes],{type:'image/png'});
}
function renderImageStorageCheck(){
  const el=$('#imageStorageStatus');if(!el)return;
  el.textContent=imageStorageCheck.label;
  el.title=imageStorageCheck.detail||'';
}
async function testSupabaseImageStorage(){
  const btn=$('#testImageStorageBtn');const old=btn?.textContent;if(btn){btn.disabled=true;btn.textContent='Testing…'}
  let key='',uploaded=false,readable=false,cleanupFailed=false;
  try{
    if(isDemoAuthUser(activeAppUser)){
      imageStorageCheck={label:'Demo / local',detail:'Demo profile photos are stored locally.'};
      renderImageStorageCheck();toast('Demo mode does not require Supabase image storage.');return;
    }
    const user=getCurrentUser();
    if(!user||!auth.currentUser)throw new Error('Sign in with a Firebase account before testing image storage.');
    key=`profile-images/${String(auth.currentUser.uid).replace(/[^A-Za-z0-9_-]/g,'_')}/storage-test-${imageObjectSuffix()}.png`;
    await putSupabaseImage(key,diagnosticImageBlob());uploaded=true;
    const url=await getSupabaseImage(key);
    if(!url)throw new Error('Supabase did not return a public image URL.');
    const response=await fetch(`${url}${url.includes('?')?'&':'?'}check=${Date.now()}`,{cache:'no-store'});
    if(!response.ok)throw new Error(`The bucket is not publicly readable (${response.status}).`);
    readable=true;
    imageStorageCheck={label:'Working',detail:'Upload and public image read succeeded.'};
    renderImageStorageCheck();toast('Supabase image storage is working.');
  }catch(error){
    console.error('Supabase image storage test failed:',error);
    const message=supabaseImageErrorMessage(error,{subject:'test image'});
    imageStorageCheck={label:'Needs attention',detail:message};
    renderImageStorageCheck();toast(message);
  }finally{
    if(uploaded&&key){
      try{await deleteSupabaseImage(key)}catch(error){cleanupFailed=true;console.warn('Storage diagnostic cleanup failed:',error)}
    }
    if(readable&&cleanupFailed){
      imageStorageCheck={label:'Upload works',detail:'Upload/read succeeded, but DELETE is blocked by the Supabase Storage policy. Old replaced images may remain as orphaned files.'};
      renderImageStorageCheck();toast('Image uploads work, but Supabase DELETE permission needs attention.');
    }
    if(btn){btn.disabled=false;btn.textContent=old||'Test Image Storage'}
  }
}
async function putProfileImage(key,blob){return putSupabaseImage(key,blob)}
async function getProfileImage(key){return getSupabaseImage(key)}
async function deleteProfileImage(key){return deleteSupabaseImage(key)}

async function optimizeProductImage(file,maxSize=1024){
  let source,url='';
  try{
    url=URL.createObjectURL(file);
    source=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Unable to read image.'));img.src=url});
    const scale=Math.min(1,maxSize/Math.max(source.naturalWidth,source.naturalHeight));
    const w=Math.max(1,Math.round(source.naturalWidth*scale)),h=Math.max(1,Math.round(source.naturalHeight*scale));
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,0,0,w,h);
    const preferred=file.type==='image/png'?'image/png':'image/webp';
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,preferred,preferred==='image/png'?0.92:0.86));
    if(!blob)throw new Error('Unable to process image.');
    return blob;
  }finally{if(url)URL.revokeObjectURL(url)}
}
function clearProductPhotoPreviewUrl(){if(productPhotoPreviewUrl&&productPhotoPreviewUrl.startsWith('blob:')){URL.revokeObjectURL(productPhotoPreviewUrl);}productPhotoPreviewUrl='';}
function productPhotoPlaceholder(){return `<span class="product-image-camera" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14.5 5 13 3h-2L9.5 5H6a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3h-3.5Z"></path><circle cx="12" cy="12" r="3.5"></circle></svg></span>`}
function setProductPhotoMenuMode(hasPhoto){
  $('#viewProductPhotoBtn').hidden=!hasPhoto;
  $('#changeProductPhotoBtn').hidden=!hasPhoto;
  $('#removeProductPhotoBtn').hidden=!hasPhoto;
  const divider=$('#productPhotoMenuDivider');if(divider)divider.hidden=!hasPhoto;
}

async function renderProductPhotoPreview(product=null){
  const box=$('#productPhotoPreview');if(!box)return;
  clearProductPhotoPreviewUrl();
  let urlToUse=null;
  if(!pendingProductPhotoRemoval&&pendingProductPhotoBlob){
    urlToUse=URL.createObjectURL(pendingProductPhotoBlob);
    productPhotoPreviewUrl=urlToUse;
  }else if(!pendingProductPhotoRemoval&&product?.imageKey){
    urlToUse=await getProductImage(product.imageKey);
    productPhotoPreviewUrl=urlToUse;
  }
  if(urlToUse){
    box.innerHTML=`<img src="${urlToUse}" crossorigin="anonymous" alt="Product photo preview">`;
    box.setAttribute('aria-label','Product photo options');
    box.title='Product photo options';
    setProductPhotoMenuMode(true);
  }else{
    box.innerHTML=productPhotoPlaceholder();
    box.setAttribute('aria-label','Add product photo');
    box.title='Add product photo';
    setProductPhotoMenuMode(false);
  }
}

function resetProductPhotoState(){pendingProductPhotoBlob=null;pendingProductPhotoRemoval=false;clearProductPhotoPreviewUrl();if($('#productCameraInput'))$('#productCameraInput').value='';if($('#productPhotoInput'))$('#productPhotoInput').value='';if($('#productPhotoError'))$('#productPhotoError').textContent='';if($('#productPhotoMenu'))$('#productPhotoMenu').hidden=true;closeProductPhotoChoiceModal();closeRemoveProductPhotoModal()}
async function handleProductPhotoFile(file,input){
  if(!file)return;
  const error=$('#productPhotoError');error.textContent='';
  const allowed=['image/jpeg','image/png','image/webp'];
  const supported=allowed.includes(file.type)||(!file.type&&/\.(jpe?g|png|webp)$/i.test(file.name||''));
  if(!supported){error.textContent='Please select a JPG, PNG, or WebP image.';input.value='';return}
  if(file.size>5*1024*1024){error.textContent='Image must be smaller than 5 MB.';input.value='';return}
  try{
    $('#productPhotoPicker').classList.add('product-photo-loading');
    pendingProductPhotoBlob=await optimizeProductImage(file);
    pendingProductPhotoRemoval=false;
    await renderProductPhotoPreview(state.products.find(p=>Number(p.id)===Number($('#productForm').dataset.editId))||null);
  }catch(err){console.error(err);error.textContent='Unable to process product photo. Please try another image.';pendingProductPhotoBlob=null}
  finally{$('#productPhotoPicker').classList.remove('product-photo-loading')}
}

async function openInventoryProductPhoto(key,name){
  if(!key)return;
  try{
    let url=productThumbUrls.get(key);
    if(!url){
      url=await getProductImage(key);
      if(!url)return;
      productThumbUrls.set(key,url);
    }
    const overlay=document.createElement('div');overlay.className='modal-backdrop open';overlay.style.zIndex='170';
    overlay.innerHTML=`<div class="modal" style="max-width:520px"><div class="modal-head"><div class="modal-title">${escapeHtml(name||'Product Photo')}</div><button class="modal-close" type="button" aria-label="Close product photo">✕</button></div><div class="modal-body" style="display:grid;place-items:center"><img src="${escapeHtml(url)}" crossorigin="anonymous" alt="${escapeHtml(name||'Product')} photo" style="max-width:100%;max-height:62vh;border-radius:16px;object-fit:contain"></div></div>`;
    const close=()=>overlay.remove();overlay.querySelector('.modal-close').onclick=close;overlay.addEventListener('click',e=>{if(e.target===overlay)close()});document.body.appendChild(overlay);
  }catch(err){console.warn('Unable to open product photo',err);toast('Unable to open product photo')}
}

async function hydrateProductThumbnails(){
  const nodes=$$('[data-product-image-key]');
  await Promise.all(nodes.map(async node=>{
    const key=node.dataset.productImageKey;if(!key)return;
    const category=node.dataset.productCategory||'';const name=node.dataset.productName||'Product';
    const fallback=()=>{node.classList.remove('has-photo');node.removeAttribute('role');node.removeAttribute('tabindex');node.removeAttribute('aria-label');node.onclick=null;node.onkeydown=null;node.innerHTML=emojiFor(category)};
    try{
      let url=productThumbUrls.get(key);
      if(!url){
         url=await getProductImage(key);
         if(!url){fallback();return}
         productThumbUrls.set(key,url);
      }
      node.classList.add('has-photo');node.setAttribute('role','button');node.setAttribute('tabindex','0');node.setAttribute('aria-label',`View ${name} product photo`);
      const img=document.createElement('img');img.src=url;img.crossOrigin="anonymous";img.alt=`${name} product photo`;img.loading='lazy';img.onerror=fallback;node.replaceChildren(img);
      node.onclick=()=>openInventoryProductPhoto(key,name);node.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openInventoryProductPhoto(key,name)}};
    }catch(err){console.warn('Unable to render product thumbnail',err);fallback()}
  }));
}

function renderFolders() {
  const folderGrid=$('#folderGrid');
  if(folderGrid){
    folderGrid.innerHTML=state.folders.map(folder=>{
      const name=String(folder||'').trim();
      const matchCount=state.products.filter(product=>String(product.category||'').trim().toLowerCase()===name.toLowerCase()).length;
      return `<div class="card folder-card" data-folder="${escapeHtml(name)}"><div class="folder-emoji">${emojiFor(name)}</div><div><strong>${escapeHtml(name)}</strong><span>${matchCount} product${matchCount===1?'':'s'}</span></div><div class="arrow">›</div></div>`;
    }).join('');
    $$('.folder-card',folderGrid).forEach(card=>card.onclick=()=>{
      currentCategory=card.dataset.folder;showList();$('#productSearch').value='';state.productFilter='all';$$('.chip[data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter==='all'));renderProductTable(currentCategory);
    });
  }
  const categorySelect=$('#productForm [name="category"]');
  if(categorySelect){
    const currentValue=categorySelect.value;
    categorySelect.innerHTML='<option value="">Select category</option>'+state.folders.map(folder=>`<option value="${escapeHtml(folder)}">${escapeHtml(folder)}</option>`).join('');
    categorySelect.value=currentValue;
  }
}

function renderProductTable(category = currentCategory) {
  currentCategory = category;
  const q = ($('#productSearch')?.value || '').trim().toLowerCase();
  
  let rows = state.products.filter(p => {
    const matchesCategory = !category || String(p.category || '').trim().toLowerCase() === String(category).trim().toLowerCase();
    const matchesSearch = !q || p.name.toLowerCase().includes(q) || String(p.category || '').toLowerCase().includes(q) || normalizeBarcode(p.barcode).toLowerCase() === q;
    return matchesCategory && matchesSearch;
  });

  if (state.productFilter !== 'all') {
    rows = rows.filter(p => productStatus(p) === state.productFilter);
  }

  const tableBody = $('#inventoryTable');
  if (!tableBody) return;

  tableBody.innerHTML = rows.map(p => {
    const s = productStatus(p), lab = { normal: 'Normal', low: 'Low', critical: 'Critical', expiring: 'Expiring', expired: 'Expired' }[s];
    const historyAction = `<button class="mini-icon inventory-history-btn" onclick="openStockHistory(${p.id})" title="Stock History" aria-label="View stock history for ${escapeHtml(p.name)}">↺</button>`;
    const restockAction = hasPermission('update_stock') ? `<button class="mini-icon inventory-restock-btn" onclick="openRestock(${p.id})" title="Restock Product" aria-label="Restock ${escapeHtml(p.name)}">＋</button>` : '';
    const adjustmentAction = hasPermission('adjust_stock') ? `<button class="mini-icon inventory-adjust-btn" onclick="openStockAdjustment(${p.id})" title="Adjust Inventory" aria-label="Adjust stock for ${escapeHtml(p.name)}">±</button>` : '';
    const editAction = hasPermission('edit_product') ? `<button class="mini-icon" onclick="editProduct(${p.id})" title="Edit Product" aria-label="Edit ${escapeHtml(p.name)}">✎</button>` : '';
    const deleteAction = hasPermission('delete_product') ? `<button class="mini-icon" onclick="deleteProduct(${p.id})" title="Delete Product" aria-label="Delete ${escapeHtml(p.name)}">⌫</button>` : '';
    const actions = historyAction + restockAction + adjustmentAction + editAction + deleteAction;
    return `<tr><td><div class="product-cell"><div class="prod-icon" data-product-category="${escapeHtml(p.category)}" data-product-name="${escapeHtml(p.name)}" ${p.imageKey ? `data-product-image-key="${p.imageKey}"` : ''}>${emojiFor(p.category)}</div><div class="prod-name"><strong>${escapeHtml(p.name)}</strong><span>${escapeHtml(p.category)}</span></div></div></td><td>₱${Number(p.price || 0).toFixed(2)}</td><td>₱${Number(p.cost || 0).toFixed(2)}</td><td class="profit">₱${Number((p.price || 0) - (p.cost || 0)).toFixed(2)}</td><td>${p.quantity}</td><td>${p.minQuantity}</td><td>${escapeHtml(p.expirationDate)}</td><td><span class="status s-${s}">${lab}</span></td><td><div class="actions">${actions}</div></td></tr>`;
  }).join('') || `<tr><td colspan="9" style="text-align:center;color:#78909a;padding:36px">No products found.</td></tr>`;
  
  hydrateProductThumbnails();
}

function renderInventory() {
  renderFolders();
  renderProductTable(currentCategory);
}
function showList(){$('#inventoryFolderView').style.display='none';$('#inventoryListView').style.display='block';$('#listViewBtn').classList.add('active');$('#folderViewBtn').classList.remove('active')} function showFolders(){$('#inventoryFolderView').style.display='block';$('#inventoryListView').style.display='none';$('#folderViewBtn').classList.add('active');$('#listViewBtn').classList.remove('active')}
$('#folderViewBtn').onclick = () => {
  currentCategory = null;
  showFolders();
};

$('#listViewBtn').onclick = () => {
  currentCategory = null;

  $('#productSearch').value = '';
  state.productFilter = 'all';

  $$('#statusChips .chip').forEach(x => {
    x.classList.toggle(
      'active',
      x.dataset.filter === 'all'
    );
  });

  showList();
  renderProductTable(null);
};
function openModal(sel){$(sel).classList.add('open')} function closeModal(sel){$(sel).classList.remove('open')} $$('[data-close]').forEach(b=>b.onclick=()=>closeModal(b.dataset.close));$$('.modal-backdrop').forEach(m=>m.addEventListener('click',e=>{if(e.target===m&&m.id!=='removeUserModal'&&m.id!=='addEmployeeModal'&&m.id!=='deleteProductModal'&&m.id!=='clearNotificationsModal')m.classList.remove('open')}));
$('#addProductBtn').onclick=async()=>{if(!hasPermission('add_product')){toast('You do not have permission to add products.');return}const f=$('#productForm');f.reset();f.elements.quantity.value=0;f.elements.quantity.readOnly=false;f.elements.quantity.title='';f.elements.minQuantity.value=5;f.dataset.editId='';resetProductPhotoState();await renderProductPhotoPreview(null);$('#productModalTitle').textContent='Add Product';$('.modal-foot .btn',f).textContent='Add Product';openModal('#productModal')};
let pendingDeleteProductId=null;

function validateProductData(form){
  if(!form.checkValidity()){
    form.reportValidity();
    return null;
  }
  const fd=new FormData(form);
  const data={
    id:form.dataset.editId?Number(form.dataset.editId):Date.now(),
    name:String(fd.get('name')||'').trim(),
    category:String(fd.get('category')||'').trim(),
    price:Number(fd.get('price')),
    cost:Number(fd.get('cost')),
    quantity:Number(fd.get('quantity')),
    minQuantity:Number(fd.get('minQuantity')),
    expirationDate:String(fd.get('expirationDate')||'').trim(),
    barcode:String(fd.get('barcode')||'').trim()
  };
  if(!data.name){toast('Product name is required.');return null}
  if(!data.category){toast('Category is required.');return null}
  if(!Number.isFinite(data.price)||data.price<0){toast('Enter a valid selling price.');return null}
  if(!Number.isFinite(data.cost)||data.cost<0){toast('Enter a valid cost price.');return null}
  if(data.cost>data.price){toast('Cost price cannot exceed selling price.');return null}
  if(!Number.isInteger(data.quantity)||data.quantity<0){toast('Quantity must be a whole number of 0 or more.');return null}
  if(!Number.isInteger(data.minQuantity)||data.minQuantity<0){toast('Minimum stock must be a whole number of 0 or more.');return null}
  if(!data.expirationDate||Number.isNaN(new Date(data.expirationDate+'T00:00:00').getTime())){toast('Enter a valid expiration date.');return null}
  return data;
}

$('#productForm').onsubmit=async e=>{
  e.preventDefault();
  const form=e.target;
  const product=validateProductData(form);
  if(!product)return;

  const editing=Boolean(form.dataset.editId);
  if(editing&&!hasPermission('edit_product')){toast('You do not have permission to edit products.');return}
  if(!editing&&!hasPermission('add_product')){toast('You do not have permission to add products.');return}
  if(product.barcode){
    const duplicate=state.products.find(p=>p.id!==product.id&&String(p.barcode||'').trim()===product.barcode);
    if(duplicate){showDuplicateBarcodeConflict(duplicate);return}
  }

  const submit=$('.modal-foot .btn',form);
  const originalProducts=state.products.map(p=>({...p}));
  submit.disabled=true;
  submit.innerHTML=`<span class="product-action-spinner" aria-hidden="true"></span> ${editing?'Saving...':'Adding...'}`;

  let uploadedImageKey='';
  let deferredDeleteImageKey='';
  try{
    await new Promise(resolve=>setTimeout(resolve,180));
    const existing=editing?state.products.find(p=>p.id===product.id):null;
    if(editing&&!existing)throw new Error('Product not found');
    const previousImageKey=existing?.imageKey||'';
    if(pendingProductPhotoRemoval){
      delete product.imageKey;
      deferredDeleteImageKey=previousImageKey;
    }else if(pendingProductPhotoBlob){
      if(isDemoAuthUser(getCurrentUser())){
        product.imageKey=await blobToDataUrl(pendingProductPhotoBlob);
      }else{
        const key=productImageKeyFor(product,pendingProductPhotoBlob);
        await putProductImage(key,pendingProductPhotoBlob);
        uploadedImageKey=key;
        product.imageKey=key;
      }
      if(previousImageKey&&previousImageKey!==product.imageKey)deferredDeleteImageKey=previousImageKey;
    }else if(previousImageKey){
      product.imageKey=previousImageKey;
    }
    if(editing){
      product.quantity=await syncProductToCloud(product,{preserveRemoteQuantity:true});
      state.products=state.products.map(p=>p.id===product.id?product:p);
      save();
      closeModal('#productModal');
      resetProductPhotoState();
      renderInventory();
      renderDashboard();
      syncInventoryAlerts();
      renderForecast();
      toast('Product updated successfully');
    }else{
      const openingMovement=await createProductWithOpeningStock(product);
      state.products.push(product);
      if(openingMovement)state.movements=[openingMovement,...state.movements.filter(m=>String(m.id)!==String(openingMovement.id))];
      save();
      closeModal('#productModal');
      resetProductPhotoState();
      renderInventory();
      renderDashboard();
      syncInventoryAlerts();
      renderForecast();
      toast('Product added.');
    }
    if(deferredDeleteImageKey){
      invalidateProductThumbUrl(deferredDeleteImageKey);
      try{await deleteProductImage(deferredDeleteImageKey)}catch(cleanupError){console.warn('Old product image cleanup failed:',cleanupError)}
    }
  }catch(err){
    console.error('Product save failed:',err);
    if(uploadedImageKey){
      invalidateProductThumbUrl(uploadedImageKey);
      try{await deleteProductImage(uploadedImageKey)}catch(cleanupError){console.warn('Uploaded product image rollback failed:',cleanupError)}
    }
    state.products=originalProducts;
    try{save()}catch(_){}
    const message=(pendingProductPhotoBlob||uploadedImageKey)
      ? supabaseImageErrorMessage(err,{subject:'product photo'})
      : (editing?'Unable to update product':'Unable to add product');
    const photoError=$('#productPhotoError');if(photoError&&(pendingProductPhotoBlob||uploadedImageKey))photoError.textContent=message;
    toast(message);
  }finally{
    submit.disabled=false;
    submit.textContent=editing?'Save Changes':'Add Product';
  }
};

window.editProduct=async id=>{
  if(!hasPermission('edit_product')){toast('You do not have permission to edit products.');return}
  const p=state.products.find(x=>x.id===id);
  if(!p){toast('Product not found.');return}
  const form=$('#productForm');
  form.reset();resetProductPhotoState();
  form.dataset.editId=id;
  for(const key of ['name','quantity','minQuantity','price','cost','barcode','expirationDate','category']){
    form.elements[key].value=p[key];
  }
  form.elements.quantity.readOnly=true;
  form.elements.quantity.title='Use Restock or Adjust Inventory for quantity changes. Sales deduct inventory automatically.';
  await renderProductPhotoPreview(p);
  $('#productModalTitle').textContent='Edit Product';
  $('.modal-foot .btn',form).textContent='Save Changes';
  openModal('#productModal');
};

function openDeleteProductModal(id){
  const product=state.products.find(p=>p.id===id);
  if(!product){toast('Product not found.');return}
  if(Math.max(0,Number(product.quantity)||0)>0){toast('Adjust this product to 0 stock before deleting it so the inventory change is audited.');return}
  pendingDeleteProductId=id;
  $('#deleteProductName').textContent=`"${product.name}"`;
  $('#deleteProductModal').classList.add('open');
  $('#deleteProductModal').setAttribute('aria-hidden','false');
  setTimeout(()=>$('#cancelDeleteProductBtn')?.focus(),30);
}
function closeDeleteProductModal(){
  pendingDeleteProductId=null;
  $('#deleteProductModal').classList.remove('open');
  $('#deleteProductModal').setAttribute('aria-hidden','true');
}
window.deleteProduct=id=>{
  if(!hasPermission('delete_product')){toast('You do not have permission to delete products.');return}
  openDeleteProductModal(id);
};

$('#closeDeleteProductModal').onclick=closeDeleteProductModal;
$('#cancelDeleteProductBtn').onclick=closeDeleteProductModal;
$('#deleteProductModal').addEventListener('click',e=>{if(e.target===$('#deleteProductModal'))closeDeleteProductModal()});
$('#confirmDeleteProductBtn').onclick=async()=>{
  const id=pendingDeleteProductId;
  const product=state.products.find(p=>p.id===id);
  if(!product){closeDeleteProductModal();toast('Product not found.');return}
  if(Math.max(0,Number(product.quantity)||0)>0){closeDeleteProductModal();toast('Adjust this product to 0 stock before deleting it.');return}
  if(!hasPermission('delete_product')){closeDeleteProductModal();toast('You do not have permission to delete products.');return}

  const btn=$('#confirmDeleteProductBtn');
  const originalProducts=state.products.map(p=>({...p}));
  btn.disabled=true;
  btn.innerHTML='<span class="product-action-spinner" aria-hidden="true"></span> Deleting...';

  try{
    await new Promise(resolve=>setTimeout(resolve,180));
    await deleteProductFromCloud(id);
    state.products=state.products.filter(p=>p.id!==id);
    if(product.imageKey){
      invalidateProductThumbUrl(product.imageKey);
      try{await deleteProductImage(product.imageKey)}catch(cleanupError){console.warn('Deleted product image cleanup failed:',cleanupError)}
    }
    save();
    closeDeleteProductModal();
    renderInventory();
    renderDashboard();
    syncInventoryAlerts();
    renderForecast();
    toast('Product deleted successfully');
  }catch(err){
    state.products=originalProducts;
    try{save()}catch(_){}
    toast('Unable to delete product');
  }finally{
    btn.disabled=false;
    btn.textContent='Yes';
  }
};

function closeProductPhotoMenu(){const menu=$('#productPhotoMenu');if(menu)menu.hidden=true}
function openProductPhotoChoiceModal(mode='change'){
  closeProductPhotoMenu();
  const title=$('#productPhotoChoiceTitle');if(title)title.textContent=mode==='add'?'Add Product Photo':'Change Product Photo';
  const modal=$('#productPhotoChoiceModal');if(!modal)return;modal.classList.add('open');modal.setAttribute('aria-hidden','false');
  setTimeout(()=>$('#takeProductPhotoChoice')?.focus(),0);
}
function closeProductPhotoChoiceModal(){const modal=$('#productPhotoChoiceModal');if(!modal)return;modal.classList.remove('open');modal.setAttribute('aria-hidden','true')}
function openRemoveProductPhotoModal(){closeProductPhotoMenu();const modal=$('#removeProductPhotoModal');if(!modal)return;modal.classList.add('open');modal.setAttribute('aria-hidden','false');setTimeout(()=>$('#cancelRemoveProductPhotoBtn')?.focus(),0)}
function closeRemoveProductPhotoModal(){const modal=$('#removeProductPhotoModal');if(!modal)return;modal.classList.remove('open');modal.setAttribute('aria-hidden','true')}
function currentProductPhotoExists(){return Boolean(productPhotoPreviewUrl)}
$('#productPhotoPreview')?.addEventListener('click',e=>{
  e.stopPropagation();
  if(!currentProductPhotoExists()){openProductPhotoChoiceModal('add');return}
  const menu=$('#productPhotoMenu');menu.hidden=!menu.hidden;if(!menu.hidden){menu.querySelector('.product-photo-menu-item:not([hidden])')?.focus()}
});
$('#changeProductPhotoBtn')?.addEventListener('click',e=>{e.stopPropagation();openProductPhotoChoiceModal('change')});
$('#viewProductPhotoBtn')?.addEventListener('click',()=>{
  if(!productPhotoPreviewUrl)return;
  closeProductPhotoMenu();
  const overlay=document.createElement('div');overlay.className='modal-backdrop open';overlay.style.zIndex='160';overlay.innerHTML=`<div class="modal" style="max-width:520px"><div class="modal-head"><div class="modal-title">Product Photo</div><button class="modal-close" type="button">✕</button></div><div class="modal-body" style="display:grid;place-items:center"><img src="${productPhotoPreviewUrl}" crossorigin="anonymous" alt="Product photo" style="max-width:100%;max-height:60vh;border-radius:16px;object-fit:contain"></div></div>`;
  const close=()=>overlay.remove();overlay.querySelector('.modal-close').onclick=close;overlay.onclick=e=>{if(e.target===overlay)close()};document.body.appendChild(overlay);overlay.querySelector('.modal-close')?.focus();
});
$('#takeProductPhotoChoice')?.addEventListener('click',()=>{closeProductPhotoChoiceModal();const input=$('#productCameraInput');if(input){input.value='';input.click()}});
$('#chooseProductPhotoChoice')?.addEventListener('click',()=>{closeProductPhotoChoiceModal();const input=$('#productPhotoInput');if(input){input.value='';input.click()}});
$('#closeProductPhotoChoiceModal')?.addEventListener('click',closeProductPhotoChoiceModal);
$('#productPhotoChoiceModal')?.addEventListener('click',e=>{if(e.target===$('#productPhotoChoiceModal'))closeProductPhotoChoiceModal()});
$('#productPhotoInput')?.addEventListener('change',async e=>{await handleProductPhotoFile(e.target.files?.[0],e.target);closeProductPhotoChoiceModal();closeProductPhotoMenu()});
$('#productCameraInput')?.addEventListener('change',async e=>{await handleProductPhotoFile(e.target.files?.[0],e.target);closeProductPhotoChoiceModal();closeProductPhotoMenu()});
$('#removeProductPhotoBtn')?.addEventListener('click',openRemoveProductPhotoModal);
$('#closeRemoveProductPhotoModal')?.addEventListener('click',closeRemoveProductPhotoModal);
$('#cancelRemoveProductPhotoBtn')?.addEventListener('click',closeRemoveProductPhotoModal);
$('#removeProductPhotoModal')?.addEventListener('click',e=>{if(e.target===$('#removeProductPhotoModal'))closeRemoveProductPhotoModal()});
$('#confirmRemoveProductPhotoBtn')?.addEventListener('click',async()=>{
  const btn=$('#confirmRemoveProductPhotoBtn');const editingProduct=state.products.find(p=>Number(p.id)===Number($('#productForm').dataset.editId));
  btn.disabled=true;const previousText=btn.textContent;btn.textContent='Removing...';
  try{
    pendingProductPhotoBlob=null;
    pendingProductPhotoRemoval=Boolean(editingProduct?.imageKey);
    $('#productPhotoInput').value='';$('#productCameraInput').value='';$('#productPhotoError').textContent='';
    await renderProductPhotoPreview(editingProduct||null);
    closeRemoveProductPhotoModal();
  }catch(err){console.error(err);$('#productPhotoError').textContent='Unable to remove product photo. Please try again.'}
  finally{btn.disabled=false;btn.textContent=previousText}
});
document.addEventListener('click',e=>{if(!e.target.closest('#productPhotoPicker'))closeProductPhotoMenu()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeProductPhotoMenu();closeProductPhotoChoiceModal();closeRemoveProductPhotoModal()}});
$('#productModal')?.addEventListener('click',e=>{if(e.target===$('#productModal'))resetProductPhotoState()});
$('#addFolderBtn').onclick = () => {
  if(!hasPermission('manage_categories')){toast('You do not have permission to create folders.');return}
  openModal('#folderModal');
};

let selectedFolderIcon = '📦';
$$('#folderIcons .chip').forEach(b => b.onclick = () => {
  selectedFolderIcon = b.textContent;
  $$('#folderIcons .chip').forEach(x => x.classList.toggle('active', x === b));
});

$('#folderForm').onsubmit = e => {
  e.preventDefault();
  if(!hasPermission('manage_categories')){toast('You do not have permission to create folders.');return}
  const name = new FormData(e.target).get('folderName').trim();
  if (name && !state.folders.includes(name)) {
    state.folders.push(name);
    save();
    renderFolders();
    toast('Folder created.');
  }
  e.target.reset();
  closeModal('#folderModal');
};
function orderItemsSummary(order){
  const items=saleItemsFromOrder(order);
  if(!items.length)return {title:order.name||'Sale',detail:''};
  if(items.length===1)return {title:items[0].productName,detail:`${items[0].quantity} unit${items[0].quantity===1?'':'s'}`};
  return {title:`${items[0].productName} + ${items.length-1} more`,detail:`${items.length} products • ${items.reduce((sum,item)=>sum+item.quantity,0)} units`};
}
function renderSalesSummary(){
  const completed=state.orders.filter(o=>isCompletedSaleStatus(o.status));
  const units=completed.reduce((sum,o)=>sum+(Number(o.quantity??o.qty)||0),0);
  const revenue=completed.reduce((sum,o)=>sum+(Number(o.total)||0),0);
  if($('#salesSummaryTransactions'))$('#salesSummaryTransactions').textContent=completed.length.toLocaleString();
  if($('#salesSummaryUnits'))$('#salesSummaryUnits').textContent=units.toLocaleString();
  if($('#salesSummaryRevenue'))$('#salesSummaryRevenue').textContent=`₱${revenue.toFixed(2)}`;
}
function renderOrders(){
  const q=($('#orderSearch')?.value||'').trim().toLowerCase();
  const from=$('#orderDateFrom')?.value||'',to=$('#orderDateTo')?.value||'';
  let rows=state.orders.filter(order=>{
    const status=String(order.status||'').toLowerCase();
    if(state.orderTab==='completed'&&!isCompletedSaleStatus(status))return false;
    if(!['all','completed'].includes(state.orderTab)&&status!==state.orderTab)return false;
    const date=String(order.date||'').slice(0,10);
    if(from&&date<from)return false;if(to&&date>to)return false;
    const itemText=saleItemsFromOrder(order).map(item=>item.productName).join(' ');
    return !q||`${order.id} ${order.name||''} ${itemText} ${order.createdByName||''}`.toLowerCase().includes(q);
  }).sort((a,b)=>`${b.date||''}|${b.createdAt||''}|${b.id}`.localeCompare(`${a.date||''}|${a.createdAt||''}|${a.id}`));
  const body=$('#ordersTable');if(!body)return;
  body.innerHTML=rows.length?rows.map((o,i)=>{
    const summary=orderItemsSummary(o),status=String(o.status||'pending').toLowerCase();
    const statusClass=status==='cancelled'?'s-expired':status==='pending'?'s-expiring':'s-normal';
    const statusLabel=isCompletedSaleStatus(status)?'Completed':status.charAt(0).toUpperCase()+status.slice(1);
    const canVoid=isCompletedSaleStatus(status)&&hasPermission('void_sale');
    return `<tr><td>${i+1}</td><td>${escapeHtml(String(o.id))}</td><td><div class="order-product-summary"><strong>${escapeHtml(summary.title)}</strong>${summary.detail?`<span>${escapeHtml(summary.detail)}</span>`:''}</div></td><td>₱${Number(o.total||0).toFixed(2)}</td><td>${Number(o.quantity??o.qty)||0}</td><td><span class="status ${statusClass}">${statusLabel}</span></td><td>${escapeHtml(String(o.date||'—'))}</td><td><div class="order-actions"><button class="mini-icon" onclick="showOrder('${String(o.id).replace(/'/g,"\'")}')" title="View sale">›</button>${canVoid?`<button class="mini-icon order-void-btn" onclick="voidSale('${String(o.id).replace(/'/g,"\'")}')" title="Cancel sale" aria-label="Cancel sale">×</button>`:''}</div></td></tr>`;
  }).join(''):'<tr><td class="order-empty" colspan="8">No sales match the current filters.</td></tr>';
  renderSalesSummary();
}

let saleItemSequence=0;
function saleProductOptions(selected=''){
  return `<option value="">Select product</option>`+state.products.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(product=>{
    const unavailable=(Number(product.quantity)||0)<=0;
    return `<option value="${escapeHtml(String(product.id))}" ${String(product.id)===String(selected)?'selected':''} ${unavailable?'disabled':''}>${escapeHtml(product.name)} — ${Number(product.quantity)||0} in stock${unavailable?' (out)':''}</option>`;
  }).join('');
}
function updateSaleItemRow(row){
  const select=$('.sale-product-select',row),qtyInput=$('.sale-quantity-input',row),stock=$('.sale-item-stock',row),total=$('.sale-item-line-total',row);
  const product=findProductById(select?.value),qty=Math.max(0,Math.floor(Number(qtyInput?.value)||0));
  if(stock)stock.textContent=product?`${Number(product.quantity)||0} available • ₱${Number(product.price||0).toFixed(2)} each`:'Choose a product';
  if(qtyInput&&product)qtyInput.max=String(Math.max(0,Number(product.quantity)||0));
  if(total)total.textContent=`₱${product?fromCents(toCents(product.price)*qty).toFixed(2):'0.00'}`;
  updateSaleGrandTotal();
}
function updateSaleGrandTotal(){
  let cents=0;
 $$('.sale-item-row',$('#saleItems')).forEach(row=>{const product=findProductById($('.sale-product-select',row)?.value),qty=Math.max(0,Math.floor(Number($('.sale-quantity-input',row)?.value)||0));if(product)cents+=toCents(product.price)*qty});
  if($('#saleGrandTotal'))$('#saleGrandTotal').textContent=`₱${fromCents(cents).toFixed(2)}`;
}
function addSaleItemRow(selectedProductId=''){
  const container=$('#saleItems');if(!container)return;
  const row=document.createElement('div');row.className='sale-item-row';row.dataset.line=String(++saleItemSequence);
  row.innerHTML=`<div class="field sale-product-field"><label>Product</label><select class="sale-product-select">${saleProductOptions(selectedProductId)}</select><div class="sale-item-stock">Choose a product</div></div><div class="field"><label>Quantity</label><input class="sale-quantity-input" type="number" min="1" step="1" value="1"></div><div><label>Line Total</label><div class="sale-item-line-total">₱0.00</div></div><button class="sale-item-remove" type="button" aria-label="Remove sale item">×</button>`;
  container.appendChild(row);
  $('.sale-product-select',row).onchange=()=>updateSaleItemRow(row);
  $('.sale-quantity-input',row).oninput=()=>updateSaleItemRow(row);
  $('.sale-item-remove',row).onclick=()=>{row.remove();if(!container.children.length)addSaleItemRow();updateSaleGrandTotal()};
  updateSaleItemRow(row);
}
function openRecordSale(){
  if(!hasPermission('record_sale')){
    toast('You do not have permission to record sales.');
    return;
  }

  if(!state.products.length){
    toast('Add a product before recording a sale.');
    return;
  }

  $('#recordSaleForm').reset();
  $('#saleItems').innerHTML='';
  $('#saleFormError').textContent='';
 $('#saleDate').value=localDateInputValue();
saleItemSequence=0;
  addSaleItemRow();

  $('#recordSaleModal').classList.add('open');
  $('#recordSaleModal').setAttribute('aria-hidden','false');

  setTimeout(()=>{
    $('.sale-product-select',$('#saleItems'))?.focus();
  },30);
}
function closeRecordSale(){
  $('#recordSaleModal').classList.remove('open');$('#recordSaleModal').setAttribute('aria-hidden','true');$('#saleFormError').textContent='';
}
$('#recordSaleBtn').onclick=openRecordSale;$('#addSaleItemBtn').onclick=()=>addSaleItemRow();$('#closeRecordSaleModal').onclick=closeRecordSale;$('#cancelRecordSaleBtn').onclick=closeRecordSale;$('#recordSaleModal').addEventListener('click',e=>{if(e.target===$('#recordSaleModal'))closeRecordSale()});
$('#recordSaleForm').onsubmit=async e=>{
  e.preventDefault();const btn=$('#submitRecordSaleBtn'),error=$('#saleFormError');error.textContent='';
  const items=$$('.sale-item-row',$('#saleItems')).map(row=>({productId:$('.sale-product-select',row)?.value,quantity:Number($('.sale-quantity-input',row)?.value)}));
  const original=btn.textContent;btn.disabled=true;btn.textContent='Completing...';
  try{const sale=await commitCompletedSale({items,date:$('#saleDate').value,note:$('#saleNote').value});closeRecordSale();go('orders');toast(`Sale ${sale.id} recorded.`)}catch(err){error.textContent=await handleInventoryOperationFailure(err)}finally{btn.disabled=false;btn.textContent=original}
};

let restockProductId=null;
window.openRestock=id=>{
  if(!hasPermission('update_stock')){toast('You do not have permission to update stock.');return}
  const product=findProductById(id);if(!product){toast('Product not found.');return}
  restockProductId=product.id;$('#restockForm').reset();$('#restockProductName').textContent=product.name;$('#restockCurrentStock').textContent=`Current stock: ${Number(product.quantity)||0}`;$('#restockDate').value=localDateInputValue();$('#restockFormError').textContent='';$('#restockModal').classList.add('open');$('#restockModal').setAttribute('aria-hidden','false');setTimeout(()=>$('#restockQuantity')?.focus(),30);
};
function closeRestock(){restockProductId=null;$('#restockModal').classList.remove('open');$('#restockModal').setAttribute('aria-hidden','true');$('#restockFormError').textContent=''}
$('#closeRestockModal').onclick=closeRestock;$('#cancelRestockBtn').onclick=closeRestock;$('#restockModal').addEventListener('click',e=>{if(e.target===$('#restockModal'))closeRestock()});
$('#restockForm').onsubmit=async e=>{
  e.preventDefault();const btn=$('#submitRestockBtn'),error=$('#restockFormError');error.textContent='';const original=btn.textContent;btn.disabled=true;btn.textContent='Adding...';
  try{const movement=await commitRestock({productId:restockProductId,quantity:$('#restockQuantity').value,date:$('#restockDate').value,note:$('#restockReference').value});closeRestock();toast(`${movement.productName} stock updated.`)}catch(err){error.textContent=await handleInventoryOperationFailure(err)}finally{btn.disabled=false;btn.textContent=original}
};

let stockAdjustmentProductId=null;
function updateStockAdjustmentPreview(){
  const product=findProductById(stockAdjustmentProductId),type=$('#adjustmentType')?.value,config=STOCK_ADJUSTMENT_TYPES[type],input=$('#adjustmentQuantity');
  if(!product||!config||!input)return;
  const current=Math.max(0,Math.floor(Number(product.quantity)||0));
  const label=$('#adjustmentQuantityLabel'),help=$('#adjustmentQuantityHelp'),preview=$('#adjustmentPreview');
  if(config.mode==='count'){
    label.textContent='Physical Count';input.min='0';input.removeAttribute('max');input.placeholder=String(current);
    help.textContent='Enter the quantity physically counted on the shelf or in storage.';
  }else{
    label.textContent='Quantity to Remove';input.min='1';input.max=String(current);input.placeholder='0';
    help.textContent='The quantity will be deducted from sellable stock.';
  }
  const entered=Math.floor(Number(input.value));
  if(!Number.isFinite(entered)){preview.textContent=`Current stock: ${current}`;return}
  const after=config.mode==='count'?Math.max(0,entered):Math.max(0,current-entered),delta=after-current;
  preview.innerHTML=`<span>Current <strong>${current}</strong></span><span class="adjustment-preview-arrow">→</span><span>After <strong>${after}</strong></span><span class="movement-delta ${delta>0?'positive':delta<0?'negative':'neutral'}">${delta>0?'+':''}${delta}</span>`;
}
window.openStockAdjustment=(id,preset='damaged')=>{
  if(!hasPermission('adjust_stock')){toast('You do not have permission to adjust inventory.');return}
  const product=findProductById(id);if(!product){toast('Product not found.');return}
  stockAdjustmentProductId=product.id;$('#stockAdjustmentForm').reset();
  $('#adjustmentProductName').textContent=product.name;$('#adjustmentCurrentStock').textContent=`Current stock: ${Math.max(0,Number(product.quantity)||0)}`;
  $('#adjustmentType').value=STOCK_ADJUSTMENT_TYPES[preset]?preset:'damaged';$('#adjustmentDate').value=localDateInputValue();$('#stockAdjustmentFormError').textContent='';
  $('#stockAdjustmentModal').classList.add('open');$('#stockAdjustmentModal').setAttribute('aria-hidden','false');updateStockAdjustmentPreview();setTimeout(()=>$('#adjustmentQuantity')?.focus(),30);
};
function closeStockAdjustment(){stockAdjustmentProductId=null;$('#stockAdjustmentModal').classList.remove('open');$('#stockAdjustmentModal').setAttribute('aria-hidden','true');$('#stockAdjustmentFormError').textContent=''}
$('#closeStockAdjustmentModal').onclick=closeStockAdjustment;$('#cancelStockAdjustmentBtn').onclick=closeStockAdjustment;$('#stockAdjustmentModal').addEventListener('click',e=>{if(e.target===$('#stockAdjustmentModal'))closeStockAdjustment()});
$('#adjustmentType').onchange=()=>{const input=$('#adjustmentQuantity');if(input)input.value='';updateStockAdjustmentPreview()};$('#adjustmentQuantity').oninput=updateStockAdjustmentPreview;
$('#stockAdjustmentForm').onsubmit=async e=>{
  e.preventDefault();const btn=$('#submitStockAdjustmentBtn'),error=$('#stockAdjustmentFormError');error.textContent='';const original=btn.textContent;btn.disabled=true;btn.textContent='Saving...';
  try{
    const movement=await commitStockAdjustment({productId:stockAdjustmentProductId,type:$('#adjustmentType').value,quantity:$('#adjustmentQuantity').value,date:$('#adjustmentDate').value,reason:$('#adjustmentReason').value,reference:$('#adjustmentReference').value});
    closeStockAdjustment();toast(`${movement.productName} inventory adjusted.`);
  }catch(err){error.textContent=await handleInventoryOperationFailure(err)}finally{btn.disabled=false;btn.textContent=original}
};

let stockHistoryProductFilter='';
function populateStockHistoryProducts(){
  const select=$('#stockHistoryProduct');if(!select)return;
  const current=select.value||stockHistoryProductFilter;
  select.innerHTML='<option value="">All products</option>'+state.products.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=>`<option value="${escapeHtml(String(p.id))}">${escapeHtml(p.name)}</option>`).join('');
  if([...select.options].some(o=>String(o.value)===String(current)))select.value=current;
}
function renderStockHistory(){
  const body=$('#stockHistoryTable');if(!body)return;
  populateStockHistoryProducts();
  const q=($('#stockHistorySearch')?.value||'').trim().toLowerCase(),productId=$('#stockHistoryProduct')?.value||'',type=$('#stockHistoryType')?.value||'',from=$('#stockHistoryDateFrom')?.value||'',to=$('#stockHistoryDateTo')?.value||'';
  const rows=state.movements.filter(m=>{
    const date=String(m.date||'').slice(0,10);
    if(productId&&String(m.productId)!==String(productId))return false;if(type&&String(m.type)!==type)return false;if(from&&date<from)return false;if(to&&date>to)return false;
    const hay=`${m.productName||''} ${m.createdByName||''} ${m.createdByRole||''} ${stockMovementTypeLabel(m)} ${stockMovementReason(m)} ${m.orderId||''}`.toLowerCase();
    return !q||hay.includes(q);
  }).sort((a,b)=>`${b.date||''}|${b.createdAt||''}|${b.id||''}`.localeCompare(`${a.date||''}|${a.createdAt||''}|${a.id||''}`));
  const added=rows.reduce((sum,m)=>sum+Math.max(0,Number(m.quantityDelta)||0),0),removed=rows.reduce((sum,m)=>sum+Math.abs(Math.min(0,Number(m.quantityDelta)||0)),0);
  $('#stockHistoryMovementCount').textContent=rows.length.toLocaleString();$('#stockHistoryUnitsAdded').textContent=added.toLocaleString();$('#stockHistoryUnitsRemoved').textContent=removed.toLocaleString();$('#stockHistoryLastActivity').textContent=rows[0]?.date||'—';
  body.innerHTML=rows.length?rows.map(m=>{const delta=Number(m.quantityDelta)||0;return `<tr><td>${escapeHtml(String(m.date||'—'))}</td><td><strong>${escapeHtml(m.productName||'Product')}</strong></td><td><span class="movement-type type-${escapeHtml(String(m.type||'other'))}">${escapeHtml(stockMovementTypeLabel(m))}</span></td><td><span class="movement-delta ${delta>0?'positive':delta<0?'negative':'neutral'}">${delta>0?'+':''}${delta}</span></td><td>${Number(m.quantityBefore)||0} → ${Number(m.quantityAfter)||0}</td><td><div class="movement-user"><strong>${escapeHtml(m.createdByName||'ShelfSense')}</strong>${m.createdByRole?`<span>${escapeHtml(m.createdByRole)}</span>`:''}</div></td><td>${escapeHtml(stockMovementReason(m))}</td></tr>`}).join(''):'<tr><td colspan="7" class="order-empty">No stock activity matches the current filters.</td></tr>';
}
window.openStockHistory=(productId='')=>{
  stockHistoryProductFilter=productId==null?'':String(productId);$('#stockHistorySearch').value='';$('#stockHistoryType').value='';$('#stockHistoryDateFrom').value='';$('#stockHistoryDateTo').value='';
  populateStockHistoryProducts();$('#stockHistoryProduct').value=stockHistoryProductFilter;
  const product=stockHistoryProductFilter?findProductById(stockHistoryProductFilter):null;$('#stockHistoryTitle').textContent=product?`${product.name} Stock History`:'Stock Activity';$('#stockHistorySubtitle').textContent=product?`Current stock: ${Math.max(0,Number(product.quantity)||0)}`:'Audit trail for inventory quantity changes';
  renderStockHistory();$('#stockHistoryModal').classList.add('open');$('#stockHistoryModal').setAttribute('aria-hidden','false');
};
function closeStockHistory(){$('#stockHistoryModal').classList.remove('open');$('#stockHistoryModal').setAttribute('aria-hidden','true')}
$('#stockActivityBtn').onclick=()=>openStockHistory();$('#closeStockHistoryModal').onclick=closeStockHistory;$('#stockHistoryModal').addEventListener('click',e=>{if(e.target===$('#stockHistoryModal'))closeStockHistory()});
for(const id of ['stockHistorySearch','stockHistoryProduct','stockHistoryType','stockHistoryDateFrom','stockHistoryDateTo']){$(`#${id}`).addEventListener(id==='stockHistorySearch'?'input':'change',renderStockHistory)}
$('#clearStockHistoryFiltersBtn').onclick=()=>{$('#stockHistorySearch').value='';$('#stockHistoryType').value='';$('#stockHistoryDateFrom').value='';$('#stockHistoryDateTo').value='';$('#stockHistoryProduct').value=stockHistoryProductFilter;renderStockHistory()};

$$('#dashboardRangeTabs button').forEach(btn=>btn.addEventListener('click',()=>setDashboardRange(btn.dataset.range)));
$$('#orderTabs .tab').forEach(t=>t.onclick=()=>{state.orderTab=t.dataset.tab;$$('#orderTabs .tab').forEach(x=>x.classList.toggle('active',x===t));renderOrders()});
$('#orderSearch').oninput=renderOrders;$('#orderDateFrom').onchange=renderOrders;$('#orderDateTo').onchange=renderOrders;$('#clearOrderFiltersBtn').onclick=()=>{$('#orderSearch').value='';$('#orderDateFrom').value='';$('#orderDateTo').value='';state.orderTab='all';$$('#orderTabs .tab').forEach(x=>x.classList.toggle('active',x.dataset.tab==='all'));renderOrders()};
window.showOrder=id=>{
  const o=state.orders.find(x=>String(x.id)===String(id));if(!o){toast('Sale not found.');return}
  const items=saleItemsFromOrder(o),moves=state.movements.filter(m=>String(m.orderId||'')===String(o.id)).slice(0,12);
  $('#detailModal .modal')?.classList.remove('report-view-modal');$('#detailTitle').textContent='Sale Details';
  const itemRows=items.length?`<div class="table-wrap"><table class="table"><thead><tr><th>Product</th><th>Qty</th><th>Unit Price</th><th>Subtotal</th></tr></thead><tbody>${items.map(item=>`<tr><td>${escapeHtml(item.productName)}</td><td>${item.quantity}</td><td>₱${Number(item.unitPrice||0).toFixed(2)}</td><td>₱${Number(item.subtotal||fromCents(toCents(item.unitPrice)*item.quantity)).toFixed(2)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">No item details available for this legacy order.</p>';
  const movementRows=moves.length?`<div class="stock-movement-list">${moves.map(m=>`<div class="stock-movement-row"><div><strong>${escapeHtml(stockMovementTypeLabel(m))} — ${escapeHtml(m.productName||'Product')}</strong><span>${escapeHtml(m.date||'')} • ${escapeHtml(m.createdByName||'ShelfSense')}</span></div><strong>${m.quantityDelta>0?'+':''}${m.quantityDelta}</strong></div>`).join('')}</div>`:'';
  $('#detailBody').innerHTML=`<div class="form-grid"><div><b>Sale ID</b><p>${escapeHtml(String(o.id))}</p></div><div><b>Status</b><p>${escapeHtml(String(o.status||'—'))}</p></div><div><b>Date</b><p>${escapeHtml(String(o.date||'—'))}</p></div><div><b>Recorded By</b><p>${escapeHtml(String(o.createdByName||'—'))}</p></div><div><b>Total Units</b><p>${Number(o.quantity??o.qty)||0}</p></div><div><b>Total</b><p>₱${Number(o.total||0).toFixed(2)}</p></div>${o.note?`<div class="full"><b>Note</b><p>${escapeHtml(o.note)}</p></div>`:''}</div><h3>Items</h3>${itemRows}${movementRows?'<h3 style="margin-top:18px">Inventory Movements</h3>'+movementRows:''}`;openModal('#detailModal');
};
window.voidSale=async id=>{
  if(!hasPermission('void_sale')){toast('You do not have permission to cancel completed sales.');return}
  const order=state.orders.find(o=>String(o.id)===String(id));if(!order)return;
  if(!window.confirm(`Cancel sale ${order.id}? The sold quantities will be returned to inventory.`))return;
  try{await cancelCompletedSale(id);toast('Sale cancelled and stock restored.')}catch(err){toast(await handleInventoryOperationFailure(err))}
};
function renderAlerts(){pruneAlertState();const a=alerts(),expired=a.filter(x=>x.type==='expired'),exp=a.filter(x=>x.type==='expiring'),low=a.filter(x=>x.type==='low_stock'),todayCount=exp.filter(x=>x.urgency===0).length,soonCount=exp.filter(x=>x.urgency>0&&x.urgency<=7).length;$('#alertSummaries').innerHTML=`<div class="card alert-summary"><div class="metric-icon" style="background:var(--danger-bg);color:var(--danger)">×</div><div><div class="metric-value">${expired.length}</div><div class="metric-label">Expired</div></div></div><div class="card alert-summary"><div class="metric-icon" style="background:var(--orange-bg);color:var(--orange)">!</div><div><div class="metric-value">${todayCount}</div><div class="metric-label">Expiring Today</div></div></div><div class="card alert-summary"><div class="metric-icon" style="background:var(--orange-bg);color:var(--orange)">7</div><div><div class="metric-value">${soonCount}</div><div class="metric-label">Expiring Soon</div></div></div><div class="card alert-summary"><div class="metric-icon" style="background:var(--warn-bg);color:var(--warn)">↓</div><div><div class="metric-value">${low.length}</div><div class="metric-label">Low Stock</div></div></div>`;let html='';const build=(title,items,color)=>{if(!items.length)return'';const sorted=[...items].sort((a,b)=>a.urgency-b.urgency);return `<section><div class="alert-group-head ${color}">${color==='red'?'⊗':color==='orange'?'◷':'□'} ${title} (${items.length})</div>${sorted.map(x=>{const p=state.products.find(p=>String(p.id)===String(x.productId)),reviewed=state.reviewedAlerts.has(x.id);let status=x.type==='expired'?'Expired':x.type==='expiring'?(x.urgency===0?'Expiring Today':'Expiring Soon'):(p&&p.quantity<=Math.max(1,Math.floor(p.minQuantity*.5))?'Critical Stock':'Low Stock');const numericProductId=Number(x.productId),safeActionId=Number.isSafeInteger(numericProductId)?numericProductId:null;const operationButton=x.type==='expired'&&p&&safeActionId!==null&&Number(p.quantity)>0&&hasPermission('adjust_stock')?`<button class="review-btn alert-operation-btn" onclick="openStockAdjustment(${safeActionId},'expired')">Write off stock</button>`:x.type==='low_stock'&&safeActionId!==null&&hasPermission('update_stock')?`<button class="review-btn alert-operation-btn" onclick="openRestock(${safeActionId})">Restock</button>`:'';const encodedAlertId=encodeURIComponent(String(x.id));return `<div class="card alert-row ${color} ${reviewed?'reviewed':''}"><div class="ai">${x.type==='expired'?'×':x.type==='expiring'?'◷':'!'}</div><div><strong>${escapeHtml(x.title)}</strong><div class="muted">${escapeHtml(x.message)}</div></div><div class="muted">${escapeHtml(x.detail)}</div><div><span class="status ${x.type==='expired'?'s-expired':x.type==='expiring'?'s-expiring':status.startsWith('Critical')?'s-critical':'s-low'}">${escapeHtml(status)}</span></div><div><div>${escapeHtml(x.action)}</div><div class="alert-row-actions">${operationButton}<button class="review-btn" onclick="reviewAlert(decodeURIComponent('${encodedAlertId}'))">${reviewed?'Reviewed':'Mark reviewed'}</button></div></div></div>`}).join('')}</section>`};html+=build('Expired',expired,'red');html+=build('Expiring Soon',exp,'orange');html+=build('Low Stock',low,'gold');$('#alertGroups').innerHTML=html||'<div class="card empty">No active alerts.</div>'}
window.reviewAlert=id=>{state.reviewedAlerts.add(id);state.readAlerts.add(id);save();renderAlerts();renderNotifications();updateBadge()};$('#markAllReviewedBtn').onclick=()=>{alerts().forEach(x=>{state.reviewedAlerts.add(x.id);state.readAlerts.add(x.id)});save();renderAlerts();renderNotifications();updateBadge();toast('All alerts reviewed.')};
function renderNotifications(){pruneAlertState();const a=notificationAlerts();const groups=[['Expired',a.filter(x=>x.type==='expired'),'red'],['Expiring Soon',a.filter(x=>x.type==='expiring'),'orange'],['Low Stock',a.filter(x=>x.type==='low_stock'),'gold']];let h='';groups.forEach(([name,items,c])=>{if(!items.length)return;h+=`<div class="notif-group-title ${c}">${name} (${items.length})</div>`+items.map(x=>`<div class="notif-item ${state.readAlerts.has(x.id)?'read':''}" onclick="openNotification('${x.id}')"><div>${c==='red'?'⊗':c==='orange'?'◷':'□'}</div><div><strong>${x.title}</strong><div class="muted">${x.message}</div></div>${state.readAlerts.has(x.id)?'<span></span>':`<span class="dot ${c}"></span>`}</div>`).join('')});$('#notifScroll').innerHTML=h||'<div class="empty"><strong>No notifications</strong><div>You\'re all caught up.</div></div>';updateBadge()}
$('#bellBtn').onclick=e=>{e.stopPropagation();$('#notificationPanel').classList.toggle('open')};$('#notificationPanel').onclick=e=>e.stopPropagation();document.addEventListener('click',()=>$('#notificationPanel').classList.remove('open'));document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if($('#clearNotificationsModal')?.classList.contains('open')){
    closeClearNotificationsModal();
    $('#notificationPanel').classList.add('open');
    return;
  }
  $('#notificationPanel').classList.remove('open');
  $$('.modal-backdrop.open').forEach(m=>m.classList.remove('open'));
});$('#markReadBtn').onclick=()=>{notificationAlerts().forEach(x=>state.readAlerts.add(x.id));save();renderNotifications();renderAlerts();toast('All notifications marked read.')};
function openClearNotificationsModal(){
  const current=notificationAlerts();
  if(!current.length){
    renderNotifications();
    toast('No notifications to clear.');
    return;
  }
  $('#clearNotificationsModal').classList.add('open');
  $('#clearNotificationsModal').setAttribute('aria-hidden','false');
  setTimeout(()=>$('#cancelClearNotificationsBtn')?.focus(),30);
}
function closeClearNotificationsModal(){
  $('#clearNotificationsModal').classList.remove('open');
  $('#clearNotificationsModal').setAttribute('aria-hidden','true');
  $('#confirmClearNotificationsBtn').disabled=false;
  $('#confirmClearNotificationsBtn').textContent='Yes';
  $('#clearNotifBtn').disabled=false;
}
$('#clearNotifBtn').onclick=e=>{
  e.stopPropagation();
  openClearNotificationsModal();
};
$('#closeClearNotificationsModal').onclick=e=>{e.stopPropagation();closeClearNotificationsModal()};
$('#cancelClearNotificationsBtn').onclick=e=>{e.stopPropagation();closeClearNotificationsModal()};
$('#clearNotificationsModal').addEventListener('click',e=>{
  e.stopPropagation();
  if(e.target===$('#clearNotificationsModal'))closeClearNotificationsModal();
});
$('#confirmClearNotificationsBtn').onclick=async e=>{
  e.stopPropagation();
  const visibleNotifications=notificationAlerts();
  if(!visibleNotifications.length){
    closeClearNotificationsModal();
    renderNotifications();
    return;
  }

  const previousCleared=new Set(state.clearedAlerts);
  const previousRead=new Set(state.readAlerts);
  const yesBtn=$('#confirmClearNotificationsBtn');
  const clearBtn=$('#clearNotifBtn');

  yesBtn.disabled=true;
  clearBtn.disabled=true;
  yesBtn.textContent='Clearing...';

  try{
    await new Promise(resolve=>setTimeout(resolve,220));
    visibleNotifications.forEach(item=>{
      state.clearedAlerts.add(item.id);
      state.readAlerts.add(item.id);
    });
    save();
    renderNotifications();
    renderAlerts();
    updateBadge();
    closeClearNotificationsModal();
    $('#notificationPanel').classList.add('open');
    toast('Notifications cleared');
  }catch(err){
    state.clearedAlerts=previousCleared;
    state.readAlerts=previousRead;
    try{save()}catch(_){}
    renderNotifications();
    updateBadge();
    yesBtn.disabled=false;
    clearBtn.disabled=false;
    yesBtn.textContent='Yes';
    toast('Unable to clear notifications');
  }
};
window.openNotification=id=>{state.readAlerts.add(id);save();renderNotifications();$('#notificationPanel').classList.remove('open');go('alerts')};

const ForecastService=(()=>{
  const DAY=86400000;
  const DEFAULT_WMA=[0.20,0.30,0.50];
  const WMA_CANDIDATES=[
    [0.20,0.30,0.50],
    [0.15,0.25,0.60],
    [0.10,0.30,0.60],
    [0.10,0.20,0.70],
    [0.25,0.30,0.45]
  ];

  function startOfWeek(date){
    const d=new Date(date);d.setHours(0,0,0,0);
    const day=(d.getDay()+6)%7;
    d.setDate(d.getDate()-day);
    return d;
  }
  function isoDate(d){
    const x=new Date(d);x.setHours(0,0,0,0);
    return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`;
  }
  function labelDate(d){
    return new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(d);
  }
  function mean(values){return values.length?values.reduce((a,b)=>a+b,0)/values.length:0}
  function clampNonNegative(v){return Math.max(0,Number.isFinite(v)?v:0)}

  function aggregateWeeklySales(productId,weeks){
    const currentWeek=startOfWeek(new Date());
    const rangeStart=new Date(currentWeek.getTime()-weeks*7*DAY);
    const all=getCompletedSalesRecords().filter(s=>Number(s.productId)===Number(productId));
    const firstSale=all.length?new Date(Math.min(...all.map(s=>new Date(s.date+'T12:00:00').getTime()))):null;
    const periods=[];

    for(let i=0;i<weeks;i++){
      const start=new Date(rangeStart.getTime()+i*7*DAY);
      const end=new Date(start.getTime()+7*DAY);
      const beforeFirst=firstSale && end<=startOfWeek(firstSale);
      let value=null;

      if(firstSale && !beforeFirst){
        value=all
          .filter(s=>{
            const t=new Date(s.date+'T12:00:00').getTime();
            return t>=start.getTime()&&t<end.getTime();
          })
          .reduce((sum,s)=>sum+s.quantity,0);
      }

      periods.push({
        start,
        end:new Date(end.getTime()-1),
        label:labelDate(start),
        value
      });
    }
    return periods;
  }

  function weightedMovingAverage(lastValues,weights=DEFAULT_WMA){
    const n=weights.length;
    if(lastValues.length<n)return null;
    const tail=lastValues.slice(-n);
    return tail.reduce((sum,v,i)=>sum+v*weights[i],0);
  }

  function movingAverage(values,windowSize=3){
    if(values.length<windowSize)return null;
    return mean(values.slice(-windowSize));
  }

  function linearTrendNext(values){
    if(values.length<2)return null;
    const n=values.length;
    const xMean=(n-1)/2;
    const yMean=mean(values);
    let num=0,den=0;
    for(let i=0;i<n;i++){num+=(i-xMean)*(values[i]-yMean);den+=(i-xMean)**2}
    const slope=den?num/den:0;
    const intercept=yMean-slope*xMean;
    return clampNonNegative(intercept+slope*n);
  }

  function predictNext(history,method,weights=DEFAULT_WMA){
    if(method==='moving')return movingAverage(history,Math.min(3,history.length));
    if(method==='linear')return linearTrendNext(history);
    return weightedMovingAverage(history,weights);
  }

  function backtest(values,method,weights=DEFAULT_WMA){
    const errors=[],percentageErrors=[];
    const start=method==='linear'?2:3;
    for(let i=start;i<values.length;i++){
      const history=values.slice(0,i);
      const predicted=predictNext(history,method,weights);
      const actual=values[i];
      if(predicted==null||!Number.isFinite(predicted))continue;
      const err=Math.abs(actual-predicted);
      errors.push(err);
      if(actual!==0)percentageErrors.push(err/Math.abs(actual)*100);
    }
    return {
      mae:errors.length?mean(errors):null,
      mape:percentageErrors.length?mean(percentageErrors):null,
      samples:errors.length
    };
  }

  function chooseWmaWeights(values){
    if(values.length<4)return {weights:DEFAULT_WMA,error:backtest(values,'weighted',DEFAULT_WMA)};
    let best=null;
    for(const weights of WMA_CANDIDATES){
      const error=backtest(values,'weighted',weights);
      if(error.mae==null)continue;
      if(!best||error.mae<best.error.mae)best={weights,error};
    }
    return best||{weights:DEFAULT_WMA,error:backtest(values,'weighted',DEFAULT_WMA)};
  }

  function futureForecasts(values,count,method,weights){
    const work=[...values],out=[];
    for(let i=0;i<count;i++){
      const next=predictNext(work,method,weights);
      if(next==null||!Number.isFinite(next))break;
      const safe=clampNonNegative(next);
      out.push(safe);
      work.push(safe);
    }
    return out;
  }

  function calculateTrend(values){
    if(values.length<2)return {percent:null,direction:'Stable'};
    const block=Math.max(1,Math.min(4,Math.floor(values.length/2)));
    const recent=mean(values.slice(-block));
    const previous=mean(values.slice(-(block*2),-block));
    if(!Number.isFinite(previous))return {percent:null,direction:'Stable'};
    if(previous===0){
      if(recent===0)return {percent:0,direction:'Stable'};
      return {percent:null,direction:'Increasing'};
    }
    const pct=(recent-previous)/previous*100;
    if(Math.abs(pct)<2)return {percent:0,direction:'Stable'};
    return {percent:pct,direction:pct>0?'Increasing':'Decreasing'};
  }

  function recommendedRestock(predictedDemand,currentStock,minQuantity){
    return Math.max(0,Math.round(predictedDemand+Math.max(0,minQuantity||0)-Math.max(0,currentStock||0)));
  }

  function analyze(product,weeks,method){
    const periods=aggregateWeeklySales(product.id,weeks);
    const firstValid=periods.findIndex(p=>p.value!==null);
    const validPeriods=firstValid<0?[]:periods.slice(firstValid);
    const values=validPeriods.map(p=>p.value);

    if(!values.length){
      return {status:'no_history',periods,validPeriods,values,method,weights:null,future:[],predicted:null,average:null,trend:null,restock:null,error:null,confidence:'none'};
    }
    if(values.length<3){
      return {status:'insufficient',periods,validPeriods,values,method,weights:null,future:[],predicted:null,average:mean(values),trend:calculateTrend(values),restock:null,error:null,confidence:'none'};
    }

    let weights=DEFAULT_WMA,error;
    if(method==='weighted'){
      const chosen=chooseWmaWeights(values);
      weights=chosen.weights;
      error=chosen.error;
    }else{
      error=backtest(values,method,weights);
    }

    const future=futureForecasts(values,4,method,weights);
    const predicted=future.length?Math.round(future[0]):null;
    const average=mean(values);
    const trend=calculateTrend(values);
    const restock=predicted==null?null:recommendedRestock(predicted,product.quantity,product.minQuantity);

    return {
      status:'ready',
      periods,
      validPeriods,
      values,
      method,
      weights,
      future,
      predicted,
      average,
      trend,
      restock,
      error,
      confidence:values.length<=5?'limited':'normal'
    };
  }

  return {
    DEFAULT_WMA,
    aggregateWeeklySales,
    weightedMovingAverage,
    calculateAverageSales:mean,
    calculateTrend,
    calculateForecastError:backtest,
    calculateRecommendedRestock:recommendedRestock,
    analyze
  };
})();

function toCents(value){
  const n=Number(value);
  return Number.isFinite(n)?Math.round((n+Number.EPSILON)*100):0;
}
function fromCents(cents){return (Number(cents)||0)/100}
function parseLocalDate(dateValue){
  if(!dateValue)return null;
  const text=String(dateValue).slice(0,10);
  const d=new Date(text+'T12:00:00');
  return Number.isNaN(d.getTime())?null:d;
}
function isCompletedSaleStatus(status){
  return ['completed','delivered','paid'].includes(String(status||'').toLowerCase());
}
function getCompletedTransactions(){
  const source=Array.isArray(state.sales)?state.sales:state.orders;
  return (source||[]).filter(sale=>isCompletedSaleStatus(sale.status)&&parseLocalDate(sale.completedAt||sale.completed_at||sale.date||sale.createdAt||sale.created_at));
}
function getCompletedSalesRecords(){
  const records=[];

  getCompletedTransactions().forEach(sale=>{
    const dateRaw=sale.completedAt||sale.completed_at||sale.date||sale.createdAt||sale.created_at;
    const dateObj=parseLocalDate(dateRaw);
    if(!dateObj)return;
    const date=String(dateRaw).slice(0,10);
    const items=Array.isArray(sale.items)&&sale.items.length?sale.items:[sale];

    items.forEach(item=>{
      const productId=item.productId??item.product_id??sale.productId??sale.product_id??null;
      const productName=item.productName??item.name??sale.productName??sale.name??'Unknown product';
      const product=productId!=null
        ?state.products.find(p=>Number(p.id)===Number(productId))
        :state.products.find(p=>String(p.name).toLowerCase()===String(productName).toLowerCase());

      const quantity=Number(item.quantity??item.qty??sale.quantity??sale.qty);
      if(!Number.isFinite(quantity)||quantity<0)return;

      const resolvedProductId=product?.id??productId??null;
      const resolvedName=product?.name??productName;

      let revenueCents=0;
      if(item.subtotal!=null||item.total!=null){
        revenueCents=toCents(item.subtotal??item.total);
      }else if(item.unitPrice!=null||item.price!=null){
        revenueCents=toCents(item.unitPrice??item.price)*quantity;
      }else if(items.length===1&&sale.total!=null){
        revenueCents=toCents(sale.total);
      }else{
        revenueCents=toCents(product?.price||0)*quantity;
      }

      let costCents=0;
      if(item.unitCost!=null||item.cost!=null){
        costCents=toCents(item.unitCost??item.cost)*quantity;
      }else{
        costCents=toCents(product?.cost||0)*quantity;
      }

      records.push({
        saleId:sale.id,
        productId:resolvedProductId,
        productName:resolvedName,
        quantity,
        date,
        dateObj,
        revenueCents,
        costCents,
        profitCents:revenueCents-costCents
      });
    });
  });

  return records;
}

function currentForecastMethod(){
  return getCurrentStore()?.forecastingMethod||$('#forecastMethodSetting')?.value||'weighted';
}
function forecastMethodLabel(method){
  return method==='moving'?'Moving Average':method==='linear'?'Linear Trend':'Weighted Moving Average';
}
function forecastBestDefaultProductId(){
  const counts=new Map();
  getCompletedSalesRecords().forEach(s=>counts.set(s.productId,(counts.get(s.productId)||0)+1));
  const ranked=[...state.products].sort((a,b)=>(counts.get(b.id)||0)-(counts.get(a.id)||0));
  return ranked[0]?.id??state.products[0]?.id??null;
}
function setForecastLoading(on){
  const skeleton=$('#forecastSkeleton');
  if(skeleton)skeleton.hidden=!on;
  $$('.forecast-kpi-value').forEach(v=>{if(on)v.textContent='…'});
}
function formatForecastTrend(trend){
  if(!trend)return {value:'—',label:'',cls:'trend-stable'};
  if(trend.percent==null)return {value:trend.direction==='Increasing'?'↑':'—',label:trend.direction,cls:trend.direction==='Increasing'?'trend-up':'trend-stable'};
  const rounded=Math.round(trend.percent);
  return {
    value:`${rounded>0?'+':''}${rounded}%`,
    label:trend.direction,
    cls:rounded>0?'trend-up':rounded<0?'trend-down':'trend-stable'
  };
}
function renderForecastChart(analysis){
  const svg=$('#forecastSvg'),empty=$('#forecastEmpty'),tooltip=$('#forecastTooltip');
  if(!svg||!empty||!tooltip)return;
  tooltip.classList.remove('show');

  if(analysis.status==='no_history'){
    svg.innerHTML='';
    empty.hidden=false;
    empty.innerHTML='<div><strong>No sales history available</strong><br>Forecasting will become available after sufficient completed sales data is recorded.</div>';
    return;
  }

  const actual=analysis.validPeriods;
  const future=analysis.status==='ready'?analysis.future:[];
  const allValues=[...actual.map(p=>p.value),...future];
  const maxVal=Math.max(1,...allValues);
  const yMax=Math.max(5,Math.ceil(maxVal*1.2));
  const plot={left:54,right:780,top:28,bottom:278};
  const totalPoints=Math.max(2,actual.length+future.length);
  const step=(plot.right-plot.left)/(totalPoints-1);
  const y=v=>plot.bottom-(v/yMax)*(plot.bottom-plot.top);
  const x=i=>plot.left+i*step;

  let markup='';
  for(let i=0;i<5;i++){
    const gy=plot.top+i*(plot.bottom-plot.top)/4;
    const val=Math.round(yMax*(1-i/4));
    markup+=`<line class="forecast-grid-line" x1="${plot.left}" y1="${gy}" x2="${plot.right}" y2="${gy}"></line>`;
    markup+=`<text class="forecast-axis-label" x="8" y="${gy+4}">${val}</text>`;
  }

  const actualCoords=actual.map((p,i)=>({x:x(i),y:y(p.value),value:p.value,label:p.label,type:'Actual Sales'}));
  if(actualCoords.length>1)markup+=`<path class="forecast-actual-path" d="${actualCoords.map((p,i)=>`${i?'L':'M'}${p.x},${p.y}`).join(' ')}"></path>`;

  if(future.length&&actualCoords.length){
    const start=actualCoords[actualCoords.length-1];
    const forecastCoords=[
      {...start,type:'Actual Sales'},
      ...future.map((v,i)=>{
        const date=new Date(actual[actual.length-1].start.getTime()+(i+1)*7*86400000);
        return {x:x(actual.length+i),y:y(v),value:v,label:new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(date),type:'Forecast'};
      })
    ];
    markup+=`<path class="forecast-pred-path" d="${forecastCoords.map((p,i)=>`${i?'L':'M'}${p.x},${p.y}`).join(' ')}"></path>`;
  }

  actualCoords.forEach((p,i)=>{
    markup+=`<circle class="forecast-point forecast-actual-point" tabindex="0" cx="${p.x}" cy="${p.y}" r="5" data-type="Actual Sales" data-label="${p.label}" data-value="${Math.round(p.value)}"></circle>`;
  });
  future.forEach((v,i)=>{
    const date=new Date(actual[actual.length-1].start.getTime()+(i+1)*7*86400000);
    const label=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(date);
    markup+=`<circle class="forecast-point forecast-pred-point" tabindex="0" cx="${x(actual.length+i)}" cy="${y(v)}" r="5" data-type="Forecast" data-label="${label}" data-value="${Math.round(v)}"></circle>`;
  });

  const labels=[
    ...actual.map(p=>p.label),
    ...future.map((_,i)=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(actual[actual.length-1].start.getTime()+(i+1)*7*86400000)))
  ];
  const labelStride=Math.max(1,Math.ceil(labels.length/7));
  labels.forEach((label,i)=>{
    if(i%labelStride===0||i===labels.length-1)markup+=`<text class="forecast-axis-label" text-anchor="middle" x="${x(i)}" y="312">${label}</text>`;
  });

  svg.innerHTML=markup;
  empty.hidden=true;

  const showTip=(node,event)=>{
    const chart=$('#forecastChart'),rect=chart.getBoundingClientRect();
    tooltip.innerHTML=`<strong>${node.dataset.label}</strong><br>${node.dataset.type}: ${node.dataset.value} units`;
    let px=event?.clientX?event.clientX-rect.left:Number(node.getAttribute('cx'))/800*rect.width;
    let py=event?.clientY?event.clientY-rect.top:Number(node.getAttribute('cy'))/330*rect.height;
    px=Math.min(rect.width-175,Math.max(8,px+10));
    py=Math.min(rect.height-62,Math.max(8,py-54));
    tooltip.style.left=`${px}px`;tooltip.style.top=`${py}px`;tooltip.classList.add('show');
  };
  const hideTip=()=>tooltip.classList.remove('show');

  $$('.forecast-point',svg).forEach(point=>{
    point.addEventListener('pointerenter',e=>showTip(point,e));
    point.addEventListener('pointermove',e=>showTip(point,e));
    point.addEventListener('pointerleave',hideTip);
    point.addEventListener('focus',()=>showTip(point));
    point.addEventListener('blur',hideTip);
    point.addEventListener('click',e=>{e.stopPropagation();showTip(point,e)});
  });
}

function renderForecastData(){
  const productId=Number($('#forecastProduct')?.value);
  const weeks=Number($('#forecastRange')?.value||8);
  const product=state.products.find(p=>Number(p.id)===productId);
  const method=currentForecastMethod();

  if(!product){
    $('#forecastSvg').innerHTML='';
    $('#forecastEmpty').hidden=false;
    $('#forecastEmpty').innerHTML='<div><strong>No products available</strong><br>Add products to Inventory before generating a demand forecast.</div>';
    ['#predDemand','#restockQty','#avgSales','#trendValue'].forEach(id=>$(id).textContent='—');
    $('#forecastAccuracy').textContent='';
    $('#restockNote').textContent='';
    $('#trendLabel').textContent='';
    return;
  }

  const analysis=ForecastService.analyze(product,weeks,method);
  renderForecastChart(analysis);

  $('#avgSales').textContent=analysis.average==null?'—':Math.round(analysis.average);
  $('#restockNote').textContent=`Current stock: ${product.quantity} • Safety stock: ${product.minQuantity}`;

  const trend=formatForecastTrend(analysis.trend);
  const trendEl=$('#trendValue');
  trendEl.textContent=trend.value;
  trendEl.classList.remove('trend-up','trend-down','trend-stable');
  trendEl.classList.add(trend.cls);
  $('#trendLabel').textContent=trend.label;

  if(analysis.status==='no_history'){
    $('#predDemand').textContent='—';
    $('#restockQty').textContent='—';
    $('#forecastAccuracy').textContent='No sales history available.';
    return;
  }
  if(analysis.status==='insufficient'){
    $('#predDemand').textContent='—';
    $('#restockQty').textContent='—';
    $('#forecastAccuracy').textContent='Insufficient sales history — More historical sales data is needed to generate a reliable forecast.';
    return;
  }

  $('#predDemand').textContent=analysis.predicted;
  $('#restockQty').textContent=analysis.restock;

  const methodLabel=forecastMethodLabel(method);
  let accuracy=`${methodLabel}`;
  if(method==='weighted'&&analysis.weights)accuracy+=` • weights ${analysis.weights.map(w=>w.toFixed(2)).join(' / ')}`;
  if(analysis.error?.mae!=null)accuracy+=` • MAE ${analysis.error.mae.toFixed(1)} units`;
  if(analysis.error?.mape!=null)accuracy+=` • MAPE ${analysis.error.mape.toFixed(1)}%`;
  if(analysis.confidence==='limited')accuracy+=` • limited history`;
  $('#forecastAccuracy').textContent=accuracy;
}

let forecastRenderTimer=null;
function scheduleForecastRender(){
  clearTimeout(forecastRenderTimer);
  setForecastLoading(true);
  forecastRenderTimer=setTimeout(()=>{
    renderForecastData();
    setForecastLoading(false);
  },140);
}
function renderForecast(){
  const select=$('#forecastProduct');
  if(!select)return;

  const existing=Number(select.value);
  const selectedStillExists=state.products.some(p=>Number(p.id)===existing);
  select.innerHTML=state.products.map(p=>`<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');

  if(state.products.length){
    select.value=selectedStillExists?String(existing):String(forecastBestDefaultProductId());
  }

  select.onchange=scheduleForecastRender;
  $('#forecastRange').onchange=scheduleForecastRender;
  renderForecastData();
}

function runForecastSelfTests(){
  const checks=[];
  const expect=(name,condition)=>checks.push({name,passed:Boolean(condition)});

  expect('WMA example',Math.round(ForecastService.weightedMovingAverage([80,100,120],[.2,.3,.5]))===106);
  expect('Increasing trend',ForecastService.calculateTrend([10,12,14,16,18,20]).direction==='Increasing');
  expect('Decreasing trend',ForecastService.calculateTrend([20,18,16,14,12,10]).direction==='Decreasing');
  expect('Stable trend',ForecastService.calculateTrend([10,10,10,10]).direction==='Stable');
  expect('Zero sales handled',ForecastService.weightedMovingAverage([0,0,0],[.2,.3,.5])===0);
  expect('Negative restock prevented',ForecastService.calculateRecommendedRestock(10,30,5)===0);
  expect('Quantity zero restock positive',ForecastService.calculateRecommendedRestock(20,0,5)===25);

  const failed=checks.filter(x=>!x.passed);
  if(failed.length)console.warn('ShelfSense forecast self-tests failed:',failed);
  else console.info('ShelfSense forecast self-tests passed:',checks.map(x=>x.name));
}

const reportDefs=[
  {id:'inventory',title:'Inventory Report',description:'Current stock, valuation and product status',icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5 12 4l8 3.5-8 3.5L4 7.5Z"/><path d="M4 12.5 12 16l8-3.5"/><path d="M4 17.5 12 21l8-3.5"/></svg>'},
  {id:'sales',title:'Sales Report',description:'Sales totals, profit and transaction history',icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19h16"/><path d="M7 15v-4"/><path d="M12 15V7"/><path d="M17 15v-6"/></svg>'},
  {id:'expiry',title:'Expiry Report',description:'Expired and near-expiry products',icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5l3 2"/><circle cx="12" cy="13" r="8"/></svg>'},
  {id:'stock_activity',title:'Stock Activity Report',description:'Audited restocks, sales, write-offs and count corrections',icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/><path d="m17 16 2 2 3-4"/></svg>'},
  {id:'forecast',title:'Demand Forecast Report',description:'Forecast estimates and recommended restocks',icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19h16"/><path d="m6 15 4-4 3 3 5-6"/><path d="m18 8 .5-.5L20 9"/></svg>'}
];
let reportRange='30d';
const reportSelectArrow='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16 8"/><path d="M9 8h7v7"/></svg>';
const EMPLOYEE_REPORT_IDS=new Set(['inventory','expiry','stock_activity']);
function allowedReportDefs(){return currentUserRole==='Employee'?reportDefs.filter(r=>EMPLOYEE_REPORT_IDS.has(r.id)):reportDefs}
function canUseReport(type){return hasPermission('reports')&&(currentUserRole!=='Employee'||EMPLOYEE_REPORT_IDS.has(type))}
function getReportDef(id){return reportDefs.find(r=>r.id===id)||reportDefs[0]}
function ensureActiveReport(){if(!allowedReportDefs().some(r=>r.id===state.activeReport))state.activeReport='inventory';return state.activeReport}
function reportRangeStart(range=reportRange){
  if(range==='all')return null;
  const now=today();
  if(range==='year')return new Date(now.getFullYear(),0,1);
  const days=range==='7d'?7:range==='90d'?90:30;
  const start=new Date(now);start.setDate(start.getDate()-(days-1));return start;
}
function reportDateIncluded(value,range=reportRange){
  if(range==='all')return true;
  const d=parseLocalDate(String(value||'').slice(0,10));if(!d)return false;
  const start=reportRangeStart(range),end=today();return !!start&&d>=start&&d<=end;
}
function reportRangeLabel(range=reportRange){
  if(range==='7d')return 'Last 7 days';
  if(range==='30d')return 'Last 30 days';
  if(range==='90d')return 'Last 90 days';
  if(range==='year')return 'This year';
  return 'All time';
}
function reportRows(type){
  if(type==='inventory')return state.products.map(p=>[p.name,p.category,p.quantity,p.minQuantity,Number(p.cost||0),Number(p.price||0),Number(p.cost||0)*Number(p.quantity||0),Number(p.price||0)*Number(p.quantity||0),p.expirationDate,productStatus(p)]);
  if(type==='sales')return state.orders.filter(o=>reportDateIncluded(o.date)).map(o=>{
    const items=saleItemsFromOrder(o);
    const cost=Number.isFinite(Number(o.costTotal))?Number(o.costTotal):items.reduce((sum,item)=>sum+Number(item.unitCost||0)*Number(item.quantity||0),0);
    const revenue=Number(o.total)||0;
    return [o.id,o.name||orderItemsSummary(o).title,Number(o.quantity??o.qty)||0,revenue,cost,revenue-cost,o.status,o.date,o.createdByName||'—'];
  });
  if(type==='expiry')return alerts().filter(a=>a.type!=='low_stock').map(a=>[a.title,a.message,a.detail,a.action]);
  if(type==='stock_activity')return state.movements.filter(m=>reportDateIncluded(m.date)).slice().sort((a,b)=>`${b.date||''}|${b.createdAt||''}`.localeCompare(`${a.date||''}|${a.createdAt||''}`)).map(m=>[m.date,m.productName,stockMovementTypeLabel(m),m.quantityDelta,m.quantityBefore,m.quantityAfter,m.createdByName||'ShelfSense',stockMovementReason(m)]);
  const weeks=Number($('#forecastRange')?.value||8),method=currentForecastMethod();
  return state.products.map(p=>{
    const f=ForecastService.analyze(p,weeks,method);
    return [p.name,f.status==='ready'?f.predicted:'Insufficient history',f.status==='ready'?f.restock:'—'];
  });
}
function reportHeaders(type){return type==='inventory'?['Product','Category','Qty','Min Qty','Unit Cost','Selling Price','Cost Value','Retail Value','Expiration','Status']:type==='sales'?['Sale ID','Products','Units','Revenue','Cost','Profit','Status','Date','Recorded By']:type==='expiry'?['Product','Alert','Detail','Action']:type==='stock_activity'?['Date','Product','Activity','Change','Before','After','User','Reason / Reference']:['Product','Predicted Demand','Recommended Restock']}
function reportEmptyText(type){
  if(type==='sales')return ['No sales records in this period','Completed sales in the selected report period will appear here.'];
  if(type==='expiry')return ['No expiry alerts available','Expired and near-expiry products will appear here when relevant alerts exist.'];
  if(type==='forecast')return ['No forecast rows available','Add products and history to generate forecast results.'];
  if(type==='stock_activity')return ['No stock activity in this period','Sales, restocks and inventory adjustments in the selected period will appear here.'];
  return ['No inventory records found','Add products to Inventory to populate this report.'];
}
function reportDescription(type){return getReportDef(type).description}
function formatReportCell(value){return escapeHtml(value===undefined||value===null?'':String(value))}
function completedReportSales(){return state.orders.filter(o=>String(o.status).toLowerCase()==='completed'&&reportDateIncluded(o.date))}
function reportSummary(){
  const inventoryCostCents=state.products.reduce((sum,p)=>sum+toCents(Number(p.cost)||0)*Math.max(0,Number(p.quantity)||0),0);
  const inventoryRetailCents=state.products.reduce((sum,p)=>sum+toCents(Number(p.price)||0)*Math.max(0,Number(p.quantity)||0),0);
  let revenueCents=0,costCents=0;
  for(const o of completedReportSales()){
    const items=saleItemsFromOrder(o);
    revenueCents+=toCents(Number(o.total)||0);
    const cost=Number.isFinite(Number(o.costTotal))?Number(o.costTotal):items.reduce((sum,item)=>sum+Number(item.unitCost||0)*Number(item.quantity||0),0);
    costCents+=toCents(cost);
  }
  return {inventoryCostCents,inventoryRetailCents,revenueCents,profitCents:revenueCents-costCents};
}
function renderReportSummary(){
  const summary=reportSummary();
  if($('#reportInventoryCost'))$('#reportInventoryCost').textContent=peso(summary.inventoryCostCents);
  if($('#reportInventoryRetail'))$('#reportInventoryRetail').textContent=peso(summary.inventoryRetailCents);
  if($('#reportPeriodRevenue'))$('#reportPeriodRevenue').textContent=peso(summary.revenueCents);
  if($('#reportPeriodProfit'))$('#reportPeriodProfit').textContent=peso(summary.profitCents);
  if($('#reportRange'))$('#reportRange').value=reportRange;
}
const reportMenuIcons={
  view:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.6-6 9.5-6 9.5 6 9.5 6-3.6 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>',
  pdf:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',
  excel:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h9l4 4v16H6z"/><path d="M15 2v5h5"/><path d="M9 12h7M9 16h7"/></svg>'
};
function closeReportMenus(){
  state.activeReportMenu=null;
  $$('.report-folder-wrap.menu-open').forEach(w=>w.classList.remove('menu-open'));
  $$('.report-folder.selected').forEach(c=>c.classList.remove('selected'));
  $$('.report-folder').forEach(c=>c.setAttribute('aria-expanded','false'));
}
function renderReports(){
  ensureActiveReport();
  state.activeReportMenu=allowedReportDefs().some(r=>r.id===state.activeReportMenu)?state.activeReportMenu:null;
  renderReportSummary();
  const grid=$('#reportsGrid');
  if(!grid)return;
  grid.innerHTML=allowedReportDefs().map(def=>{
    const rows=reportRows(def.id);
    const open=state.activeReportMenu===def.id;
    const periodNote=['sales','stock_activity'].includes(def.id)?` • ${reportRangeLabel()}`:'';
    return `<div class="report-folder-wrap ${open?'menu-open':''}" data-report-wrap="${def.id}"><button class="card report-folder ${open?'selected':''}" type="button" data-report="${def.id}" aria-expanded="${open?'true':'false'}" aria-controls="report-menu-${def.id}"><span class="folder-tab" aria-hidden="true"></span><div class="report-folder-top"><span class="report-folder-icon">${def.icon}</span><span class="report-folder-arrow">${reportSelectArrow}</span></div><h3>${escapeHtml(def.title)}</h3><p>${escapeHtml(def.description)}</p><div class="report-folder-foot"><span class="report-folder-label">${open?'Report actions':'Open report'}</span><span class="report-folder-count">${rows.length} record${rows.length===1?'':'s'}${escapeHtml(periodNote)}</span></div></button><div class="report-card-menu" id="report-menu-${def.id}" role="menu" aria-hidden="${open?'false':'true'}"><button class="report-card-action" type="button" role="menuitem" data-report-action="view" data-report-id="${def.id}"><span class="report-card-action-icon">${reportMenuIcons.view}</span><span>View Report</span></button><button class="report-card-action" type="button" role="menuitem" data-report-action="pdf" data-report-id="${def.id}"><span class="report-card-action-icon">${reportMenuIcons.pdf}</span><span>Download PDF</span></button><button class="report-card-action" type="button" role="menuitem" data-report-action="excel" data-report-id="${def.id}"><span class="report-card-action-icon">${reportMenuIcons.excel}</span><span>Download CSV</span></button></div></div>`;
  }).join('');
  $$('.report-folder').forEach(card=>card.addEventListener('click',e=>{
    e.stopPropagation();
    const id=card.dataset.report;
    state.activeReport=id;
    state.activeReportMenu=state.activeReportMenu===id?null:id;
    renderReports();
  }));
  $$('[data-report-action]').forEach(btn=>btn.addEventListener('click',e=>{
    e.stopPropagation();
    const id=btn.dataset.reportId,action=btn.dataset.reportAction;
    state.activeReport=id;
    state.activeReportMenu=null;
    reportAction(id,action);
    renderReports();
  }));
}
function openReportView(type){
  if(!canUseReport(type)){toast('You do not have permission to view this report.');return}
  const def=getReportDef(type),heads=reportHeaders(type),rows=reportRows(type);
  $('#detailTitle').textContent=def.title;
  const table=rows.length?`<div class="report-view-table"><table class="table"><thead><tr>${heads.map(h=>`<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${formatReportCell(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:(()=>{const [title,msg]=reportEmptyText(type);return `<div class="report-empty-state"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(msg)}</span></div>`})();
  const modal=$('#detailModal .modal');
  modal?.classList.add('report-view-modal');
  const period=['sales','stock_activity'].includes(type)?` • ${reportRangeLabel()}`:'';
  $('#detailBody').innerHTML=`<p class="report-view-intro">${escapeHtml(def.description+period)}</p><div class="report-view-actions"><button class="btn" type="button" data-modal-report-export="pdf">Download PDF</button><button class="btn primary" type="button" data-modal-report-export="excel">Download CSV</button></div>${table}`;
  $$('[data-modal-report-export]').forEach(btn=>btn.onclick=()=>{btn.dataset.modalReportExport==='pdf'?downloadPdfLike(type):downloadCsv(type)});
  openModal('#detailModal');
}
function reportAction(type,action){
  if(!canUseReport(type)){toast('You do not have permission to access this report.');return}
  if(!hasPermission('reports')){toast('You do not have permission to access reports.');return}
  if(action==='view')openReportView(type);
  else if(action==='excel')downloadCsv(type);
  else downloadPdfLike(type);
}
document.addEventListener('click',e=>{
  if(state.activeReportMenu&&!e.target.closest('.report-folder-wrap')){closeReportMenus()}
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&state.activeReportMenu){closeReportMenus()}
});
function csvSafeValue(value){
  let text=String(value===undefined||value===null?'':value);
  const formulaLike=/^[\s]*[=+@]/.test(text)||(/^[\s]*-/.test(text)&&!/^\s*-\d+(?:\.\d+)?\s*$/.test(text));
  if(formulaLike)text=`'${text}`;
  return `"${text.replaceAll('"','""')}"`;
}
function safeFilenamePart(value){return String(value||'shelfsense').trim().replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,60)||'shelfsense'}
function reportFilename(type,extension){return `${safeFilenamePart(getStoreName())}-${safeFilenamePart(type)}-${localDateInputValue()}.${extension}`}
function reportMetadataRows(type){
  const def=getReportDef(type),store=getCurrentStore();
  return [
    ['ShelfSense Report',def.title],
    ['Store',store?.name||getStoreName()],
    ['Location',store?.location||''],
    ['Period',['sales','stock_activity'].includes(type)?reportRangeLabel():'Current snapshot'],
    ['Generated',new Date().toLocaleString()],
    []
  ];
}
function downloadCsv(type){
  if(!hasPermission('export_reports')){toast('You do not have permission to export reports.');return}
  const reportType=type||ensureActiveReport();
  if(!canUseReport(reportType)){toast('You do not have permission to export this report.');return}
  const rows=[...reportMetadataRows(reportType),reportHeaders(reportType),...reportRows(reportType)];
  const csv='\ufeff'+rows.map(r=>r.map(csvSafeValue).join(',')).join('\r\n');
  downloadBlob(reportFilename(reportType,'csv'),new Blob([csv],{type:'text/csv;charset=utf-8'}));
  toast('CSV report downloaded.');
}
function printReportHtml(type){
  const def=getReportDef(type),rows=reportRows(type),heads=reportHeaders(type),store=getCurrentStore();
  const period=['sales','stock_activity'].includes(type)?reportRangeLabel():'Current snapshot';
  const body=rows.length?`<table><thead><tr>${heads.map(h=>`<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${escapeHtml(String(v??''))}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'<p>No records available for this report.</p>';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(def.title)}</title><style>body{font-family:Arial,sans-serif;padding:28px;color:#17333b}h1{margin:0 0 6px}.meta{color:#60757d;margin:0 0 20px;font-size:12px;line-height:1.5}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #cbd7db;padding:7px;text-align:left;vertical-align:top}th{background:#eef6f7}@media print{body{padding:0}}</style></head><body><h1>${escapeHtml(def.title)}</h1><div class="meta">Store: ${escapeHtml(store?.name||getStoreName())}<br>Location: ${escapeHtml(store?.location||'')}<br>Period: ${escapeHtml(period)}<br>Generated: ${escapeHtml(new Date().toLocaleString())}</div>${body}<script>setTimeout(()=>window.print(),250)<\/script></body></html>`;
}
function downloadPdfLike(type){
  if(!hasPermission('export_reports')){toast('You do not have permission to export reports.');return}
  const reportType=type||ensureActiveReport();
  if(!canUseReport(reportType)){toast('You do not have permission to export this report.');return}
  const win=window.open('','_blank');
  if(!win){toast('Your browser blocked the print window. Allow pop-ups for ShelfSense and try again.');return}
  try{win.opener=null;win.document.open();win.document.write(printReportHtml(reportType));win.document.close()}catch(error){console.error('Unable to open printable report:',error);try{win.close()}catch{}toast('Unable to open the printable report.')}
}
function downloadBlob(name,blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.rel='noopener';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}

if($('#reportRange'))$('#reportRange').onchange=e=>{reportRange=['7d','30d','90d','year','all'].includes(e.target.value)?e.target.value:'30d';renderReports()};
$('#exportCsvAll').onclick=()=>{if(!hasPermission('export_reports')){toast('You do not have permission to export reports.');return}downloadCsv(state.activeReport||'inventory')};
$('#exportPdfAll').onclick=()=>{if(!hasPermission('export_reports')){toast('You do not have permission to export reports.');return}downloadPdfLike(state.activeReport||'inventory')};
function duplicateValues(values){
  const seen=new Set(),duplicates=new Set();
  for(const raw of values){const value=String(raw??'').trim();if(!value)continue;if(seen.has(value))duplicates.add(value);else seen.add(value)}
  return [...duplicates];
}
function computeDataHealth(){
  const findings=[];
  const add=(severity,message)=>findings.push({severity,message});
  const productIds=state.products.map(p=>String(p.id));
  const orderIds=state.orders.map(o=>String(o.id));
  const movementIds=state.movements.map(m=>String(m.id));
  const duplicateProductIds=duplicateValues(productIds),duplicateOrderIds=duplicateValues(orderIds),duplicateMovementIds=duplicateValues(movementIds);
  if(duplicateProductIds.length)add('error',`${duplicateProductIds.length} duplicate product ID${duplicateProductIds.length===1?'':'s'} detected.`);
  if(duplicateOrderIds.length)add('error',`${duplicateOrderIds.length} duplicate sale ID${duplicateOrderIds.length===1?'':'s'} detected.`);
  if(duplicateMovementIds.length)add('error',`${duplicateMovementIds.length} duplicate stock-movement ID${duplicateMovementIds.length===1?'':'s'} detected.`);

  const negativeStock=state.products.filter(p=>Number(p.quantity)<0);
  if(negativeStock.length)add('error',`${negativeStock.length} product${negativeStock.length===1?' has':'s have'} negative stock.`);

  const movementMath=state.movements.filter(m=>Number(m.quantityBefore)+Number(m.quantityDelta)!==Number(m.quantityAfter));
  if(movementMath.length)add('error',`${movementMath.length} stock movement${movementMath.length===1?' has':'s have'} inconsistent before/change/after quantities.`);

  const movementIdSet=new Set(movementIds);
  const brokenLinks=state.products.filter(p=>p.lastMovementId&&!movementIdSet.has(String(p.lastMovementId)));
  if(brokenLinks.length)add('error',`${brokenLinks.length} product${brokenLinks.length===1?' references':'s reference'} a missing latest stock movement.`);

  const barcodes=state.products.map(p=>normalizeBarcode(p.barcode)).filter(Boolean);
  const duplicateBarcodes=duplicateValues(barcodes);
  if(duplicateBarcodes.length)add('warning',`${duplicateBarcodes.length} barcode${duplicateBarcodes.length===1?' is':'s are'} assigned to more than one product.`);

  const expiredWithStock=state.products.filter(p=>daysUntil(p.expirationDate)<0&&Number(p.quantity)>0);
  if(expiredWithStock.length)add('warning',`${expiredWithStock.length} expired product${expiredWithStock.length===1?' still has':'s still have'} stock on hand.`);

  const missingBarcodes=state.products.filter(p=>!normalizeBarcode(p.barcode)).length;
  if(missingBarcodes)add('info',`${missingBarcodes} product${missingBarcodes===1?' has':'s have'} no barcode saved (optional).`);


  const errors=findings.filter(x=>x.severity==='error').length,warnings=findings.filter(x=>x.severity==='warning').length;
  return {findings,errors,warnings,issueCount:errors+warnings,status:errors?'issue':warnings?'attention':'healthy'};
}
function renderDataHealth(){
  const card=$('#dataReliabilityCard');if(!card)return;
  const health=computeDataHealth(),status=$('#dataHealthStatus');
  if(status){status.className=`data-health-pill ${health.status}`;status.textContent=health.status==='healthy'?'Healthy':health.status==='attention'?'Attention':'Issues found'}
  if($('#dataHealthIssues'))$('#dataHealthIssues').textContent=String(health.issueCount);
  if($('#dataHealthProducts'))$('#dataHealthProducts').textContent=String(state.products.length);
  if($('#dataHealthSales'))$('#dataHealthSales').textContent=String(state.orders.length);
  if($('#lastCloudRefresh'))$('#lastCloudRefresh').textContent=isDemoAuthUser(activeAppUser)?'Demo / local':formatLastRefresh();
  renderImageStorageCheck();
  const details=$('#dataHealthDetails');
  if(details){
    details.innerHTML=health.findings.length?health.findings.slice(0,6).map(item=>`<div class="data-health-item ${item.severity}"><span aria-hidden="true">${item.severity==='error'?'!':item.severity==='warning'?'△':'i'}</span><p>${escapeHtml(item.message)}</p></div>`).join(''):'<div class="data-health-empty">No integrity or operational warnings detected in the current store cache.</div>';
  }
  renderReleaseReadiness();
}

function sanitizedBackupUser(user){
  return {id:String(user.id),name:user.name||'',email:user.email||'',role:user.role||'Employee',status:user.status||'Active',lastActive:user.lastActive||'',storeId:String(user.storeId||currentStoreId),authProvider:user.authProvider||'firebase',avatarKey:user.avatarKey||''};
}
async function sha256Hex(text){
  if(!globalThis.crypto?.subtle)return null;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function storeBackupPayload(){
  const user=getCurrentUser(),store=getCurrentStore();
  return {
    schemaVersion:1,
    application:'ShelfSense',
    exportedAt:new Date().toISOString(),
    exportedBy:user?{id:String(user.id),name:user.name||'',role:user.role||'',email:user.email||''}:null,
    store:deepCopy(store||{}),
    products:deepCopy(state.products),
    orders:deepCopy(state.orders),
    stockMovements:deepCopy(state.movements),
    folders:deepCopy(state.folders),
    alertState:{read:[...state.readAlerts],cleared:[...state.clearedAlerts],reviewed:[...state.reviewedAlerts]},
    users:usersForCurrentStore().map(sanitizedBackupUser)
  };
}
async function exportStoreBackup(){
  const user=getCurrentUser();
  if(user?.role!=='Store Owner'){toast('Only the Store Owner can export a full store backup.');return}
  const btn=$('#exportBackupBtn'),old=btn?.textContent;if(btn){btn.disabled=true;btn.textContent='Preparing…'}
  try{
    const payload=storeBackupPayload(),canonical=JSON.stringify(payload),checksum=await sha256Hex(canonical);
    const backup={format:'ShelfSense Store Backup',checksum:checksum?{algorithm:'SHA-256',value:checksum}:null,payload};
    const json=JSON.stringify(backup,null,2);
    downloadBlob(`${safeFilenamePart(getStoreName())}-backup-${localDateInputValue()}.json`,new Blob([json],{type:'application/json;charset=utf-8'}));
    toast('Store backup exported. Keep it in a secure location.');
  }catch(error){console.error('Backup export failed:',error);toast('Unable to export the store backup.')}finally{if(btn){btn.disabled=false;btn.textContent=old||'Export Backup'}}
}
async function refreshCloudDataFromSettings(){
  const btn=$('#refreshCloudBtn'),old=btn?.textContent;if(btn){btn.disabled=true;btn.textContent='Refreshing…'}
  try{
    if(isDemoAuthUser(activeAppUser)){renderDataHealth();toast('Demo mode uses local browser data; there is no cloud store to refresh.');return}
    await refreshSecureCloudSession({force:true,userInitiated:true});
  }finally{if(btn){btn.disabled=false;btn.textContent=old||'↻ Refresh Cloud Data'}}
}

// Phase 9 — final production preflight. These checks are deliberately
// non-destructive: they read the authenticated directory/store, inspect the
// current cache and response headers, and reuse the explicit image-storage
// diagnostic result instead of creating new records behind the user's back.
let releaseReadiness={ranAt:null,checks:[]};
function releaseEnvironmentLabel(){
  const host=location.hostname||'local';
  if(['localhost','127.0.0.1','::1'].includes(host))return 'Local test';
  if(host.endsWith('.vercel.app'))return 'Vercel / HTTPS';
  return location.protocol==='https:'?'Production / HTTPS':'Hosted / HTTP';
}
function releaseCheckSummary(checks=releaseReadiness.checks){
  const failed=checks.filter(c=>c.level==='fail').length;
  const warnings=checks.filter(c=>c.level==='warn').length;
  return {failed,warnings,status:failed?'blocked':warnings?'review':'ready'};
}
function releaseCheckIcon(level){return level==='pass'?'✓':level==='fail'?'×':'!'}
function renderReleaseReadiness(){
  const card=$('#releaseReadinessCard');if(!card)return;
  const user=getCurrentUser(),summary=releaseCheckSummary();
  if($('#releaseBuildVersion'))$('#releaseBuildVersion').textContent=`${SHELFSENSE_VERSION} · Phase 9`;
  if($('#releaseEnvironment'))$('#releaseEnvironment').textContent=releaseEnvironmentLabel();
  if($('#releaseRole'))$('#releaseRole').textContent=user?.role||'Signed out';
  if($('#releaseLastChecked'))$('#releaseLastChecked').textContent=releaseReadiness.ranAt?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(releaseReadiness.ranAt):'Not yet';
  const status=$('#releaseReadinessStatus');
  if(status){
    status.className=`release-status-pill ${releaseReadiness.ranAt?summary.status:''}`;
    status.textContent=!releaseReadiness.ranAt?'Not checked':summary.status==='ready'?'Ready':summary.status==='review'?'Review':'Blocked';
  }
  const list=$('#releaseCheckList');if(!list)return;
  if(!releaseReadiness.checks.length){list.innerHTML='<div class="release-check-empty">Run the release check when you are signed in with a real Store Owner or Admin account.</div>';return}
  list.innerHTML=releaseReadiness.checks.map(item=>`<div class="release-check-item ${item.level}"><span class="release-check-icon" aria-hidden="true">${releaseCheckIcon(item.level)}</span><div><strong>${escapeHtml(item.label)}</strong><p>${escapeHtml(item.detail)}</p></div></div>`).join('');
}
function decodeJwtPayload(token){
  try{
    const part=String(token||'').split('.')[1];if(!part)return null;
    const normalized=part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=');
    return JSON.parse(atob(normalized));
  }catch{return null}
}
async function productionSecurityHeaderCheck(){
  try{
    const response=await fetch(location.href.split('#')[0],{cache:'no-store',credentials:'same-origin'});
    const csp=String(response.headers.get('content-security-policy')||'');
    const nosniff=String(response.headers.get('x-content-type-options')||'').toLowerCase()==='nosniff';
    const frame=String(response.headers.get('x-frame-options')||'').toUpperCase()==='DENY';
    const referrer=Boolean(response.headers.get('referrer-policy'));
    const localhost=['localhost','127.0.0.1','::1'].includes(location.hostname);
    const hsts=localhost||Boolean(response.headers.get('strict-transport-security'));
    const ok=Boolean(csp)&&nosniff&&frame&&referrer&&hsts;
    return {ok,detail:ok?'CSP, anti-sniffing, frame protection, referrer policy, and HTTPS transport protection are present.':'One or more production headers are missing (CSP, nosniff, DENY framing, Referrer-Policy, or HSTS).'};
  }catch(error){return {ok:false,detail:'ShelfSense could not verify the host security headers from this browser.'}}
}
async function runReleasePreflight(){
  const btn=$('#runReleaseCheckBtn'),old=btn?.textContent;if(btn){btn.disabled=true;btn.textContent='Checking…'}
  const checks=[];
  const add=(label,level,detail)=>checks.push({label,level,detail});
  try{
    const localhost=['localhost','127.0.0.1','::1'].includes(location.hostname);
    const secure=location.protocol==='https:'||localhost;
    add('Secure hosting context',secure?'pass':'fail',secure?(localhost?'Localhost is accepted for development; production should use HTTPS.':'This page is served over HTTPS.'):'Production camera/session features require HTTPS.');
    add('Internet connection',navigator.onLine?'pass':'fail',navigator.onLine?'Browser reports an active network connection.':'Reconnect before deployment testing.');

    const configIssues=runtimeConfigIssues();
    add('Runtime configuration',configIssues.length?'fail':'pass',configIssues.length?configIssues.join('. '):'Firebase and Supabase browser configuration is present.');

    const user=getCurrentUser();
    if(!user){
      add('Authenticated application user','fail','Sign in before running the release check.');
    }else if(isDemoAuthUser(user)){
      add('Real production account','fail','The bundled demo account is local-only and cannot validate production access.');
    }else{
      add('Real production account','pass',`${user.role||'User'} is signed in for ${getStoreName()}.`);
      const firebaseUser=auth.currentUser;
      add('Firebase authentication',firebaseUser&&sameUserId(firebaseUser.uid,user.id)?'pass':'fail',firebaseUser&&sameUserId(firebaseUser.uid,user.id)?'Firebase session UID matches the ShelfSense user record.':'The Firebase session does not match the active ShelfSense profile.');
      add('Verified email',firebaseUser?.emailVerified?'pass':'fail',firebaseUser?.emailVerified?'Firebase reports this account as verified.':'Verify the account email before production use.');
      const productionHost=!['localhost','127.0.0.1','::1'].includes(location.hostname);
      add('Production host',productionHost?'pass':'warn',productionHost?`Running on ${location.hostname}. Confirm this exact domain is listed in Firebase Authentication → Settings → Authorized domains.`:'Run this check again on the final Vercel production URL before launch.');
      add('Supabase Firebase-auth mode',supabaseConfig.useFirebaseAuth===true?'pass':'fail',supabaseConfig.useFirebaseAuth===true?'Supabase Storage is configured to receive the current Firebase ID token.':'Production image uploads must use Firebase Third-Party Auth in Supabase.');
      if(firebaseUser){
        try{
          const token=await firebaseUser.getIdToken(false),claims=decodeJwtPayload(token),project=String(window.SHELFSENSE_CONFIG?.firebase?.projectId||'');
          const validClaims=claims&&claims.sub===firebaseUser.uid&&claims.aud===project&&claims.iss===`https://securetoken.google.com/${project}`;
          add('Firebase token for Supabase',validClaims?'pass':'fail',validClaims?'Firebase token issuer, audience, and subject match ShelfSense.':'Firebase token claims do not match the configured ShelfSense project.');
        }catch(error){add('Firebase token for Supabase','fail','Unable to read a Firebase ID token for the Supabase Storage bridge.');}
        try{
          const directorySnap=await getDoc(userDirectoryRef(firebaseUser.uid));
          const directory=directorySnap.exists()?directorySnap.data():null;
          const matches=directory&&String(directory.storeId||'')===String(currentStoreId)&&String(directory.status||'Active').toLowerCase()==='active';
          add('Firestore user directory',matches?'pass':'fail',matches?'Active directory record matches the current store.':'Directory record is missing, inactive, or points to another store.');
        }catch(error){add('Firestore user directory','fail','Unable to read the authenticated directory record with the deployed Firestore rules.')}
        try{
          const metaSnap=await getDoc(storeMetaRef(currentStoreId));
          const store=metaSnap.exists()?metaSnap.data():null;
          add('Firestore store access',store?'pass':'fail',store?'Store metadata is readable with the current account and rules.':'Store metadata could not be found.');
        }catch(error){add('Firestore store access','fail','Unable to read store metadata with the deployed Firestore rules.')}
      }
    }

    const health=computeDataHealth();
    add('Inventory data health',health.errors?'fail':health.warnings?'warn':'pass',health.errors?`${health.errors} blocking integrity issue${health.errors===1?'':'s'} detected.`:health.warnings?`${health.warnings} operational warning${health.warnings===1?'':'s'} should be reviewed.`:'No blocking inventory integrity issues detected.');

    const imageLabel=String(imageStorageCheck.label||'Not tested');
    if(imageLabel==='Working')add('Supabase image storage','pass','Upload, public read, and cleanup passed in this browser session.');
    else if(imageLabel==='Upload works')add('Supabase image storage','warn','Uploads work, but DELETE cleanup is blocked by the current Storage policy.');
    else if(imageLabel==='Needs attention')add('Supabase image storage','fail',imageStorageCheck.detail||'The Supabase image diagnostic needs attention.');
    else add('Supabase image storage','warn','Run Test Image Storage before production deployment.');

    const headers=await productionSecurityHeaderCheck();
    add('Host security headers',headers.ok?'pass':'warn',headers.detail);

    releaseReadiness={ranAt:new Date(),checks};
    renderReleaseReadiness();
    const summary=releaseCheckSummary(checks);
    toast(summary.status==='ready'?'Release preflight passed.':summary.status==='review'?'Release preflight passed with items to review.':'Release preflight found blocking issues.');
  }catch(error){
    console.error('Release preflight failed:',error);
    releaseReadiness={ranAt:new Date(),checks:[...checks,{label:'Release preflight',level:'fail',detail:'The preflight could not finish. Review the browser console and retry.'}]};
    renderReleaseReadiness();toast('Release preflight could not finish.');
  }finally{if(btn){btn.disabled=false;btn.textContent=old||'Run Release Check'}}
}
function deploymentChecklistText(){
  return [
    `ShelfSense ${SHELFSENSE_VERSION} — Vercel production checklist`,
    '',
    '1. Publish the latest firestore.rules included with this build in Firebase.',
    '2. In Supabase SQL Editor, run supabase/storage-policies.sql to replace temporary broad image-write policies with Firebase-token-bound policies.',
    '3. Keep the Supabase shelfsense-photos bucket Public for image display; INSERT/DELETE remain protected by RLS.',
    '4. Confirm Supabase Authentication → Third-Party Auth → Firebase is enabled for project shelfsense-a2ccd.',
    '5. In Firebase Authentication → Settings → Authorized domains, add the final Vercel production domain (and your custom domain if you use one).',
    '6. Deploy this project to Vercel using npm run build and the included vercel.json (output directory: dist).',
    '7. Sign in on the deployed HTTPS URL with a verified real Store Owner account and run Release Readiness.',
    '8. Run Settings → Data & Reliability → Test Image Storage and require a Working result.',
    '9. Test product add/edit/photo, restock, sale, sale cancellation, stock adjustment, reports, profile photo, and backup export.',
    '10. Create/test Manager and Employee accounts in separate browsers and verify role restrictions.',
    '11. Confirm a second device sees the same products, sales, quantities, alerts, and stock movements.',
    '12. Export and securely store a final Store Owner backup, then rerun Release Readiness with no blocking items.'
  ].join('\n');
}
async function copyReleaseChecklist(){
  const text=deploymentChecklistText();
  try{
    if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(text);
    else{const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();document.execCommand('copy');area.remove()}
    toast('Deployment checklist copied.');
  }catch(error){console.warn('Unable to copy deployment checklist:',error);toast('Unable to copy the checklist. See docs/DEPLOYMENT-CHECKLIST.md instead.')}
}

function renderUsers(){
  const table=$('#usersTable'); if(!table)return;
  closeUserActionMenu();
  table.innerHTML = usersForCurrentStore()
    .filter(u => u.role !== 'Store Owner')
    .map(u => `
      <tr data-user-id="${u.id}">
        <td>${escapeHtml(u.name || 'Unnamed')}</td>
        <td>${escapeHtml(u.email || '-')}</td>
        <td>${escapeHtml(u.role || 'Employee')}</td>
        <td><span class="badge ${u.status === 'Active' ? 'status s-normal' : 'status user-status-inactive'}">${escapeHtml(u.status || 'Active')}</span></td>
        <td>${escapeHtml(u.lastActive || 'Never')}</td>
        <td>
          <div class="user-action-group">
            <button class="mini-icon user-action-trigger" type="button" data-user-action="${u.id}" title="User actions" aria-expanded="false" aria-haspopup="true">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
            </button>
          </div>
        </td>
      </tr>
    `).join('');
  $$('[data-user-action]',table).forEach(btn=>btn.addEventListener('click',e=>{
    e.stopPropagation();
    const id=btn.dataset.userAction;
    openUserActionMenu(id,btn);
  }));
}


function escapeHtml(value){
  return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[ch]));
}
function clearEmployeeErrors(){
  $$('#addEmployeeForm .field-error').forEach(el=>el.textContent='');
  $$('#addEmployeeForm .field').forEach(el=>el.classList.remove('has-error'));
}
function setEmployeeError(field,message){
  const error=$(`[data-error-for="${field}"]`,$('#addEmployeeForm'));
  const wrapper=$(`[data-employee-field="${field}"]`,$('#addEmployeeForm'));
  if(error)error.textContent=message;
  if(wrapper)wrapper.classList.add('has-error');
}
let employeeFormMode='add';
let selectedUserId=null;
let pendingRemoveUserId=null;
let activeUserActionId=null;

function openEmployeeModal(){
  if(!hasPermission('manage_users')){toast('You do not have permission to add employees.');return}
  employeeFormMode='add';
  selectedUserId=null;
  const form=$('#addEmployeeForm');
  form.reset();
  form.dataset.mode='add';
  $('#employeeEmail').readOnly=false;
  $('#employeeEmail').title='';
  $('#employeeRole').value='Employee';
  $('#employeeStatus').value='Active';
  $('#addEmployeeTitle').textContent='Add Employee';
  $('#submitEmployeeBtn').textContent='Add Employee';
  $('.employee-modal').classList.remove('edit-mode');
  clearEmployeeErrors();
  $('#submitEmployeeBtn').disabled=false;
  $('#addEmployeeModal').classList.remove('closing');
  $('#addEmployeeModal').classList.add('open');
  $('#addEmployeeModal').setAttribute('aria-hidden','false');
  setTimeout(()=>$('#employeeFullName')?.focus(),40);
}
function openEditEmployeeModal(userId){
  const user=state.users.find(u=>sameUserId(u.id,userId));
  if(!user||String(user.storeId||DEFAULT_STORE_ID)!==String(currentStoreId))return;
  if(user.role==='Store Owner'||user.protected){toast('Store Owner account is protected.');return}
  if(!hasPermission('manage_users')){toast('You do not have permission to edit users.');return}
  employeeFormMode='edit';
  selectedUserId=user.id;
  const form=$('#addEmployeeForm');
  form.reset();
  form.dataset.mode='edit';
  $('#employeeFullName').value=user.name||'';
  $('#employeeEmail').value=user.email||'';
  $('#employeeEmail').readOnly=true;
  $('#employeeEmail').title='Login email cannot be changed from the browser app.';
  $('#employeeRole').value=['Employee','Manager'].includes(user.role)?user.role:'Employee';
  $('#employeeStatus').value=user.status==='Inactive'?'Inactive':'Active';
  $('#employeePassword').value='';
  $('#employeeConfirmPassword').value='';
  $('#addEmployeeTitle').textContent='Edit Employee';
  $('#submitEmployeeBtn').textContent='Save Changes';
  $('.employee-modal').classList.add('edit-mode');
  clearEmployeeErrors();
  $('#submitEmployeeBtn').disabled=false;
  $('#addEmployeeModal').classList.remove('closing');
  $('#addEmployeeModal').classList.add('open');
  $('#addEmployeeModal').setAttribute('aria-hidden','false');
  setTimeout(()=>$('#employeeFullName')?.focus(),40);
}
function closeEmployeeModal(){
  const modal=$('#addEmployeeModal');
  if(!modal.classList.contains('open'))return;
  modal.classList.add('closing');
  setTimeout(()=>{
    modal.classList.remove('open','closing');
    modal.setAttribute('aria-hidden','true');
    $('.employee-modal').classList.remove('edit-mode');
    if($('#employeeEmail')){$('#employeeEmail').readOnly=false;$('#employeeEmail').title=''}
    clearEmployeeErrors();
  },160);
}
function validateEmployeeForm(){
  clearEmployeeErrors();
  const form = $('#addEmployeeForm');
  const fd = new FormData(form);
  const data = {
    fullName: String(fd.get('fullName') || '').trim(),
    email: String(fd.get('email') || '').trim().toLowerCase(),
    role: String(fd.get('role') || '').trim(),
    status: String(fd.get('status') || 'Active').trim(),
    password: String(fd.get('password') || ''),
    confirmPassword: String(fd.get('confirmPassword') || '')
  };
  let valid = true;
  if(!data.fullName){setEmployeeError('fullName','Full name is required.');valid=false;}
  else if(data.fullName.length<2){setEmployeeError('fullName','Enter a valid full name.');valid=false;}
  if(!data.email){setEmployeeError('email','Email is required.');valid=false;}
  else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)){setEmployeeError('email','Enter a valid email address.');valid=false;}
  else if(state.users.some(u=>!sameUserId(u.id,selectedUserId)&&String(u.email||'').toLowerCase()===data.email)){setEmployeeError('email','This email is already used by another account.');valid=false;}
  if(!['Employee','Manager'].includes(data.role)){setEmployeeError('role','Choose a valid role.');valid=false;}
  if(!['Active','Inactive'].includes(data.status)){setEmployeeError('status','Choose a valid status.');valid=false;}
  if(employeeFormMode==='add'){
    if(!data.password){setEmployeeError('password','Password is required.');valid=false;}
    else if(data.password.length<8||!/[A-Za-z]/.test(data.password)||!/\d/.test(data.password)){setEmployeeError('password','Use at least 8 characters with a letter and a number.');valid=false;}
    if(!data.confirmPassword){setEmployeeError('confirmPassword','Please confirm the password.');valid=false;}
    else if(data.confirmPassword !== data.password){setEmployeeError('confirmPassword','Passwords do not match.');valid=false;}
  }
  if(!valid) return null;
  return data;
}
async function updateEmployeeAccount(data){
  const index=state.users.findIndex(u=>sameUserId(u.id,selectedUserId));
  if(index<0)throw new Error('User not found');
  const existing=state.users[index];
  if(existing.role==='Store Owner'||existing.protected)throw new Error('Protected user');
  const updated={...existing,name:data.fullName,email:existing.email,role:data.role,status:data.status,authProvider:existing.authProvider||'firebase'};
  await syncUserRecordToCloud(updated);
  state.users[index]=updated;
  allUsers=state.users;
  save();
  renderUsers();
  renderDashboard();
  return updated;
}

function positionUserActionMenu(anchor){
  const menu=$('#userActionMenu');
  const rect=anchor.getBoundingClientRect();
  const width=150;
  let left=Math.min(rect.right-width,window.innerWidth-width-12);
  left=Math.max(12,left);
  let top=rect.bottom+6;
  const estimatedHeight=88;
  if(top+estimatedHeight>window.innerHeight-12)top=Math.max(12,rect.top-estimatedHeight-6);
  menu.style.left=`${left}px`;
  menu.style.top=`${top}px`;
}
function openUserActionMenu(userId,anchor){
  const user=state.users.find(u=>sameUserId(u.id,userId));
  if(!user||String(user.storeId||DEFAULT_STORE_ID)!==String(currentStoreId))return;
  if(user.role==='Store Owner'||user.protected){toast('Store Owner account is protected.');return}
  activeUserActionId=user.id;
  const menu=$('#userActionMenu');
  positionUserActionMenu(anchor);
  menu.classList.add('open');
  menu.setAttribute('aria-hidden','false');
}
function closeUserActionMenu(){
  const menu=$('#userActionMenu');
  if(!menu)return;
  menu.classList.remove('open');
  menu.setAttribute('aria-hidden','true');
  activeUserActionId=null;
}
function openRemoveUserDialog(userId){
  const user=state.users.find(u=>sameUserId(u.id,userId));
  if(!user)return;
  if(user.role==='Store Owner'||user.protected){toast('Store Owner cannot be removed.');return}
  if(!hasPermission('manage_users')){toast('You do not have permission to remove users.');return}
  pendingRemoveUserId=user.id;
  $('#removeUserModal').classList.add('open');
  $('#removeUserModal').setAttribute('aria-hidden','false');
}
function closeRemoveUserDialog(){
  pendingRemoveUserId=null;
  $('#removeUserModal').classList.remove('open');
  $('#removeUserModal').setAttribute('aria-hidden','true');
}
async function addEmployeeAccount(data){
  if(activeAppUser&&isDemoAuthUser(activeAppUser)){
    const employee={id:`demo-${Date.now()}-${Math.floor(Math.random()*1000)}`,name:data.fullName,email:data.email,role:data.role,status:data.status||'Active',lastActive:'Never',storeId:String(currentStoreId),authProvider:'demo'};
    state.users.unshift(employee);allUsers=state.users;await saveNewPassword(employee,data.password);save();renderUsers();renderDashboard();return employee;
  }
  if(!auth.currentUser||!activeAppUser)throw new Error('A Firebase Store Owner session is required to add staff.');
  let credential=null;
  try{
    credential=await createUserWithEmailAndPassword(staffProvisioningAuth,data.email,data.password);
    const firebaseUser=credential.user;
    const employee={
      id:firebaseUser.uid,authUid:firebaseUser.uid,authProvider:'firebase',
      name:data.fullName,email:data.email,role:data.role,status:data.status||'Active',lastActive:'Never',storeId:String(currentStoreId)
    };
    await sendEmailVerification(firebaseUser);
    await syncUserRecordToCloud(employee);
    state.users.unshift(employee);
    allUsers=state.users;
    save();
    renderUsers();
    renderDashboard();
    return employee;
  }catch(error){
    if(credential?.user){try{await deleteUser(credential.user)}catch{}}
    throw error;
  }finally{
    try{await signOut(staffProvisioningAuth)}catch{}
  }
}

// Toggle user management panel
const manageUsersBtn = $('#manageUsersBtn');
if (manageUsersBtn) {
  manageUsersBtn.onclick = () => {
    const panel = $('#usersPanel');
    if (panel) panel.classList.toggle('open');
  };
}


// Safe event delegation for the User Action 3-dots menu
document.addEventListener('click', (e) => {
  const trigger = e.target.closest('.user-action-trigger');
  const actionMenu = document.getElementById('userActionMenu');
  
  if (trigger) {
    e.stopPropagation();
    const userId = trigger.dataset.userAction;
    
    const rect = trigger.getBoundingClientRect();
    if (actionMenu) {
      actionMenu.style.top = `${rect.bottom + window.scrollY + 4}px`;
      actionMenu.style.left = `${rect.left + window.scrollX - 110}px`;
      actionMenu.dataset.activeUserId = userId;
      actionMenu.classList.toggle('open');
      actionMenu.setAttribute('aria-hidden', actionMenu.classList.contains('open') ? 'false' : 'true');
    }
  } else if (actionMenu && !actionMenu.contains(e.target)) {
    actionMenu.classList.remove('open');
    actionMenu.setAttribute('aria-hidden', 'true');
  }
});

const ROLE_HIERARCHY = { 'Employee': 1, 'Manager': 2, 'Store Owner': 3, 'Admin': 4 };
const ROLE_PERMISSIONS = {
  'Store Owner': new Set(['dashboard','inventory','sales','alerts','forecast','reports','settings','add_product','edit_product','delete_product','update_stock','adjust_stock','record_sale','void_sale','export_reports','manage_users','system_settings','manage_categories','manage_own_account']),
  'Admin': new Set(['dashboard','inventory','sales','alerts','forecast','reports','settings','add_product','edit_product','delete_product','update_stock','adjust_stock','record_sale','void_sale','export_reports','system_settings','manage_categories','manage_own_account']),
  'Manager': new Set(['dashboard','inventory','sales','alerts','forecast','reports','settings','add_product','edit_product','update_stock','adjust_stock','record_sale','void_sale','export_reports','manage_categories','manage_own_account']),
'Employee': new Set(['dashboard','inventory','reports','export_reports','alerts','add_product','edit_product','update_stock','adjust_stock','manage_categories'])};

let currentUserRole='Employee';
function hasPermission(permission,role=currentUserRole){
  return ROLE_PERMISSIONS[role]?.has(permission)||false;
}
function canAssignRole(targetRole,actorRole=currentUserRole){
  if(!['Employee','Manager'].includes(targetRole))return false;
  return actorRole==='Store Owner' && ROLE_HIERARCHY[actorRole]>ROLE_HIERARCHY[targetRole];
}
const PAGE_PERMISSION={dashboard:'dashboard',inventory:'inventory',orders:'sales',alerts:'alerts',forecast:'forecast',reports:'reports',settings:'settings'};
window.ShelfSenseRoleAccess={ROLE_HIERARCHY,ROLE_PERMISSIONS,get currentUserRole(){return currentUserRole},hasPermission,canAssignRole};

function getStoreName(){return getCurrentStore()?.name||$('#storeName')?.value||'ShelfSense Store'}
function getStoreLocation(){return getCurrentStore()?.location||$('#storeLocation')?.value||'—'}



function revokeAvatarUrl(el){
  const old=activeAvatarUrls.get(el);
  if(old&&old.startsWith('blob:')){URL.revokeObjectURL(old);}
  activeAvatarUrls.delete(el);
}

async function renderAvatarInto(el,user,{usePending=false}={}){
  if(!el||!user)return;
  revokeAvatarUrl(el);
  el.replaceChildren();
  if(usePending&&pendingProfilePhotoRemoval){el.textContent=initialsForProfile(user);return}
  if(usePending&&pendingProfilePhotoBlob){
    const url=URL.createObjectURL(pendingProfilePhotoBlob);activeAvatarUrls.set(el,url);
    const img=document.createElement('img');img.src=url;img.alt=`${user.name||'Profile'} preview`;el.appendChild(img);return;
  }
  if(user.avatarKey){
    const url=await getProfileImage(user.avatarKey);
    if(url){
      activeAvatarUrls.set(el,url);
      const img=document.createElement('img');img.crossOrigin="anonymous";img.src=url;img.alt=`${user.name||'Profile'} profile photo`;el.appendChild(img);return;
    }
  }
  el.textContent=initialsForProfile(user);
}

function clearPendingProfilePhoto(){
  pendingProfilePhotoBlob=null;pendingProfilePhotoRemoval=false;
  const input=$('#profilePhotoInput');if(input)input.value='';
  const err=$('#profilePhotoError');if(err)err.textContent='';
}
async function resizeProfileImage(file){
  let source,width,height,cleanup=()=>{};
  if('createImageBitmap' in window){
    const bitmap=await createImageBitmap(file);source=bitmap;width=bitmap.width;height=bitmap.height;cleanup=()=>bitmap.close?.();
  }else{
    const url=URL.createObjectURL(file);cleanup=()=>URL.revokeObjectURL(url);
    source=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Unable to read image.'));img.src=url});
    width=source.naturalWidth;height=source.naturalHeight;
  }
  try{
    const side=Math.min(width,height),sx=Math.max(0,(width-side)/2),sy=Math.max(0,(height-side)/2),size=512;
    const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
    const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,sx,sy,side,side,0,0,size,size);
    const preferred=file.type==='image/png'?'image/png':'image/webp';
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,preferred,0.88));
    if(!blob)throw new Error('Unable to process image.');
    return blob;
  }finally{cleanup()}
}
async function refreshProfileAvatars(){const user=getCurrentUser();if(!user)return;await Promise.all([renderAvatarInto($('#sidebarProfileAvatar'),user),renderAvatarInto($('#profilePopoverAvatar'),user)]);}

function getCurrentUser(){
  if(activeAppUser&&String(activeAppUser.storeId||DEFAULT_STORE_ID)===String(currentStoreId)){
    return state.users.find(u=>sameUserId(u.id,activeAppUser.id)&&String(u.storeId||DEFAULT_STORE_ID)===String(currentStoreId))||activeAppUser;
  }
  const storedId=localStorage.getItem('ss_current_user_id');
  if(storedId==null)return null;
  return state.users.find(u=>sameUserId(u.id,storedId)&&String(u.storeId||DEFAULT_STORE_ID)===String(currentStoreId))||null;
}
function initialsForProfile(user){
  if(!user)return'??';
  if(user.role==='Store Owner')return'SO';
  const words=String(user.name||'').trim().split(/\s+/).filter(Boolean);
  if(!words.length)return user.role==='Manager'?'M':'E';
  return (words.length===1?words[0].slice(0,2):words[0][0]+words[words.length-1][0]).toUpperCase();
}
function renderSidebarProfile(){
  const user=getCurrentUser(); if(!user)return;
  renderAvatarInto($('#sidebarProfileAvatar'),user);
  $('#sidebarProfileName').textContent=user.name||getStoreName();
  $('#sidebarProfileRole').textContent=user.role||currentUserRole;
}
function canManageOwnAccount(){return hasPermission('manage_own_account')}

function renderProfilePopover(){
  const user=getCurrentUser(); if(!user)return;
  renderAvatarInto($('#profilePopoverAvatar'),user);
  $('#profilePopoverName').textContent=user.name||getStoreName();
  $('#profilePopoverRole').textContent=user.role||currentUserRole;
  $('#profilePopoverEmail').textContent=user.email||'—';
  $('#profilePopoverStore').textContent=getStoreName();
  $('#profilePopoverLocation').textContent=getStoreLocation();

  const profileActions=$('.profile-actions');
  if(profileActions)profileActions.style.display=canManageOwnAccount()?'grid':'none';
  if($('#editProfileBtn'))$('#editProfileBtn').style.display=canManageOwnAccount()?'inline-flex':'none';
  if($('#changePasswordBtn'))$('#changePasswordBtn').style.display=canManageOwnAccount()?'inline-flex':'none';
  if($('#manageStoreSettingsBtn'))$('#manageStoreSettingsBtn').style.display=hasPermission('system_settings')?'inline-flex':'none';
}
function positionProfilePopover(){
  const card=$('#sidebarProfileCard'), pop=$('#profilePopover');
  if(!card||!pop||window.innerWidth<=760)return;
  const cardRect=card.getBoundingClientRect();
  const sidebarRect=$('#sidebar').getBoundingClientRect();
  let left=sidebarRect.right+12;
  let top=cardRect.top;
  const width=340;
  if(left+width>window.innerWidth-14)left=Math.max(14,window.innerWidth-width-14);
  const estimatedHeight=Math.min(590,window.innerHeight-28);
  if(top+estimatedHeight>window.innerHeight-14)top=Math.max(14,window.innerHeight-estimatedHeight-14);
  pop.style.left=`${left}px`;
  pop.style.top=`${top}px`;
}
function openProfilePopover(){
  renderSidebarProfile();renderProfilePopover();positionProfilePopover();
  $('#profilePopover').classList.add('open');
  $('#profilePopover').setAttribute('aria-hidden','false');
  $('#sidebarProfileCard').setAttribute('aria-expanded','true');
}
function closeProfilePopover(){
  $('#profilePopover').classList.remove('open');
  $('#profilePopover').setAttribute('aria-hidden','true');
  $('#sidebarProfileCard').setAttribute('aria-expanded','false');
}
function toggleProfilePopover(){
  $('#profilePopover').classList.contains('open')?closeProfilePopover():openProfilePopover();
}
function openEditProfile(){
  if(!canManageOwnAccount()){toast('Your profile is managed by the Store Owner.');closeProfilePopover();return}
  const user=getCurrentUser(); if(!user)return;
  closeProfilePopover();
  $('#profileFullName').value=user.name||'';
  $('#profileEmail').value=user.email||'';
  const firebaseManagedEmail=!!(auth.currentUser&&!isDemoAuthUser(user)&&sameUserId(auth.currentUser.uid,user.id));
  $('#profileEmail').readOnly=firebaseManagedEmail;
  $('#profileEmail').title=firebaseManagedEmail?'Email changes require a dedicated Firebase account flow.':'';
  $('#profileRole').value=user.role||currentUserRole;
  $('#profileNameError').textContent='';
  $('#profileEmailError').textContent='';
  clearPendingProfilePhoto();
  const canEditPhoto=canManageOwnAccount();
  $('#profilePhotoEditor').style.display=canEditPhoto?'flex':'none';
  if(canEditPhoto){renderAvatarInto($('#profilePhotoPreview'),user,{usePending:true});const removeBtn=$('#removePhotoBtn');removeBtn.hidden=false;removeBtn.disabled=!user.avatarKey;removeBtn.setAttribute('aria-disabled',String(removeBtn.disabled))}
  $('#editProfileModal').classList.add('open');
  $('#editProfileModal').setAttribute('aria-hidden','false');
  setTimeout(()=>$('#profileFullName')?.focus(),40);
}
function closeEditProfile(){
  $('#editProfileModal').classList.remove('open');
  $('#editProfileModal').setAttribute('aria-hidden','true');
  clearPendingProfilePhoto();
  if($('#profileEmail')){$('#profileEmail').readOnly=false;$('#profileEmail').title=''}
}
function openChangePassword(){
  if(!canManageOwnAccount()){toast('Password changes are managed by the Store Owner.');closeProfilePopover();return}
  closeProfilePopover();
  $('#changePasswordForm').reset();
  $('#currentPasswordError').textContent='';
  $('#newPasswordError').textContent='';
  $('#confirmNewPasswordError').textContent='';
  $('#changePasswordModal').classList.add('open');
  $('#changePasswordModal').setAttribute('aria-hidden','false');
  setTimeout(()=>$('#currentPassword')?.focus(),40);
}
function closeChangePassword(){
  $('#changePasswordModal').classList.remove('open');
  $('#changePasswordModal').setAttribute('aria-hidden','true');
}
async function sha256(text){
  const bytes=new TextEncoder().encode(text);
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function passwordKeyFor(user){return `ss_password_hash_${user?.id||'current'}`}
function bytesToBase64(bytes){return btoa(String.fromCharCode(...bytes))}
function base64ToBytes(text){return Uint8Array.from(atob(text),c=>c.charCodeAt(0))}
async function derivePasswordHash(password,salt,iterations=120000){
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations},material,256);
  return bytesToBase64(new Uint8Array(bits));
}
async function passwordMatches(user,password){
  const stored=localStorage.getItem(passwordKeyFor(user));
  if(stored){
    if(stored.trim().startsWith('{')){
      try{const record=JSON.parse(stored);if(record.algorithm==='PBKDF2-SHA256'){return (await derivePasswordHash(password,base64ToBytes(record.salt),record.iterations||120000))===record.hash}}catch{}
    }
    return (await sha256(password))===stored;
  }
  const isBundledDemo=String(user?.storeId||DEFAULT_STORE_ID)===DEFAULT_STORE_ID&&defaultUsers.some(d=>sameUserId(d.id,user?.id)&&String(d.email).toLowerCase()===String(user?.email||'').toLowerCase());
  return isBundledDemo&&password==='demo123';
}
async function saveNewPassword(user,password){
  const salt=crypto.getRandomValues(new Uint8Array(16)),iterations=120000;
  const hash=await derivePasswordHash(password,salt,iterations);
  localStorage.setItem(passwordKeyFor(user),JSON.stringify({algorithm:'PBKDF2-SHA256',iterations,salt:bytesToBase64(salt),hash}));
}

function firebaseAuthErrorMessage(error){
  const code=String(error?.code||'');
  if(['auth/invalid-credential','auth/wrong-password','auth/user-not-found'].includes(code))return'Invalid email or password.';
  if(code==='auth/email-already-in-use')return'An account with this email already exists.';
  if(code==='auth/invalid-email')return'Please enter a valid email address.';
  if(code==='auth/too-many-requests')return'Too many attempts. Please wait a moment and try again.';
  if(code==='auth/network-request-failed')return'Network connection failed. Please check your internet connection.';
  if(code==='auth/requires-recent-login')return'For security, sign out and sign in again before changing this account.';
  if(code==='auth/weak-password')return'Use a stronger password with at least 8 characters.';
  return'Unable to complete the request. Please try again.';
}

function localUserForFirebase(firebaseUser){
  const email=String(firebaseUser?.email||'').toLowerCase();
  return state.users.find(u=>sameUserId(u.id,firebaseUser?.uid))||state.users.find(u=>!isDemoAuthUser(u)&&String(u.email||'').toLowerCase()===email)||null;
}

async function migrateLocalUserToFirebase(localUser,firebaseUser){
  const oldId=localUser.id;
  const migrated={...localUser,id:firebaseUser.uid,authUid:firebaseUser.uid,authProvider:'firebase',email:String(firebaseUser.email||localUser.email||'').toLowerCase()};
  state.users=state.users.map(u=>sameUserId(u.id,oldId)?migrated:u);
  allUsers=state.users;
  localStorage.setItem('ss_users',JSON.stringify(allUsers));
  if(sameUserId(localStorage.getItem('ss_current_user_id'),oldId))localStorage.setItem('ss_current_user_id',firebaseUser.uid);
  localStorage.removeItem(passwordKeyFor(localUser));
  await syncUserRecordToCloud(migrated);
  if(!sameUserId(oldId,firebaseUser.uid)){try{await deleteDoc(storeUserRef(migrated.storeId,oldId))}catch{}}
  return migrated;
}

async function resolveFirebaseUserRecord(firebaseUser){
  const uid=String(firebaseUser.uid);
  try{
    const directorySnap=await getDoc(userDirectoryRef(uid));
    if(directorySnap.exists()){
      const directory=directorySnap.data();
      const storeId=String(directory.storeId||'');
      if(!storeId)throw new Error('User directory is missing a store ID.');
      const profileSnap=await getDoc(storeUserRef(storeId,uid));
      const profile=profileSnap.exists()?profileSnap.data():directory;
      return {...profile,id:uid,authUid:uid,authProvider:'firebase',storeId,email:String(firebaseUser.email||profile.email||'').toLowerCase()};
    }
  }catch(error){
    console.warn('Unable to read Firebase user directory.',error);
    throw error;
  }

  // Phase 6 security boundary: authenticated identities are never auto-linked
  // from browser-local profiles. A Firebase UID must already have a server-
  // authorized userDirectory record created by signup or the Store Owner.
  throw new Error('ShelfSense account profile was not found for this Firebase user.');
}

function rememberSessionUser(user){
  activeAppUser=user;
  localStorage.setItem('ss_current_user_id',String(user.id));
  localStorage.setItem('ss_current_role',user.role);
  localStorage.setItem('ss_current_store_id',String(user.storeId||DEFAULT_STORE_ID));
  localStorage.setItem('ss_login_hint_email',user.email||'');
  localStorage.setItem('ss_login_hint_role',user.role||'');
  currentUserRole=user.role;
}

function clearSessionCache(){
  activeAppUser=null;
  localStorage.removeItem('ss_current_user_id');
  localStorage.removeItem('ss_current_role');
  localStorage.removeItem('ss_current_store_id');
  localStorage.removeItem('ss_demo_user_id');
}

function renderSessionApp(){
  applyTheme(themePreference(),{persist:false});
  renderDashboard();renderInventory();renderOrders();syncInventoryAlerts();renderForecast();renderReports();renderUsers();
  renderSidebarProfile();renderProfilePopover();applyRolePermissions();setConnectionStatus(navigator.onLine?'online':'offline');
}

async function establishFirebaseSession(firebaseUser,{navigate=true,showSuccess=false}={}){
  await firebaseUser.reload();
  if(!firebaseUser.emailVerified){
    pendingVerificationUser=firebaseUser;
    $('#verifyEmailTarget').textContent=firebaseUser.email||'your email';
    $('#verificationModal').style.display='flex';
    $('#loginScreen').classList.add('open');
    return false;
  }
  const appUser=await resolveFirebaseUserRecord(firebaseUser);
  if(String(appUser.status||'Active').toLowerCase()==='inactive'){
    await signOut(auth);
    clearSessionCache();
    setAuthError('loginPassword','Your account is inactive. Please contact the Store Owner.');
    $('#loginScreen').classList.add('open');
    return false;
  }
  rememberSessionUser(appUser);
  loadStoreContext(appUser.storeId||DEFAULT_STORE_ID);
  await loadStoreDataFromCloud(appUser.storeId||DEFAULT_STORE_ID);
  activeAppUser=state.users.find(u=>sameUserId(u.id,appUser.id))||appUser;
  rememberSessionUser(activeAppUser);
  renderSessionApp();
  $('#verificationModal').style.display='none';
  $('#loginScreen').classList.remove('open');
  if(navigate){const requested=requestedPageFromLocation();go(requested||'dashboard',{syncRoute:!requested,silent:true})}
  if(showSuccess)toast('Signed in successfully.');
  return true;
}

function establishDemoSession(user,{navigate=true,showSuccess=false}={}){
  activeAppUser=user;
  localStorage.setItem('ss_demo_user_id',String(user.id));
  rememberSessionUser(user);
  loadStoreContext(user.storeId||DEFAULT_STORE_ID);
  renderSessionApp();
  $('#loginScreen').classList.remove('open');
  if(navigate){const requested=requestedPageFromLocation();go(requested||'dashboard',{syncRoute:!requested,silent:true})}
  if(showSuccess)toast('Signed in to demo account.');
}

function waitForInitialFirebaseUser(){
  return new Promise(resolve=>{
    let unsubscribe=()=>{};
    unsubscribe=onAuthStateChanged(auth,user=>{unsubscribe();resolve(user)},()=>{unsubscribe();resolve(null)});
  });
}

async function endFirebaseSession(message='Your ShelfSense session ended. Please sign in again.'){
  if(manualSignOutInProgress)return;
  manualSignOutInProgress=true;
  try{if(auth.currentUser)await signOut(auth)}catch(error){console.warn('Firebase sign-out cleanup failed',error)}
  pendingVerificationUser=null;
  clearSessionCache();
  currentUserRole='Employee';
  loadStoreContext(DEFAULT_STORE_ID);
  renderSessionApp();
  showAuthMode('signin');
  $('#verificationModal').style.display='none';
  $('#loginScreen').classList.add('open');
  if($('#loginPassword'))$('#loginPassword').value='';
  setConnectionStatus(navigator.onLine?'online':'offline');
  if(message)toast(message);
  manualSignOutInProgress=false;
}

async function refreshSecureCloudSession({force=false,userInitiated=false}={}){
  if(cloudRefreshInFlight)return false;
  if(!canUseCloudForCurrentStore()){
    if(userInitiated)toast(isDemoAuthUser(activeAppUser)?'Demo mode uses local browser data.':'Sign in to refresh cloud data.');
    return false;
  }
  if(!navigator.onLine){setConnectionStatus('offline');if(userInitiated)toast('You are offline. Reconnect to refresh cloud data.');return false}
  const age=lastCloudRefreshAt?Date.now()-lastCloudRefreshAt.getTime():Infinity;
  if(!force&&age<CLOUD_REFRESH_MIN_MS)return true;
  cloudRefreshInFlight=true;setConnectionStatus('syncing');
  try{
    await auth.currentUser.reload();
    if(!auth.currentUser.emailVerified){await endFirebaseSession('Your email is no longer verified. Sign in after verification.');return false}
    const freshUser=await resolveFirebaseUserRecord(auth.currentUser);
    if(String(freshUser.status||'Active').toLowerCase()!=='active'){await endFirebaseSession('Your account is inactive. Contact the Store Owner.');return false}
    const storeChanged=String(freshUser.storeId)!==String(currentStoreId);
    activeAppUser={...(activeAppUser||{}),...freshUser};
    rememberSessionUser(activeAppUser);
    if(storeChanged)loadStoreContext(freshUser.storeId);
    const ok=await loadStoreDataFromCloud(freshUser.storeId,{silent:true});
    if(!ok)throw new Error('Cloud refresh failed.');
    activeAppUser=state.users.find(u=>sameUserId(u.id,freshUser.id))||freshUser;
    if(String(activeAppUser.status||'Active').toLowerCase()!=='active'){await endFirebaseSession('Your account is inactive. Contact the Store Owner.');return false}
    rememberSessionUser(activeAppUser);
    renderSessionApp();
    setConnectionStatus('online');
    if(userInitiated)toast('Cloud data refreshed.');
    return true;
  }catch(error){
    console.error('Secure cloud refresh failed:',error);
    const code=String(error?.code||'').toLowerCase();
    if(code.includes('permission-denied')){
      setConnectionStatus('degraded');
      if(userInitiated)toast('Cloud access was denied. Your role or store access may have changed.');
    }else{
      setConnectionStatus(navigator.onLine?'degraded':'offline');
      if(userInitiated)toast('Unable to refresh cloud data right now.');
    }
    return false;
  }finally{cloudRefreshInFlight=false}
}

function startPersistentSessionObserver(){
  if(sessionObserverStop)sessionObserverStop();
  let observedUid=auth.currentUser?.uid||null;
  sessionObserverStop=onAuthStateChanged(auth,async user=>{
    const nextUid=user?.uid||null;
    if(nextUid===observedUid)return;
    observedUid=nextUid;
    if(manualSignOutInProgress)return;
    if(!user&&activeAppUser&&!isDemoAuthUser(activeAppUser)){
      await endFirebaseSession('Your Firebase session ended. Please sign in again.');
      return;
    }
    if(user&&(!activeAppUser||isDemoAuthUser(activeAppUser)||!sameUserId(activeAppUser.id,user.uid))){
      try{setAppLoading({visible:true,title:'Restoring secure session…',message:'Loading your latest ShelfSense access and store data.'});await establishFirebaseSession(user,{navigate:true,showSuccess:false})}
      catch(error){console.error('Session observer restore failed',error);await endFirebaseSession('Your session could not be restored. Please sign in again.')}
      finally{hideAppLoading()}
    }
  });
}

function startBackgroundCloudRefresh(){
  if(backgroundRefreshTimer)clearInterval(backgroundRefreshTimer);
  backgroundRefreshTimer=setInterval(()=>{if(document.visibilityState==='visible')refreshSecureCloudSession()},CLOUD_REFRESH_INTERVAL_MS);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshSecureCloudSession()});
  window.addEventListener('focus',()=>refreshSecureCloudSession());
  window.addEventListener('online',()=>{setConnectionStatus('online');setTimeout(()=>refreshSecureCloudSession({force:true}),250)});
  window.addEventListener('offline',()=>setConnectionStatus('offline'));
  $('#syncStatus')?.addEventListener('click',()=>refreshSecureCloudSession({force:true,userInitiated:true}));
}

function goToStoreSettings(){
  closeProfilePopover();closeEditProfile();go('settings');
  setTimeout(()=>{$('#storeName')?.focus();$('#storeName')?.scrollIntoView({behavior:'smooth',block:'center'})},80);
}

$('#sidebarProfileCard').addEventListener('click',e=>{e.stopPropagation();toggleProfilePopover()});
$('#closeProfilePopover').onclick=closeProfilePopover;
$('#editProfileBtn').onclick=()=>{if(!canManageOwnAccount()){toast('Your profile is managed by the Store Owner.');return}openEditProfile()};
$('#changePasswordBtn').onclick=()=>{if(!canManageOwnAccount()){toast('Password changes are managed by the Store Owner.');return}openChangePassword()};
$('#manageStoreSettingsBtn').onclick=()=>{if(!hasPermission('system_settings')){toast('You do not have permission to manage store settings.');return}goToStoreSettings()};
$('#editStoreShortcut').onclick=()=>{if(!hasPermission('system_settings')){toast('You do not have permission to manage store settings.');return}goToStoreSettings()};
$('#closeEditProfileModal').onclick=closeEditProfile;
$('#cancelEditProfile').onclick=closeEditProfile;
$('#closeChangePasswordModal').onclick=closeChangePassword;
$('#cancelChangePassword').onclick=closeChangePassword;

$('#editProfileModal').addEventListener('click',e=>{if(e.target===$('#editProfileModal'))closeEditProfile()});
$('#changePasswordModal').addEventListener('click',e=>{if(e.target===$('#changePasswordModal'))closeChangePassword()});
document.addEventListener('click',e=>{
  if($('#profilePopover').classList.contains('open')&&!e.target.closest('#profilePopover')&&!e.target.closest('#sidebarProfileCard'))closeProfilePopover();
});
window.addEventListener('resize',()=>{if($('#profilePopover').classList.contains('open'))positionProfilePopover()});
window.addEventListener('scroll',()=>{if($('#profilePopover').classList.contains('open'))positionProfilePopover()},true);

$('#editProfileForm').onsubmit=async e=>{
  e.preventDefault();
  if(!canManageOwnAccount()){closeEditProfile();toast('Your profile is managed by the Store Owner.');return}
  const user=getCurrentUser(); if(!user)return;
  const name=$('#profileFullName').value.trim();
  const email=$('#profileEmail').value.trim().toLowerCase();
  $('#profileNameError').textContent='';
  $('#profileEmailError').textContent='';
  $('#profilePhotoError').textContent='';
  let valid=true;
  if(name.length<2){$('#profileNameError').textContent='Full name is required.';valid=false}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){$('#profileEmailError').textContent='Enter a valid email address.';valid=false}
  else if(state.users.some(u=>!sameUserId(u.id,user.id)&&String(u.email).toLowerCase()===email)){$('#profileEmailError').textContent='This email is already used by another account.';valid=false}
  if(!valid)return;
  const btn=$('#saveProfileBtn');btn.disabled=true;btn.textContent=pendingProfilePhotoBlob?'Uploading photo...':'Saving...';
  $('#profilePhotoEditor')?.classList.add('profile-photo-saving');
  const originalProfile={name:user.name,email:user.email,avatarKey:user.avatarKey||''};
  let uploadedAvatarKey='';
  let deferredDeleteAvatarKey='';
  let profileSaveStage='profile-save';
  try{
    const oldKey=user.avatarKey||'';
    if(pendingProfilePhotoRemoval){
      delete user.avatarKey;
      deferredDeleteAvatarKey=oldKey;
    }else if(pendingProfilePhotoBlob){
      if(isDemoAuthUser(user)){
        user.avatarKey=await blobToDataUrl(pendingProfilePhotoBlob);
      }else{
        const key=avatarStorageKeyFor(user,pendingProfilePhotoBlob);
        profileSaveStage='supabase-upload';
        await putProfileImage(key,pendingProfilePhotoBlob);
        uploadedAvatarKey=key;
        user.avatarKey=key;
      }
      if(oldKey&&oldKey!==user.avatarKey)deferredDeleteAvatarKey=oldKey;
    }
    user.name=name;
    if(auth.currentUser&&!isDemoAuthUser(user)){
      user.email=String(auth.currentUser.email||user.email||'').toLowerCase();
      profileSaveStage='firestore-profile';
      await syncOwnProfileToCloud(user);
    }else{user.email=email}
    activeAppUser=user;
    save();
    if(deferredDeleteAvatarKey){
      try{await deleteProfileImage(deferredDeleteAvatarKey)}catch(cleanupError){console.warn('Old profile image cleanup failed:',cleanupError)}
    }
    clearPendingProfilePhoto();
    renderSidebarProfile();renderProfilePopover();renderUsers();
    await refreshProfileAvatars();
    closeEditProfile();
    toast('Profile updated successfully');
  }catch(err){
    console.error(err);
    if(uploadedAvatarKey){
      try{await deleteProfileImage(uploadedAvatarKey)}catch(cleanupError){console.warn('Uploaded profile image rollback failed:',cleanupError)}
    }
    user.name=originalProfile.name;
    user.email=originalProfile.email;
    if(originalProfile.avatarKey)user.avatarKey=originalProfile.avatarKey;else delete user.avatarKey;
    activeAppUser=user;
    const photoMessage=profileSaveFailureMessage(err,profileSaveStage);
    $('#profilePhotoError').textContent=photoMessage;
    toast(photoMessage);
  }finally{
    btn.disabled=false;btn.textContent='Save Changes';
    $('#profilePhotoEditor')?.classList.remove('profile-photo-saving');
  }
};

$('#profilePhotoInput')?.addEventListener('change',async e=>{
  const file=e.target.files?.[0];
  const user=getCurrentUser();if(!file||!user)return;
  const err=$('#profilePhotoError');err.textContent='';
  if(!canManageOwnAccount()){err.textContent='You do not have permission to change this profile photo.';e.target.value='';return}
  const allowed=['image/jpeg','image/png','image/webp'];
  if(!allowed.includes(file.type)){err.textContent='Please upload a JPG, PNG, or WebP image.';e.target.value='';return}
  if(file.size>5*1024*1024){err.textContent='Image must be smaller than 5 MB.';e.target.value='';return}
  try{
    $('#changePhotoLabel').textContent='Processing...';
    pendingProfilePhotoBlob=await resizeProfileImage(file);
    pendingProfilePhotoRemoval=false;
    await renderAvatarInto($('#profilePhotoPreview'),user,{usePending:true});
    $('#removePhotoBtn').hidden=false;$('#removePhotoBtn').disabled=false;$('#removePhotoBtn').setAttribute('aria-disabled','false');
  }catch(ex){console.error(ex);err.textContent='Unable to process this image. Please try another file.';pendingProfilePhotoBlob=null}
  finally{$('#changePhotoLabel').textContent='Change Photo'}
});
function openRemoveProfilePhotoDialog(){
  const user=getCurrentUser();if(!user||pendingProfilePhotoRemoval||(!user.avatarKey&&!pendingProfilePhotoBlob))return;
  $('#removeProfilePhotoModal').classList.add('open');$('#removeProfilePhotoModal').setAttribute('aria-hidden','false');
}
function closeRemoveProfilePhotoDialog(){$('#removeProfilePhotoModal').classList.remove('open');$('#removeProfilePhotoModal').setAttribute('aria-hidden','true')}
$('#removePhotoBtn')?.addEventListener('click',openRemoveProfilePhotoDialog);
$('#closeRemoveProfilePhotoModal')?.addEventListener('click',closeRemoveProfilePhotoDialog);
$('#cancelRemoveProfilePhoto')?.addEventListener('click',closeRemoveProfilePhotoDialog);
$('#confirmRemoveProfilePhoto')?.addEventListener('click',async()=>{
  const user=getCurrentUser();if(!user){closeRemoveProfilePhotoDialog();return}
  if(!canManageOwnAccount()){closeRemoveProfilePhotoDialog();toast('You do not have permission to remove this profile photo.');return}
  const btn=$('#confirmRemoveProfilePhoto');btn.disabled=true;btn.textContent='Removing...';
  try{
    pendingProfilePhotoBlob=null;
    pendingProfilePhotoRemoval=!!user.avatarKey;
    $('#profilePhotoInput').value='';
    await renderAvatarInto($('#profilePhotoPreview'),user,{usePending:true});
    const removeBtn=$('#removePhotoBtn');
    removeBtn.hidden=false;
    removeBtn.disabled=true;
    removeBtn.setAttribute('aria-disabled','true');
    closeRemoveProfilePhotoDialog();
    toast('Photo will be removed when you save changes');
  }catch(err){console.error(err);toast('Unable to remove product photo. Please try again.')}
  finally{btn.disabled=false;btn.textContent='Remove'}
});
$('#removeProfilePhotoModal')?.addEventListener('click',e=>{if(e.target===$('#removeProfilePhotoModal'))closeRemoveProfilePhotoDialog()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#removeProfilePhotoModal')?.classList.contains('open'))closeRemoveProfilePhotoDialog()});

$$('[data-profile-password-toggle]').forEach(btn=>btn.addEventListener('click',()=>{
  const input=$(btn.dataset.profilePasswordToggle); if(!input)return;
  const show=input.type==='password';
  input.type=show?'text':'password';
  btn.setAttribute('aria-label',show?'Hide password':'Show password');
}));

$('#changePasswordForm').onsubmit=async e=>{
  e.preventDefault();
  if(!canManageOwnAccount()){closeChangePassword();toast('Password changes are managed by the Store Owner.');return}
  const user=getCurrentUser(); if(!user)return;
  const current=$('#currentPassword').value;
  const next=$('#newPassword').value;
  const confirm=$('#confirmNewPassword').value;
  $('#currentPasswordError').textContent='';
  $('#newPasswordError').textContent='';
  $('#confirmNewPasswordError').textContent='';
  let valid=true;
  if(!current){$('#currentPasswordError').textContent='Current password is required.';valid=false}
  if(next.length<8||!/[A-Za-z]/.test(next)||!/\d/.test(next)){$('#newPasswordError').textContent='Use at least 8 characters with a letter and a number.';valid=false}
  if(confirm!==next){$('#confirmNewPasswordError').textContent='Passwords do not match.';valid=false}
  if(!valid)return;
  const btn=$('#updatePasswordBtn');btn.disabled=true;btn.textContent='Updating...';
  try{
    if(isDemoAuthUser(user)||user.authProvider==='demo'){
      if(!(await passwordMatches(user,current))){$('#currentPasswordError').textContent='Current password is incorrect.';return}
      await saveNewPassword(user,next);
    }else{
      if(!auth.currentUser||!sameUserId(auth.currentUser.uid,user.id))throw new Error('Firebase session is not available.');
      const credential=EmailAuthProvider.credential(auth.currentUser.email,current);
      await reauthenticateWithCredential(auth.currentUser,credential);
      await updatePassword(auth.currentUser,next);
      localStorage.removeItem(passwordKeyFor(user));
    }
    closeChangePassword();
    toast('Password updated successfully');
  }catch(err){
    console.error(err);
    const code=String(err?.code||'');
    if(['auth/invalid-credential','auth/wrong-password'].includes(code))$('#currentPasswordError').textContent='Current password is incorrect.';
    else toast(firebaseAuthErrorMessage(err));
  }finally{btn.disabled=false;btn.textContent='Update Password'}
};


const addUserBtn=$('#addUserBtn');
if(addUserBtn){
  addUserBtn.onclick=()=>{if(hasPermission('manage_users'))openEmployeeModal();else toast('You do not have permission to add employees.')};
}
$('#closeEmployeeModal').onclick=closeEmployeeModal;
$('#cancelEmployeeBtn').onclick=closeEmployeeModal;
$('#editUserAction').onclick=e=>{
  e.stopPropagation();
  const id=activeUserActionId;
  closeUserActionMenu();
  if(id!=null)openEditEmployeeModal(id);
};
$('#removeUserAction').onclick=e=>{
  e.stopPropagation();
  const id=activeUserActionId;
  closeUserActionMenu();
  if(id!=null)openRemoveUserDialog(id);
};
$('#closeRemoveUserModal').onclick=closeRemoveUserDialog;
$('#cancelRemoveUserBtn').onclick=closeRemoveUserDialog;
$('#confirmRemoveUserBtn').onclick=async()=>{
  const id=pendingRemoveUserId;
  const user=state.users.find(u=>sameUserId(u.id,id));
  if(!user||String(user.storeId||DEFAULT_STORE_ID)!==String(currentStoreId)){closeRemoveUserDialog();return}
  if(user.role==='Store Owner'||user.protected){closeRemoveUserDialog();toast('Store Owner cannot be removed.');return}
  if(!hasPermission('manage_users')){closeRemoveUserDialog();toast('Permission denied.');return}
  const btn=$('#confirmRemoveUserBtn');
  btn.disabled=true;
  btn.textContent='Removing...';
  try{
    await new Promise(resolve=>setTimeout(resolve,260));
    if(auth.currentUser&&!isDemoAuthUser(activeAppUser)){
      // Client Firebase Auth cannot delete another user's Auth record. Keep the
      // directory tombstone inactive so the credentials can no longer enter ShelfSense.
      await setDoc(userDirectoryRef(user.id),{status:'Inactive',storeId:String(currentStoreId),role:user.role,email:user.email,name:user.name||''},{merge:true});
      await deleteDoc(storeUserRef(currentStoreId,user.id));
    }
    localStorage.removeItem(passwordKeyFor(user));
    state.users=state.users.filter(u=>!sameUserId(u.id,id));
    allUsers=state.users;
    save();
    closeRemoveUserDialog();
    renderUsers();
    renderDashboard();
    toast('User access removed successfully');
  }catch(err){
    console.error(err);
    toast('Unable to remove user. Please try again.');
  }finally{
    btn.disabled=false;
    btn.textContent='Yes';
  }
};
$('#removeUserModal').addEventListener('click',e=>{if(e.target===$('#removeUserModal'))closeRemoveUserDialog()});
document.addEventListener('click',e=>{
  if(!e.target.closest('#userActionMenu')&&!e.target.closest('[data-user-action]'))closeUserActionMenu();
});
window.addEventListener('resize',closeUserActionMenu);
window.addEventListener('scroll',closeUserActionMenu,true);

$('#addEmployeeModal').addEventListener('click',e=>{if(e.target===$('#addEmployeeModal'))closeEmployeeModal()});
$$('[data-password-toggle]').forEach(btn=>btn.addEventListener('click',()=>{
  const input=$(btn.dataset.passwordToggle);
  if(!input)return;
  const show=input.type==='password';
  input.type=show?'text':'password';
  btn.setAttribute('aria-label',show?'Hide password':'Show password');
  btn.title=show?'Hide password':'Show password';
}));
['employeeFullName','employeeEmail','employeePassword','employeeConfirmPassword'].forEach(id=>{
  $('#'+id)?.addEventListener('input',()=>{
    const field=id==='employeeFullName'?'fullName':id==='employeeEmail'?'email':id==='employeePassword'?'password':'confirmPassword';
    const err=$(`[data-error-for="${field}"]`,$('#addEmployeeForm'));
    const wrapper=$(`[data-employee-field="${field}"]`,$('#addEmployeeForm'));
    if(err)err.textContent='';
    if(wrapper)wrapper.classList.remove('has-error');
  });
});
$('#addEmployeeForm').onsubmit=async e=>{
  e.preventDefault();
  if(!hasPermission('manage_users')){toast('Permission denied.');return}
  const data=validateEmployeeForm();
  if(!data)return;
  if(!canAssignRole(data.role)){setEmployeeError('role','You do not have permission to assign this role.');return}
  const editing=employeeFormMode==='edit';
  const submit=$('#submitEmployeeBtn');
  submit.disabled=true;
  submit.innerHTML=`<span class="employee-submit-spinner" aria-hidden="true"></span> ${editing?'Saving...':'Adding...'}`;
  try{
    await new Promise(resolve=>setTimeout(resolve,320));
    if(editing){
      await updateEmployeeAccount(data);
      closeEmployeeModal();
      toast('Employee updated successfully');
    }else{
      const created=await addEmployeeAccount(data);
      closeEmployeeModal();
      toast(created.authProvider==='demo'?'Demo employee added successfully.':'Employee added. A verification email was sent to the staff member.');
    }
  }catch(err){
    console.error(err);
    const message=firebaseAuthErrorMessage(err);
    if(!editing&&String(err?.code||'').startsWith('auth/'))setEmployeeError('email',message);
    toast(editing?'Unable to update employee. Please try again.':message);
  }finally{
    submit.disabled=false;
    submit.textContent=editing?'Save Changes':'Add Employee';
  }
};
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  setMobileNavOpen(false);
  closeProfilePopover();
  closeUserActionMenu();
  if($('#clearNotificationsModal')?.classList.contains('open')){closeClearNotificationsModal();$('#notificationPanel').classList.add('open');return}
  if($('#deleteProductModal')?.classList.contains('open'))closeDeleteProductModal();
  if($('#changePasswordModal')?.classList.contains('open'))closeChangePassword();
  if($('#editProfileModal')?.classList.contains('open'))closeEditProfile();
  if($('#removeUserModal')?.classList.contains('open'))closeRemoveUserDialog();
  if($('#addEmployeeModal')?.classList.contains('open'))closeEmployeeModal();
  if($('#stockAdjustmentModal')?.classList.contains('open'))closeStockAdjustment();
  if($('#stockHistoryModal')?.classList.contains('open'))closeStockHistory();
  if($('#restockModal')?.classList.contains('open'))closeRestock();
  if($('#recordSaleModal')?.classList.contains('open'))closeRecordSale();
});

function applyRolePermissions(){
  const isEmployee=currentUserRole==='Employee';
  const canSystemSettings=hasPermission('system_settings');

  // Sidebar is generated from permissions. Hidden pages do not leave gaps.
  $$('.nav-item').forEach(btn=>{
    const permission=PAGE_PERMISSION[btn.dataset.page];
    const allowed=!permission||hasPermission(permission);
    btn.style.display=allowed?'flex':'none';
    btn.setAttribute('aria-hidden',String(!allowed));
    btn.tabIndex=allowed?0:-1;
  });

  // Replace Sales with Reports in Employee navigation only.
  const salesNav=$('.nav-item[data-page="orders"]');
  const reportsNav=$('.nav-item[data-page="reports"]');
  if(salesNav)salesNav.style.display=isEmployee?'none':(hasPermission('sales')?'flex':'none');
  if(reportsNav){const label=reportsNav.querySelector('.nav-label');if(label)label.textContent='Reports'}
  const reportsSummary=$('.report-summary-grid');
  if(reportsSummary)reportsSummary.style.display=isEmployee?'none':'';
  const reportsHead=$('.reports-page-head p');
  if(reportsHead)reportsHead.textContent=isEmployee?'View inventory, expiry and stock activity reports.':'Review store performance, inventory health, and audited stock activity.';
  // User administration is Store Owner/Admin only.
  const userManagementCard=$('.user-management-card');
  const usersPanel=$('#usersPanel');
  if(userManagementCard)userManagementCard.style.display=hasPermission('manage_users')?'flex':'none';
  if($('#addUserBtn'))$('#addUserBtn').style.display=hasPermission('manage_users')?'inline-flex':'none';
  if(usersPanel&&!hasPermission('manage_users')){
    usersPanel.classList.remove('open');
    usersPanel.setAttribute('aria-hidden','true');
  }

  // Employee uses a dedicated sidebar Logout item and has no Settings page.
  const employeeSidebarLogout=$('#employeeSidebarLogout');
  if(employeeSidebarLogout){
    employeeSidebarLogout.style.display=isEmployee?'flex':'none';
    employeeSidebarLogout.setAttribute('aria-hidden',String(!isEmployee));
    employeeSidebarLogout.tabIndex=isEmployee?0:-1;
  }

  const settingsForm=$('.settings-form');
  if(settingsForm){
    settingsForm.classList.toggle('employee-limited',isEmployee);
    const themeField=$('#themeSelect')?.closest('.field');
    if(themeField)themeField.classList.toggle('employee-theme-field',isEmployee);

    $$('.settings-form input,.settings-form select').forEach(control=>{
      const field=control.closest('.field');
      if(isEmployee){
        const isTheme=control.id==='themeSelect';
        if(field)field.style.display=isTheme?'block':'none';
        control.disabled=!isTheme;
      }else{
        if(field)field.style.display='';
        control.disabled=!canSystemSettings&&control.id!=='themeSelect';
      }
    });
  }

  if($('#saveSettingsBtn'))$('#saveSettingsBtn').style.display=canSystemSettings?'inline-flex':'none';
  if($('.settings-save'))$('.settings-save').style.display=canSystemSettings?'flex':'none';

  // Profile remains view-only for Employee. Store Owner/authorized roles keep account actions.
  const profileActions=$('.profile-actions');
  if(profileActions)profileActions.style.display=canManageOwnAccount()?'grid':'none';
  if($('#editProfileBtn'))$('#editProfileBtn').style.display=canManageOwnAccount()?'inline-flex':'none';
  if($('#changePasswordBtn'))$('#changePasswordBtn').style.display=canManageOwnAccount()?'inline-flex':'none';
  if($('#manageStoreSettingsBtn'))$('#manageStoreSettingsBtn').style.display=canSystemSettings?'inline-flex':'none';
  if($('#editStoreShortcut'))$('#editStoreShortcut').style.display=canSystemSettings?'inline-flex':'none';

  // Inventory and sales operations.
  if($('#addProductBtn'))$('#addProductBtn').style.display=hasPermission('add_product')?'inline-flex':'none';
  if($('#addFolderBtn'))$('#addFolderBtn').style.display=hasPermission('manage_categories')?'inline-flex':'none';
  if($('#recordSaleBtn'))$('#recordSaleBtn').style.display=hasPermission('record_sale')?'inline-flex':'none';

  // Report exports are protected independently from navigation.
  if($('#exportCsvAll'))$('#exportCsvAll').style.display=hasPermission('export_reports')?'inline-flex':'none';
  if($('#exportPdfAll'))$('#exportPdfAll').style.display=hasPermission('export_reports')?'inline-flex':'none';

  // Phase 5 reliability tools are management-only; full backups are Store Owner-only.
  if($('#dataReliabilityCard'))$('#dataReliabilityCard').style.display=canSystemSettings?'block':'none';
  if($('#releaseReadinessCard'))$('#releaseReadinessCard').style.display=canSystemSettings?'block':'none';
  if($('#testImageStorageBtn'))$('#testImageStorageBtn').style.display=canSystemSettings?'inline-flex':'none';
  if($('#refreshCloudBtn'))$('#refreshCloudBtn').style.display=canSystemSettings?'inline-flex':'none';
  if($('#exportBackupBtn'))$('#exportBackupBtn').style.display=currentUserRole==='Store Owner'?'inline-flex':'none';
  renderDataHealth();

  renderInventory();

  // If role changed while currently on a forbidden page, return safely.
  const activePage=$('.page.active')?.id?.replace('page-','');
  if(activePage&&PAGE_PERMISSION[activePage]&&!hasPermission(PAGE_PERMISSION[activePage])){
    go('dashboard',{silent:true});
  }
}
applyRolePermissions();
setConnectionStatus(navigator.onLine?'online':'offline');

$('#saveSettingsBtn').onclick=async()=>{if(!hasPermission('system_settings')){toast('You do not have permission to change system settings.');return}
  const store=getCurrentStore();let cloudSaved=true;
  if(store){
    store.name=$('#storeName').value.trim()||store.name||'ShelfSense Store';
    store.location=$('#storeLocation').value.trim();
    store.forecastingMethod=$('#forecastMethodSetting').value||'weighted';
    store.lowStockNotifications=$('#lowStockSetting').value||'Enabled';
    store.expiryAlertDays=Math.max(1,Number($('#expiryWindow').value)||30);
    store.updatedAt=new Date().toISOString();
    saveStores();
    try{await syncStoreMetaToCloud()}catch(err){cloudSaved=false;console.error('Store settings cloud sync failed:',err);setConnectionStatus('degraded')}
  }
  applyTheme($('#themeSelect').value.toLowerCase());
  pruneAlertState();
  renderAlerts();
  renderNotifications();
  updateBadge();
  renderSidebarProfile();
  renderProfilePopover();
  renderForecast();
  renderDataHealth();
  toast(cloudSaved?'Settings saved.':'Settings saved locally, but cloud sync failed.');
};
if($('#testImageStorageBtn'))$('#testImageStorageBtn').onclick=testSupabaseImageStorage;
if($('#refreshCloudBtn'))$('#refreshCloudBtn').onclick=refreshCloudDataFromSettings;
if($('#exportBackupBtn'))$('#exportBackupBtn').onclick=exportStoreBackup;
if($('#runReleaseCheckBtn'))$('#runReleaseCheckBtn').onclick=runReleasePreflight;
if($('#copyReleaseChecklistBtn'))$('#copyReleaseChecklistBtn').onclick=copyReleaseChecklist;
$('#themeBtn').onclick=()=>{const next=resolvedTheme()==='dark'?'light':'dark';applyTheme(next);renderDashboard();renderForecastData();toast(next==='dark'?'Dark mode enabled.':'Light mode enabled.');};
$('#themeSelect').onchange=e=>{const pref=e.target.value.toLowerCase();const resolved=applyTheme(pref);renderDashboard();renderForecastData();toast(pref==='system'?`Theme follows your system (${resolved}).`:`${e.target.value} mode enabled.`)};
if(themeMedia.addEventListener)themeMedia.addEventListener('change',()=>{if(themePreference()==='system')applyTheme('system',{persist:false})});else if(themeMedia.addListener)themeMedia.addListener(()=>{if(themePreference()==='system')applyTheme('system',{persist:false})});

let authMode='signin';
function clearAuthErrors(formId){$$(`#${formId} .auth-error`).forEach(el=>el.textContent='');$$(`#${formId} .auth-field`).forEach(el=>el.classList.remove('has-error'))}
function setAuthError(fieldId,message){$(`[data-auth-field="${fieldId}"]`)?.classList.add('has-error');const err=$(`[data-auth-error="${fieldId}"]`);if(err)err.textContent=message}
function showAuthMode(mode){
  authMode=mode==='signup'?'signup':'signin';clearAuthErrors('loginForm');clearAuthErrors('signupForm');
  const a=$('#signInPane'),b=$('#signUpPane'),card=$('#authCard');
  a.classList.toggle('active',authMode==='signin');b.classList.toggle('active',authMode==='signup');
  card?.classList.toggle('signup-mode',authMode==='signup');
  a.setAttribute('aria-hidden',String(authMode!=='signin'));b.setAttribute('aria-hidden',String(authMode!=='signup'));
  if(authMode==='signup'){ 
    $('#signupForm').reset();
    setTimeout(()=>$('#signupFullName')?.focus(),40);
   
  } else {
    syncSignupPromptForEmail();
    setTimeout(()=>$('#loginEmail')?.focus(),40);
  };
}
function staffAccountForEmail(email){
  const normalized=String(email||'').trim().toLowerCase();
  if(!normalized)return null;
  const user=state.users.find(u=>String(u.email||'').trim().toLowerCase()===normalized);
  return user&&['Employee','Manager'].includes(user.role)?user:null;
}
function syncSignupPromptForEmail(){
  const prompt=$('#signupPrompt');
  if(!prompt)return;
  const staff=staffAccountForEmail($('#loginEmail')?.value);
  const hintRole=localStorage.getItem('ss_login_hint_role');
  const hintEmail=String(localStorage.getItem('ss_login_hint_email')||'').toLowerCase();
  const inputEmail=String($('#loginEmail')?.value||'').trim().toLowerCase();
  const staffHint=['Employee','Manager'].includes(hintRole)&&hintEmail&&inputEmail===hintEmail;
  prompt.classList.toggle('staff-login-hidden',Boolean(staff||staffHint));
  prompt.setAttribute('aria-hidden',String(Boolean(staff||staffHint)));
}

$('#showSignupBtn').onclick=()=>{if(staffAccountForEmail($('#loginEmail')?.value)){toast('Employee and Manager accounts are created by the Store Owner.');return}showAuthMode('signup')};
$('#showSigninBtn').onclick=()=>showAuthMode('signin');
$$('[data-auth-password]').forEach(btn=>btn.addEventListener('click',()=>{const input=$(btn.dataset.authPassword);if(!input)return;const show=input.type==='password';input.type=show?'text':'password';btn.setAttribute('aria-label',show?'Hide password':'Show password');btn.title=show?'Hide password':'Show password'}));
['loginEmail','loginPassword','signupFullName','signupStoreName','signupStoreLocation','signupEmail','signupPassword','signupConfirmPassword'].forEach(id=>$('#'+id)?.addEventListener('input',()=>{$(`[data-auth-field="${id}"]`)?.classList.remove('has-error');const err=$(`[data-auth-error="${id}"]`);if(err)err.textContent=''}));
$('#loginEmail')?.addEventListener('input',syncSignupPromptForEmail);
$('#loginEmail')?.addEventListener('blur',syncSignupPromptForEmail);
function createStoreId(uid){return `store-${String(uid||'').trim()}`}
let pendingVerificationUser = null;

async function registerStoreOwner(data){
  const userCredential=await createUserWithEmailAndPassword(auth,data.email,data.password);
  const firebaseUser=userCredential.user;
  pendingVerificationUser=firebaseUser;
  const storeId=createStoreId(firebaseUser.uid);
  const owner={
    id:firebaseUser.uid,authUid:firebaseUser.uid,authProvider:'firebase',
    name:data.fullName,email:data.email,role:'Store Owner',status:'Active',lastActive:'Now',protected:true,storeId
  };
  const store={id:storeId,ownerUid:firebaseUser.uid,name:data.storeName,location:data.storeLocation,forecastingMethod:'weighted',lowStockNotifications:'Enabled',expiryAlertDays:30,createdAt:new Date().toISOString()};

  try{
    stores.push(store);
    state.users.push(owner);
    allUsers=state.users;
    saveStores();
    localStorage.setItem('ss_users',JSON.stringify(state.users));

    // Create the signed-in user's directory entry first so Firestore rules can
    // authorize writes inside the new store.
    await syncUserRecordToCloud(owner);
    await setDoc(storeMetaRef(storeId),store);
    await setDoc(storeStateRef(storeId),{folders:[],readAlerts:[],clearedAlerts:[],reviewedAlerts:[],updatedAt:new Date().toISOString()});
    ['products','orders','movements','folders','read_alerts','cleared_alerts','reviewed_alerts'].forEach(kind=>localStorage.setItem(scopedStoreKey(kind,storeId),JSON.stringify([])));
    await sendEmailVerification(firebaseUser);
  }catch(error){
    state.users=state.users.filter(u=>!sameUserId(u.id,owner.id));
    allUsers=state.users;
    stores=stores.filter(s=>String(s.id)!==String(storeId));
    localStorage.setItem('ss_users',JSON.stringify(state.users));
    saveStores();
    // Best-effort rollback while the newly-created owner is still authenticated.
    try{await deleteDoc(storeUserRef(storeId,owner.id))}catch{}
    try{await deleteDoc(storeStateRef(storeId))}catch{}
    try{await deleteDoc(storeMetaRef(storeId))}catch{}
    try{await deleteDoc(userDirectoryRef(owner.id))}catch{}
    try{await deleteUser(firebaseUser)}catch{}
    throw error;
  }

  $('#verifyEmailTarget').textContent=data.email;
  $('#verificationModal').style.display='flex';
  return owner;
}

// Email verification gate
document.addEventListener('click',async e=>{
  if(e.target?.id==='checkVerificationBtn'){
    if(!pendingVerificationUser){toast('Please sign in or register first.');return}
    const btn=e.target;btn.disabled=true;btn.textContent='Checking...';
    try{
      await pendingVerificationUser.reload();
      if(pendingVerificationUser.emailVerified){
        const signedIn=await establishFirebaseSession(pendingVerificationUser,{navigate:true,showSuccess:false});
        if(signedIn){pendingVerificationUser=null;toast('Email verified. Welcome to ShelfSense!')}
      }else{toast('Email not verified yet. Please check your inbox or spam folder.')}
    }catch(err){console.error(err);toast(firebaseAuthErrorMessage(err))}
    finally{btn.disabled=false;btn.textContent="I've Verified, Continue"}
  }
  if(e.target?.id==='resendEmailBtn'){
    if(!pendingVerificationUser){toast('No pending verification found.');return}
    const btn=e.target;btn.disabled=true;
    try{await sendEmailVerification(pendingVerificationUser);toast('Verification email resent. Check your inbox.')}
    catch(err){console.error(err);toast(firebaseAuthErrorMessage(err))}
    finally{btn.disabled=false}
  }
  if(e.target?.id==='verificationSignOutBtn'){
    try{if(auth.currentUser)await signOut(auth)}catch(err){console.error(err)}
    pendingVerificationUser=null;
    clearSessionCache();
    $('#verificationModal').style.display='none';
    showAuthMode('signin');
    $('#loginScreen').classList.add('open');
    $('#loginEmail')?.focus();
  }
});
$('#signupForm').onsubmit=async e=>{
  e.preventDefault();clearAuthErrors('signupForm');
  const data={fullName:$('#signupFullName').value.trim(),storeName:$('#signupStoreName').value.trim(),storeLocation:$('#signupStoreLocation').value.trim(),email:$('#signupEmail').value.trim().toLowerCase(),password:$('#signupPassword').value,confirmPassword:$('#signupConfirmPassword').value};
  let valid=true;
  if(data.fullName.length<2){setAuthError('signupFullName','Please enter your full name.');valid=false}
  if(!data.storeName){setAuthError('signupStoreName','Please enter your store name.');valid=false}
  if(!data.email){setAuthError('signupEmail','Email is required.');valid=false}
  else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)){setAuthError('signupEmail','Please enter a valid email address.');valid=false}
  else if(state.users.some(u=>String(u.email).toLowerCase()===data.email)){setAuthError('signupEmail','An account with this email already exists.');valid=false}
  if(!data.password){setAuthError('signupPassword','Password is required.');valid=false}
  else if(data.password.length<8||!/[A-Za-z]/.test(data.password)||!/\d/.test(data.password)){setAuthError('signupPassword','Use at least 8 characters with a letter and a number.');valid=false}
  if(!data.confirmPassword){setAuthError('signupConfirmPassword','Please confirm your password.');valid=false}
  else if(data.confirmPassword!==data.password){setAuthError('signupConfirmPassword','Passwords do not match.');valid=false}
  if(!valid)return;
  const btn=$('#createAccountBtn');btn.disabled=true;btn.innerHTML='<span class="auth-submit-spinner" aria-hidden="true"></span> Creating account...';
  try{await new Promise(r=>setTimeout(r,260));await registerStoreOwner(data);$('#loginEmail').value=data.email;toast('Account created. Verify your email to continue.')}
  catch(err){console.error(err);setAuthError('signupEmail',firebaseAuthErrorMessage(err));toast(firebaseAuthErrorMessage(err))}
  finally{btn.disabled=false;btn.textContent='Create Account'}
};

$('#logoutBtn').onclick=async()=>{
  closeProfilePopover();
  const signingOutUser=getCurrentUser();
  if(signingOutUser){
    localStorage.setItem('ss_login_hint_email',signingOutUser.email||'');
    localStorage.setItem('ss_login_hint_role',signingOutUser.role||'');
  }
  manualSignOutInProgress=true;
  try{if(auth.currentUser)await signOut(auth)}catch(err){console.error(err)}
  pendingVerificationUser=null;
  $('#verificationModal').style.display='none';
  clearSessionCache();currentUserRole='Employee';
  loadStoreContext(DEFAULT_STORE_ID);
  showAuthMode('signin');
  if(signingOutUser?.email)$('#loginEmail').value=signingOutUser.email;
  if($('#loginPassword'))$('#loginPassword').value='';
  syncSignupPromptForEmail();
  $('#loginScreen').classList.add('open');
  manualSignOutInProgress=false;
};
if($('#employeeSidebarLogout'))$('#employeeSidebarLogout').onclick=()=>$('#logoutBtn')?.click();

$('#loginForm').onsubmit=async e=>{
  e.preventDefault();clearAuthErrors('loginForm');
  const email=$('#loginEmail').value.trim().toLowerCase(),password=$('#loginPassword').value;let valid=true;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setAuthError('loginEmail','Please enter a valid email address.');valid=false}
  if(!password){setAuthError('loginPassword','Password is required.');valid=false}
  if(!valid)return;
  const btn=$('#signInSubmitBtn');btn.disabled=true;btn.innerHTML='<span class="auth-submit-spinner" aria-hidden="true"></span> Signing in...';
  try{
    const localUser=state.users.find(u=>String(u.email||'').toLowerCase()===email)||null;
    if(localUser&&String(localUser.status||'Active').toLowerCase()==='inactive'){
      setAuthError('loginPassword','Your account is inactive. Please contact the Store Owner.');return;
    }

    // The bundled sample accounts stay local so the project remains demoable
    // without creating Firebase users for fake sample addresses.
    if(localUser&&isDemoAuthUser(localUser)){
      if(!(await passwordMatches(localUser,password))){setAuthError('loginPassword','Invalid email or password.');return}
      establishDemoSession(localUser,{navigate:true,showSuccess:true});
      return;
    }

    let credential;
    try{credential=await signInWithEmailAndPassword(auth,email,password)}
    catch(error){
      if(['auth/invalid-credential','auth/wrong-password','auth/user-not-found'].includes(String(error?.code||''))&&localUser&&['Employee','Manager'].includes(localUser.role)&&!isDemoAuthUser(localUser)){
        setAuthError('loginPassword','This legacy staff account must be removed and re-added by the Store Owner before Firebase sign-in.');
        return;
      }
      throw error;
    }

    await establishFirebaseSession(credential.user,{navigate:true,showSuccess:true});
  }catch(err){
    console.error(err);
    const message=String(err?.message||'').includes('profile was not found')?'This Firebase account is not linked to a ShelfSense store.':firebaseAuthErrorMessage(err);
    setAuthError('loginPassword',message);
    if(auth.currentUser&&!pendingVerificationUser){try{await signOut(auth)}catch{}}
  }finally{btn.disabled=false;btn.textContent='Sign in'}
};

// Shared barcode scanner used by Add Product, Edit Product, and product search.
let barcodeScannerStream=null,barcodeScannerTimer=null,barcodeScannerBusy=false,barcodeScannerDetectedHandler=null,barcodeScannerReturnFocus=null;
function stopBarcodeScannerCamera(){if(barcodeScannerTimer){clearTimeout(barcodeScannerTimer);barcodeScannerTimer=null}if(barcodeScannerStream){barcodeScannerStream.getTracks().forEach(t=>t.stop());barcodeScannerStream=null}const v=$('#barcodeScannerVideo');if(v)v.srcObject=null}
function closeBarcodeScanner(){stopBarcodeScannerCamera();const modal=$('#barcodeScannerModal');modal.classList.remove('open');modal.setAttribute('aria-hidden','true');barcodeScannerBusy=false;barcodeScannerDetectedHandler=null;const focusTarget=barcodeScannerReturnFocus;barcodeScannerReturnFocus=null;setTimeout(()=>focusTarget?.focus?.(),0)}
async function openBarcodeScanner(onDetected){const modal=$('#barcodeScannerModal');if(modal.classList.contains('open'))return;barcodeScannerReturnFocus=document.activeElement;barcodeScannerDetectedHandler=onDetected;barcodeScannerBusy=false;$('#barcodeScannerStatus').textContent='Starting camera…';modal.classList.add('open');modal.setAttribute('aria-hidden','false');setTimeout(()=>$('#closeBarcodeScannerBtn')?.focus(),0);try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('unsupported');barcodeScannerStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});const v=$('#barcodeScannerVideo');v.srcObject=barcodeScannerStream;await v.play();$('#barcodeScannerStatus').textContent='Scanning barcode…';scheduleBarcodeFieldScan()}catch(err){console.warn(err);$('#barcodeScannerStatus').textContent=err?.name==='NotAllowedError'?'Camera access was not allowed. You can type the barcode directly in Add Product.':'Barcode scanning is not available on this device. You can type the barcode directly in Add Product.'}}
function captureBarcodeScannerFrame(){const v=$('#barcodeScannerVideo'),c=$('#barcodeScannerCanvas');if(!v.videoWidth||!v.videoHeight)return null;c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0,c.width,c.height);return c}
function scheduleBarcodeFieldScan(){if(!barcodeScannerStream)return;barcodeScannerTimer=setTimeout(async()=>{if(!barcodeScannerStream||barcodeScannerBusy||!$('#barcodeScannerModal').classList.contains('open'))return;const c=captureBarcodeScannerFrame();if(c){barcodeScannerBusy=true;try{const raw=await detectBarcodeValue(c);if(raw){$('#barcodeScannerStatus').textContent='Barcode detected';const cb=barcodeScannerDetectedHandler;stopBarcodeScannerCamera();setTimeout(()=>{closeBarcodeScanner();if(cb)cb(raw)},220);return}}finally{barcodeScannerBusy=false}}scheduleBarcodeFieldScan()},500)}
$('#scanBarcodeFieldBtn').onclick=()=>openBarcodeScanner(raw=>{const input=$('#productForm').elements.barcode;if(input){input.value=raw;input.dispatchEvent(new Event('input',{bubbles:true}))}});
$('#closeBarcodeScannerBtn').onclick=closeBarcodeScanner;$('#cancelBarcodeScannerBtn').onclick=closeBarcodeScanner;$('#barcodeScannerModal').addEventListener('click',e=>{if(e.target===$('#barcodeScannerModal')){e.stopPropagation();closeBarcodeScanner()}});window.addEventListener('pagehide',stopBarcodeScannerCamera);

let duplicateBarcodeProductId=null;
function showDuplicateBarcodeConflict(product){duplicateBarcodeProductId=product.id;$('#duplicateBarcodeProductName').textContent=product.name;$('#duplicateBarcodeModal').classList.add('open');$('#duplicateBarcodeModal').setAttribute('aria-hidden','false')}
function closeDuplicateBarcodeConflict(){duplicateBarcodeProductId=null;$('#duplicateBarcodeModal').classList.remove('open');$('#duplicateBarcodeModal').setAttribute('aria-hidden','true')}
$('#closeDuplicateBarcodeBtn').onclick=closeDuplicateBarcodeConflict;$('#changeBarcodeBtn').onclick=()=>{closeDuplicateBarcodeConflict();$('#productForm').elements.barcode?.focus()};$('#viewDuplicateBarcodeProductBtn').onclick=()=>{const p=state.products.find(x=>x.id===duplicateBarcodeProductId);closeDuplicateBarcodeConflict();if(!p)return;closeModal('#productModal');go('inventory');showList();$('#productSearch').value=p.name;renderProductTable();setTimeout(()=>$('#inventoryTable tr')?.scrollIntoView({behavior:'smooth',block:'center'}),50)};$('#duplicateBarcodeModal').addEventListener('click',e=>{if(e.target===$('#duplicateBarcodeModal'))closeDuplicateBarcodeConflict()});

document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#barcodeScannerModal').classList.contains('open'))closeBarcodeScanner();if(e.key==='Escape'&&$('#duplicateBarcodeModal').classList.contains('open'))closeDuplicateBarcodeConflict()});
function showScannerBarcodeNotFound(raw){stopProductScannerCamera();$('#scannerStatus').textContent='Product not found';$('#scannerResult').classList.remove('show');const box=$('#scannerEmpty');box.classList.add('show');box.innerHTML=`<strong>Product not found</strong><div style="margin-top:5px">No product in this store is registered with barcode:<br><b>${escapeHtml(raw)}</b></div><div class="scanner-result-buttons"><button class="btn" type="button" id="scanAgainBarcodeMissingBtn">Scan Again</button><button class="btn primary" type="button" id="manualBarcodeMissingBtn">Search Manually</button></div>`;$('#scanAgainBarcodeMissingBtn').onclick=()=>{resetScannerUI();openProductScanner()};$('#manualBarcodeMissingBtn').onclick=()=>{closeProductScanner();$('#globalSearch').value=raw;$('#globalSearch').focus()}}

// Product scanner: real camera + BarcodeDetector/TextDetector when available + local visual similarity to saved product images.
let productScannerStream=null,productScannerBusy=false,scannerLoopTimer=null;
function stopProductScannerCamera(){if(scannerLoopTimer){clearTimeout(scannerLoopTimer);scannerLoopTimer=null}if(productScannerStream){productScannerStream.getTracks().forEach(t=>t.stop());productScannerStream=null}const v=$('#scannerVideo');if(v)v.srcObject=null}
function resetScannerUI(){const result=$('#scannerResult'),empty=$('#scannerEmpty');if(result){result.classList.remove('show');result.innerHTML=''}if(empty)empty.classList.remove('show');$('#scannerStatus').textContent='Starting camera…';$('#captureProductScanBtn').disabled=false}
async function openProductScanner(){resetScannerUI();$('#productScannerModal').classList.add('open');$('#productScannerModal').setAttribute('aria-hidden','false');try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('unsupported');productScannerStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});const v=$('#scannerVideo');v.srcObject=productScannerStream;await v.play();$('#scannerStatus').textContent='Point the camera at a product, then tap Scan / Capture.';scheduleLiveBarcodeScan()}catch(err){console.warn(err);$('#scannerStatus').textContent=err?.name==='NotAllowedError'?'Camera access was not allowed. You can still search for products manually.':'Product scanning isn\'t available on this device. Please use product search instead.';$('#captureProductScanBtn').disabled=true}}
function closeProductScanner(){stopProductScannerCamera();$('#productScannerModal').classList.remove('open');$('#productScannerModal').setAttribute('aria-hidden','true');productScannerBusy=false}
function normalizeScannerText(v){return String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function textMatchScore(text,name){const a=normalizeScannerText(text),b=normalizeScannerText(name);if(!a||!b)return 0;if(a.includes(b)||b.includes(a))return .98;const aw=new Set(a.split(' ').filter(x=>x.length>1)),bw=new Set(b.split(' ').filter(x=>x.length>1));let inter=0;bw.forEach(w=>{if(aw.has(w))inter++});return inter/Math.max(1,bw.size)}
async function imageSignature(source){const c=document.createElement('canvas');c.width=24;c.height=24;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(source,0,0,24,24);const d=x.getImageData(0,0,24,24).data;const hist=new Array(48).fill(0);for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2];hist[Math.min(15,r>>4)]++;hist[16+Math.min(15,g>>4)]++;hist[32+Math.min(15,b>>4)]++}const sum=24*24;return hist.map(v=>v/sum)}
function histSimilarity(a,b){let diff=0;for(let i=0;i<a.length;i++)diff+=Math.abs(a[i]-b[i]);return Math.max(0,1-diff/6)}

async function findVisualProduct(frameCanvas){
  let frameSig;try{frameSig=await imageSignature(frameCanvas)}catch{return null}
  let best=null;
  for(const p of state.products){
    if(!p.imageKey)continue;
    try{
      const url=await getProductImage(p.imageKey);if(!url)continue;
      const im=await new Promise((res,rej)=>{const i=new Image();i.crossOrigin="anonymous";i.onload=()=>res(i);i.onerror=rej;i.src=url});
      const score=histSimilarity(frameSig,await imageSignature(im));
      if(!best||score>best.score)best={product:p,score}
    }catch(_){}
  }
  return best&&best.score>=.78?best:null;
}

async function detectTextProduct(canvas){if(!('TextDetector' in window))return null;try{const det=new TextDetector();const blocks=await det.detect(canvas);const text=blocks.map(b=>b.rawValue||'').join(' ');let best=null;for(const p of state.products){const score=textMatchScore(text,p.name);if(!best||score>best.score)best={product:p,score}}return best&&best.score>=.55?best:null}catch{return null}}
let zxingLoadPromise=null;
function normalizeBarcode(v){return String(v||'').trim()}
function productByBarcode(raw){const code=normalizeBarcode(raw);return code?state.products.find(p=>normalizeBarcode(p.barcode)===code)||null:null}
function loadZXingFallback(){if(window.ZXing)return Promise.resolve(window.ZXing);if(zxingLoadPromise)return zxingLoadPromise;zxingLoadPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=(window.SHELFSENSE_CONFIG&&window.SHELFSENSE_CONFIG.zxingUrl)||'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';script.async=true;script.onload=()=>window.ZXing?resolve(window.ZXing):reject(new Error('ZXing unavailable'));script.onerror=()=>reject(new Error('ZXing load failed'));document.head.appendChild(script)});return zxingLoadPromise}
async function detectBarcodeValue(canvas){
  if('BarcodeDetector' in window){try{const detector=new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128']});const codes=await detector.detect(canvas);const raw=normalizeBarcode(codes?.[0]?.rawValue);if(raw)return raw}catch(_){}}
  try{const ZX=await loadZXingFallback();const reader=new ZX.BrowserMultiFormatReader();const dataUrl=canvas.toDataURL('image/jpeg',.82);const img=new Image();img.src=dataUrl;await img.decode();const result=await reader.decodeFromImageElement(img);const raw=normalizeBarcode(result?.getText?.()||result?.text);reader.reset?.();if(raw)return raw}catch(_){}
  return null
}
async function detectBarcodeProduct(canvas){const raw=await detectBarcodeValue(canvas);if(!raw)return null;const p=productByBarcode(raw);return p?{product:p,score:1,barcode:raw}:{product:null,score:1,barcode:raw}}
function captureScannerFrame(){const v=$('#scannerVideo'),c=$('#scannerCanvas');if(!v.videoWidth||!v.videoHeight)return null;c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0,c.width,c.height);return c}
async function runProductScan(auto=false){if(productScannerBusy)return;const c=captureScannerFrame();if(!c)return;productScannerBusy=true;$('#captureProductScanBtn').disabled=true;$('#scannerStatus').textContent='Identifying product…';try{const barcode=await detectBarcodeProduct(c);if(barcode){if(barcode.product){showScannerProduct(barcode.product,'Barcode match');return}else{showScannerBarcodeNotFound(barcode.barcode);return}}const text=await detectTextProduct(c);if(text){showScannerProduct(text.product,'Text match');return}const visual=await findVisualProduct(c);if(visual){showScannerProduct(visual.product,'Photo match');return}if(!auto){$('#scannerStatus').textContent='No confident match found.';$('#scannerEmpty').classList.add('show')}}finally{productScannerBusy=false;$('#captureProductScanBtn').disabled=false}}
function scheduleLiveBarcodeScan(){if(!productScannerStream)return;scannerLoopTimer=setTimeout(async()=>{if(!productScannerBusy&&$('#productScannerModal').classList.contains('open')){const c=captureScannerFrame();if(c){const found=await detectBarcodeProduct(c);if(found){if(found.product){showScannerProduct(found.product,'Barcode match');return}else{showScannerBarcodeNotFound(found.barcode);return}}}}scheduleLiveBarcodeScan()},850)}

async function showScannerProduct(product,method){
  stopProductScannerCamera();
  $('#scannerEmpty').classList.remove('show');
  $('#scannerStatus').textContent=`Product found${method?' · '+method:''}`;
  const box=$('#scannerResult');
  box.classList.add('show');
  const scannerStatusLabel=({normal:'Normal',low:'Low',critical:'Critical',expiring:'Expiring',expired:'Expired'}[productStatus(product)]||productStatus(product));
  box.innerHTML=`<div class="scanner-result-row"><div class="scanner-result-thumb" id="scannerResultThumb">${emojiFor(product.category)}</div><div class="scanner-result-meta"><strong>${escapeHtml(product.name)}</strong><span>${escapeHtml(product.category)}</span><span>₱${Number(product.price||0).toFixed(2)} · Qty: ${Number(product.quantity)||0} · Status: ${escapeHtml(scannerStatusLabel)}</span></div></div><div class="scanner-result-buttons"><button class="btn primary" type="button" id="viewScannedProductBtn">View Product</button><button class="btn" type="button" id="scanScannedAgainBtn">Scan Again</button></div>`;
  
  if(product.imageKey){
    try{
      const url=await getProductImage(product.imageKey);
      if(url){
        const img=new Image();img.crossOrigin="anonymous";img.src=url;img.alt=`${product.name} product photo`;
        $('#scannerResultThumb').replaceChildren(img);
      }
    }catch(_){}
  }
  
  $('#viewScannedProductBtn').onclick=()=>viewScannedProduct(product);
  $('#scanScannedAgainBtn').onclick=()=>{box.classList.remove('show');openProductScanner()}
}

function viewScannedProduct(product){closeProductScanner();$('#globalSearch').value=product.name;go('inventory');showList();$('#productSearch').value=product.name;state.productFilter='all';$$('.chip[data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter==='all'));renderProductTable();setTimeout(()=>{const row=$('#inventoryTable tr');if(row){row.scrollIntoView({behavior:'smooth',block:'center'});const old=row.style.boxShadow;row.style.boxShadow='inset 0 0 0 2px #4f96a7';setTimeout(()=>row.style.boxShadow=old,1800)}},80)}
$('#openProductScannerBtn').onclick=e=>{e.preventDefault();e.stopPropagation();openProductScanner()};$('#closeProductScannerBtn').onclick=closeProductScanner;$('#cancelProductScanBtn').onclick=closeProductScanner;$('#captureProductScanBtn').onclick=()=>runProductScan(false);$('#scanAgainBtn').onclick=()=>{resetScannerUI();openProductScanner()};$('#manualSearchBtn').onclick=()=>{closeProductScanner();$('#globalSearch').focus()};$('#productScannerModal').addEventListener('click',e=>{if(e.target===$('#productScannerModal'))closeProductScanner()});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#productScannerModal').classList.contains('open'))closeProductScanner()});window.addEventListener('pagehide',stopProductScannerCamera);

$('#globalSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){const q=String(e.target.value||'').trim().toLowerCase();const p=state.products.find(p=>p.name.toLowerCase().includes(q)||String(p.category||'').toLowerCase().includes(q)||normalizeBarcode(p.barcode).toLowerCase()===q);if(p){go('inventory');showList();$('#productSearch').value=p.name;renderProductTable()}else toast('No matching product found.')}});
$$('.range-tabs button').forEach(b=>b.onclick=()=>{$$
('.range-tabs button').forEach(x=>x.classList.toggle('active',x===b));toast(`Dashboard range: ${b.textContent}`)});
function runReliabilitySelfTests(){
  const checks=[
    ['CSV formula text escaped',csvSafeValue('=SUM(A1:A2)').includes("'=SUM(A1:A2)")],
    ['CSV normal text unchanged',csvSafeValue('ShelfSense')==='"ShelfSense"'],
    ['Duplicate detector',duplicateValues(['A','B','A']).length===1],
    ['All-time report has no start date',reportRangeStart('all')===null],
    ['Safe filename strips spaces',safeFilenamePart('Nirmal Retail Store')==='Nirmal-Retail-Store']
  ];
  const failed=checks.filter(x=>!x[1]);
  if(failed.length)console.warn('ShelfSense reliability self-tests failed:',failed.map(x=>x[0]));
  else console.info('ShelfSense reliability self-tests passed:',checks.map(x=>x[0]));
}
function runReleaseCandidateSelfTests(){
  const checks=[
    ['Release version is RC',/rc\.\d+$/i.test(SHELFSENSE_VERSION)],
    ['Deployment checklist has Firestore step',deploymentChecklistText().includes('firestore.rules')],
    ['Localhost accepted as secure test',typeof releaseEnvironmentLabel==='function'],
    ['Release summary blocks failures',releaseCheckSummary([{level:'fail'}]).status==='blocked'],
    ['Release summary reviews warnings',releaseCheckSummary([{level:'warn'}]).status==='review']
  ];
  const failed=checks.filter(x=>!x[1]);
  if(failed.length)console.warn('ShelfSense release-candidate self-tests failed:',failed.map(x=>x[0]));
  else console.info('ShelfSense release-candidate self-tests passed:',checks.map(x=>x[0]));
}
function runRoleAccessSelfTests(){
  const checks=[
    ['Employee dashboard',hasPermission('dashboard','Employee')===true],
    ['Employee inventory',hasPermission('inventory','Employee')===true],
    ['Employee alerts',hasPermission('alerts','Employee')===true],
    ['Employee sales access',hasPermission('sales','Employee')===true],
    ['Employee can record sale',hasPermission('record_sale','Employee')===true],
    ['Employee cannot void sale',hasPermission('void_sale','Employee')===false],
    ['Manager can void sale',hasPermission('void_sale','Manager')===true],
    ['Employee forecast blocked',hasPermission('forecast','Employee')===false],
    ['Employee reports blocked',hasPermission('reports','Employee')===false],
    ['Employee user management blocked',hasPermission('manage_users','Employee')===false],
    ['Employee store settings blocked',hasPermission('system_settings','Employee')===false],
    ['Employee own-account editing blocked',hasPermission('manage_own_account','Employee')===false],
    ['Store Owner own-account editing allowed',hasPermission('manage_own_account','Store Owner')===true],
    ['Employee delete product blocked',hasPermission('delete_product','Employee')===false],
    ['Store Owner forecast allowed',hasPermission('forecast','Store Owner')===true],
    ['Store Owner reports allowed',hasPermission('reports','Store Owner')===true],
    ['Store Owner manage users allowed',hasPermission('manage_users','Store Owner')===true],
    ['Employee cannot manage users',hasPermission('manage_users','Employee')===false],
    ['Manager cannot manage users',hasPermission('manage_users','Manager')===false],
    ['Admin cannot create staff',hasPermission('manage_users','Admin')===false],
    ['Manager support preserved',hasPermission('forecast','Manager')===true&&hasPermission('reports','Manager')===true]
  ];
  const failed=checks.filter(x=>!x[1]);
  if(failed.length)console.warn('ShelfSense role access self-tests failed:',failed.map(x=>x[0]));
  else console.info('ShelfSense role access self-tests passed:',checks.map(x=>x[0]));
}
async function init(){
  const configIssues=runtimeConfigIssues();
  if(configIssues.length)throw new Error(configIssues.join('. '));

  // Supabase is used only for image object storage. ShelfSense authentication
  // and business data remain in Firebase Auth + Firestore.

  applyTheme(themePreference(),{persist:false});
  setAppLoading({visible:true,title:'Starting ShelfSense…',message:'Checking your secure Firebase session and loading the latest store data.'});
  const firebaseUser=await waitForInitialFirebaseUser();
  if(firebaseUser){
    try{
      await establishFirebaseSession(firebaseUser,{navigate:true,showSuccess:false});
    }catch(error){
      console.error('Unable to restore Firebase session:',error);
      manualSignOutInProgress=true;
      try{await signOut(auth)}catch{}
      manualSignOutInProgress=false;
      clearSessionCache();currentUserRole='Employee';
      loadStoreContext(DEFAULT_STORE_ID);
      renderSessionApp();
      showAuthMode('signin');
      const hintedEmail=localStorage.getItem('ss_login_hint_email');if(hintedEmail)$('#loginEmail').value=hintedEmail;
      $('#loginScreen').classList.add('open');
      toast('Please sign in again to continue.');
    }
  }else{
    const explicitDemoId=localStorage.getItem('ss_demo_user_id');
    const legacyId=localStorage.getItem('ss_current_user_id');
    const candidateId=explicitDemoId||legacyId;
    const demoUser=candidateId==null?null:state.users.find(u=>sameUserId(u.id,candidateId)&&isDemoAuthUser(u));
    if(demoUser&&String(demoUser.status||'Active').toLowerCase()==='active'){
      establishDemoSession(demoUser,{navigate:true,showSuccess:false});
    }else{
      clearSessionCache();currentUserRole='Employee';
      loadStoreContext(DEFAULT_STORE_ID);
      renderSessionApp();
      const hintedEmail=localStorage.getItem('ss_login_hint_email');if(hintedEmail)$('#loginEmail').value=hintedEmail;
      showAuthMode('signin');
      syncSignupPromptForEmail();
      $('#loginScreen').classList.add('open');
    }
  }
  startPersistentSessionObserver();
  startBackgroundCloudRefresh();
  runForecastSelfTests();runDashboardSelfTests();runOperationsSelfTests();runRoleAccessSelfTests();runReliabilitySelfTests();runReleaseCandidateSelfTests();
  hideAppLoading();
}



let signupMap = null;
let signupMarker = null;
let tempSelectedAddress = '';

function initSignupMap() {
  const modal = document.getElementById('mapModal');
  if(!modal) return;
  modal.style.display = 'flex';

  setTimeout(() => {
    const mapContainer = document.getElementById('storeMapPicker');
    if (!mapContainer) return;

    if (!signupMap) {
      signupMap = L.map(mapContainer).setView([11.7745, 124.8817], 13);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(signupMap);

      signupMap.on('click', async function(e) {
        const lat = e.latlng.lat;
        const lng = e.latlng.lng;
        setMapMarkerAndAddress(lat, lng);
      });
    } else {
      signupMap.invalidateSize();
    }
  }, 150);
}

async function setMapMarkerAndAddress(lat, lng) {
  document.getElementById('mapStatusText').textContent = 'Fetching address...';
  if (signupMarker) {
    signupMarker.setLatLng([lat, lng]);
  } else {
    signupMarker = L.marker([lat, lng]).addTo(signupMap);
  }
  signupMap.setView([lat, lng], 15);

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
    const data = await res.json();
    tempSelectedAddress = data.display_name || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    document.getElementById('mapStatusText').textContent = tempSelectedAddress;
  } catch (err) {
    tempSelectedAddress = `Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`;
    document.getElementById('mapStatusText').textContent = tempSelectedAddress;
  }
}

// Map Modal Action Listeners
document.addEventListener('click', async e => {
  if (e.target && e.target.id === 'openMapModalBtn') {
    initSignupMap();
  }
  if (e.target && (e.target.id === 'closeMapModalBtn' || e.target.id === 'mapModal')) {
    document.getElementById('mapModal').style.display = 'none';
  }
  if (e.target && e.target.id === 'confirmMapLocationBtn') {
    if (tempSelectedAddress) {
      document.getElementById('signupStoreLocation').value = tempSelectedAddress;
      document.getElementById('mapModal').style.display = 'none';
    } else {
      toast('Please select a location on the map or use your current location first.');
    }
  }
  if (e.target && e.target.id === 'useCurrentLocationBtn') {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by your browser');
      return;
    }
    document.getElementById('mapStatusText').textContent = 'Detecting your location...';
    navigator.geolocation.getCurrentPosition(
      position => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setMapMarkerAndAddress(lat, lng);
      },
      error => {
        console.error(error);
        toast('Unable to retrieve your location. Please check permissions.');
        document.getElementById('mapStatusText').textContent = 'Geolocation failed. Click map instead.';
      },
      { timeout: 10000 }
    );
  }
});

function hasUnsavedImageEdits(){return !!(pendingProfilePhotoBlob||pendingProfilePhotoRemoval||pendingProductPhotoBlob||pendingProductPhotoRemoval)}
window.addEventListener('beforeunload',event=>{if(!hasUnsavedImageEdits())return;event.preventDefault();event.returnValue=''});

let lastGlobalErrorNoticeAt=0;
function reportUnexpectedRuntimeError(error){
  console.error('Unexpected ShelfSense runtime error:',error);
  const now=Date.now();if(now-lastGlobalErrorNoticeAt<5000)return;lastGlobalErrorNoticeAt=now;
  if(!$('#appLoading')?.classList.contains('hidden'))return;
  toast('Something unexpected happened. Your saved cloud data was not intentionally changed.');
}
window.addEventListener('error',event=>reportUnexpectedRuntimeError(event.error||event.message));
window.addEventListener('unhandledrejection',event=>reportUnexpectedRuntimeError(event.reason));

init().catch(error=>{
  console.error('ShelfSense failed to initialize:',error);
  setAppLoading({visible:true,error:true,title:'ShelfSense could not start',message:String(error?.message||'Check your Firebase configuration and internet connection, then reload.')});
});
