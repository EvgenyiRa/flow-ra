'use strict';
const query = require('../../../db_apis/query.js'),
      common = require('../../../services/common.js');

let cacheSettings;      

module.exports=async (settingId,val,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpected'};
    if ((typeof settingId==='number') && (typeof val==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          if (cacheSettings===undefined) {            
            var cacheSettingsDB=await query.find0({
              sql:`Select s.*	
                     from rep_settings s`

            });
            cacheSettings={};
            for (const el of cacheSettingsDB) {
              cacheSettings[el.id]={
                name:el.name, 
                sysname:el.sysname, 
                group:el.group,
                type:el.type,
                valDef:el.valide_val.def,
                valValid:{}
              }
              for (const item of el.valide_val.val) {
                cacheSettings[el.id].valValid[item.value]=true;  
              }  
            }
          }
          const userData=JSON.parse(user.json);
          if ((Object.hasOwn(cacheSettings,settingId)) && (cacheSettings[settingId].type===1) && (cacheSettings[settingId].valValid[val]===true)) {            
            const context = {
              sql:`WITH ruOld AS (
                      SELECT sv.val
                        FROM rep_users_settings sv
                       WHERE sv.setting_id=$1 and sv.user_id=${userData.id}
                    ),
                    ruUpd AS (
                       update rep_users_settings
                          set val=$2
                        where setting_id=$1 and user_id=${userData.id}    
                    RETURNING setting_id as id,val
                    ),
                    ruIns AS (
                        INSERT INTO rep_users_settings (user_id, setting_id, val)
                        SELECT ${userData.id}, $1, $2
                         WHERE NOT EXISTS (SELECT 1 From ruUpd)
                     RETURNING setting_id as id,val
                    ),
                    combined AS (
                      SELECT * FROM ruUpd
                       UNION ALL
                      SELECT * FROM ruIns
                    )
                    INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name,ip)                            
                        SELECT ${userData.id},
                                'updSetting', 
                                to_jsonb(n),
                                to_jsonb(o),
                                ${userData.id},
                                CURRENT_TIMESTAMP,
                                'rep_users_settings',
                                $3
                        FROM combined n
                        LEFT JOIN ruOld o ON true`,
              params:[settingId,val,String(userData.authId ?? '')]
            };
            //console.log('context',context);
            //common.setParamsForSQL(params,context);
            await query.find(context);
            result={ok:true}
          }
          else {
            console.log(`Пользователь ${userData.id} предоставил ошибочные настройки`,settingId,val);            
          }          
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
