import { create } from 'zustand';

// До обработки hashchange в HashRouter адрес ещё может иметь вид #chat/5 вместо #/chat/5.
// Скрытая вкладка сохраняет тот же адрес и продолжает получать сообщения своего чата.
export const getAppHash=()=>window.location.hash.replace(/^#\/?/,'#/');

export const isContactsVisible=(groupId)=>{
  if (document.visibilityState!=='visible') {
    return false;
  }
  const hash=getAppHash();
  if (groupId!==undefined) {
    return hash===`#/chat/${groupId}`;
  }
  return (hash.startsWith('#/chat/')) || (hash==='#/videochatgen');
};

const isStandalone=()=>((typeof navigator!=='undefined') && (navigator.standalone===true))
  || ((typeof window!=='undefined') && (window.matchMedia?.('(display-mode: standalone)')?.matches===true));

// Используем единые ранние обработчики из <head> index.html без дублирования подписок.
const getPwaBridge=()=>{
  if (typeof window==='undefined') {
    return null;
  }
  if ((window.__flowRaPwa) && (typeof window.__flowRaPwa==='object')) {
    return window.__flowRaPwa;
  }
  // Запасной путь для изолированных сред без index.html.
  const pwa={prompt:null,onPrompt:null,onInstalled:null};
  window.__flowRaPwa=pwa;
  window.addEventListener('beforeinstallprompt',(event)=>{
    if (isStandalone()) {
      return;
    }
    event.preventDefault();
    pwa.prompt=event;
    if (typeof pwa.onPrompt==='function') {
      pwa.onPrompt(event);
    }
  });
  window.addEventListener('appinstalled',()=>{
    pwa.prompt=null;
    if (typeof pwa.onInstalled==='function') {
      pwa.onInstalled();
    }
  });
  return pwa;
};

const pwaBridge=getPwaBridge();

const usePushStore = create((set) => ({
  deferredPrompt: (isStandalone())?null:(pwaBridge?.prompt || null),
  setDeferredPrompt: (deferredPromptIn) => {
    const next=(isStandalone())?null:deferredPromptIn;
    if (pwaBridge) {
      pwaBridge.prompt=next;
    }
    set({
      deferredPrompt:next
    });
  },

  permission:window.Notification?.permission,
  isPushSupported:(typeof window.Notification?.requestPermission==='function') &&
    (!!navigator.serviceWorker) && (!!window.PushManager),
  visContacts: false,
  groupId:null,
  lastMenu:null,
  setVisContacts: (visContacts) => set({
    visContacts
  }),
  setVisContactsGroupId: (visContacts,groupId,lastMenu) => set({
    visContacts,
    groupId,
    lastMenu
  }),
  setGroupId: (groupId,lastMenu) => set({
    groupId,
    lastMenu
  }),
  subscription: null,          // полный объект подписки
  isSubscribed: false,         // удобный флаг (true если subscription !== null)
  isLoading:false,

  // Действие для установки подписки
  setSubscription: (subscription) => set({
    subscription,
    isSubscribed: !!subscription,
  }),

  // Действие для сброса подписки
  clearSubscription: () => set({
    subscription: null,
    isSubscribed: false,
  }),
}));

const urlBase64ToUint8Array=(value)=>{
  const padding='='.repeat((4-(value.length%4))%4);
  const raw=window.atob((value+padding).replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from(raw,(ch)=>ch.charCodeAt(0));
};

// ws.js ждёт только подписку. Запрос разрешения в Chrome может оставаться
// без ответа у адресной строки и не должен задерживать вход.
const preparePush=async ()=>{
  const {permission,isPushSupported,isLoading,subscription,setSubscription}=usePushStore.getState();
  if ((!isPushSupported) || (isLoading) || (subscription) || (permission!=='granted')) {
    return;
  }
  usePushStore.setState({isLoading:true});
  try {
    // Если Service Worker не зарегистрировался, ready может не завершиться.
    const registration=await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve)=>setTimeout(()=>resolve(null),3000))
    ]);
    if (!registration) {
      console.warn('Service Worker не готов, push-подписка не создана');
      return;
    }
    const existing=await registration.pushManager.getSubscription();
    if (existing) {
      setSubscription(existing);
      return;
    }
    const res=await fetch('/auth/getpwapubkey');
    const key=(res.ok)?await res.text():'';
    if (!key) {
      console.warn('Не удалось получить публичный ключ для push-уведомлений');
      return;
    }
    setSubscription(await registration.pushManager.subscribe({
      userVisibleOnly:true,
      applicationServerKey:urlBase64ToUint8Array(key)
    }));
  } catch (err) {
    console.error('Ошибка подключения push-уведомлений',err);
  } finally {
    usePushStore.setState({isLoading:false});
  }
};

// Подключаем ранний буфер beforeinstallprompt/appinstalled напрямую к хранилищу.
if (pwaBridge) {
  pwaBridge.onPrompt=(event)=>{
    usePushStore.getState().setDeferredPrompt(event);
  };
  pwaBridge.onInstalled=()=>{
    usePushStore.getState().setDeferredPrompt(null);
  };
}

// Ранее выданное разрешение действует и при автоматическом входе по ключу.
if (usePushStore.getState().permission==='granted') {
  preparePush();
}

export {preparePush};
export default usePushStore;
