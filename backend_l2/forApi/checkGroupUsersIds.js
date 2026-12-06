'use strict';
//список пользователей для chat.groupMemberDel / chat.groupAdminDel:
//id приводим к числу (свой id строкой "5" должен совпасть с числовым), убираем себя и повторы;
//без usersIds - только сам пользователь (покинуть группу/канал); некорректный id - false
module.exports=(usersIds,selfId)=>{
  if (usersIds===undefined) {
    return [selfId];
  }
  if (!Array.isArray(usersIds)) {
    return false;
  }
  const ids=new Set();
  for (const el of usersIds) {
    const id=((typeof el==='number') || ((typeof el==='string') && (/^\d{1,15}$/.test(el))))?+el:NaN;
    if ((!Number.isSafeInteger(id)) || (id<=0)) {
      return false;
    }
    if (id!==selfId) {
      ids.add(id);
    }
  }
  return [...ids];
};
