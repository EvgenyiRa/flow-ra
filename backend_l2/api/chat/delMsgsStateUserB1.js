'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      checkMsgIds = require('../../forApi/checkMsgIds.js');

//"Прочитано" из уведомления (SW → l1 /auth/delmsgstateuser), авторизация - по rep_users.hash.
//msgIds (необязательно) - все сообщения уведомления (пересылка нескольких сообщений), иначе одно msgId
module.exports=async (groupId,msgId,userHash,msgIds,...others)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    const ids=(msgIds===undefined)?[msgId]:checkMsgIds(msgIds);
    if ((typeof groupId==='number') && (groupId>0) && (groupId<=999999999) 
        && (typeof msgId==='number') && (msgId>0)
        && (typeof userHash==='string') && (/^[0-9a-f]{128}$/.test(userHash))
        && (ids!==false)
        && (others.length===0) 
       )
    {
      try {                  
          const context = {
            params:[groupId,ids,userHash],
            sql:`With msgs_sa as (
                    SELECT s.msg_id,
                           s.user_id
                      from rep_users r                                                
                      join chat_msgs m
                        on m.chat_groups_id=$1
                       and m.id=ANY($2::numeric[])
                      join chat_msgs_state s
                        on s.msg_id=m.id
                       and s.user_id=r.user_id                                            
                     Where r.hash=$3                        
                 )
                 Delete From chat_msgs_state s
                  USING msgs_sa s2
                  WHERE s.user_id=s2.user_id
                    and s.msg_id=s2.msg_id`    
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};        
      } catch (err) {
        console.log('err chat.delMsgsStateUserB1',err);
      }
    }
    return result;
}
