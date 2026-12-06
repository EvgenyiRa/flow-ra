'use strict';
//подписи выгрузки переписки (CSV): заголовки столбцов, типы, имя файла. Переводит фронтенд (frontend/src/messages.js,
//ключи export.*) и передаёт в params.labels; здесь - проверка и русские подписи по умолчанию (старый фронтенд, вызов без labels)
const defLabels={
  file:'Переписка',
  user:'пользователь',
  group:'группа',
  channel:'канал',
  allUsers:'личные чаты',
  allGroups:'группы',
  allChannels:'каналы',
  all:'все чаты',
  from:'с',
  to:'по',
  cols:['ID сообщения','Дата','Тип чата','ID чата','Чат','ID автора','Логин автора','ФИО автора','Тип сообщения','Текст',
        'Изменено','Состояние','Связь','ID связанного сообщения'],
  chatTypes:{1:'Личный чат',2:'Группа',3:'Канал'},
  msgTypes:{1:'Текст',2:'Видео',3:'Аудио',6:'Файл',7:'Точка на карте',8:'Добавление участника',
            9:'Выход из группы/канала',10:'Новый администратор',11:'Снятие администратора',12:'Заявка на вступление'},
  stages:{2:'Удалено',3:'Заявка одобрена',4:'Заявка отклонена',5:'Заявка отклонена, заявитель заблокирован'},
  parentTypes:{1:'Ответ',2:'Пересылка'}
};

const maxLen=100;

//подпись из запроса: строка без управляющих символов, не длиннее maxLen; иначе - по умолчанию
const cleanStr=(v,def)=>{
  if (typeof v!=='string') {
    return def;
  }
  const s=v.replace(/[\x00-\x1f\x7f]/g,' ').trim();
  return ((s.length>0) && (s.length<=maxLen))?s:def;
}

//labels той же формы, что defLabels (лишние ключи отбрасываются)
const clean=(input,def=defLabels)=>{
  const src=((typeof input==='object') && (input!==null))?input:{},
        res=(Array.isArray(def))?[]:{};
  for (const key of Object.keys(def)) {
    res[key]=(typeof def[key]==='object')?clean(src[key],def[key]):cleanStr(src[key],def[key]);
  }
  return res;
}

module.exports={
  defLabels,
  clean
};
