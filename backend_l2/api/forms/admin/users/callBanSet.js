'use strict';
//Отключение аудио/видео чата (форма администрирования, право Admin). Вызывает только backend_l1 (browserDeniedMethods,
//webRtc callBanSet): после записи l1 сразу применяет запрет к идущим звонкам.
//params {scope, id?}: user - пользователь id | allUsers - все пользователи (аудио/видео чат отключается полностью) |
//  allGroups - все группы | allChannels - все каналы | group - группа или канал id.
//В chat_call_bans для "все" хранится только признак (target_id NULL), а не идентификаторы.
//Ответ {ok:true, ban:{type,id,name}, exists - такой запрет уже был} | {err}
const common=require('../../../../services/common.js'),
      query=require('../../../../db_apis/query.js');

//тип цели запрета: 1 - пользователь, 2 - группа, 3 - канал (для group - по типу чата)
const scopeTypes={
  user:1,
  allUsers:1,
  allGroups:2,
  allChannels:3,
  group:null
};

module.exports=async (params,authKey)=>{
  try {
    const user=await common.getUserRedis(authKey);
    if (user===false) {
      return {err:'srv.authRequired'};
    }
    const userInfo=JSON.parse(user.json);
    if (!common.getCheckRight('Admin',userInfo.rights)) {
      return {err:'srv.noRights'};
    }
    if ((typeof params!=='object') || (params===null) || (!Object.hasOwn(scopeTypes,params.scope))) {
      return {err:'srv.callBanBadParams'};
    }
    const ban={type:scopeTypes[params.scope],id:null,name:null};
    if ((params.scope==='user') || (params.scope==='group')) {
      const id=+params.id;
      if ((!Number.isInteger(id)) || (id<=0)) {
        return {err:(params.scope==='user')?'srv.noUserSelected':'srv.noGroupSelected'};
      }
      ban.id=id;
      if (params.scope==='user') {
        const rows=await query.find0({sql:`SELECT fio, login FROM rep_users WHERE user_id=$1`,params:[id]});
        if (rows.length===0) {
          return {err:'srv.userNotFound'};
        }
        ban.name=`${rows[0].fio} (${rows[0].login})`;
      }
      else {
        const rows=await query.find0({sql:`SELECT name, type FROM chat_groups WHERE id=$1 AND type IN (2,3)`,params:[id]});
        if (rows.length===0) {
          return {err:'srv.groupNotFound'};
        }
        ban.type=+rows[0].type;
        ban.name=rows[0].name;
      }
    }
    //повторный запрет того же - без ошибки (exists)
    const resIns=await query.find0({
      sql:`INSERT INTO chat_call_bans (target_type, target_id, creator_id)
           VALUES ($1, $2, $3)
           ON CONFLICT ON CONSTRAINT chat_call_bans_uk DO NOTHING
           RETURNING target_type`,
      params:[ban.type,ban.id,userInfo.id]
    });
    const exists=(resIns.length===0);
    if (!exists) {
      //журнал: кто и что отключил
      await query.find0({
        sql:`INSERT INTO chat_logs(user_id, action, params_new, insdate, tab_name, auth_id)
             VALUES ($1,'callBanSet',$2::jsonb,CURRENT_TIMESTAMP,'chat_call_bans',$3)`,
        params:[userInfo.id,JSON.stringify({scope:params.scope,...ban}),userInfo.authId]
      }).catch((err)=>console.error('callBanSet: журнал',err));
    }
    return {ok:true,ban,exists};
  } catch (err) {
    console.error('err forms.admin.users.callBanSet',err);
  }
  return {err:'srv.callBanSetFailed'};
};
