'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

//поиск сообщений по тексту (форма "Поиск по сообщениям", вызывается из бокового меню контактов по Ctrl+F)
//params:{text - искомый текст (без учёта регистра), groupIds - массив id чатов/групп/каналов или null - везде}
//page, sizePerPage, filterObj - динамическая пагинация TableAPI (filterObj не используется)
//ищем только в доступных пользователю чатах (как chat.getMsgs, но только активные: подтверждённые контакты,
//группы/каналы, где пользователь участник) и только в неудалённых сообщениях с текстом:
//1 - текст, 6 - файлы (подпись в JSON поле txt), 7 - отметка на карте (подпись в JSON поле t)
//возвращает {rows:[{id,chat_groups_id,chat_groups_type,autor_id,autor_fio,insdate,type,txt}],totalSize}
const minTextLength=2,
      maxTextLength=200,
      maxGroupIds=5000,
      sizesPerPage=new Set([10,25,50,100]);

module.exports=async (params,page,sizePerPage,filterObj,authKey)=> {
  const result={rows:[],totalSize:0};
  const text=(typeof params?.text==='string')?params.text.trim():'',
        groupIds=params?.groupIds;
  const isGroupIdsOk=(groupIds===null)
    || ((Array.isArray(groupIds)) && (groupIds.length>0) && (groupIds.length<=maxGroupIds)
        && (groupIds.every(el=>((Number.isInteger(el)) && (el>0)))));
  if ((text.length>=minTextLength) && (text.length<=maxTextLength) && (isGroupIdsOk)
      && (Number.isInteger(page)) && (page>=1) && (sizesPerPage.has(sizePerPage))
      && (typeof authKey==='string')
     )
  {
    try {
      const user=await common.getUserRedis(authKey);
      if (typeof user!=='boolean') {
        const userObj=JSON.parse(user.json);
        const resDB=await query.find0({
          params:[
            text,
            groupIds,
            sizePerPage,
            (page-1)*sizePerPage,
            userObj.id
          ],
          sql:`with gen as (
                 Select m.id,
                        m.chat_groups_id,
                        g.type chat_groups_type,
                        m.autor_id,
                        r.fio autor_fio,
                        /*ISO в UTC - одинаково разбирается new Date() во всех браузерах*/
                        to_char(COALESCE(m.upddate,m.insdate) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') insdate,
                        m.type,
                        t.txt
                   From chat_groups g
                   Join chat_groups_members gm
                     on gm.chat_groups_id=g.id
                    and gm.user_id=$5
                   Join chat_msgs m
                     on m.chat_groups_id=g.id
                    and m.stage=1/*удалённые не ищем*/
                    and m.type in (1,6,7)
                   Cross Join Lateral (
                     Select case when m.type=1 then m.txt
                                 /*подпись у файлов и отметки на карте - в JSON; битый JSON пропускаем, а не роняем запрос*/
                                 when pg_input_is_valid(m.txt,'jsonb') then
                                   (m.txt::jsonb)->>(case when m.type=6 then 'txt' else 't' end)
                                 else null
                            end txt
                   ) t
                   Left Join rep_users r
                     on r.user_id=m.autor_id
                  Where g.status=1
                    and ((g.type=1) or ((g.type in (2,3)) and (gm.status=1)))
                    and (($2::numeric[] is null) or (g.id=any($2::numeric[])))
                    and strpos(lower(t.txt),lower($1::text))>0
               )
               Select (Select count(1) From gen)::int total_size,
                      Coalesce((Select json_agg(p Order by p.id desc)
                                  From (Select *
                                          From gen
                                         Order by id desc
                                         Limit $3
                                        Offset $4
                                       ) p
                               ),'[]'::json) rows`
        });
        if (resDB.length>0) {
          result.totalSize=resDB[0].total_size;
          result.rows=resDB[0].rows;
        }
      }
    } catch (err) {
      console.log('err chat.searchMsgs',err);
    }
  }
  return result;
}
