'use strict';
const execquery = require('../../../../db_apis/execquery.js'),
      query = require('../../../../db_apis/query.js'),
      common = require('../../../../services/common.js'),
      {syncRightUsersRedis} = require('../../../../forApi/userSessions.js'),
      dbConfig=require('../../../../configs/configs.js').database;

module.exports=async (right_id,authKey)=> {
    /*console.log('valId',valId);
    console.log('authKey',authKey);*/
    let result={res:'err'};
    if ((typeof right_id==='number') & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userInfo=JSON.parse(user.json);
          if ((!common.getCheckRight('Admin',userInfo.rights)) || (right_id===1004)) {
            return result;
          }
          const sqlDelRight=(dbConfig.dbtype!=='pg')?
                            `DELETE FROM REP_RIGHTS
                              WHERE RIGHTS_ID=:right_id;`
                              :`WITH riOld AS (
                                SELECT NAME, SYSNAME
                                  FROM REP_RIGHTS
                                WHERE RIGHTS_ID=:right_id
                              ),
                              riLogs AS (
                                INSERT INTO rep_users_logs(user_id, action, params_old, user_id_changer, insdate, tab_name)                            
                                SELECT :right_id,
                                        'del', 
                                        to_jsonb(o),
                                        ${userInfo.id},
                                        CURRENT_TIMESTAMP,
                                        'rep_rights'
                                  FROM riOld o
                              )
                              DELETE FROM REP_RIGHTS
                              WHERE RIGHTS_ID=:right_id`,
                sqlDelRights=`DELETE FROM REP_USERS_RIGHTS
                               WHERE RIGHT_ID=:right_id;`;
          const data = {
            exec_params_in:{
              right_id
            },
            execsql:(['mssql','ora'].indexOf(dbConfig.dbtype)>-1)?
                    `BEGIN
                      ${sqlDelRight}
                      ${sqlDelRights}
                      END;`:
                      [sqlDelRight,sqlDelRights]
          };        
          const affectedUsers=(dbConfig.dbtype==='pg')?(await query.find0({
            params:[right_id],
            sql:'SELECT DISTINCT user_id FROM rep_users_rights WHERE right_id=$1'
          })).map(r=>r.user_id):[];
          await execquery.find2(data);
          if (affectedUsers.length>0) {
            await syncRightUsersRedis(right_id,affectedUsers);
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
