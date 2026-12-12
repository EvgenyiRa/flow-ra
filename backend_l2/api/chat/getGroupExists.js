'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js');

module.exports=async (groupId,authKey,photoId)=> {
  var result={ex:false};
  if ((typeof groupId==='number') && (typeof authKey==='string')) {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        const hasLinkGrant=(await redis.client.exists(`photoGrpAccess_${userObj.id}_${groupId}`))>0;
        const hasPhotoId=(typeof photoId==='number') && (Number.isInteger(photoId)) && (photoId>0);
        if (!hasPhotoId) {
          return result;
        }
        const params=[groupId,photoId,hasLinkGrant];
        const context = {
          params,
          sql:`SELECT 1
                 from chat_groups g
                 join chat_groups_photo p on p.chat_groups_id=g.id and p.id=$2
                 left join chat_groups_members gm
                   on gm.chat_groups_id=g.id
                  and gm.user_id=${userObj.id}
                  and gm.status in (1,2,3,5,6)
                where g.id=$1
                  and g.status=1
                  and g.type in (2,3)
                  and (g.is_public or gm.status in (1,6)
                    or ((gm.status in (2,3,5) or $3) and p.id=(
                      select id from chat_groups_photo where chat_groups_id=g.id
                      order by coalesce(gen,0) desc,id desc limit 1)))`
        };
        var resultDB = await query.find0(context);
        if (resultDB.length>0) {
          result.ex=true;
        }
      }
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
