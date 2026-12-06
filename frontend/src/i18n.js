import { create } from 'zustand';
import { createIntl, createIntlCache } from 'react-intl';
import messages from './messages';
import {langRules,defLang as defLangRules} from './langRules.js';

//языки интерфейса - из langRules.js (там же порядок добавления нового языка); подпись - на самом языке
export const langs=Object.entries(langRules).map(([id,el])=>({id,label:el.label,short:el.short,tag:el.tag}));
//язык, на котором есть все ключи: недостающий в выбранном языке ключ берётся отсюда
export const defLang=defLangRules;
const lsKey='lang';

export const isLang=(lang)=>((typeof lang==='string') && (langs.some(el=>el.id===lang)));

//язык браузера (ru*, en*, zh* по порядку предпочтения) или ru
const detectLang=()=>{
  try {
    const list=((Array.isArray(navigator.languages)) && (navigator.languages.length>0))?navigator.languages:[navigator.language];
    for (const el of list) {
      const id=String(el || '').toLowerCase().split('-')[0];
      if (isLang(id)) {
        return id;
      }
    }
  } catch (err) {}
  return defLang;
}

//выбор пользователя (localStorage) или язык браузера
const readLang=()=>{
  try {
    const lang=localStorage.getItem(lsKey);
    if (isLang(lang)) {
      return lang;
    }
  } catch (err) {}
  return detectLang();
}

export const useLang=create(()=>({
  lang:readLang()
}));

export const getLang=()=>useLang.getState().lang;

//тег языка для дат/чисел (toLocaleString, Intl.*)
export const getLangTag=()=>(langs.find(el=>el.id===getLang()) || langs[0]).tag;

const cache=createIntlCache(),
      intls={};
const getIntl=(lang)=>{
  if (!intls[lang]) {
    //onError: недостающие ключи обрабатывает tx (берёт ru или сам ключ), консоль не засоряем
    intls[lang]=createIntl({locale:lang,defaultLocale:defLang,messages:messages[lang],onError:()=>{}},cache);
  }
  return intls[lang];
}

export const hasKey=(id)=>((typeof id==='string') && (messages[defLang][id]!==undefined));

//перевод ключа из messages.js; values - параметры ICU ({n}, {name}, select/plural)
export const tx=(id,values)=>{
  let lang=getLang();
  if ((messages[lang]===undefined) || (messages[lang][id]===undefined)) {
    if (!hasKey(id)) {
      return id;
    }
    lang=defLang;
  }
  try {
    return getIntl(lang).formatMessage({id},values);
  } catch (err) {
    return messages[lang][id];
  }
}

//текст с сервера: ключ messages.js ("srv.noAccess") или ключ с параметрами ("srv.triesLeft|{\"n\":3}");
//значение параметра - тоже ключ (srv.*) - переводится. Не ключ (старый сервер, данные пользователя) - как есть
export const txs=(text)=>{
  if (typeof text!=='string') {
    return text;
  }
  const pos=text.indexOf('|'),
        id=(pos>-1)?text.substring(0,pos):text;
  if (!hasKey(id)) {
    return text;
  }
  let values;
  if (pos>-1) {
    try {
      values=JSON.parse(text.substring(pos+1));
    } catch (err) {
      return text;
    }
    if ((typeof values==='object') && (values!==null)) {
      for (const key in values) {
        if ((typeof values[key]==='string') && (values[key].startsWith('srv.'))) {
          values[key]=txs(values[key]);
        }
      }
    }
  }
  return tx(id,values);
}

//словарь push-уведомлений для Service Worker (public/sw.js): SW не читает localStorage и messages.js,
//поэтому текущий язык и ключи push.* кладём в Cache Storage - SW переводит по ним заголовки/кнопки уведомлений
export const pushDictCache='i18n',
             pushDictUrl='/i18n-push.json';
export const syncPushDict=async ()=>{
  try {
    if (!('caches' in window)) {
      return;
    }
    const lang=getLang(),
          dict={};
    for (const id in messages[defLang]) {
      if (id.startsWith('push.')) {
        dict[id]=(messages[lang][id]!==undefined)?messages[lang][id]:messages[defLang][id];
      }
    }
    const store=await caches.open(pushDictCache);
    await store.put(pushDictUrl,new Response(JSON.stringify({lang,dict}),{headers:{'Content-Type':'application/json'}}));
  } catch (err) {
    console.log('syncPushDict err',err);
  }
}

const applyLang=(lang)=>{
  try {
    document.documentElement.lang=lang;
    if (typeof window.setPublicPageLang==='function') {
      window.setPublicPageLang(lang);
    }
  } catch (err) {}
  syncPushDict();
}
applyLang(getLang());

//смена языка: localStorage + перерисовка подписчиков useLang (страница входа);
//в приложении после смены страница перезагружается (тексты таблиц/окон собраны при открытии)
export const setLang=(lang)=>{
  if ((!isLang(lang)) || (lang===getLang())) {
    return false;
  }
  try {
    localStorage.setItem(lsKey,lang);
  } catch (err) {}
  useLang.setState({lang});
  applyLang(lang);
  return true;
}

//ключ localStorage: сохраняется при очистке (выход из приложения)
export const langStorageKey=lsKey;
