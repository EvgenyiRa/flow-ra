import React from 'react';
import ReactDOM from 'react-dom';
import App from './App';
import {getTableContactsRef} from './Aside';

if ('serviceWorker' in navigator) {
  //Прогрев кэша Service Worker ресурсами текущей страницы для офлайн-открытия PWA (включая dev-режим)
  const warmOfflineShell=(sw)=>{
    if ((!import.meta.env.DEV) || (!sw) || (typeof performance?.getEntriesByType!=='function')) {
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
        sw.postMessage({type:'WARM_CACHE',urls});
      } catch (err) {}
    }
  };
  window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').then(reg => {
          console.log('SW registered:', reg);
          navigator.serviceWorker.ready.then((readyReg)=>{
            warmOfflineShell(navigator.serviceWorker.controller || readyReg.active);
          }).catch(()=>{});
      }).catch(err => console.log('SW registration failed:', err));
  });
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    warmOfflineShell(navigator.serviceWorker.controller);
  });
  navigator.serviceWorker.addEventListener('message',async (event) => {
    if (event.data?.type === 'MARK_MSG_READ') {
      const { groupId, msgIds } = event.data;
      //уведомление о нескольких сообщениях (пересылка) - прочитаны все
      const cntRead=((Array.isArray(msgIds)) && (msgIds.length>0))?msgIds.length:1;
      //если текущее меню контакты
      //обновляем инфу возле контакта о кол-ве непрочитанных сообщений
      const refTC=getTableContactsRef();
      refTC?.current?.setState((prevState)=>{
        if (!Array.isArray(prevState?.rowsTrue)) {
          return null;
        }
        var tabViewContactsType=+prevState?.tabViewContactsType || 0;              
        var newRowIndex=prevState.rowsTrue.findIndex(el=>el.chat_groups_id===groupId);
        if ((newRowIndex>-1) && (prevState.rowsTrue[newRowIndex].msgs_count>0)) {
          var newRowsTrue=[...prevState.rowsTrue];              
          var newRow={...newRowsTrue[newRowIndex]};
          newRow.msgs_count=Math.max(0,newRow.msgs_count-cntRead);
          newRowsTrue[newRowIndex]=newRow;
          return {
            rowsTrue:newRowsTrue,
            rows:(tabViewContactsType===0)?[...newRowsTrue]:newRowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType})
          };   
        }
        else {
          return null;
        }              
      });
      }
  });
}

ReactDOM.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
  document.getElementById('root'),
);
