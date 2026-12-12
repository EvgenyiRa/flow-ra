'use strict';
const execquery = require('../../../../db_apis/execquery.js'),
      query = require('../../../../db_apis/query.js'),
      common = require('../../../../services/common.js'),
      {changeRights} = require('../../../../forApi/userSessions.js'),
      configs=require('../../../../configs/configs.js');

module.exports=async (type,data,authKey)=> {
    /*console.log('valId',valId);
    console.log('authKey',authKey);*/
    let result={res:'err'};
    if ((typeof type==='string') & (typeof data==='object')  & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userInfo=JSON.parse(user.json);
          if (!common.getCheckRight('Admin',userInfo.rights)) {
            return result;
          }
          const pIn=data?.exec_params_in;
          if ((typeof pIn!=='object') || (pIn===null)
              || (typeof pIn.rightName!=='string') || (pIn.rightName.trim().length===0) || (pIn.rightName.length>100)
              || (/[<>"'\\]/.test(pIn.rightName))
              || (typeof pIn.rightSysName!=='string') || (!/^[A-Za-z0-9_.-]{1,64}$/.test(pIn.rightSysName))
              || ((type==='edit') && ((!Number.isInteger(pIn.right_id)) || ((pIn.right_id===1004) && (pIn.rightSysName!=='Admin'))))
              || ((type!=='add') && (type!=='edit'))) {
            return result;
          }
          if (configs.database.dbtype!=='pg') {
            data={exec_params_in:data.exec_params_in};
            if (type==='add') {
              if (configs.database.dbtype==='mssql') {
                data.execsql=`BEGIN
                                INSERT INTO REP_RIGHTS (NAME, SYSNAME) VALUES (@rightName, @rightSysName);
                                SELECT @right_id = SCOPE_IDENTITY();
                              END;`;
              }
              else if (configs.database.dbtype==='ora') {
                data.execsql=`INSERT INTO REP_RIGHTS (RIGHTS_ID, NAME, SYSNAME) VALUES (REP_RIGHTS_ID_SQ.NEXTVAL, :rightName, :rightSysName)
                                RETURNING RIGHTS_ID INTO :right_id`;
                data.exec_params_out=[
                    {name:'right_id',type:'number'}
                ];
              }
              else if (configs.database.dbtype==='pg') {
                data.execsql=`INSERT INTO REP_RIGHTS (NAME, SYSNAME) VALUES (:rightName, :rightSysName)
                                RETURNING RIGHTS_ID`;              
              } 
            }
            else if (type==='edit') {
                data.execsql=`UPDATE REP_RIGHTS
                                SET NAME=:rightName, SYSNAME=:rightSysName
                              WHERE RIGHTS_ID=:right_id`;
            }
            if (['mysql','pg'].indexOf(configs.database.dbtype)>-1) {
              const dataNew={
                sql:data.execsql
              }
              common.setParamsForSQL(data.exec_params_in,dataNew);
              data={execsql:[dataNew]};            
            }
            else if (type==='edit') {
              common.setParamsForSQL(params,context);  
            }
            result = await execquery.find(data);
            if (type==='add') {
              if (['mysql','pg'].indexOf(configs.database.dbtype)>-1) {
                if (configs.database.dbtype==='pg') {
                  result={right_id:result[0].rows[0].rights_id};
                }
              }
              else {
                if (configs.database.dbtype==='ora') {
                  result={right_id:result.execout.right_id};
                }
              }
            }
            else {
              result={res:'ok'}; 
            }
          }
          else {
            if (type==='add') {
              data={
                sql:`WITH riIns AS (
                        INSERT INTO REP_RIGHTS (NAME, SYSNAME) VALUES ($1, $2)
                          RETURNING RIGHTS_ID,NAME, SYSNAME
                     ),
                     riLogsIns AS (
                      INSERT INTO rep_users_logs(user_id, action, params_new, user_id_changer, insdate, tab_name)                            
                      SELECT  i.RIGHTS_ID,
                              'add', 
                              to_jsonb(i),
                              ${userInfo.id},
                              CURRENT_TIMESTAMP,
                              'rep_rights'
                        FROM riIns i
                    )
                    SELECT RIGHTS_ID FROM riIns`,
                params:[data.exec_params_in.rightName,data.exec_params_in.rightSysName]
              }
            }
            else {
              data={
                sql:`WITH riOld AS (
                        SELECT NAME, SYSNAME
                          FROM REP_RIGHTS
                         WHERE RIGHTS_ID=$1
                      ),
                      riUpd AS (
                        UPDATE REP_RIGHTS
                           SET NAME=$2, SYSNAME=$3
                         WHERE RIGHTS_ID=$1    
                        RETURNING NAME, SYSNAME
                      )
                      INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name)                            
                           SELECT $1,
                                  'upd', 
                                  to_jsonb(n),
                                  to_jsonb(o),
                                  ${userInfo.id},
                                  CURRENT_TIMESTAMP,
                                  'rep_rights'
                            FROM riUpd n
                            JOIN riOld o ON 1=1`,
                params:[data.exec_params_in.right_id,data.exec_params_in.rightName,data.exec_params_in.rightSysName]
              }
            }
            if (type==='add') {
              const rows=await query.find0(data);
              result={right_id:rows[0].rights_id};
            }
            else {
              await changeRights(pIn.right_id,null,conn=>conn.query(data.sql,data.params));
              result={res:'ok'}; 
            }
          }            
          //console.log('context',context);
          //common.setParamsForSQL(params,context);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
