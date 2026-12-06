'use strict';
//групповые действия над сообщениями чата (chat.delMsgs, chat.forwardMsgs, chat.delMsgsStateUserB1) - не больше maxMsgIds за раз
const maxMsgIds=100;

//уникальные положительные целые id (порядок сохраняется) или false
module.exports=(msgIds)=>{
  if ((!Array.isArray(msgIds)) || (msgIds.length===0) || (msgIds.length>maxMsgIds)) {
    return false;
  }
  const ids=new Set();
  for (const id of msgIds) {
    if ((!Number.isSafeInteger(id)) || (id<=0)) {
      return false;
    }
    ids.add(id);
  }
  return [...ids];
};
module.exports.maxMsgIds=maxMsgIds;
