//Языки интерфейса и допустимые символы в данных по языку интерфейса (строгая проверка: ФИО, название/описание
//группы/канала и поиск по ним - только символами языка, выбранного в интерфейсе; логин и системное имя - всегда латиница).
//Новый язык:
//  1) запись здесь (label/short/tag - переключатель языка и формат дат; rules - символы);
//  2) та же запись rules в backend_l2/forApi/langRules.js (проверка на сервере, держать одинаковыми);
//  3) переводы в messages.js (в т.ч. подсказки к правилам: user.fioPattern, group.namePattern, group.descPattern);
//  4) тексты писем в backend_l2/forApi/emailTpl.js.
//Регулярные выражения - с флагом u (классы \p{Script=...}); min/max - длина в символах UTF-16 (как maxlength и проверка сервера)
export const langRules={
  ru:{
    label:'Русский',
    short:'RU',
    tag:'ru-RU',
    rules:{
      //2-3 слова с заглавной буквы (дефис внутри слова), допустимы инициалы с точкой
      fio:{pattern:/^[А-ЯЁ][А-Яа-яЁё-]+(?: ([А-ЯЁ][А-Яа-яЁё-]+|([А-ЯЁ]\. ?){1,2})){1,2}$/u,min:4,max:120},
      //часть ФИО в поиске контактов
      fioSearch:{pattern:/^[А-Яа-яЁё. -]+$/u},
      groupName:{pattern:/^[А-Яа-яЁё0-9 -]+$/u,min:4,max:150},
      groupDesc:{pattern:/^[А-Яа-яЁёA-Za-z0-9\s()\-,.!:'"?]+$/u,min:4,max:300}
    }
  },
  en:{
    label:'English',
    short:'EN',
    tag:'en-US',
    rules:{
      //2-3 слова с заглавной буквы (дефис, апостроф: O'Neil), допустимы инициалы с точкой
      fio:{pattern:/^[A-Z][A-Za-z'-]+(?: ([A-Z][A-Za-z'-]+|([A-Z]\. ?){1,2})){1,2}$/u,min:4,max:120},
      fioSearch:{pattern:/^[A-Za-z'. -]+$/u},
      groupName:{pattern:/^[A-Za-z0-9 -]+$/u,min:4,max:150},
      groupDesc:{pattern:/^[A-Za-z0-9\s()\-,.!:'"?]+$/u,min:4,max:300}
    }
  },
  zh:{
    label:'中文',
    short:'中文',
    tag:'zh-CN',
    rules:{
      //иероглифы без пробелов (от 2), части иностранного имени - через "·" (约翰·史密斯)
      fio:{pattern:/^\p{Script=Han}{2,}(?:·\p{Script=Han}+)*$/u,min:2,max:120},
      fioSearch:{pattern:/^[\p{Script=Han}·]+$/u},
      groupName:{pattern:/^[\p{Script=Han}0-9 -]+$/u,min:2,max:150},
      //иероглифы, латиница, цифры, знаки препинания (в т.ч. китайские)
      groupDesc:{pattern:/^[\p{Script=Han}A-Za-z0-9\s()\-,.!:'"?，。！？：；、“”‘’（）《》·—…]+$/u,min:2,max:300}
    }
  }
};

//язык, на котором есть все тексты и правила (неизвестный язык - его правила)
export const defLang='ru';

export const getLangRules=(lang)=>(langRules[lang] || langRules[defLang]).rules;
