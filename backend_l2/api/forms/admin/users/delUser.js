'use strict';
const execquery = require('../../../../db_apis/execquery.js'),
      common = require('../../../../services/common.js'),
      {revokeUserSessions} = require('../../../../forApi/userSessions.js'),
      dbConfig=require('../../../../configs/configs.js').database;

module.exports=async (user_id,authKey)=> {
    /*console.log('valId',valId);
    console.log('authKey',authKey);*/
    let result={res:'err'};
    if ((typeof user_id==='number') & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userInfo=JSON.parse(user.json);
          if (!common.getCheckRight('Admin',userInfo.rights)) {
            return result;
          }
          const sqlDelUser=(dbConfig.dbtype!=='pg')?
                            `DELETE FROM REP_USERS
                              WHERE USER_ID=:user_id;`:
                            `WITH ruOld AS (
                                SELECT fio, login, email, phone, birthday, sex,status, password
                                  FROM REP_USERS
                                 WHERE USER_ID=:user_id
                              ),
                              ruLogs AS (
                                INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name)                            
                                SELECT :user_id,
                                        'del', 
                                        null,
                                        to_jsonb(o),
                                        ${userInfo.id},
                                        CURRENT_TIMESTAMP,
                                        'rep_users'
                                  FROM ruOld o
                              )
                             Update REP_USERS
                                Set Status=6
                              WHERE USER_ID=:user_id`,
                sqlDelRights=`DELETE FROM REP_USERS_RIGHTS
                               WHERE USER_ID=:user_id;`;
          const data = {
            exec_params_in:{
              user_id
            },
            execsql:(['mssql','ora'].indexOf(dbConfig.dbtype)>-1)?
                    `BEGIN
                      ${sqlDelUser}
                      ${sqlDelRights}
                     END;`:
                     [sqlDelUser,sqlDelRights]
          };        
          await execquery.find2(data);
          await revokeUserSessions(user_id);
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
