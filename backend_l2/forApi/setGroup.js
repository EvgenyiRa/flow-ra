'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const contactId=parseInt(params.contactId);
          if (isNaN(contactId)) {
            return result;
          }
          const nameNew=(userObj.id>contactId)?`${userObj.id}_${contactId}`:`${contactId}_${userObj.id}`;
          const context = {
            params:[],
            sql:`WITH ins_cg AS (
                      INSERT INTO chat_groups(name, insdate, type, creator)
                      VALUES ('${nameNew}',CURRENT_TIMESTAMP,1, ${userObj.id})
                      ON CONFLICT (name) DO NOTHING
                      RETURNING id
                  ),
                  cg AS (
                      SELECT id FROM ins_cg
                      UNION
                      SELECT id FROM chat_groups WHERE name = '${nameNew}'
                  ),
                  ins_cgm AS (
                      INSERT INTO chat_groups_members (user_id,chat_groups_id)
                           VALUES (${userObj.id}, (SELECT id FROM cg)),
                                  (${contactId}, (SELECT id FROM cg))
                      ON CONFLICT (user_id,chat_groups_id) DO NOTHING
                  )
                  SELECT id FROM cg`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          result = await query.find0(context);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
