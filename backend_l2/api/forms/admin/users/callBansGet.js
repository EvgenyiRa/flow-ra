'use strict';
//Действующие запреты аудио/видео чата (форма администрирования, право Admin): окно "Отключить аудио/видео чат".
//Ответ {rows:[{type,id,name}]} (type: 1 пользователь, 2 группа, 3 канал; id null - все) | {err}
const common=require('../../../../services/common.js'),
      query=require('../../../../db_apis/query.js');

module.exports=async (authKey)=>{
  try {
    const user=await common.getUserRedis(authKey);
    if (user===false) {
      return {err:'srv.authRequired'};
    }
    const userInfo=JSON.parse(user.json);
    if (!common.getCheckRight('Admin',userInfo.rights)) {
      return {err:'srv.noRights'};
    }
    //сначала "все", затем по времени запрета
    const rows=await query.find0({
      sql:`SELECT b.target_type, b.target_id,
                  CASE WHEN b.target_type=1 THEN u.fio||' ('||u.login||')' ELSE g.name END name
             FROM chat_call_bans b
             LEFT JOIN rep_users u ON (b.target_type=1) AND (u.user_id=b.target_id)
             LEFT JOIN chat_groups g ON (b.target_type IN (2,3)) AND (g.id=b.target_id)
            ORDER BY b.target_type, (b.target_id IS NOT NULL), b.insdate`,
      params:[]
    });
    return {rows:rows.map(el=>({type:+el.target_type,id:(el.target_id===null)?null:+el.target_id,name:el.name}))};
  } catch (err) {
    console.error('err forms.admin.users.callBansGet',err);
  }
  return {err:'srv.callBansReadFailed'};
};
