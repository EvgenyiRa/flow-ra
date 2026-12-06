'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=[];
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[userObj.id],
            sql:`Select u.user_id id,
                        u.insdate group_insdate,
                        u2.fio,
                        u2.login, 
                        u2.email, 
                        u2.phone,
                        CASE 
                          WHEN COUNT(p.id) = 0 THEN NULL
                          ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                        END as photo
                  From chat_users_block u
                  Join rep_users u2
                    On u.user_id=u2.user_id
                   and u2.status=4
                  left join rep_users_photo p 
                    on p.USER_ID=u.user_id                    
                 Where u.creator_id=$1
                 GROUP BY u.user_id,
                          u.insdate,
                          u2.fio,
                          u2.login, 
                          u2.email, 
                          u2.phone
                 Order By u.insdate Desc`            
          }  
          result=await query.find0(context);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
