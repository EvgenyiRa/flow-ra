'use strict';
const query=require('../../db_apis/query.js'),
      redis=require('../../services/redis.js');

//запреты аудио/видео чата (таблица chat_call_bans, выдаёт администратор) для проверки звонка в backend_l1 (проверка по b1Key):
//params {userIds:[...] - участники звонка, groupId - чат звонка (null - личная комната или общий видеочат)}.
//Ответ {ok:true, all - отключён у всех, group - отключён в чате groupId (запрет этой группы/канала или всех групп/всех каналов),
//       userIds - у кого из userIds отключён} | {err}
const maxUsers=1000;

module.exports=async (params,b1Key)=>{
  let result={err:'srv.unexpected'};
  if ((typeof params==='object') && (params!==null) && (typeof b1Key==='string') && (b1Key.length>0)) {
    try {
      //ключ, который backend_l1 сохраняет в redis при запуске
      if ((await redis.client.get('b1Key'))===b1Key) {
        const userIds=[...new Set(((Array.isArray(params.userIds))?params.userIds:[])
                                    .map(el=>+el)
                                    .filter(el=>((Number.isInteger(el)) && (el>0))))].slice(0,maxUsers),
              groupId=((Number.isInteger(+params.groupId)) && (+params.groupId>0))?+params.groupId:null;
        //запрет всех групп/всех каналов - по типу чата groupId
        const rows=await query.find0({
          params:[userIds,groupId],
          sql:`SELECT b.target_type, b.target_id
                 FROM chat_call_bans b
                WHERE ((b.target_type=1) AND ((b.target_id IS NULL) OR (b.target_id=ANY($1::numeric[]))))
                   OR ((b.target_type IN (2,3)) AND ($2::numeric IS NOT NULL)
                       AND ((b.target_id=$2::numeric)
                            OR ((b.target_id IS NULL) AND (b.target_type=(SELECT g.type FROM chat_groups g WHERE g.id=$2::numeric)))))`
        });
        result={ok:true,all:false,group:false,userIds:[]};
        for (const el of rows) {
          if (+el.target_type!==1) {
            result.group=true;
          }
          else if ((el.target_id===null) || (el.target_id===undefined)) {
            result.all=true;
          }
          else {
            result.userIds.push(+el.target_id);
          }
        }
      }
      else {
        result={err:'srv.noAccess'};
      }
    } catch (err) {
      console.log('err chat.getCallBansB1',err);
    }
  }
  return result;
}
