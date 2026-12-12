'use strict';
const query = require('../../../../db_apis/query.js'),
      common = require('../../../../services/common.js'),
      {changeRights} = require('../../../../forApi/userSessions.js'),
      configs=require('../../../../configs/configs.js');

module.exports=async (checkedIn,userIdIn,rightIdIn,authKey)=> {
    /*console.log('valId',valId);
    console.log('authKey',authKey);*/
    let result={res:'err'};
    if ((typeof checkedIn==='boolean') & (typeof userIdIn==='number') & (typeof rightIdIn==='number') & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userInfo=JSON.parse(user.json);
          if (!common.getCheckRight('Admin',userInfo.rights)) {
            return result;
          }
          const data = {
            params:{
              user_id:userIdIn,
              right_id:rightIdIn
            }
          };
          if (configs.database.dbtype!=='pg') {
            if (checkedIn) {
                data.sql=`INSERT INTO REP_USERS_RIGHTS (${(configs.database.dbtype==='ora')?'RUR_ID, ':''}USER_ID, RIGHT_ID)
                          VALUES (${(configs.database.dbtype==='ora')?'REP_USERS_RIGHTS_ID_SQ.NEXTVAL, ':''}:user_id,:right_id)`;
            }
            else {
                data.sql=`DELETE FROM REP_USERS_RIGHTS
                          WHERE USER_ID=:user_id AND RIGHT_ID=:right_id`;
            }
          }
          else {
            if (checkedIn) {
              data.sql=`WITH rurIns AS (
                          INSERT INTO REP_USERS_RIGHTS (USER_ID, RIGHT_ID)
                               VALUES (:user_id,:right_id)
                            RETURNING RIGHT_ID
                        )
                        INSERT INTO rep_users_logs(user_id, action, params_new, user_id_changer, insdate, tab_name)                            
                          SELECT :user_id,
                                 'add', 
                                 to_jsonb(i),
                                 ${userInfo.id},
                                 CURRENT_TIMESTAMP,
                                 'rep_users_rights'
                          FROM rurIns i`;
            }
            else {
                data.sql=`WITH rurDel AS (
                           DELETE FROM REP_USERS_RIGHTS
                            WHERE USER_ID=:user_id AND RIGHT_ID=:right_id
                          )
                          INSERT INTO rep_users_logs(user_id, action, params_new, user_id_changer, insdate, tab_name)
                               VALUES (:user_id,
                                      'del', 
                                      jsonb_build_object('right_id', :right_id),
                                      ${userInfo.id},
                                      CURRENT_TIMESTAMP,
                                      'rep_users_rights'
                                      )`;
            }  
          }  
          if (configs.database.dbtype==='pg') {
            const context={sql:data.sql};
            common.setParamsForSQL(data.params,context);
            await changeRights(rightIdIn,userIdIn,conn=>conn.query(context.sql,context.params));
          }
          else {
            await query.find3(data);
          }
          result={res:'ok'};
          //console.log('context',context);
          //common.setParamsForSQL(params,context);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
