import { create } from 'zustand';

const usePushStore = create((set) => ({
  deferredPrompt: null,
  setDeferredPrompt: (deferredPromptIn) => set({
    deferredPrompt:deferredPromptIn
  }),
  isVisible:false, 
  setIsVisible: (isVisibleIn) => set({
    isVisible:isVisibleIn
  }),

  permission:Notification.permission,
  setPermission: (permissionIn) => set({
    permission:permissionIn
  }),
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
  isPushSupported: false,      // поддерживает ли браузер Push API
  isSubscribed: false,         // удобный флаг (true если subscription !== null)
  isLoading: true,             // флаг загрузки (проверка подписки)
  setIsLoading: (isLoading) => set({
    isLoading
  }),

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

// Асинхронная инициализация: проверяем существующую подписку
(async () => {
    // Проверка поддержки Push API
    const isSupported = 'serviceWorker' in navigator && 'PushManager' in window;
    usePushStore.setState({ 
      isPushSupported: isSupported, 
      isLoading: false 
    });
    if (!isSupported) return;
    try {
      // Ждём готовности Service Worker
      const registration = await navigator.serviceWorker.ready;
      const existingSubscription = await registration.pushManager.getSubscription();
      usePushStore.setState({
        subscription: existingSubscription,
        isSubscribed: (existingSubscription!==null),
        isLoading: false
      })  
    } catch (error) {
      console.error('Ошибка при проверке подписки:', error);
      usePushStore.setState({ isLoading: false });
    }
})();

export default usePushStore;