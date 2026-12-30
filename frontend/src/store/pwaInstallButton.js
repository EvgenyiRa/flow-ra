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

const usePushStore = create((set) => ({
  deferredPrompt: null,
  setDeferredPrompt: (deferredPromptIn) => set({
    deferredPrompt:deferredPromptIn
  }),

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

// Ранее выданное разрешение действует и при автоматическом входе по ключу.
if (usePushStore.getState().permission==='granted') {
  preparePush();
}

export {preparePush};
export default usePushStore;
