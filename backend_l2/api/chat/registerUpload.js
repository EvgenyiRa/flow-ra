'use strict';
const {randomBytes}=require('node:crypto'),
      common=require('../../services/common.js'),
      query=require('../../db_apis/query.js');

//Только от файлового воркера L1 после подтверждения записи всех частей.
module.exports=async (groupId,files,authKey)=>{
  if ((!Number.isSafeInteger(groupId)) || (groupId<=0) || (!Array.isArray(files))
      || (!files.length) || (files.length>13) || (!['a','v','o'].includes(files[0]?.t))
      || (files.some(f=>((f?.t!==files[0].t) || (!/^[a-f0-9]{32}$/.test(f.k)))))) {
    return false;
  }
  const user=await common.getUserRedis(authKey);
  if (!user) {
    return false;
  }
  const ticket=randomBytes(24).toString('hex');
  await query.find0({
    params:[ticket,groupId,JSON.parse(user.json).id,JSON.stringify(files)],
    sql:`INSERT INTO chat_pending_uploads(ticket,group_id,user_id,files,expires_at)
         VALUES ($1,$2,$3,$4,clock_timestamp()+interval '40 seconds')`
  });
  return ticket;
};
