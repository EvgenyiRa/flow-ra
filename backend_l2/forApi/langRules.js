'use strict';
//Допустимые символы в данных по языку интерфейса пользователя - проверка на сервере (строго: ФИО, название/описание
//группы/канала и поиск по ним - только символами языка интерфейса; логин и системное имя - всегда латиница).
//Те же правила - во frontend/src/langRules.js (держать одинаковыми; там же - порядок добавления нового языка).
//Язык: регистрация - params.lang, остальное - сессия (user.lang, rep_users_auth.lang); нет/неизвестный - ru.
//Регулярные выражения - с флагом u (классы \p{Script=...}); min/max - длина в символах UTF-16
const langRules={
  ru:{
    rules:{
      fio:{pattern:/^[А-ЯЁ][А-Яа-яЁё-]+(?: ([А-ЯЁ][А-Яа-яЁё-]+|([А-ЯЁ]\. ?){1,2})){1,2}$/u,min:4,max:120},
      fioSearch:{pattern:/^[А-Яа-яЁё. -]+$/u},
      groupName:{pattern:/^[А-Яа-яЁё0-9 -]+$/u,min:4,max:150},
      groupDesc:{pattern:/^[А-Яа-яЁёA-Za-z0-9\s()\-,.!:'"?]+$/u,min:4,max:300}
    }
  },
  en:{
    rules:{
      fio:{pattern:/^[A-Z][A-Za-z'-]+(?: ([A-Z][A-Za-z'-]+|([A-Z]\. ?){1,2})){1,2}$/u,min:4,max:120},
      fioSearch:{pattern:/^[A-Za-z'. -]+$/u},
      groupName:{pattern:/^[A-Za-z0-9 -]+$/u,min:4,max:150},
      groupDesc:{pattern:/^[A-Za-z0-9\s()\-,.!:'"?]+$/u,min:4,max:300}
    }
  },
  zh:{
    rules:{
      fio:{pattern:/^\p{Script=Han}{2,}(?:·\p{Script=Han}+)*$/u,min:2,max:120},
      fioSearch:{pattern:/^[\p{Script=Han}·]+$/u},
      groupName:{pattern:/^[\p{Script=Han}0-9 -]+$/u,min:2,max:150},
      groupDesc:{pattern:/^[\p{Script=Han}A-Za-z0-9\s()\-,.!:'"?，。！？：；、“”‘’（）《》·—…]+$/u,min:2,max:300}
    }
  }
};

const defLang='ru';

const getLangRules=(lang)=>(langRules[lang] || langRules[defLang]).rules;

module.exports={
  langRules,
  defLang,
  getLangRules
};
