'use strict';
//Поиск групп и каналов по части названия или системного имени (форма администрирования, выгрузка переписки; право Admin).
//Ответ {rows:[{id,name,type,status}]} (не более 30) | {err}
const common=require('../../../../services/common.js'),
      query=require('../../../../db_apis/query.js');

const maxRows=30,
      maxLength=100;

module.exports=async (text,authKey)=>{
  try {
    const user=await common.getUserRedis(authKey);
    if (user===false) {
      return {err:'srv.authRequired'};
    }
    const userInfo=JSON.parse(user.json);
    if (!common.getCheckRight('Admin',userInfo.rights)) {
      return {err:'srv.noRights'};
    }
    const value=(typeof text==='string')?text.trim().slice(0,maxLength).toLowerCase():'';
    if (value.length<2) {
      return {err:'srv.min2chars'};
    }
    //спецсимволы LIKE - как обычные символы
    const rows=await query.find0({
      sql:`SELECT id, name, type, status
             FROM chat_groups
            WHERE type IN (2,3)
              AND ((LOWER(name) LIKE $1 ESCAPE '\\') OR (LOWER(COALESCE(sysname,'')) LIKE $1 ESCAPE '\\'))
            ORDER BY LOWER(name)
            LIMIT ${maxRows}`,
      params:['%'+value.replace(/[\\%_]/g,'\\$&')+'%']
    });
    return {rows:rows.map(el=>({id:+el.id,name:el.name,type:+el.type,status:+el.status}))};
  } catch (err) {
    console.error('err forms.admin.users.findChats',err);
  }
  return {err:'srv.searchError'};
};
