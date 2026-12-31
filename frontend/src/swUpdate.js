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
      retryOnConnect=false,
      retryOnVisible=false,
      lastCheckAt=0,
      timerId=null,
      applyTimeout=null,
      disposed=false,
      unsubscribeConn=null;
  const trackedWorkers=new WeakSet();

  const cancelApply=()=>{
    clearTimeout(applyTimeout);
    reloadOnControllerChange=false;
    store.setState({applying:false});
  };

  const markWaiting=(worker)=>{
    if ((!worker) || (disposed) || (worker===waitingWorker) || (worker.state==='redundant')) {
      return;
    }
    if (reloadOnControllerChange) {
      cancelApply();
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
        cancelApply();
        if ((registration?.waiting) && (registration.waiting!==worker)) {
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

  const resetTimer=()=>{
    if (timerId!==null) {
      clearIntervalFn(timerId);
    }
    if (intervalMs>0) {
      timerId=setIntervalFn(()=>checkForUpdate('timer'),intervalMs);
    }
  };

  const checkForUpdate=async (reason='manual',{force=false}={})=>{
    if ((disposed) || (!registration) || (checking) || (typeof registration.update!=='function')) {
      return false;
    }
    if ((registration.waiting) && ((hadController) || (sw?.controller))) {
      markWaiting(registration.waiting);
    }
    // После закрытия баннера продолжаем искать более свежую сборку.
    if ((registration.installing) || (reloadOnControllerChange) ||
        ((waitingWorker) && (waitingWorker!==dismissedWorker))) {
      return false;
    }
    if (getOnline()===false) {
      return false;
    }
    const isReconnect=((reason==='online') || (reason==='reconnect'));
    if ((!force) && (getVisibility()==='hidden')) {
      // Если связь восстановилась, пока вкладка была в фоне, повторим проверку при возврате.
      if ((retryOnConnect) && (isReconnect)) {
        retryOnVisible=true;
      }
      return false;
    }
    const retry=((retryOnConnect) && (isReconnect)) || ((retryOnVisible) && (reason==='visibility'));
    if ((!force) && (!retry) && ((now()-lastCheckAt)<intervalMs)) {
      return false;
    }
    checking=true;
    retryOnConnect=false;
    retryOnVisible=false;
    // Отсчитываем интервал от начала запроса. Иначе время ответа отодвигает
    // следующую проверку за ближайший тик таймера и получается час вместо 30 минут.
    lastCheckAt=now();
    resetTimer();
    try {
      await registration.update();
    } catch (err) {
      // navigator.onLine может оставаться true при недоступном сервере.
      retryOnConnect=true;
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
    clearTimeout(applyTimeout);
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
    if ((disposed) || (reloading) || (reloadOnControllerChange) || (!store.getState().updateReady)) {
      return false;
    }
    // С момента обновления соседней вкладки уже могла появиться следующая версия.
    const target=registration?.waiting || waitingWorker;
    if ((!target) || (target.state==='redundant') || (target.state==='activated')) {
      reloading=true;
      store.setState({applying:true});
      reloadPage();
      return true;
    }
    reloadOnControllerChange=true;
    store.setState({applying:true});
    // Если сообщение потерялось, снова разрешаем клик. Поздняя активация
    // после тайм-аута не должна внезапно перезагрузить вкладку.
    applyTimeout=setTimeout(cancelApply,15000);
    try {
      target.postMessage({type:'SKIP_WAITING'});
    } catch {
      cancelApply();
      return false;
    }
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

  const attachRegistration=(reg,{retryOnConnect:needRetry=false}={})=>{
    if ((disposed) || (!reg)) {
      return;
    }
    if (registration) {
      registration.removeEventListener?.('updatefound',onUpdateFound);
    }
    registration=reg;
    lastCheckAt=now();
    // При холодном старте без сети/при ошибке register() отложим проверку до восстановления связи.
    retryOnConnect=Boolean((needRetry) || (getOnline()===false));
    retryOnVisible=false;
    if ((reg.waiting) && ((hadController) || (Boolean(sw?.controller)))) {
      hadController=true;
      markWaiting(reg.waiting);
    }
    if (reg.installing) {
      trackWorker(reg.installing);
    }
    reg.addEventListener?.('updatefound',onUpdateFound);
    resetTimer();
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
    let lastStatus=connectionStore.getState?.()?.status ?? 'connected';
    unsubscribeConn=connectionStore.subscribe((state)=>{
      const nextSeq=state?.reconnectSeq ?? 0;
      const nextStatus=state?.status ?? lastStatus;
      const seqChanged=(nextSeq!==lastReconnectSeq);
      // На странице входа нет WebSocket (reconnectSeq не меняется), но статус выходит из offline.
      const recoveredFromOffline=((lastStatus==='offline') && (nextStatus==='connected'));
      lastReconnectSeq=nextSeq;
      lastStatus=nextStatus;
      if ((seqChanged) || (recoveredFromOffline)) {
        checkForUpdate('reconnect');
      }
    });
  }

  const dispose=()=>{
    if (disposed) {
      return;
    }
    disposed=true;
    clearTimeout(applyTimeout);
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

  let retryTimer;
  const register=async ()=>{
    clearTimeout(retryTimer);
    window.removeEventListener('online',register);
    let reg,failed=false;
    try {
      reg=await navigator.serviceWorker.register('/sw.js');
    } catch (err) {
      failed=true;
      // При холодном старте вне сети регистрация может уже существовать.
      reg=await navigator.serviceWorker.getRegistration().catch(()=>null);
      if (!reg) {
        // Без регистрации таймер reg.update() ещё не запущен.
        window.addEventListener('online',register,{once:true});
        retryTimer=setTimeout(register,SW_UPDATE_INTERVAL_MS);
        return;
      }
    }
    controller.attachRegistration(reg,{retryOnConnect:failed});
    if (isDev) {
      const readyReg=await navigator.serviceWorker.ready;
      warmOfflineShell(navigator.serviceWorker.controller || readyReg.active,isDev);
    }
  };
  if (document.readyState==='complete') {
    register();
  }
  else {
    window.addEventListener('load',register,{once:true});
  }
  return controller;
};
