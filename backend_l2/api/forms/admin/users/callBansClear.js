'use strict';
//Включение аудио/видео чата (форма администрирования, право Admin): снимает все запреты, выданные "Отключить аудио/видео чат".
//Вызывает только backend_l1 (browserDeniedMethods, webRtc callBansClear). Снятые запреты - в журнале (chat_logs.params_old).
//Ответ {ok:true, count - сколько запретов снято} | {err}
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
    const rows=await query.find0({
      sql:`DELETE FROM chat_call_bans
           RETURNING target_type, target_id, creator_id, insdate`,
      params:[]
    });
    if (rows.length>0) {
      await query.find0({
        sql:`INSERT INTO chat_logs(user_id, action, params_old, insdate, tab_name, auth_id)
             VALUES ($1,'callBansClear',$2::jsonb,CURRENT_TIMESTAMP,'chat_call_bans',$3)`,
        params:[userInfo.id,JSON.stringify(rows.map(el=>({type:+el.target_type,id:(el.target_id===null)?null:+el.target_id,creatorId:+el.creator_id,insdate:el.insdate}))),userInfo.authId]
      }).catch((err)=>console.error('callBansClear: журнал',err));
    }
    return {ok:true,count:rows.length};
  } catch (err) {
    console.error('err forms.admin.users.callBansClear',err);
  }
  return {err:'srv.callBansClearFailed'};
};
