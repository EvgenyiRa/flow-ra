'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js'),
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
            sql:`Select p.chat_groups_id
                   From chat_groups_photo p
                   Join chat_groups g
                     on g.id=p.chat_groups_id
                    and g.type>1
                    and g.status=1
                    and g.creator_id=${userObj.id}
                  Where p.id=$1`
          });
          if (resCheck.length>0) {
            const groupId=resCheck[0].chat_groups_id;
            const filePath=[
              `groupphoto/${groupId}/${photoId}`,
              `groupphoto/${groupId}/mini/${photoId}`,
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
                      /*только владелец группы может удалять фото*/
                      Select p.gen,p.chat_groups_id
                        From chat_groups_photo p
                        Join chat_groups g
                          on g.id=p.chat_groups_id
                         and g.type>1
                         and g.status=1
                         and g.creator_id=${userObj.id}
                       Where p.id=$1
                    ),
                    png as (
                      Select p.id
                        From chat_groups_photo p
                        Join pg g
                          on g.chat_groups_id=p.chat_groups_id                         
                       Where Coalesce(p.gen,0)=0
                       Order by p.id Desc
                       Limit 1  
                    ),
                    pupd as (
                      Update chat_groups_photo
                        Set gen=1
                      Where id=(Select p.id From png p)
                        and ((Select p.gen
                                From pg p
                             )=1
                             or (Select count(1)
                                   From chat_groups_photo p
                                   Join pg g
                                     on g.chat_groups_id=p.chat_groups_id
                                  Where p.gen=1
                                )=0
                            )
                    ),
                    del as (
                      Delete From chat_groups_photo p
                       USING pg as g
                       WHERE p.chat_groups_id = g.chat_groups_id
                         and p.id=$1
                    )
                    SELECT p.id 
                      FROM chat_groups_photo p
                      Join pg g
                        on g.chat_groups_id=p.chat_groups_id
                     WHERE p.id!=$1/*еще берутся старые данные*/
                     ORDER BY COALESCE(p.gen,0) DESC, p.id desc`     
              };
              //console.log('context.SQL',context.sql);
              //common.setParamsForSQL(params,context);
              var resDB = await query.find0(context);
              /*userObj.photo=resDB.map(item=>item.id);
              await redis.client.set('usr_'+authKey,JSON.stringify(userObj),{EX : configs.redis.ex});*/
              result={ok:true,photo:resDB.map(item=>item.id)};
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
