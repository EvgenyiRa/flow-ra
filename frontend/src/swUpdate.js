import { create } from 'zustand';
import useConnectionStore from './store/connection';

// Интервал автоматической проверки обновлений Service Worker в долгоживущих вкладках (30 минут).
export const SW_UPDATE_INTERVAL_MS=30*60*1000;

export const useSwUpdateStore=create((set)=>({
  updateReady:false,
  applying:false,
  dismissed:false,
  applyUpdate:()=>false,
  dismissUpdate:()=>set({dismissed:true})
}));

// Управление жизненным циклом обновления SW (вариант Б):
// новый SW скачивает кэш в фоне и ждёт подтверждения (waiting -> SKIP_WAITING -> controllerchange -> reload),
// поэтому старые открытые вкладки продолжают получать ленивые чанки из прежнего кэша до клика «Обновить».
export const createSwUpdateController=({
  sw=(typeof navigator!=='undefined')?navigator.serviceWorker:null,
  win=(typeof window!=='undefined')?window:null,
  doc=(typeof document!=='undefined')?document:null,
  connectionStore=useConnectionStore,
  store=useSwUpdateStore,
  intervalMs=SW_UPDATE_INTERVAL_MS,
  now=()=>Date.now(),
  setIntervalFn=(fn,ms)=>setInterval(fn,ms),
  clearIntervalFn=(id)=>clearInterval(id),
  reloadPage=()=>{
    if (typeof window!=='undefined') {
      window.location.reload();
    }
  },
  getOnline=()=>((typeof navigator!=='undefined')?(navigator.onLine!==false):true),
  getVisibility=()=>((doc)?doc.visibilityState:'visible'),
  onControllerChanged=null
}={})=>{
  let registration=null,
      waitingWorker=null,
      dismissedWorker=null,
      hadController=Boolean(sw?.controller),
      reloadOnControllerChange=false,
      controllerChanged=false,
      reloading=false,
      checking=false,
      lastCheckAt=0,
      timerId=null,
      disposed=false,
      unsubscribeConn=null;
  const trackedWorkers=new WeakSet();

  const markWaiting=(worker)=>{
    if ((!worker) || (disposed) || (worker.state==='redundant')) {
      return;
    }
    waitingWorker=worker;
    trackWorker(worker);
    const isDismissed=(worker===dismissedWorker);
    store.setState({
      updateReady:true,
      applying:false,
      dismissed:isDismissed
    });
  };

  const trackWorker=(worker)=>{
    if ((!worker) || (trackedWorkers.has(worker))) {
      return;
    }
    trackedWorkers.add(worker);
    const onStateChange=()=>{
      if (disposed) {
        return;
      }
      if (worker.state==='installed') {
        // Показываем баннер только при обновлении (когда уже был активный контроллер),
        // но не при самой первой установке SW у нового пользователя.
        if ((hadController) || (Boolean(sw?.controller))) {
          hadController=true;
          const next=registration?.waiting || worker;
          if (next!==waitingWorker) {
            markWaiting(next);
          }
        }
      }
      else if ((worker.state==='redundant') && (waitingWorker===worker)) {
        waitingWorker=null;
        reloadOnControllerChange=false;
        if (registration?.waiting) {
          markWaiting(registration.waiting);
        }
        else {
          store.setState({updateReady:controllerChanged,applying:false});
        }
      }
    };
    worker.addEventListener?.('statechange',onStateChange);
    if ((worker.state==='installed') && (worker!==waitingWorker)) {
      onStateChange();
    }
  };

  const onUpdateFound=()=>{
    if ((!disposed) && (registration?.installing)) {
      trackWorker(registration.installing);
    }
  };

  const checkForUpdate=async (_reason='manual',{force=false}={})=>{
    if ((disposed) || (!registration) || (checking) || (typeof registration.update!=='function')) {
      return false;
    }
    // Если обновление уже скачано и ждёт подтверждения, повторно сеть не дёргаем.
    if ((registration.waiting) || (waitingWorker)) {
      if ((registration.waiting) && (!waitingWorker) && ((hadController) || (Boolean(sw?.controller)))) {
        hadController=true;
        markWaiting(registration.waiting);
      }
      return false;
    }
    if (getOnline()===false) {
      return false;
    }
    if ((!force) && (getVisibility()==='hidden')) {
      return false;
    }
    if ((!force) && ((now()-lastCheckAt)<intervalMs)) {
      return false;
    }
    checking=true;
    try {
      await registration.update();
      lastCheckAt=now();
    } catch (err) {
      // При потере сети не сдвигаем lastCheckAt, чтобы сразу проверить обновление после online.
      if (getOnline()!==false) {
        lastCheckAt=now();
      }
      return false;
    } finally {
      checking=false;
    }
    if ((!disposed) && (registration.waiting) && ((hadController) || (Boolean(sw?.controller)))) {
      hadController=true;
      markWaiting(registration.waiting);
    }
    return true;
  };

  const onControllerChange=()=>{
    if (disposed) {
      return;
    }
    onControllerChanged?.(sw?.controller || null);
    if (!hadController) {
      // Первая установка SW (clients.claim) — не обновление, не перезагружаем и баннер не показываем.
      hadController=true;
      return;
    }
    controllerChanged=true;
    waitingWorker=null;
    if (reloadOnControllerChange) {
      if (!reloading) {
        reloading=true;
        reloadPage();
      }
      return;
    }
    // Новую версию активировала другая вкладка: эту вкладку не перезагружаем принудительно
    // (здесь может идти звонок или набор сообщения), но показываем баннер «Обновить».
    store.setState({
      updateReady:true,
      applying:false,
      dismissed:false
    });
  };

  const applyUpdate=()=>{
    if ((disposed) || (reloading)) {
      return false;
    }
    if (controllerChanged) {
      reloading=true;
      store.setState({applying:true});
      reloadPage();
      return true;
    }
    const target=registration?.waiting || waitingWorker;
    if ((!target) || (target.state==='redundant')) {
      waitingWorker=null;
      if (store.getState().updateReady) {
        reloading=true;
        store.setState({applying:true});
        reloadPage();
        return true;
      }
      return false;
    }
    if (target.state==='activated') {
      reloading=true;
      store.setState({applying:true});
      reloadPage();
      return true;
    }
    reloadOnControllerChange=true;
    store.setState({applying:true});
    target.postMessage({type:'SKIP_WAITING'});
    return true;
  };

  const dismissUpdate=()=>{
    dismissedWorker=registration?.waiting || waitingWorker || dismissedWorker;
    store.setState({dismissed:true});
  };

  const onOnline=()=>checkForUpdate('online');
  const onVisibility=()=>{
    if (getVisibility()==='visible') {
      checkForUpdate('visibility');
    }
  };

  const attachRegistration=(reg)=>{
    if ((disposed) || (!reg)) {
      return;
    }
    if (registration) {
      registration.removeEventListener?.('updatefound',onUpdateFound);
    }
    if (timerId!==null) {
      clearIntervalFn(timerId);
      timerId=null;
    }
    registration=reg;
    lastCheckAt=now();
    if ((reg.waiting) && ((hadController) || (Boolean(sw?.controller)))) {
      hadController=true;
      markWaiting(reg.waiting);
    }
    if (reg.installing) {
      trackWorker(reg.installing);
    }
    reg.addEventListener?.('updatefound',onUpdateFound);
    if (intervalMs>0) {
      timerId=setIntervalFn(()=>checkForUpdate('timer'),intervalMs);
    }
  };

  store.setState({
    updateReady:false,
    applying:false,
    dismissed:false,
    applyUpdate,
    dismissUpdate
  });

  sw?.addEventListener?.('controllerchange',onControllerChange);
  win?.addEventListener?.('online',onOnline);
  doc?.addEventListener?.('visibilitychange',onVisibility);
  if (typeof connectionStore?.subscribe==='function') {
    let lastReconnectSeq=connectionStore.getState?.()?.reconnectSeq ?? 0;
    unsubscribeConn=connectionStore.subscribe((state)=>{
      const nextSeq=state?.reconnectSeq ?? 0;
      if (nextSeq!==lastReconnectSeq) {
        lastReconnectSeq=nextSeq;
        checkForUpdate('reconnect');
      }
    });
  }

  const dispose=()=>{
    if (disposed) {
      return;
    }
    disposed=true;
    if (timerId!==null) {
      clearIntervalFn(timerId);
      timerId=null;
    }
    registration?.removeEventListener?.('updatefound',onUpdateFound);
    sw?.removeEventListener?.('controllerchange',onControllerChange);
    win?.removeEventListener?.('online',onOnline);
    doc?.removeEventListener?.('visibilitychange',onVisibility);
    unsubscribeConn?.();
    unsubscribeConn=null;
  };

  return {
    attachRegistration,
    checkForUpdate,
    applyUpdate,
    dismissUpdate,
    dispose,
    getState:()=>({
      lastCheckAt,
      hasRegistration:Boolean(registration),
      hasWaiting:Boolean(registration?.waiting || waitingWorker),
      hadController,
      controllerChanged,
      reloading
    })
  };
};

// Прогрев кэша Service Worker ресурсами текущей страницы для офлайн-открытия PWA в dev-режиме Vite.
const warmOfflineShell=(swWorker,isDev)=>{
  if ((!isDev) || (!swWorker) || (typeof performance?.getEntriesByType!=='function')) {
    return;
  }
  const urls=[];
  for (const entry of performance.getEntriesByType('resource')) {
    if ((typeof entry?.name==='string') && (['script','link','css','img'].includes(entry.initiatorType))) {
      urls.push(entry.name);
    }
  }
  if (urls.length>0) {
    try {
      swWorker.postMessage({type:'WARM_CACHE',urls});
    } catch (err) {}
  }
};

let activeController=null;

export const initSwUpdates=({isDev=false}={})=>{
  if ((typeof navigator==='undefined') || (!('serviceWorker' in navigator))) {
    return null;
  }
  if (activeController) {
    return activeController;
  }
  const controller=createSwUpdateController({
    onControllerChanged:(swWorker)=>warmOfflineShell(swWorker,isDev)
  });
  activeController=controller;

  const register=()=>{
    navigator.serviceWorker.register('/sw.js').then((reg)=>{
      console.log('SW registered:',reg);
      controller.attachRegistration(reg);
      navigator.serviceWorker.ready.then((readyReg)=>{
        warmOfflineShell(navigator.serviceWorker.controller || readyReg.active,isDev);
      }).catch(()=>{});
    }).catch((err)=>console.log('SW registration failed:',err));
  };
  if (document.readyState==='complete') {
    register();
  }
  else {
    window.addEventListener('load',register,{once:true});
  }
  return controller;
};
