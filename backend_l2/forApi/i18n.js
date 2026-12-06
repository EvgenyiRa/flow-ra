'use strict';
//тексты для пользователя не переводятся на сервере: в ответе - ключ из frontend/src/messages.js (раздел srv.*),
//перевод делает фронтенд (i18n.js txs). Параметры - JSON после "|": msg('srv.triesLeft',{n:3}) -> 'srv.triesLeft|{"n":3}'
const msg=(id,values)=>((values===undefined)?id:`${id}|${JSON.stringify(values)}`);

//языки интерфейса - из forApi/langRules.js (как frontend/src/langRules.js); сохраняются в сессии rep_users_auth.lang
const {langRules,defLang}=require('./langRules.js'),
      langs=Object.keys(langRules);
//язык из запроса: поддерживаемый или null
const normLang=(lang)=>(((typeof lang==='string') && (langs.includes(lang)))?lang:null);

module.exports={
  msg,
  langs,
  defLang,
  normLang
};
