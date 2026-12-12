'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      {syncUserSessionsRedis} = require('../../forApi/userSessions.js'),
      configs=require('../../configs/configs.js');

module.exports=async (photoId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=false;
    if ((typeof photoId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          //проверяем принадлежность фото к пользователю и её наличие
          var resCheck=await query.find0({
            params:[photoId],
            sql:`Select count(1) cnt
                    From rep_users_photo p
                  Where p.user_id=${userObj.id}
                    and p.id=$1`
          });
          if (resCheck[0].cnt>0) {
            const filePath=[
              `userphoto/${userObj.id}/${photoId}`,
              `userphoto/${userObj.id}/mini/${photoId}`,
            ];
            //удаляем файлы
            const resFSD = await fetch(
              `${configs.filesServer}/files/del`, 
              {
                method: 'POST', // Метод запроса
                headers: {
                  'Content-Type': 'application/json'
                },
                body: JSON.stringify({path:filePath}),
                signal: AbortSignal.timeout(15000)
              }
            );
            const resFSDJSON = await resFSD.json();
            if ((resFSDJSON?.result==='ok') || (resFSDJSON?.code===-7/*файлы уже удалены*/)) {
              const context = {
                params:[photoId],
                sql:`With pg as (
                      Select p.gen
                        From rep_users_photo p
                      Where p.user_id=${userObj.id}
                        and p.id=$1
                    ),
                    png as (
                      Select p.id
                        From rep_users_photo p
                      Where p.user_id=${userObj.id}
                        and Coalesce(p.gen,0)=0
                      Order by p.id Desc
                      Limit 1  
                    ),
                    pupd as (
                      Update rep_users_photo
                        Set gen=1
                      Where id=(Select p.id From png p)
                        and ((Select p.gen
                                From pg p
                             )=1
                             or (Select count(1)
                                   From rep_users_photo p
                                  Where p.user_id=${userObj.id}
                                    and p.gen=1
                                )=0
                            )
                    ),
                    del as (
                      Delete From rep_users_photo p
                      Where p.user_id=${userObj.id}
                        and p.id=$1
                    )
                    SELECT p.id 
                      FROM rep_users_photo p
                      WHERE USER_ID=${userObj.id}
                        AND p.id!=$1/*еще берутся старые данные*/
                      ORDER BY COALESCE(p.gen,0) DESC, p.id desc`     
              };
              //console.log('context.SQL',context.sql);
              //common.setParamsForSQL(params,context);
              var resDB = await query.find0(context);
              userObj.photo=resDB.map(item=>item.id);
              await syncUserSessionsRedis(userObj.id,{photo:userObj.photo},authKey);
              result={ok:true,photo:userObj.photo};
            } 
            else {
              result={err:'srv.photoDeleteFailed'};  
            }
          }
          else {
            result={
              err:'srv.photoNotOwned'
            };
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
