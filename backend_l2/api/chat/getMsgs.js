'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={rows:[],prev:0};
    if ((typeof params==='object') && (params!==null) && (typeof params['groupId']==='number') && (typeof authKey==='string')) {
      const hasLastId=((params.hasOwnProperty('lastId')) && (typeof params.lastId==='number') && (Number.isFinite(params.lastId))),
            hasTargetId=((params.hasOwnProperty('targetId')) && (hasLastId) && (typeof params.targetId==='number') && (Number.isFinite(params.targetId)));
      if (((params.hasOwnProperty('lastId')) && (!hasLastId)) || ((params.hasOwnProperty('targetId')) && (!hasTargetId))) {
        return result;
      }
      try {
        var user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          var userObj=JSON.parse(user.json);          
          var lim=15,
              maxTargetLim=60,
              effLim=(hasTargetId)?maxTargetLim:lim;          
          var context = {
            params:[params.groupId],
            sql:`SELECT *
                   FROM (SELECT m.id, 
                                m.autor_id,
                                COALESCE(m.upddate::text,m.insdate::text) insdate, 
                                case when (m.stage=1 and m.type in (1,4,6,7,8,9,10,11,12)) or (m.stage>2 and m.type=12) then m.txt                                    
                                  else ''
                                end txt,
                                case when m.stage=1 and m.type in (1,4,6,7) then m.reacts
                                  else null
                                end reacts, 
                                m.type,
                                m.stage,
                                m.parent_id,
                                m.parent_type,
                                m2.stage stage_p,
                                case when m.parent_type=1 then
                                  case when m2.stage=1 and m2.type in (1,4,6,7) then m2.txt
                                    else ''
                                  end 
                                  else ''
                                end txt_p,                                
                                m2.type type_p,
                                m2.autor_id autor_id_p,
                                r2.fio fio_p,
                                Coalesce(s.state,-1) state
                          from chat_groups g
                          join chat_groups_members gm
                            on g.id=gm.chat_groups_id
                           and gm.user_id=${userObj.id}
                           and (g.type=1 or gm.status in (1,6))
                          join chat_msgs m
                            on m.chat_groups_id=g.id
                          left join REP_USERS R
                            on m.autor_id=r.user_id
                          left join chat_msgs m2
                            on m2.id=m.parent_id AND m2.chat_groups_id=m.chat_groups_id
                          left join REP_USERS R2
                            on m2.autor_id=r2.user_id
                          left join chat_groups_admin ga
                            on ga.chat_groups_id=g.id
                           and ga.user_id=${userObj.id}/*проверка принадлежности к админам*/
                           and ga.status=1
                          left join chat_msgs_state s
                            on s.msg_id=m.id
                           and s.user_id=${userObj.id}                                                                                   
                         where g.id=$1 and (m.type<>12 or ga.id is not null/*сообщения только админам*/)
                          ${(hasLastId)?` and m.id<$2`:''}
                          ${(hasTargetId)?` and m.id>=$3`:''}
                         Order by m.id ${(hasTargetId)?'asc':'desc'}
                         Limit ${effLim+1}
                        )
                Order by id`     
          };
          if (hasLastId) {
            context.params.push(params.lastId);
            if (hasTargetId) {
              context.params.push(params.targetId);  
            }
          }
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var rowsDB=await query.find0(context);
          //Для перехода первой строкой идёт цель, для обычной подгрузки — ближайшие к lastId.
          if (!hasTargetId) {
            rowsDB.reverse();
          }
          let bytes=0,
              count=0;
          for (const row of rowsDB) {
            bytes+=Buffer.byteLength(JSON.stringify(row));
            if ((count===effLim) || (bytes>4*1024*1024)) {
              break;
            }
            count++;
          }
          if ((rowsDB.length>0) && (count===0)) {
            return {...result,err:true};
          }
          const more=(rowsDB.length>count);
          rowsDB.length=count;
          if (hasTargetId) {
            result.next=(more)?1:0;
            if (count>0) {
              const prev=await query.find0({
                params:[params.groupId,rowsDB[0].id,userObj.id],
                sql:`SELECT 1 FROM chat_msgs m
                      WHERE m.chat_groups_id=$1 AND m.id<$2 AND (m.type<>12 OR EXISTS (
                        SELECT 1 FROM chat_groups_admin WHERE chat_groups_id=$1 AND user_id=$3 AND status=1
                      )) LIMIT 1`
              });
              result.prev=(prev.length)?1:0;
            }
          }
          else {
            result.prev=(more)?1:0;
            rowsDB.reverse();
          }
          result.rows = rowsDB;
        }
      } catch (err) {
        console.log('err chat.getMsgs',err);
        // Ошибка запроса не означает, что пользователь дошёл до начала истории.
        result.err=true;
      }
    }
    return result;
}
